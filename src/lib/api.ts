const DEFAULT_API_ORIGIN = 'http://ztm.ale99.com'
const DEFAULT_API_PREFIX = '/api'
const NO_LEGACY_ROUTE_ENDPOINTS = new Set<string>(['/Order/exchangeVipByPoints'])

function safeGetLocalStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '')
}

function normalizeEndpoint(endpoint: string): string {
  return endpoint.startsWith('/') ? endpoint : `/${endpoint}`
}

function getConfiguredApiBaseUrl(): string {
  const rawEnvBaseUrl = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL
  const localBaseUrl = safeGetLocalStorage('baodaren_api_base_url')
  const migrateHost = (value: string | null | undefined) => value?.replace(/ricky\.ale99\.com/gi, 'ztm.ale99.com')
  const migratedLocalBaseUrl = migrateHost(localBaseUrl)
  const envBaseUrl = migrateHost(rawEnvBaseUrl)
  if (migratedLocalBaseUrl && migratedLocalBaseUrl !== localBaseUrl) {
    try { window.localStorage.setItem('baodaren_api_base_url', migratedLocalBaseUrl) } catch { /* ignore storage errors */ }
  }
  return trimTrailingSlash(migratedLocalBaseUrl || envBaseUrl || `${DEFAULT_API_ORIGIN}${DEFAULT_API_PREFIX}`)
}

export const API_BASE_URL = getConfiguredApiBaseUrl()

function buildRequestUrls(endpoint: string): string[] {
  const normalizedEndpoint = normalizeEndpoint(endpoint)
  const configuredBaseUrl = API_BASE_URL
  const urls: string[] = []

  try {
    const configuredUrl = new URL(configuredBaseUrl)
    const origin = configuredUrl.origin
    const pathname = trimTrailingSlash(configuredUrl.pathname)

    // 加仑接口需要在 /admin 路径下
    if (normalizedEndpoint.startsWith('/Engine/')) {
      return [`${origin}${DEFAULT_API_PREFIX}/admin${normalizedEndpoint}`]
    }

    urls.push(`${configuredBaseUrl}${normalizedEndpoint}`)

    if (pathname === DEFAULT_API_PREFIX && !NO_LEGACY_ROUTE_ENDPOINTS.has(normalizedEndpoint)) {
      urls.push(
        `${origin}/index.php/api${normalizedEndpoint}`,
        `${origin}/index.php?s=/api${normalizedEndpoint}`,
        `${origin}/api/index.php${normalizedEndpoint}`
      )
    }
  } catch {
    urls.push(`${configuredBaseUrl}${normalizedEndpoint}`)
  }

  return Array.from(new Set(urls))
}

interface ApiResponse<T = any> {
  code: number
  msg?: string
  message?: string
  data: T
}

interface RequestOptions {
  treatMinusOneAsBusiness?: boolean
  waitingCodes?: number[]
  bodyFormats?: Array<'json' | 'form'>
}

export function getToken(): string | null {
  const directToken = localStorage.getItem('user_token')
  if (directToken) return directToken

  // 兼容旧登录缓存：应用可能仍显示已登录，但 user_token 尚未单独落库。
  try {
    const cachedUser = JSON.parse(localStorage.getItem('baodaren_tdf_user') || '{}')
    const cachedToken = cachedUser?.user_token || cachedUser?.token
    if (typeof cachedToken === 'string' && cachedToken) {
      localStorage.setItem('user_token', cachedToken)
      return cachedToken
    }
  } catch {
    // Ignore malformed legacy cache.
  }
  return null
}

export function setToken(token: string) {
  localStorage.setItem('user_token', token)
}

export function clearToken() {
  localStorage.removeItem('user_token')
  // 同时清除用户数据，确保 isLoggedIn() 立即返回 false
  localStorage.removeItem('baodaren_tdf_user')
}

function notifyAuthExpired(message = '登录已过期，请重新登录') {
  try {
    window.dispatchEvent(new CustomEvent('baodaren:auth-expired', { detail: { message } }))
  } catch {
    // Ignore event dispatch failures.
  }
}

function shouldDebugRequest(endpoint: string): boolean {
  return endpoint === '/Order/exchangeVipByPoints'
}

function debugRequestLog(title: string, payload: Record<string, unknown>) {
  console.log(`[API DEBUG] ${title}`, payload)
}

function persistDebugLog(title: string, payload: Record<string, unknown>) {
  try {
    const key = 'baodaren_exchange_vip_debug'
    const existing = window.localStorage.getItem(key)
    const logs = existing ? JSON.parse(existing) as Array<Record<string, unknown>> : []
    logs.push({
      title,
      at: new Date().toISOString(),
      ...payload,
    })
    window.localStorage.setItem(key, JSON.stringify(logs.slice(-20), null, 2))
  } catch {
    // Ignore debug persistence failures.
  }
}

function emitDebugLog(title: string, payload: Record<string, unknown>) {
  debugRequestLog(title, payload)
  persistDebugLog(title, payload)
}

export function getExchangeVipDebugReport(): string {
  try {
    const raw = window.localStorage.getItem('baodaren_exchange_vip_debug')
    if (!raw) return '未找到 exchangeVip 调试日志'

    const logs = JSON.parse(raw) as Array<Record<string, unknown>>
    if (!Array.isArray(logs) || logs.length === 0) {
      return '未找到 exchangeVip 调试日志'
    }

    return logs.map((item, index) => {
      const lines = [
        `#${index + 1}`,
        `time: ${String(item.at || '')}`,
        `title: ${String(item.title || '')}`,
      ]

      Object.entries(item).forEach(([key, value]) => {
        if (key === 'at' || key === 'title') return
        const renderedValue = typeof value === 'string' ? value : JSON.stringify(value, null, 2)
        lines.push(`${key}: ${renderedValue}`)
      })

      return lines.join('\n')
    }).join('\n\n--------------------\n\n')
  } catch {
    return '读取 exchangeVip 调试日志失败'
  }
}

async function request<T>(endpoint: string, data: any = {}, requireAuth = true, options: RequestOptions = {}): Promise<T> {
  const bodyFormats = options.bodyFormats && options.bodyFormats.length > 0 ? options.bodyFormats : ['json']
  const baseHeaders: Record<string, string> = {}
  const enableDebug = shouldDebugRequest(endpoint)

  if (requireAuth) {
    const token = getToken()
    if (token) {
      baseHeaders['token'] = token
    }
    if (endpoint.startsWith('/Engine/')) {
      console.info('[Engine API] auth header', { endpoint, hasToken: !!token, tokenLength: token?.length || 0 })
    }
  }

  // 重试配置：最多重试 2 次（共 3 次请求），每次间隔递增
  const MAX_RETRIES = 2
  const RETRY_DELAYS = [1000, 3000] // ms
  const REQUEST_TIMEOUT = 15000 // 15 秒超时

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const requestUrls = buildRequestUrls(endpoint)
      let rawText = ''
      let response: Response | null = null
      let lastNonJsonError: Error | null = null
      const triedUrls: string[] = []

      for (const requestUrl of requestUrls) {
        for (const bodyFormat of bodyFormats) {
          triedUrls.push(`${requestUrl} [${bodyFormat}]`)

          const headers: Record<string, string> = { ...baseHeaders }
          let body = ''

          if (bodyFormat === 'form') {
            headers['Content-Type'] = 'application/x-www-form-urlencoded;charset=UTF-8'
            body = new URLSearchParams(
              Object.entries(data || {}).reduce<Record<string, string>>((result, [key, value]) => {
                if (value != null) {
                  result[key] = String(value)
                }
                return result
              }, {})
            ).toString()
          } else {
            headers['Content-Type'] = 'application/json'
            body = JSON.stringify(data)
          }

          if (enableDebug) {
            emitDebugLog('exchangeVip request', {
              endpoint,
              requestUrl,
              bodyFormat,
              method: 'POST',
              headers,
              body,
              originalData: data,
              attempt,
            })
          }

          // 带超时的 fetch
          const controller = new AbortController()
          const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT)

          try {
            response = await fetch(requestUrl, {
              method: 'POST',
              headers,
              body,
              signal: controller.signal
            })
          } finally {
            clearTimeout(timeoutId)
          }

          rawText = await response.text()
          const contentType = response.headers.get('content-type') || ''

          if (response.status === 401 && requireAuth) {
            clearToken()
            notifyAuthExpired('登录凭证已失效，请重新登录')
            throw new Error('登录凭证已失效，请重新登录')
          }

          if (enableDebug) {
            emitDebugLog('exchangeVip response', {
              endpoint,
              requestUrl,
              bodyFormat,
              status: response.status,
              ok: response.ok,
              contentType,
              responseText: rawText,
              attempt,
            })
          }

          const trimmedBody = rawText.trim()
          const looksLikeJson = trimmedBody.startsWith('{') || trimmedBody.startsWith('[')
          if (contentType.includes('application/json') || looksLikeJson) {
            lastNonJsonError = null
            break
          }

          const preview = rawText.slice(0, 120).replace(/\s+/g, ' ').trim()
          lastNonJsonError = new Error(
            `接口未返回 JSON（HTTP ${response.status}，URL: ${requestUrl}，请求格式: ${bodyFormat}，已尝试: ${triedUrls.join(' | ')}）：${preview || '空响应'}`
          )
        }

        if (!lastNonJsonError) {
          break
        }
      }

      if (lastNonJsonError) {
        if (endpoint === '/Order/exchangeVipByPoints') {
          throw new Error('会员升级接口未部署或路由不正确，请联系后端确认积分兑换会员接口地址')
        }
        throw lastNonJsonError
      }

      if (!response) {
        throw new Error('接口请求未发出')
      }

      let result: ApiResponse<T>
      try {
        result = JSON.parse(rawText) as ApiResponse<T>
        if (enableDebug) {
          emitDebugLog('exchangeVip parsed response', {
            endpoint,
            parsed: result,
          })
        }
      } catch {
        const preview = rawText.slice(0, 120).replace(/\s+/g, ' ').trim()
        throw new Error(`接口 JSON 解析失败（HTTP ${response.status}）：${preview || '空响应'}`)
      }

      if (result.code === 0 || result.code === 200) {
        const responseData = result.data as Record<string, any> | null
        if (requireAuth && responseData && typeof responseData.user_state === 'number' && responseData.user_state === 0) {
          clearToken()
          notifyAuthExpired('账号已冻结，请联系管理员')
          throw new Error('账号已冻结，请联系管理员')
        }
        return result.data
      } else if (options.waitingCodes?.includes(result.code)) {
        throw { isWaiting: true, msg: result.msg, data: result.data, code: result.code }
      } else if (result.code === -1 && requireAuth && !options.treatMinusOneAsBusiness) {
        // Token invalid or expired — 不重试，直接踢出
        clearToken()
        notifyAuthExpired('登录已过期，请重新登录')
        throw new Error('登录已过期，请重新登录')
      } else if (result.code === -3) {
        // Waiting for scan, special case for polling
        throw { isWaiting: true, msg: result.msg }
      } else {
        const detailMsg = result.msg || result.message || '请求失败'
        throw new Error(`${detailMsg} (code=${result.code}, endpoint=${endpoint})`)
      }
    } catch (error: any) {
      if (error.isWaiting) {
        throw error
      }

      // 判断是否为可重试的网络/超时错误
      const msg = (error?.message || '').toLowerCase()
      const isRetryable =
        error.name === 'AbortError' ||
        msg.includes('failed to fetch') ||
        msg.includes('networkerror') ||
        msg.includes('network request failed') ||
        msg.includes('net::') ||
        msg.includes('timeout') ||
        msg.includes('aborted')

      // 业务错误（登录过期、冻结等）不重试
      const isBusinessError =
        msg.includes('登录已过期') ||
        msg.includes('账号已冻结') ||
        msg.includes('接口未部署')

      if (isRetryable && !isBusinessError && attempt < MAX_RETRIES) {
        await new Promise(resolve => setTimeout(resolve, RETRY_DELAYS[attempt]))
        continue
      }

      throw new Error(error.message || '网络请求异常')
    }
  }

  // TypeScript 需要这个，实际不会走到这里
  throw new Error('网络请求异常')
}

// 1. 登录模块
export interface LoginQrcodeRes {
  scene_id: string
  qrcode_url: string
}

export async function getLoginQrcode(machine_code: string) {
  return request<LoginQrcodeRes>('/Login/getLoginQrcode', { machine_code }, false)
}

export interface LoginStatusRes {
  status: string
  user_token: string
  auth_code: string
  user_info: {
    id: number
    user_nickname: string
    user_head: string
    is_vip: number
  }
}

export async function checkLoginQrcodeStatus(scene_id: string) {
  return request<LoginStatusRes>('/Login/checkLoginStatus', { scene_id }, false)
}

// 2. 用户模块
export interface UserInfo {
  id: number
  user_nickname: string
  user_head: string
  user_tel: string
  machine_code: string
  points?: number
  is_vip: number
  vip_end_time: string | null
  account_balance: number
  free_points?: number
  pay_points?: number
  user_state: number
  uuid?: string
  renew_status: number
  vip_info?: {
    level?: number
    level_name?: string
    goods_name: string
    renew_mode: number
    renew_mode_text: string
    vip_end_time: string
    daily_free_points?: number
    discount?: number
  }
}

export async function checkUserLoginStatus() {
  return request<{ status: number; auth_code: string | null; userInfo: UserInfo }>('/User/checkLoginStatus')
}

export async function getUserInfo() {
  return request<UserInfo>('/User/getUserInfo')
}

export async function updateProfile(data: { user_nickname?: string; user_head?: string }) {
  return request<any>('/User/updateProfile', data)
}

export async function logoutUser() {
  return request<any>('/User/logout')
}

// 3. 商品模块
export interface PointsGoods {
  id: number | string
  title: string
  price: number | string
  points_value: number
  sort: number
  goods_type: number
}

export interface VipGoods {
  id: number | string
  title: string
  level?: number
  level_name?: string
  description?: string
  price?: number | string
  vip_days: number
  gift_points?: number
  daily_free_points?: number
  discount?: number
  is_leader?: number
  can_buy?: number | boolean
  need_confirm?: number | boolean
  points_price?: number
  renew_mode?: number
  sort: number
  goods_type: number
}

export async function getGoodsList() {
  return request<{
    points_goods: PointsGoods[]
    vip_goods: VipGoods[]
    current_level?: number
    current_level_name?: string
  }>('/Goods/getGoodsList')
}

// 4. 订单模块
export async function createOrder(goods_id: number | string) {
  return request<{ order_sn: string; code_url: string; real_amount: number | string }>('/Order/createOrder', { goods_id })
}

export interface VipUpgradeCheck {
  can_upgrade: boolean
  need_confirm: boolean
  current_level: number
  current_name: string
  target_level: number
  target_name: string
  price: number
  /** 当前会员剩余价值抵扣与实际应付金额（元） */
  deduct_amount?: number
  pay_price?: number
  confirm_text: string
  purchase_date?: string
  vip_end_time?: string
  paid_amount?: number
  current_price?: number
  deduct_days?: number
  deduction_amount?: number
  total_days?: number
  payable_amount?: number
}

export async function checkVipUpgrade(goods_id: number | string) {
  return request<VipUpgradeCheck>('/Order/checkVipUpgrade', { goods_id })
}

export async function createVipOrder(goods_id: number | string) {
  return request<{
    order_sn: string
    code_url: string
    real_amount: number | string
    order_amount?: number | string
    deduct_amount?: number | string
    pay_price?: number | string
    target_level: number
    current_level: number
    need_confirm: boolean
  }>('/Order/createVipOrder', { goods_id })
}

export interface TeamInfo {
  is_leader: boolean
  member_count: number
  member_limit: number
  leader_end_time: string | null
  in_team: { leader_uuid: string; leader_nickname: string; join_time: string } | null
}
export interface TeamMember {
  member_uuid: string
  member_nickname: string
  member_tel: string
  vip_level: number
  vip_level_text: string
  vip_end_time: string | null
  join_time: string
  transfer_total?: number
  transferred_points?: number
  [key: string]: any
}
async function teamRequest<T>(action: string, data: Record<string, string | number> = {}): Promise<T> {
  const token = getToken()
  if (!token) throw new Error('登录凭证缺失，请重新登录')
  const origin = new URL(API_BASE_URL).origin
  const body = new URLSearchParams(Object.entries(data).map(([key, value]) => [key, String(value)])).toString()
  const response = await fetch(`${origin}/api/Team/${action}`, {
    method: 'POST',
    headers: { token, 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    body,
  })
  const raw = await response.text()
  console.info(`[Team API] ${action} raw response`, { status: response.status, requestData: data, raw })
  let result: ApiResponse<T>
  try { result = JSON.parse(raw) as ApiResponse<T> } catch { throw new Error(`团队接口响应异常（HTTP ${response.status}）`) }
  if (result.code !== 0) {
    const message = result.message || result.msg || '团队接口请求失败'
    const error = new Error(message) as Error & { code?: number; raw?: string }
    error.code = result.code
    error.raw = raw
    throw error
  }
  return result.data
}
export async function getTeamInfo() { return teamRequest<TeamInfo>('getTeamInfo') }
export async function getTeamMemberList(page = 1, limit = 30) { return teamRequest<{ count: number; member_limit: number; list: TeamMember[] }>('getMemberList', { page, limit }) }
export async function addTeamMember(uuid: string) {
  if (!/^\d+$/.test(uuid)) throw new Error('请输入正确的团员uuid')
  return teamRequest<{ member_uuid: string; member_nickname: string; upgraded: boolean; member_count: number; member_limit: number }>('addMember', { uuid })
}
export async function transferTeamPoints(uuid: string, num: number) { return teamRequest<{ member_uuid: string; transfer_num: number; leader_balance: number }>('transferPoints', { uuid, num }) }

export async function exchangeVip(goods_id: number | string) {
  return request<{ order_sn: string; vip_end_time: string; points_used: number; points_balance: number }>(
    '/Order/exchangeVipByPoints',
    { goods_id },
    true,
    { bodyFormats: ['json', 'form'] }
  )
}

export async function queryOrderStatus(order_sn: string) {
  return request<{ order_sn: string; pay_state: number; pay_time: string }>('/Order/queryOrderStatus', { order_sn }, true, { treatMinusOneAsBusiness: true, waitingCodes: [-1] })
}

export interface RechargeConfig { rate: number; min_amount: number; max_amount: number; member_bonus: number }
export interface RechargeOrder { order_sn: string; code_url: string; amount: number; points: number; bonus_points: number; total_points: number }
// ==================== 本地开发调试开关 ====================
const DEBUG_ALLOW_RECHARGE = false  // 设为 true 可绕过后端检查进行测试（仅限开发环境）
// ========================================================

async function rechargeRequest<T>(action: string, data: Record<string, string | number> = {}, allowWaiting = false): Promise<T> {
  const token = getToken()
  if (!token) throw new Error('登录凭证缺失，请重新登录')
  const origin = new URL(API_BASE_URL).origin
  const response = await fetch(`${origin}/api/Recharge/${action}`, {
    method: 'POST',
    headers: { token, 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    body: new URLSearchParams(Object.entries(data).map(([key, value]) => [key, String(value)])).toString(),
  })
  const raw = await response.text()
  let result: ApiResponse<T>
  try { 
    result = JSON.parse(raw) as ApiResponse<T>
    console.info(`[Recharge API] ${action} response`, result)
  } catch { 
    throw new Error(`积分充值接口响应异常（HTTP ${response.status}）`) 
  }
  
  // 查询订单状态时，code=-1 表示未支付，需要前端轮询
  if (allowWaiting && action === 'queryOrderStatus' && result.code === -1 && result.data && (result.data as any).pay_state === 1) {
    throw { isWaiting: true, message: result.message || result.msg, data: result.data, code: result.code }
  }
  
  // 本地开发调试：绕过后端功能检查（仅在 DEBUG_ALLOW_RECHARGE=true 时生效）
  if (DEBUG_ALLOW_RECHARGE && result.code !== 0 && result.message?.includes('积分充值功能未开启')) {
    console.warn('[DEBUG] 跳过后端充值功能检查，返回模拟数据')
    // 根据 action 返回模拟数据
    if (action === 'getRechargeConfig') {
      return { rate: 10, min_amount: 1, max_amount: 5000, member_bonus: 8 } as T
    } else if (action === 'createOrder') {
      return { 
        order_sn: `TEST${Date.now()}`, 
        code_url: 'weixin://wxpay/bizpayurl?pr=test', 
        amount: Number(data.amount), 
        points: Math.floor(Number(data.amount) * 10), 
        bonus_points: 8, 
        total_points: Math.floor(Number(data.amount) * 10) + 8 
      } as T
    }
  }
  
  // 其他情况，code !== 0 直接抛出业务错误
  if (result.code !== 0) {
    throw new Error(`${result.message || result.msg || `积分充值请求失败（code=${result.code}）`} (endpoint=/api/Recharge/${action})`)
  }
  
  return result.data
}
export async function getRechargeConfig() { return rechargeRequest<RechargeConfig>('getRechargeConfig') }
export async function createRechargeOrder(amount: number) { return rechargeRequest<RechargeOrder>('createOrder', { amount }) }
export async function queryRechargeOrderStatus(order_sn: string) { return rechargeRequest<{ order_sn: string; pay_state: number; points?: number; bonus_points?: number; total_points?: number }>('queryOrderStatus', { order_sn }, true) }

// 加仑引擎订单接口
export interface EngineGoods { goods_id?: number; goods_name?: string; goods_state?: number; has_upload?: boolean; upload_file_name?: string | null; result_file_name?: string | null; result_file_url?: string | null; [key: string]: any }
export interface EngineOrder { order_sn: string; goods_name?: string; order_state?: number; create_time?: string; goods?: EngineGoods | null; [key: string]: any }
async function engineRequest<T>(action: string, data: Record<string, string | number> = {}): Promise<T> {
  const token = getToken()
  if (!token) throw new Error('登录凭证缺失，请重新登录后重试')
  
  // API_BASE_URL 可能已经包含 /api 路径，所以需要使用完整的基础 URL 来构建完整的端点
  const fullBaseUrl = API_BASE_URL.endsWith('/api') ? API_BASE_URL : `${API_BASE_URL}/api`
  
  // 加仑接口需要在 /admin 路径下
  const response = await fetch(`${fullBaseUrl}/admin/Engine/${action}`, {
    method: 'POST',
    headers: {
      token,
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
    },
    body: new URLSearchParams(Object.entries(data).map(([key, value]) => [key, String(value)])).toString(),
  })
  const raw = await response.text()
  let result: ApiResponse<T>
  try { result = JSON.parse(raw) as ApiResponse<T> } catch {
    console.error(`[Engine API] ${action} non-JSON response`, { status: response.status, raw })
    throw new Error(`加仑接口响应异常（HTTP ${response.status}）`)
  }
  console.info(`[Engine API] ${action} response`, result)
  if (result.code !== 200) throw new Error(result.message || result.msg || `请求失败（code=${result.code}）`)
  return result.data
}
export async function engineGetGoodsInfo() { return engineRequest<{ goods_name: string; points_price: number; discount: number; points_pay: number; in_stock: boolean }>('getGoodsInfo') }
export async function engineGetOrderList(page = 1, limit = 50) { return engineRequest<{ count: number; list: EngineOrder[] }>('getOrderList', { page, limit }) }
export async function engineGetOrderDetail(order_sn: string) { return engineRequest<EngineOrder>('getOrderDetail', { order_sn }) }
export async function engineCreateOrder() { return engineRequest<EngineOrder>('createOrder') }
export async function enginePayOrder(order_sn: string) { return engineRequest<EngineOrder>('payOrder', { order_sn }) }
export async function engineCancelOrder(order_sn: string) { return engineRequest<null>('cancelOrder', { order_sn }) }
export async function engineGetUploadToken(order_sn: string, file_name: string) { return engineRequest<{ upload_token: string; file_key: string; upload_url: string }>('getUploadToken', { order_sn, file_name }) }
export async function engineUploadComplete(order_sn: string, file_key: string, file_name: string) { return engineRequest<any>('uploadComplete', { order_sn, file_key, file_name }) }

// 6. 积分模块
export interface ConsumePointsRes {
  points_type: number
  type_name: string
  count: number
  points_used: number
}

export async function consumePointsApi(points_type: number, count: number, goods_id?: number) {
  // 兼容两种后端写法：传统的 points_type，以及按商品 id 扣费。
  // 不论 goods_id 是否提供，都把 points_type 也带上以保证旧接口仍可工作。
  const payload: Record<string, any> = { points_type, count }
  if (goods_id != null) payload.goods_id = goods_id
  return request<ConsumePointsRes>('/Points/consume', payload, true, { treatMinusOneAsBusiness: true })
}

// 单个服务的消耗配置（按次扣费的商品/服务在 /Goods/getGoodsList 中维护）
export interface ServicePointsConfig {
  // 商品 id（后端唯一标识）
  goods_id: number
  // 商品名称
  title: string
  // 每次/每个的消耗拓垦数
  unit_points: number
  // 商品所属的 goods_type（兼容后端任意分类）
  goods_type?: number
  // 仅供调试参考的原始字段
  raw?: any
}

/**
 * 拉取 /Goods/getGoodsList，从中筛出"按次扣费的服务"返回为 ServicePointsConfig[]。
 * 因后端把按次消耗服务和充值/会员商品都放在同一个接口，我们扫描所有数组、按字段做兼容解析。
 */
export async function getServicePointsConfig(): Promise<ServicePointsConfig[]> {
  let raw: any
  try {
    raw = await request<any>('/Goods/getGoodsList', {}, true, { treatMinusOneAsBusiness: true })
  } catch (err) {
    console.warn('[PointsConfig] 拉取 /Goods/getGoodsList 失败:', (err as any)?.message)
    return []
  }
  if (!raw || typeof raw !== 'object') return []

  // 收集所有形如 { id, title, ...有积分相关字段 } 的条目
  const collected: ServicePointsConfig[] = []
  const visit = (val: any) => {
    if (!val) return
    if (Array.isArray(val)) {
      for (const item of val) {
        if (item && typeof item === 'object' && 'id' in item && 'title' in item) {
          // 优先选"按次消耗"的字段：points / unit_points / cost；
          // 把 points_value（充值得到的积分数）和 points_price（兑换 VIP 所需积分）放后面，避免把充值/会员条目误识别。
          const candidates = [
            item.points,
            item.unit_points,
            item.unit_cost,
            item.cost,
            item.consume_points,
            item.points_used,
          ]
          let unit: number | undefined
          for (const c of candidates) {
            const n = Number(c)
            if (Number.isFinite(n) && n >= 0) { unit = n; break }
          }
          // 兜底：如果上面没匹配到，再尝试 points_value / points_price（后端可能复用字段）
          if (unit === undefined) {
            const fallbacks = [item.points_value, item.points_price]
            for (const c of fallbacks) {
              const n = Number(c)
              if (Number.isFinite(n) && n >= 0) { unit = n; break }
            }
          }
          if (unit !== undefined) {
            collected.push({
              goods_id: Number(item.id),
              title: String(item.title || ''),
              unit_points: unit,
              goods_type: item.goods_type != null ? Number(item.goods_type) : undefined,
              raw: item,
            })
          }
        }
      }
      return
    }
    if (typeof val === 'object') {
      for (const v of Object.values(val)) visit(v)
    }
  }
  visit(raw)

  // 去重：相同 id 取第一个
  const seen = new Set<number>()
  const result = collected.filter(c => {
    if (!Number.isFinite(c.goods_id) || seen.has(c.goods_id)) return false
    seen.add(c.goods_id)
    return true
  })
  return result
}

// 5. 版本模块
export async function checkUpdate(app_id: string, platform: string, version_code: number) {
  return request<{
    need_update: boolean
    version_name?: string
    version_code?: number
    download_url?: string
    is_force_update?: number
    description?: string
  }>('/Version/checkUpdate', { app_id, platform, version_code }, false)
}
