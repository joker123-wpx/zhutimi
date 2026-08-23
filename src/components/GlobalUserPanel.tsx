import { useState, useEffect, useRef, useCallback } from 'react'
import { useLocation } from 'react-router-dom'
import { User, Camera, X, Check, LogOut, LogIn, RefreshCw, Coins, Gem, Pencil, Mouse, MousePointer2, Hand, ArrowDownToLine, Sparkles, Download, ShieldCheck, Crown, Gift, CalendarDays, Users, Copy } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import QrCodeImage from '@/components/QrCodeImage'
import sbCursor from '@/assets/sb.png'
import szCursor from '@/assets/sz.png'
import { getLoginQrcode, checkLoginQrcodeStatus, getUserInfo, setToken, getToken, clearToken, updateProfile, createOrder, queryOrderStatus, getGoodsList, checkVipUpgrade, createVipOrder, getRechargeConfig, createRechargeOrder, queryRechargeOrderStatus, getTeamInfo, getTeamMemberList, addTeamMember, transferTeamPoints, type UserInfo, type PointsGoods, type VipGoods, type TeamInfo, type TeamMember } from '@/lib/api'
import { selectMembershipGoods, selectMonthlyMembershipGoods, selectRechargeGoods } from '@/lib/storefront'
import { onPointsChanged, updatePoints, triggerInsufficientPoints } from '@/lib/pointsStore'
import { loadStoredTdfUser, saveStoredTdfUser } from '@/lib/userStorage'
import { getUserTotalPoints, waitForUserInfoSync } from '@/lib/userPoints'
const cursorOptions = [
  { id: 'default', label: '默认', icon: Mouse },
  { id: 'pointer', label: '手指', icon: Hand },
  { id: 'sb', label: '少爷', icon: MousePointer2, image: sbCursor },
  { id: 'sz', label: '少爷2', icon: MousePointer2, image: szCursor },
]
const getAvailablePoints = getUserTotalPoints
function getDisplayUsername(user: UserInfo | null): string {
  return user?.user_nickname || 'TDF用户'
}
function getDisplayAvatar(user: UserInfo | null): string {
  return user?.user_head || ''
}
/** 检查会员是否已过期（vip_end_time 早于当前时间） */
function isVipExpired(user: UserInfo | null): boolean {
  if (!user?.vip_end_time) return false
  const expiry = new Date(user.vip_end_time)
  if (isNaN(expiry.getTime())) return false
  return expiry.getTime() < Date.now()
}
function getDisplayMemberStatus(user: UserInfo | null): '优享会员' | '普通会员' | '体验会员' {
  if (!user) return '普通会员'
  // is_vip 为 1 且未过期才显示优享会员
  if (user.is_vip && !isVipExpired(user)) return '优享会员'
  return '体验会员'
}
function getDisplayExpiry(user: UserInfo | null): string {
  return user?.vip_end_time || ''
}
function getDisplayPrice(price: number | string | null | undefined): number {
  const numericPrice = typeof price === 'string' ? Number(price) : price
  if (numericPrice == null || Number.isNaN(numericPrice)) return 0
  return numericPrice >= 100 ? numericPrice / 100 : numericPrice
}
function getRechargeDisplay(opt: PointsGoods, index: number): { price: number; points: number; ratio: string } {
  // 充值商品接口的 price 直接返回元（2000/5000/10000），不可套用会员金额的分转元规则。
  const rawPrice = typeof opt.price === 'string' ? Number(opt.price) : Number(opt.price)
  const fallbackPrice = Number.isFinite(rawPrice) ? rawPrice : 0
  const fallbackPoints = opt.points_value
  const safePrice = fallbackPrice || 0
  const safePoints = Number(fallbackPoints) || 0
  const ratio = safePrice > 0 ? (safePoints / safePrice).toFixed(2).replace(/\.?0+$/, '') : '0'
  return { price: safePrice, points: safePoints, ratio }
}
function formatFenAmount(amount: number | string | null | undefined): string {
  if (amount == null) return '0.00'
  if (typeof amount === 'string') {
    const trimmed = amount.trim()
    if (!trimmed) return '0.00'
    const parsed = Number(trimmed)
    if (Number.isNaN(parsed)) return '0.00'
    if (trimmed.includes('.')) return parsed.toFixed(2)
    return parsed >= 100 ? (parsed / 100).toFixed(2) : parsed.toFixed(2)
  }
  if (Number.isNaN(amount)) return '0.00'
  return amount >= 100 ? (amount / 100).toFixed(2) : amount.toFixed(2)
}
function getRechargeColor(index: number): string {
  if (index === 0) return 'bg-blue-600 hover:bg-blue-500'
  if (index === 1) return 'bg-green-600 hover:bg-green-500'
  return 'bg-red-600 hover:bg-red-500'
}
function computeRenewalEndTime(currentExpiry: string, daysToAdd: number): string {
  const now = new Date()
  const base = currentExpiry ? new Date(currentExpiry) : now
  const startDate = base > now ? base : now
  const endDate = new Date(startDate.getTime() + daysToAdd * 24 * 60 * 60 * 1000)
  const y = endDate.getFullYear()
  const m = String(endDate.getMonth() + 1).padStart(2, '0')
  const d = String(endDate.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}
function getMembershipDisplay(opt: VipGoods, index: number): { title: string; desc: string; cost: number } {
  if (index === 0) {
    return {
      title: '优享会员\n月付',
      desc: '花费 200 拓星\n每 30 天\n手动支付',
      cost: 200,
    }
  }
  if (index === 1) {
    return {
      title: '优享会员\n自动月付',
      desc: '花费 180 拓星\n每 30 天\n自动扣除',
      cost: 180,
    }
  }
  if (index === 2) {
    return {
      title: '优享会员\n自动年付',
      desc: '花费 1980 拓垦\n每 360 天\n自动扣除',
      cost: 1980,
    }
  }
  return {
    title: '优享会员\n套餐',
    desc: `花费 ${opt.points_price} 拓垦`,
    cost: opt.points_price ?? 0,
  }
}
type MembershipPlan = {
  level: number
  name: string
  product: string
  annualPrice: number
  originalPrice?: number
  monthlyPrice: number
  giftPoints: number
  dailyPoints: number
  discount: string
  cloud: string
  summary: string
  extra?: string
  teamNote?: string
  purchasePrice?: number
}
const MEMBERSHIP_PLANS: MembershipPlan[] = [
  {
    level: 1,
    name: '体验会员',
    product: 'TDF',
    annualPrice: 0,
    monthlyPrice: 0,
    giftPoints: 0,
    dailyPoints: 10,
    discount: '原价',
    cloud: '1GB',
    summary: '适合新手，即还在为第1套主题或皮肤从0~1尝试的业余爱好的个人或跨领域的团队。',
  },
  {
    level: 2,
    name: '优享会员',
    product: 'TDF Air',
    annualPrice: 198,
    originalPrice: 240,
    monthlyPrice: 20,
    giftPoints: 1988,
    dailyPoints: 20,
    discount: '九五折',
    cloud: '10GB',
    summary: '适合接触过主题或皮肤，计划更从容方便地从事手机美化设计制作的个人或团队。年产量预计在10套以上。',
    extra: '加仓引擎使用权限，享受折扣，相当于每次约 190 元。（每日首次188元）',
  },
  {
    level: 3,
    name: '尊享会员',
    product: 'TDF Pro',
    annualPrice: 1988,
    originalPrice: 2400,
    monthlyPrice: 200,
    giftPoints: 19888,
    dailyPoints: 30,
    discount: '八五折',
    cloud: '200GB',
    summary: '适合专业手机美化团队或个人，计划更游刃有余的使用各项工具进行主题生产创作。年产量预计在15套以上。',
    extra: '加仓引擎使用权限，享受折扣，相当于每次约 170 元。（每日首次167元）',
  },
  {
    level: 4,
    name: '卓越会员',
    product: 'TDF Pro Max',
    annualPrice: 9888,
    originalPrice: 12000,
    monthlyPrice: 1000,
    giftPoints: 98888,
    dailyPoints: 50,
    discount: '七五折',
    cloud: '1TB',
    summary: '适合追求卓越品质的专业手机美化团队或个人，中等或较大规模的主题创作需求。年产量预计在30套以上。',
    extra: '加仑引擎使用权限，享受折扣，相当于每次约 150 元。（每日首次145元）',
    teamNote: '团队账号，被邀请的成员将自动成为优享会员段位，并且在兑换服务时，可选择由团队领袖代付。',
  },
]
function getMembershipPlan(opt: VipGoods, index: number, monthly = false): MembershipPlan {
  const fallback = MEMBERSHIP_PLANS[Math.min(index + 1, MEMBERSHIP_PLANS.length - 1)]
  const level = monthly ? fallback.level : (opt.level || fallback.level)
  const base = MEMBERSHIP_PLANS.find(plan => plan.level === level) || fallback
  const price = Number(opt.price)
  const discount = Number(opt.discount)
  return {
    ...base,
    name: monthly ? base.name : (opt.level_name || base.name),
    annualPrice: !monthly && Number.isFinite(price) && price > 0 ? price : base.annualPrice,
    monthlyPrice: base.monthlyPrice,
    giftPoints: opt.gift_points ?? base.giftPoints,
    dailyPoints: opt.daily_free_points ?? base.dailyPoints,
    discount: Number.isFinite(discount) && discount > 0 ? `${discount * 10}折` : base.discount,
    // 会员主弹窗使用统一运营文案，避免被商品接口中的旧 description 覆盖。
    summary: base.summary,
    purchasePrice: monthly
      ? base.monthlyPrice
      : (Number.isFinite(price) && price > 0 ? price : base.annualPrice),
  }
}
const plans = [{ name: '体验会员', product: 'TDF', price: 0, monthly: 0, color: '#e9edf2', bg: '#292d33', daily: 10 }, { name: '优享会员', product: 'TDF Air', price: 198, monthly: 20, color: '#ff9345', bg: '#351d12', daily: 20 }, { name: '尊享会员', product: 'TDF Pro', price: 1988, monthly: 200, color: '#ffd34f', bg: '#101010', daily: 30 }, { name: '卓越会员', product: 'TDF Pro Max', price: 9888, monthly: 1000, color: '#72d0f1', bg: '#142a3b', daily: 50 }]
function points(u: UserInfo) { return Number(u.points ?? ((u.free_points || 0) + (u.pay_points || 0))) }
function isGoodsBuyable(goods: VipGoods | null | undefined): boolean {
  if (!goods) return false
  if (goods.can_buy === undefined || goods.can_buy === null) return true
  return goods.can_buy === true || goods.can_buy === 1 || String(goods.can_buy) === '1' || String(goods.can_buy).toLowerCase() === 'true'
}
export default function GlobalUserPanel() {
  const location = useLocation()
  const isRenameToolPage = location.pathname === '/rename-tool'
  const isRenamedPage = location.pathname === '/rename'  // 文批改页面路径
  
  // 计算文批改模式下的缩放系数（基于 logo 尺寸变化）
  // 左侧 logo: 标准 64px -> 文批改 85px (放大了 1.328 倍)
  // 为保持相对协调，右侧面板应等比缩小到原尺寸的 1/1.328 ≈ 0.7529
  const scaleCoefficient = isRenamedPage ? (64 / 85) : 1
  
  const [showUserPanel, setShowUserPanel] = useState(false)
  const [avatarHovered, setAvatarHovered] = useState(false)
  const userPanelRef = useRef<HTMLDivElement>(null)
  const avatarButtonRef = useRef<HTMLButtonElement>(null)
  const avatarInputRef = useRef<HTMLInputElement>(null)
  const startupUpdateCheckStartedRef = useRef(false)
  const sessionTokenRef = useRef<string | null>(getToken())
  const [userInfo, setUserInfo] = useState(() => {
    const saved = localStorage.getItem('baodaren_user')
    return saved ? JSON.parse(saved) : { name: '用户', avatar: '', cursor: 'pointer' }
  })
  const [tdfUser, setTdfUser] = useState<UserInfo | null>(() => {
    return loadStoredTdfUser() as UserInfo | null
  })
  const [isLoggedIn, setIsLoggedIn] = useState(() => !!loadStoredTdfUser())
  const [loginQrUrl, setLoginQrUrl] = useState('')
  const [loginScanStatus, setLoginScanStatus] = useState<'waiting' | 'scanned' | 'confirmed' | 'expired'>('waiting')
  const [loginPanelExpanded, setLoginPanelExpanded] = useState(false)
  const [showExchangeModal, setShowExchangeModal] = useState(false)
  const [showUpgradeModal, setShowUpgradeModal] = useState(false)
  const [isRecharging, setIsRecharging] = useState(false)
  const [purchasingGoodsId, setPurchasingGoodsId] = useState<number | string | null>(null)
  const [isPayPolling, setIsPayPolling] = useState(false)
  const [selectedRechargeId, setSelectedRechargeId] = useState<number | string | null>(null)
  const [selectedMembershipId, setSelectedMembershipId] = useState<number | string | null>(null)
  const [showPayModal, setShowPayModal] = useState(false)
  const [showBadgeModal, setShowBadgeModal] = useState(false)
  const [showRenewConfirm, setShowRenewConfirm] = useState(false)
  const [renewalEndTime, setRenewalEndTime] = useState('')
  const [renewalCost, setRenewalCost] = useState(0)
  const [showKickedModal, setShowKickedModal] = useState(false)
  const [kickReason, setKickReason] = useState<'device' | 'network'>('device')
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false)
  const [badgeGlowDismissed, setBadgeGlowDismissed] = useState(() => {
    return localStorage.getItem('baodaren_badge_glow_dismissed') === '1'
  })
  const [isQuickLogging, setIsQuickLogging] = useState(false)
  const [rememberedAccount, setRememberedAccount] = useState<{ id: number; user_nickname: string; user_head: string; is_vip: number; token: string } | null>(() => {
    try {
      const raw = localStorage.getItem('baodaren_remembered_account')
      return raw ? JSON.parse(raw) : null
    } catch { return null }
  })
  const [loginLogoLoaded, setLoginLogoLoaded] = useState(false)
  const [payCodeUrl, setPayCodeUrl] = useState('')
  const [payOrderSn, setPayOrderSn] = useState('')
  const [payAmountFen, setPayAmountFen] = useState<number | string>(0)
  const [payContext, setPayContext] = useState<'recharge' | 'membership'>('recharge')
  const [machineId, setMachineId] = useState<string>('')
  const [rechargeOpts, setRechargeOpts] = useState<PointsGoods[]>([])
  const [membershipOpts, setMembershipOpts] = useState<VipGoods[]>([])
  const [monthlyMembershipOpts, setMonthlyMembershipOpts] = useState<VipGoods[]>([])
  const [selectedMembershipIsMonthly, setSelectedMembershipIsMonthly] = useState(false)
  const [giftTipLevel, setGiftTipLevel] = useState<number | null>(null)
  const [upgradeConfirmText, setUpgradeConfirmText] = useState('')
  const [showUpgradeConfirm, setShowUpgradeConfirm] = useState(false)
  const [isLicenseLoading, setIsLicenseLoading] = useState(true)
  const [isEditingUsername, setIsEditingUsername] = useState(false)
  const [editingUserName, setEditingUserName] = useState('')
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null)
  // Albums count for stats
  const [albumsCount, setAlbumsCount] = useState(0)
  const [packagesCount, setPackagesCount] = useState(0)
  const [appVersion, setAppVersion] = useState('')
  const [updateStatus, setUpdateStatus] = useState<'idle' | 'checking' | 'available' | 'downloading' | 'installing' | 'latest' | 'error'>('idle')
  const [updateVersion, setUpdateVersion] = useState('')
  const [updateError, setUpdateError] = useState('')
  const [updateDescription, setUpdateDescription] = useState('')
  const [showUpdateModal, setShowUpdateModal] = useState(false)
  const [downloadPercent, setDownloadPercent] = useState(0)
  const [downloadSpeed, setDownloadSpeed] = useState(0)
  const [downloadTransferred, setDownloadTransferred] = useState(0)
  const [downloadTotal, setDownloadTotal] = useState(0)
  const autoInstallAfterDownloadRef = useRef(true)
  const updateStatusRef = useRef(updateStatus)
  useEffect(() => {
    updateStatusRef.current = updateStatus
  }, [updateStatus])
  const performCheckUpdate = useCallback(async (silent = false, showPopupOnAvailable = false) => {
    const isUpdateFlowBusy = () => {
      return updateStatusRef.current === 'downloading' || updateStatusRef.current === 'installing'
    }
    if (isUpdateFlowBusy()) {
      return
    }
    if (!silent) {
      setUpdateStatus('checking')
      setUpdateError('')
    }
    try {
      const result = await (window as any).ipcRenderer.invoke('app:checkUpdate')
      if (isUpdateFlowBusy()) {
        return
      }
      if (result.error) {
        if (!silent) {
          setUpdateStatus('error')
          setUpdateError(result.error)
        }
        return
      }
      if (result.hasUpdate) {
        const currentVer = await (window as any).ipcRenderer?.invoke?.('app:getVersion') || '0.0.0'
        const remoteVer = result.version || ''
        
        // 简单的版本号比较函数（只支持 x.y.z 格式）
        const compareVersions = (v1: string, v2: string): number => {
          const parts1 = v1.split('.').map(Number)
          const parts2 = v2.split('.').map(Number)
          
          for (let i = 0; i < Math.max(parts1.length, parts2.length); i++) {
            const p1 = parts1[i] || 0
            const p2 = parts2[i] || 0
            if (p1 > p2) return 1
            if (p1 < p2) return -1
          }
          return 0
        }
        
        // 如果当前版本已经等于或大于远程版本，说明已是最新
        if (compareVersions(currentVer, remoteVer) >= 0) {
          if (!silent) {
            setUpdateStatus('latest')
            setTimeout(() => setUpdateStatus('idle'), 3000)
          }
          return
        }
        
        setUpdateStatus('available')
        setUpdateVersion(result.version)
        setUpdateDescription(result.releaseNotes || '')
        if (showPopupOnAvailable) {
          setShowUpdateModal(true)
        }
        return
      }
      if (!silent) {
        setUpdateStatus('latest')
        setTimeout(() => setUpdateStatus('idle'), 3000)
      }
      if (showPopupOnAvailable) {
        setShowUpdateModal(false)
      }
    } catch {
      if (!silent) {
        setUpdateStatus('error')
        setUpdateError('无法连接更新服务器')
      }
    }
  }, [])
  useEffect(() => {
    const updateCounts = () => {
      try {
        const raw = localStorage.getItem('baodaren_albums')
        if (raw) {
          const albums = JSON.parse(raw)
          setAlbumsCount(albums.length)
          setPackagesCount(albums.reduce((sum: number, a: any) => sum + (a.filesCount || 0), 0))
        }
      } catch { /* ignore */ }
    }
    updateCounts()
    const interval = setInterval(updateCounts, 2000)
    return () => clearInterval(interval)
  }, [])
  useEffect(() => {
    const loadMachineId = async () => {
      try {
        const status = await (window as any).ipcRenderer.invoke('license:getStatus')
        setMachineId(status.machineId || '')
        setIsLicenseLoading(false)
      } catch {
        setIsLicenseLoading(false)
      }
    }
    loadMachineId()
  }, [])
  useEffect(() => {
    (window as any).ipcRenderer?.invoke('app:getVersion').then((v: string) => {
      if (v) setAppVersion(v)
    }).catch(() => {})
    const ipc = (window as any).ipcRenderer
    const onProgress = (_e: any, data: { percent: number; bytesPerSecond?: number; transferred?: number; total?: number }) => {
      setDownloadPercent(data.percent)
      if (data.bytesPerSecond != null) setDownloadSpeed(data.bytesPerSecond)
      if (data.transferred != null) setDownloadTransferred(data.transferred)
      if (data.total != null) setDownloadTotal(data.total)
    }
    ipc?.on('app:downloadProgress', onProgress)
    return () => { ipc?.off('app:downloadProgress', onProgress) }
  }, [])
  useEffect(() => {
    saveStoredTdfUser(tdfUser)
  }, [tdfUser])
  useEffect(() => {
    localStorage.setItem('baodaren_user', JSON.stringify(userInfo))
  }, [userInfo])
  useEffect(() => {
    const unsubChange = onPointsChanged((newPoints) => {
      setTdfUser(prev => prev ? { ...prev, points: newPoints, account_balance: newPoints } : null)
    })
    return () => { unsubChange() }
  }, [])
  useEffect(() => {
    const loadGoods = async () => {
      try {
        const res = await getGoodsList()
        setRechargeOpts(selectRechargeGoods(res.points_goods))
        setMembershipOpts(selectMembershipGoods(res.vip_goods))
        setMonthlyMembershipOpts(selectMonthlyMembershipGoods(res.vip_goods))
      } catch (err: any) {
        setToastMessage({ text: err.message || '获取商品列表失败', type: 'error' })
      }
    }
    if (isLoggedIn) {
      loadGoods()
      // 打开会员弹窗时强制同步用户状态，避免体验会员仍沿用旧等级/资格。
      if (showUpgradeModal) {
        getUserInfo().then((latest) => {
          const points = getAvailablePoints(latest)
          setTdfUser({ ...latest, points })
        }).catch(() => {})
      }
    }
  }, [isLoggedIn, showUpgradeModal])
  useEffect(() => {
    if (!isLoggedIn) return
    let active = true
    let networkFailCount = 0
    const MAX_NETWORK_FAILS = 6 // 连续 6 次失败（约 30 秒）才踢出
    const kickOut = (reason: 'device' | 'network' = 'device') => {
      sessionTokenRef.current = null
      clearToken()
      ;(window as any).ipcRenderer?.invoke('session:clearToken').catch(() => {})
      setTdfUser(null)
      setIsLoggedIn(false)
      // 触发登录状态变化事件，通知 App.tsx
      window.dispatchEvent(new CustomEvent('baodaren:login-state-change', { detail: { isLoggedIn: false } }))
      setShowUserPanel(false)
      setShowExchangeModal(false)
      setShowUpgradeModal(false)
      setShowPayModal(false)
      setShowRenewConfirm(false)
      setSelectedRechargeId(null)
      setSelectedMembershipId(null)
      setLoginQrUrl('')
      setLoginScanStatus('waiting')
      setLoginPanelExpanded(false)
      setKickReason(reason)
      setShowKickedModal(true)
    }
    const verifyAccountStatus = async () => {
      // 实时检测：token 不存在则立即退出登录
      const currentToken = getToken()
      if (!currentToken) {
        kickOut()
        return
      }
      // 跨进程检测：读取共享 session 文件，比对 token 是否被另一个进程覆盖
      if (sessionTokenRef.current) {
        try {
          const fileResult = await (window as any).ipcRenderer?.invoke('session:readToken')
          if (fileResult?.success && fileResult.token && fileResult.token !== sessionTokenRef.current) {
            kickOut()
            return
          }
        } catch { /* ignore */ }
      }
      try {
        const latestUserInfo = await getUserInfo()
        if (!active) return
        // 异设备检测：machine_code 与本机不一致
        if (machineId && latestUserInfo.machine_code && latestUserInfo.machine_code !== machineId) {
          kickOut()
          return
        }
        // 请求成功，重置网络失败计数
        networkFailCount = 0
        const points = getAvailablePoints(latestUserInfo)
        setTdfUser(prev => {
          const nextUser = { ...latestUserInfo, points }
          if (JSON.stringify(prev) === JSON.stringify(nextUser)) {
            return prev
          }
          return nextUser
        })
      } catch (err: any) {
        // Detect network connectivity failures — only kick out after consecutive failures
        const msg = (err?.message || '').toLowerCase()
        const isNetworkError =
          msg.includes('failed to fetch') ||
          msg.includes('networkerror') ||
          msg.includes('network request failed') ||
          msg.includes('net::') ||
          msg.includes('aborted') ||
          msg.includes('timeout') ||
          msg.includes('网络请求异常')
        if (isNetworkError || !navigator.onLine) {
          networkFailCount++
          if (networkFailCount >= MAX_NETWORK_FAILS) {
            kickOut('network')
          }
          // 未达阈值，静默忽略，等下次轮询自动恢复
          return
        }
        // 登录过期/冻结等业务错误 — 立即踢出，不等事件
        const isAuthError =
          msg.includes('登录已过期') ||
          msg.includes('账号已冻结') ||
          msg.includes('请重新登录')
        if (isAuthError) {
          kickOut()
          return
        }
      }
    }
    verifyAccountStatus()
    const interval = setInterval(verifyAccountStatus, 5000)
    return () => {
      active = false
      clearInterval(interval)
    }
  }, [isLoggedIn])
  useEffect(() => {
    if (toastMessage) {
      const timer = setTimeout(() => setToastMessage(null), 2000)
      return () => clearTimeout(timer)
    }
  }, [toastMessage])
  // Close panel on outside click
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (showUserPanel &&
          userPanelRef.current &&
          avatarButtonRef.current &&
          !userPanelRef.current.contains(e.target as Node) &&
          !avatarButtonRef.current.contains(e.target as Node)) {
        setShowUserPanel(false)
        setIsEditingUsername(false)
      }
    }
    window.addEventListener('click', handleClick)
    return () => window.removeEventListener('click', handleClick)
  }, [showUserPanel])
  // Apply cursor style globally
  useEffect(() => {
    const cursor = userInfo.cursor
    if (cursor === 'default') {
      document.body.style.cursor = 'default'
    } else if (cursor === 'pointer') {
      document.body.style.cursor = 'pointer'
    } else if (cursor === 'sb') {
      document.body.style.cursor = `url(${sbCursor}), auto`
    } else if (cursor === 'sz') {
      document.body.style.cursor = `url(${szCursor}), auto`
    }
    return () => { document.body.style.cursor = '' }
  }, [userInfo.cursor])
  const showToast = useCallback((text: string, type: 'success' | 'error' | 'info' = 'info') => {
    setToastMessage({ text, type })
  }, [])
  useEffect(() => {
    const handleAuthExpired = (event: Event) => {
      const customEvent = event as CustomEvent<{ message?: string }>
      const message = customEvent.detail?.message || '登录已过期，请重新登录'
      clearToken()
      ;(window as any).ipcRenderer?.invoke('session:clearToken').catch(() => {})
      setTdfUser(null)
      setIsLoggedIn(false)
      // 触发登录状态变化事件，通知 App.tsx
      window.dispatchEvent(new CustomEvent('baodaren:login-state-change', { detail: { isLoggedIn: false } }))
      setShowUserPanel(false)
      setShowExchangeModal(false)
      setShowUpgradeModal(false)
      setShowPayModal(false)
      setSelectedRechargeId(null)
      setSelectedMembershipId(null)
      setLoginQrUrl('')
      setLoginScanStatus('waiting')
      setLoginPanelExpanded(false)
      showToast(message, 'error')
    }
    window.addEventListener('baodaren:auth-expired', handleAuthExpired)
    return () => window.removeEventListener('baodaren:auth-expired', handleAuthExpired)
  }, [showToast])
  useEffect(() => {
    const handleConsumeBlocked = (event: Event) => {
      const customEvent = event as CustomEvent<{ message?: string }>
      showToast(customEvent.detail?.message || '操作被阻止，请检查网络', 'error')
    }
    window.addEventListener('baodaren:consume-blocked', handleConsumeBlocked)
    return () => window.removeEventListener('baodaren:consume-blocked', handleConsumeBlocked)
  }, [showToast])
  const closePayModal = useCallback(() => {
    setShowPayModal(false)
    setPayCodeUrl('')
    setPayOrderSn('')
    setPayAmountFen(0)
    setIsPayPolling(false)
  }, [])
  const handleOpenLoginModal = async () => {
    try {
      const res = await getLoginQrcode(machineId)
      setLoginQrUrl(res.qrcode_url)
      setLoginScanStatus('waiting')
      
      // 开始轮询
      pollLoginStatus(res.scene_id)
    } catch (err: any) {
      showToast(err.message || '获取二维码失败', 'error')
    }
  }
  const pollLoginStatus = async (scene_id: string) => {
    let polling = true
    const check = async () => {
      if (!polling) return
      try {
        const res = await checkLoginQrcodeStatus(scene_id)
        if (res.status === 'success') {
          polling = false
          setLoginScanStatus('confirmed')
          setToken(res.user_token)
          sessionTokenRef.current = res.user_token
          // 写入共享 session 文件（跨进程检测）
          ;(window as any).ipcRenderer?.invoke('session:writeToken', res.user_token).catch(() => {})
          // 登录成功后获取最新用户信息
          const userInfo = await getUserInfo()
          const points = getAvailablePoints(userInfo)
          setTdfUser({ ...userInfo, points })
          updatePoints(points)
          setIsLoggedIn(true)
          // 触发登录状态变化事件，通知 App.tsx
          window.dispatchEvent(new CustomEvent('baodaren:login-state-change', { detail: { isLoggedIn: true } }))
          // 更新记住的账号
          const newRemembered = {
            id: userInfo.id,
            user_nickname: userInfo.user_nickname,
            user_head: userInfo.user_head,
            is_vip: userInfo.is_vip,
            token: res.user_token,
          }
          setRememberedAccount(newRemembered)
          localStorage.setItem('baodaren_remembered_account', JSON.stringify(newRemembered))
          // 首次扫码登录弹出勋章弹窗（同用户不重复弹）
          const userId = userInfo.id
          if (userId) {
            const shownKey = 'baodaren_badge_shown_uid'
            const lastShownUid = localStorage.getItem(shownKey)
            if (lastShownUid !== String(userId)) {
              localStorage.setItem(shownKey, String(userId))
              setTimeout(() => setShowBadgeModal(true), 600)
            }
          }
          setTimeout(() => {
            showToast('登录成功！', 'success')
          }, 500)
        }
      } catch (err: any) {
        if (err.isWaiting) {
          // 继续轮询
          setTimeout(check, 2000)
        } else {
          polling = false
          setLoginScanStatus('expired') // 二维码过期或其他错误
          showToast(err.message || '登录失败', 'error')
        }
      }
    }
    check()
    
    // 如果用户关闭弹窗，停止轮询 (可以在弹窗关闭事件中处理，这里简单处理)
    const cleanup = () => { polling = false }
    window.addEventListener('close-login-modal', cleanup, { once: true })
  }
  const handleLogout = async () => {
    // 保存当前账号信息和 token，供下次快速登录
    if (tdfUser) {
      const token = getToken()
      localStorage.setItem('baodaren_remembered_account', JSON.stringify({
        id: tdfUser.id,
        user_nickname: tdfUser.user_nickname,
        user_head: tdfUser.user_head,
        is_vip: tdfUser.is_vip,
        token: token || '',
      }))
    }
    // 不调服务端 logout，保留 token 有效性
    clearToken()
    ;(window as any).ipcRenderer?.invoke('session:clearToken').catch(() => {})
    setTdfUser(null)
    setIsLoggedIn(false)
    // 触发登录状态变化事件，通知 App.tsx
    window.dispatchEvent(new CustomEvent('baodaren:login-state-change', { detail: { isLoggedIn: false } }))
    setShowUserPanel(false)
    setLoginQrUrl('')
    setLoginScanStatus('waiting')
    setLoginPanelExpanded(false)
    showToast('已退出登录', 'info')
  }
  const handleQuickLogin = async () => {
    if (!rememberedAccount?.token) return
    setIsQuickLogging(true)
    try {
      setToken(rememberedAccount.token)
      const userInfo = await getUserInfo()
      const points = getAvailablePoints(userInfo)
      sessionTokenRef.current = rememberedAccount.token
      ;(window as any).ipcRenderer?.invoke('session:writeToken', rememberedAccount.token).catch(() => {})
      setTdfUser({ ...userInfo, points })
      updatePoints(points)
      setIsLoggedIn(true)
      // 触发登录状态变化事件，通知 App.tsx
      window.dispatchEvent(new CustomEvent('baodaren:login-state-change', { detail: { isLoggedIn: true } }))
      // 检查是否需要弹勋章
      const userId = userInfo.id
      const shownKey = 'baodaren_badge_shown_uid'
      const lastShownUid = localStorage.getItem(shownKey)
      if (lastShownUid !== String(userId)) {
        localStorage.setItem(shownKey, String(userId))
        setTimeout(() => setShowBadgeModal(true), 600)
      }
      showToast('登录成功！', 'success')
    } catch {
      // token 失效，清除记住的账号，提示重新扫码
      clearToken()
      setRememberedAccount(null)
      localStorage.removeItem('baodaren_remembered_account')
      showToast('登录已过期，请重新扫码登录', 'error')
    } finally {
      setIsQuickLogging(false)
    }
  }
  const handleRecharge = async (optionId: number | string) => {
    setIsRecharging(true)
    try {
      const selectedOpt = rechargeOpts.find(o => o.id === optionId)
      if (!selectedOpt) {
        showToast('未找到对应的充值商品', 'error')
        return
      }
      setPurchasingGoodsId(selectedOpt.id)
      const orderRes = await createOrder(selectedOpt.id)
      setPayCodeUrl(orderRes.code_url)
      setPayOrderSn(orderRes.order_sn)
      setPayAmountFen(orderRes.real_amount)
      setPayContext('recharge')
      setShowPayModal(true)
      setShowExchangeModal(false)
      setSelectedRechargeId(null)
      setIsPayPolling(true)
      showToast(`订单已创建，应付 ¥${formatFenAmount(orderRes.real_amount)}`, 'info')
      let polling = true
      const previousPoints = getAvailablePoints(tdfUser)
      const expectedPoints = previousPoints + (selectedOpt?.points_value || 0)
      const check = async () => {
        if (!polling) return
        try {
          await queryOrderStatus(orderRes.order_sn)
          polling = false
          const latestUserInfo = await waitForUserInfoSync(
            (userInfo) => getAvailablePoints(userInfo) >= expectedPoints
          )
          const newPoints = getAvailablePoints(latestUserInfo)
          setTdfUser({ ...latestUserInfo, points: newPoints })
          updatePoints(newPoints)
          closePayModal()
          showToast(`充值成功！当前拓垦: ${newPoints}`, 'success')
        } catch (err: any) {
          if (err?.isWaiting) {
            try {
              const latestUserInfo = await getUserInfo()
              const newPoints = getAvailablePoints(latestUserInfo)
              if (newPoints >= expectedPoints) {
                polling = false
                setTdfUser({ ...latestUserInfo, points: newPoints })
                updatePoints(newPoints)
                closePayModal()
                showToast(`充值成功！当前拓垦：${newPoints}`, 'success')
                return
              }
            } catch {
              // Keep polling on transient user-info failures.
            }
            setTimeout(check, 2000)
            return
          }
          polling = false
          setIsPayPolling(false)
          showToast(err?.message || '查询订单状态失败', 'error')
        }
      }
      check()
    } catch (err: any) {
      showToast(err?.message || '创建订单失败', 'error')
    } finally {
      setIsRecharging(false)
      setPurchasingGoodsId(null)
    }
  }
  const handlePurchaseMembership = async (directGoods?: VipGoods) => {
    const selectedOpt = directGoods || (selectedMembershipIsMonthly ? monthlyMembershipOpts : membershipOpts).find(o => o.id === selectedMembershipId)
    if (!selectedOpt) return
    if (!selectedOpt) return
    if (!isGoodsBuyable(selectedOpt)) {
      showToast('当前会员等级不可购买该商品', 'error')
      return
    }
    setIsRecharging(true)
    try {
      const currentLevel = 1
      const precheck = { can_upgrade: true, need_confirm: false, confirm_text: '' } as any
      if (!precheck.can_upgrade) {
        showToast('当前会员状态不支持购买该档位', 'error')
        return
      }
      // 体验会员升级直接进入付款码；付费会员升级才展示二次确认。
      if (currentLevel > 1 && precheck.need_confirm && precheck.confirm_text && !showUpgradeConfirm) {
        setUpgradeConfirmText(precheck.confirm_text)
        setShowUpgradeConfirm(true)
        return
      }
      setShowUpgradeConfirm(false)
      const orderRes = await createVipOrder(selectedOpt.id)
      setPayCodeUrl(orderRes.code_url)
      setPayOrderSn(orderRes.order_sn)
      setPayAmountFen(orderRes.real_amount)
      setPayContext('membership')
      setShowPayModal(true)
      setIsPayPolling(true)
      let polling = true
      const check = async () => {
        if (!polling) return
        try {
          await queryOrderStatus(orderRes.order_sn)
          polling = false
          const latestUserInfo = await getUserInfo()
          const points = getAvailablePoints(latestUserInfo)
          setTdfUser({ ...latestUserInfo, points })
          updatePoints(points)
          closePayModal()
          setSelectedMembershipId(null)
          setShowUpgradeModal(false)
          showToast('会员升级成功！', 'success')
        } catch (err: any) {
          if (err?.isWaiting) {
            setTimeout(check, 2000)
            return
          }
          polling = false
          setIsPayPolling(false)
          showToast(err?.message || '查询订单状态失败', 'error')
        }
      }
      check()
    } catch (err: any) {
      showToast(err.message || '创建会员订单失败', 'error')
    } finally {
      setIsRecharging(false)
    }
  }
  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      const reader = new FileReader()
      reader.onload = async (event) => {
        const base64 = event.target?.result as string
        setUserInfo((prev: { name: string; avatar: string; cursor: string }) => ({ ...prev, avatar: base64 }))
        
        if (isLoggedIn && tdfUser) {
          // 调用真实 API 更新头像
          try {
            await updateProfile({ user_head: base64 })
            setTdfUser(prev => prev ? { ...prev, user_head: base64 } : null)
            showToast('头像更新成功', 'success')
          } catch (err: any) {
            showToast(err.message || '头像更新失败', 'error')
          }
        }
      }
      reader.readAsDataURL(file)
    }
  }
  const handleSaveUsername = async () => {
    if (editingUserName.trim() && tdfUser) {
      try {
        await updateProfile({ user_nickname: editingUserName.trim() })
        setTdfUser(prev => prev ? { ...prev, user_nickname: editingUserName.trim() } : null)
        showToast('昵称更新成功', 'success')
      } catch (err: any) {
        showToast(err.message || '昵称更新失败', 'error')
      }
    }
    setIsEditingUsername(false)
  }
  const formatSpeed = (bytes: number) => {
    if (bytes >= 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + ' MB/s'
    if (bytes >= 1024) return (bytes / 1024).toFixed(0) + ' KB/s'
    return bytes + ' B/s'
  }
  const formatBytes = (bytes: number) => {
    if (bytes >= 1024 * 1024 * 1024) return (bytes / 1024 / 1024 / 1024).toFixed(2) + ' GB'
    if (bytes >= 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + ' MB'
    if (bytes >= 1024) return (bytes / 1024).toFixed(0) + ' KB'
    return bytes + ' B'
  }
  const formatPercent = (percent: number) => {
    if (!Number.isFinite(percent)) return '0%'
    if (percent >= 100) return '100%'
    if (percent <= 0) return '0%'
    return `${percent.toFixed(percent < 10 ? 1 : 0)}%`
  }
  const handleCheckUpdate = async () => {
    await performCheckUpdate(false)
  }
  useEffect(() => {
    if (startupUpdateCheckStartedRef.current) return
    startupUpdateCheckStartedRef.current = true
    let cancelled = false
    const timers: number[] = []
    const scheduleCheck = (delay: number, showPopupOnAvailable: boolean) => {
      const timer = window.setTimeout(() => {
        if (cancelled) return
        // 静默检查，不弹窗口（除非确认有更新）
        void performCheckUpdate(true, false)
      }, delay)
      timers.push(timer)
    }
    // 首次启动时延迟检查（避免影响性能）
    scheduleCheck(10000, false)  // 10 秒后第一次检查
    scheduleCheck(30000, false)  // 30 秒后再检查一次
    // 以后每 30 分钟检查一次（减少网络请求）
    const interval = window.setInterval(() => {
      void performCheckUpdate(true, false)
    }, 30 * 60 * 1000)
    return () => {
      cancelled = true
      timers.forEach(window.clearTimeout)
      window.clearInterval(interval)
    }
  }, [performCheckUpdate])
  useEffect(() => {
    if (!isLoggedIn) return
    void performCheckUpdate(true, false)
  }, [isLoggedIn, performCheckUpdate])
  const handleDownloadUpdate = async () => {
    autoInstallAfterDownloadRef.current = true
    setUpdateStatus('downloading')
    setDownloadPercent(0)
    setDownloadSpeed(0)
    setDownloadTransferred(0)
    setDownloadTotal(0)
    setShowUpdateModal(true)
    try {
      const result = await (window as any).ipcRenderer.invoke('app:downloadUpdate')
      if (result.success) {
        if (!autoInstallAfterDownloadRef.current) {
          setUpdateStatus('available')
          setShowUpdateModal(false)
          showToast(result.fromCache ? '已使用缓存安装包，可稍后继续安装' : '更新包已缓存，可稍后继续安装', 'info')
          return
        }
        setUpdateStatus('installing')
        const installResult = await (window as any).ipcRenderer.invoke('app:installUpdate')
        if (installResult?.success) {
          showToast('正在安装更新', 'success')
          return
        }
        setUpdateStatus('error')
        setUpdateError(installResult?.error || '安装更新失败')
        setShowUpdateModal(true)
        showToast(installResult?.error || '安装更新失败', 'error')
      } else {
        setUpdateStatus('error')
        setUpdateError(result.error || '下载失败')
        setShowUpdateModal(true)
      }
    } catch {
      setUpdateStatus('error')
      setUpdateError('下载更新失败')
      setShowUpdateModal(true)
    }
  }
  const handleCloseUpdateModal = () => {
    if (updateStatus === 'downloading' || updateStatus === 'installing') {
      return
    }
    setShowUpdateModal(false)
  }
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 })
  const [badgeAnimated, setBadgeAnimated] = useState(false)
  const handleBadgeMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const x = (e.clientX - rect.left) / rect.width - 0.5
    const y = (e.clientY - rect.top) / rect.height - 0.5
    setMousePos({ x, y })
  }
  const [badgeShaking, setBadgeShaking] = useState(false)
  useEffect(() => {
    if (showBadgeModal) {
      setBadgeAnimated(false)
      setBadgeShaking(false)
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setBadgeAnimated(true)
          setBadgeShaking(true)
          setTimeout(() => setBadgeShaking(false), 800)
        })
      })
    } else {
      setBadgeAnimated(false)
      setBadgeShaking(false)
    }
  }, [showBadgeModal])
  // 预加载登录页 logo，确保图片完全加载后才显示
  useEffect(() => {
    const img = new Image()
    img.onload = () => {
      setLoginLogoLoaded(true)
    }
    img.onerror = () => {
      // 加载失败也标记为已加载，避免永远卡在加载状态
      setLoginLogoLoaded(true)
    }
    // 在 Electron 环境中使用正确的路径
    const isDev = import.meta.env.DEV
    img.src = isDev ? '/denglu2.png' : './denglu2.png'
  }, [])
  return (
    <>
      {/* Badge Pseudo-3D Modal */}
      {showBadgeModal && (
        <div 
          className="fixed inset-0 z-[10000] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={(e) => { e.stopPropagation(); setShowBadgeModal(false) }}
        >
          <div 
            className="relative flex flex-col items-center"
            onClick={e => e.stopPropagation()}
            style={{
              perspective: '1000px',
              transform: badgeAnimated ? 'scale(1)' : 'scale(0.15)',
              opacity: badgeAnimated ? 1 : 0.3,
              transition: 'transform 0.5s cubic-bezier(0.34, 1.56, 0.64, 1), opacity 0.4s ease'
            }}
          >
            <div 
              className="w-64 h-64 md:w-80 md:h-80 transition-transform duration-200 ease-out relative"
              onMouseMove={handleBadgeMouseMove}
              onMouseLeave={() => setMousePos({ x: 0, y: 0 })}
              style={{
                transform: `rotateY(${mousePos.x * 16}deg) rotateX(${-mousePos.y * 16}deg) scale3d(1.05, 1.05, 1.05)`,
                transformStyle: 'preserve-3d',
                animation: badgeShaking ? 'badgeWobble 0.8s ease-in-out' : 'none'
              }}
            >
              <img 
                src="./xz.png" 
                alt="会员徽章" 
                className="w-full h-full object-contain"
                style={{
                  transform: 'translateZ(50px)',
                  filter: 'drop-shadow(0 0 8px rgba(255,215,0,0.45)) drop-shadow(0 0 18px rgba(255,184,28,0.28))'
                }}
              />
            </div>
            <div className="mt-8 text-center flex flex-col items-center gap-1" style={{ transform: 'translateZ(30px)' }}>
              {[
                { text: '主题戴工厂', gradient: 'linear-gradient(to bottom, #FFF4A6 0%, #FFF4A6 40%, #DCA262 70%, #996533 100%)' },
                { text: '大事件：拓垦时代', gradient: 'linear-gradient(to bottom, #FFF4A6 0%, #FFF4A6 40%, #DCA262 70%, #996533 100%)' },
                { text: '专属荣誉勋章', gradient: 'linear-gradient(to bottom, #FFF4A6 0%, #FFF4A6 40%, #DCA262 70%, #996533 100%)' },
              ].map((line, i) => (
                <h3 key={i} className="text-2xl font-bold tracking-wider leading-relaxed" 
                    style={{ 
                      textShadow: '0 0 20px rgba(205,127,50,0.5), 0 2px 10px rgba(0,0,0,0.8)',
                      background: line.gradient,
                      WebkitBackgroundClip: 'text',
                      WebkitTextFillColor: 'transparent'
                    }}>
                  {line.text}
                </h3>
              ))}
            </div>
          </div>
        </div>
      )}
      {/* Toast */}
      {toastMessage && (
        <div className="fixed top-12 left-1/2 -translate-x-1/2 z-[10001] animate-in fade-in slide-in-from-top-2 duration-200">
          <div className={cn(
            "px-4 py-2 rounded-xl text-sm font-medium shadow-lg",
            toastMessage.type === 'success' ? "bg-green-600/90 text-white" :
            toastMessage.type === 'error' ? "bg-red-600/90 text-white" :
            "bg-white/10 text-white backdrop-blur-md"
          )}>
            {toastMessage.text}
          </div>
        </div>
      )}
      {showUpdateModal && (
        <div className="fixed inset-0 z-[10000] bg-[radial-gradient(circle_at_top,rgba(59,130,246,0.18),rgba(0,0,0,0.82)_48%,rgba(0,0,0,0.92))] backdrop-blur-[3px] flex items-center justify-center p-4">
          <div
            className="p-0 w-full max-w-[440px] rounded-[26px] animate-in zoom-in-95 duration-200 relative overflow-hidden"
            style={{
              background: 'linear-gradient(180deg, rgba(14,22,44,0.98) 0%, rgba(11,17,34,0.96) 100%)',
              border: '1px solid rgba(148,163,184,0.18)',
              boxShadow: '0 30px 100px rgba(0,0,0,0.45), 0 0 0 1px rgba(255,255,255,0.03) inset',
            }}
            onClick={e => e.stopPropagation()}
          >
            <div className="absolute inset-0 pointer-events-none" style={{ background: 'radial-gradient(circle at top right, rgba(96,165,250,0.22), transparent 34%), radial-gradient(circle at left bottom, rgba(34,197,94,0.10), transparent 28%)' }} />
            <div className="relative px-6 pt-6 pb-5">
              {updateStatus !== 'downloading' && updateStatus !== 'installing' && (
                <button
                  onClick={handleCloseUpdateModal}
                  className="absolute top-5 right-5 w-9 h-9 rounded-full bg-white/6 hover:bg-white/12 flex items-center justify-center text-white/60 hover:text-white transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
              <div>
                <div className="inline-flex items-center gap-2 rounded-full px-3 py-1 text-[11px] font-bold tracking-[0.18em] text-sky-200/90 uppercase" style={{ background: 'rgba(59,130,246,0.14)', border: '1px solid rgba(96,165,250,0.24)' }}>
                  <Sparkles className="w-3.5 h-3.5" />
                  包达人更新
                </div>
                <h2 className="mt-4 text-[26px] leading-none font-bold text-white" style={{ fontFamily: 'YouSheBiaoTiHei, sans-serif' }}>
                  {updateStatus === 'downloading' ? '正在下载更新' : updateStatus === 'installing' ? '正在启动安装' : updateStatus === 'error' ? '更新失败' : '发现新版本'}
                </h2>
                <p className="mt-3 text-[13px] text-slate-300/85 leading-6">
                  {updateStatus === 'downloading' && '正在应用内下载更新包，请稍候。'}
                  {updateStatus === 'installing' && '安装程序正在启动，请稍候。'}
                  {updateStatus === 'error' && (updateError || '更新过程中出现问题，请重试。')}
                  {(updateStatus === 'available' || updateStatus === 'idle') && `检测到 v${updateVersion} 新版本。`}
                </p>
              </div>
              <div className="mt-5 grid grid-cols-2 gap-3">
                <div className="rounded-2xl p-3.5" style={{ background: 'rgba(15,23,42,0.75)', border: '1px solid rgba(148,163,184,0.12)' }}>
                  <div className="text-[11px] text-white/40">目标版本</div>
                  <div className="mt-2 text-lg font-bold text-white">v{updateVersion || '...'}</div>
                </div>
                <div className="rounded-2xl p-3.5" style={{ background: 'rgba(15,23,42,0.75)', border: '1px solid rgba(148,163,184,0.12)' }}>
                  <div className="text-[11px] text-white/40">当前进度</div>
                  <div className="mt-2 text-lg font-bold text-white">{updateStatus === 'downloading' || updateStatus === 'installing' ? formatPercent(downloadPercent) : '待开始'}</div>
                </div>
              </div>
              <div className="mt-4 rounded-[22px] p-4" style={{ background: 'rgba(255,255,255,0.035)', border: '1px solid rgba(255,255,255,0.06)' }}>
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-2xl flex items-center justify-center text-white" style={{ background: updateStatus === 'error' ? 'linear-gradient(135deg, rgba(239,68,68,0.9), rgba(248,113,113,0.7))' : 'linear-gradient(135deg, rgba(59,130,246,0.92), rgba(14,165,233,0.72))' }}>
                      {updateStatus === 'installing' ? <ShieldCheck className="w-5 h-5" /> : <Download className={`w-5 h-5 ${updateStatus === 'downloading' ? 'animate-bounce' : ''}`} />}
                    </div>
                    <div>
                      <div className="text-sm font-bold text-white">
                        {updateStatus === 'downloading' ? '下载安装包中' : updateStatus === 'installing' ? '正在执行安装程序' : updateStatus === 'error' ? '等待重新下载' : '更新说明'}
                      </div>
                      <div className="text-xs text-white/45 mt-1">
                        {updateStatus === 'downloading'
                          ? `${downloadSpeed > 0 ? formatSpeed(downloadSpeed) : '正在连接服务器'}${downloadTotal > 0 ? ` · ${formatBytes(downloadTransferred)} / ${formatBytes(downloadTotal)}` : downloadTransferred > 0 ? ` · 已下载 ${formatBytes(downloadTransferred)}` : ''}`
                          : updateStatus === 'installing'
                            ? '安装包已启动，请按安装窗口提示继续操作'
                          : updateStatus === 'error'
                              ? '你可以直接点下方按钮重新下载'
                              : '本次更新说明见下方内容'}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-[24px] font-black text-white/95 tabular-nums">{formatPercent(downloadPercent)}</div>
                  </div>
                </div>
                <div className="mt-4 h-3 rounded-full overflow-hidden" style={{ background: 'rgba(148,163,184,0.14)' }}>
                  <div
                    className="h-full rounded-full transition-all duration-200"
                    style={{
                      width: `${Math.max(updateStatus === 'installing' ? 100 : downloadPercent, updateStatus === 'available' ? 0 : 0)}%`,
                      background: updateStatus === 'error'
                        ? 'linear-gradient(90deg, #ef4444, #fb7185)'
                        : 'repeating-linear-gradient(90deg, #38bdf8 0 24px, #3b82f6 24px 48px, #22c55e 48px 72px)'
                    }}
                  />
                </div>
                {(updateStatus === 'downloading' || updateStatus === 'installing') && (
                  <div className="mt-3 grid grid-cols-3 gap-2 text-[11px] text-white/55">
                    <div className="rounded-xl px-3 py-2" style={{ background: 'rgba(15,23,42,0.6)', border: '1px solid rgba(148,163,184,0.08)' }}>
                      <div>已下载</div>
                      <div className="mt-1 text-sm font-bold text-white/90 tabular-nums">{formatBytes(downloadTransferred)}</div>
                    </div>
                    <div className="rounded-xl px-3 py-2" style={{ background: 'rgba(15,23,42,0.6)', border: '1px solid rgba(148,163,184,0.08)' }}>
                      <div>总大小</div>
                      <div className="mt-1 text-sm font-bold text-white/90 tabular-nums">{downloadTotal > 0 ? formatBytes(downloadTotal) : '--'}</div>
                    </div>
                    <div className="rounded-xl px-3 py-2" style={{ background: 'rgba(15,23,42,0.6)', border: '1px solid rgba(148,163,184,0.08)' }}>
                      <div>下载速度</div>
                      <div className="mt-1 text-sm font-bold text-white/90 tabular-nums">{downloadSpeed > 0 ? formatSpeed(downloadSpeed) : '--'}</div>
                    </div>
                  </div>
                )}
                <div className="mt-4 rounded-2xl p-4 text-[13px] text-slate-200/82 leading-6 whitespace-pre-wrap min-h-[96px]" style={{ background: 'rgba(2,6,23,0.55)', border: '1px solid rgba(148,163,184,0.10)' }}>
                  {updateDescription || '检测到新版本，建议立即更新。'}
                </div>
              </div>
              <div className="mt-5 flex gap-3">
                {(updateStatus === 'available' || updateStatus === 'error') && (
                  <button
                    onClick={handleDownloadUpdate}
                    className="w-full py-3 rounded-2xl text-sm font-bold text-white transition-all"
                    style={{ background: 'linear-gradient(135deg, #0ea5e9, #2563eb)', boxShadow: '0 16px 32px rgba(37,99,235,0.28)' }}
                  >
                    {updateStatus === 'error' ? '重新更新并安装' : '更新并安装'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
      {/* 用户头像按钮 - 固定在侧边栏左下角居中 */}
      <button
        ref={avatarButtonRef}
        onClick={(e) => {
          e.stopPropagation()
          if (!isLoggedIn) {
            setLoginPanelExpanded(true)
            if (!loginQrUrl) handleOpenLoginModal()
          } else {
            setShowUserPanel(!showUserPanel)
            if (!showUserPanel && tdfUser) {
              setEditingUserName(getDisplayUsername(tdfUser))
            }
          }
        }}
        onMouseEnter={() => setAvatarHovered(true)}
        onMouseLeave={() => setAvatarHovered(false)}
        className={cn(
          "fixed z-[9999] w-11 h-11 rounded-full bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center shadow-lg shadow-purple-500/30 border-2 border-white/20 overflow-hidden transition-all duration-300",
          avatarHovered || showUserPanel ? "opacity-100 scale-100" : "opacity-90 scale-95"
        )}
        style={{ left: 'calc(56px / 2 - 22px)', bottom: '8px' }}
      >
        {isLoggedIn && getDisplayAvatar(tdfUser) ? (
          <img src={getDisplayAvatar(tdfUser)} alt="头像" className="w-full h-full object-cover" />
        ) : isLoggedIn ? (
          <img src="./app1.png" alt="头像" className="w-full h-full object-cover" />
        ) : (
          <User className="w-6 h-6 text-white" />
        )}
      </button>
      {/* 未登录遮罩 */}
      {!isLicenseLoading && !isLoggedIn && (
        <div
          className="fixed z-[46] bg-background/80 backdrop-blur-sm flex items-center justify-center"
          style={
            location.pathname === '/tupiya'
              ? { left: '56px', top: 0, right: 0, bottom: 0 }
              : { inset: 0 }
          }
        >
          <div
            className="w-full max-w-[980px]"
            style={
              location.pathname === '/tupiya'
                ? { transform: `scale(0.85)`, transformOrigin: 'center center' }
                : location.pathname === '/rename'
                  ? { transform: `scale(${scaleCoefficient})`, transformOrigin: 'center center' }
                  : {}
            }
          >
            <div className="relative flex items-center justify-between">
              <div
                className={cn(
                  "flex flex-col items-center text-center transition-all duration-500 ease-out absolute top-1/2 -translate-y-1/2",
                  location.pathname === '/tupiya'
                    ? loginPanelExpanded
                      ? "left-1/2 -translate-x-1/2 opacity-0"
                      : "left-1/2 -translate-x-1/2"
                    : loginPanelExpanded
                      ? "left-[28px]"
                      : "left-1/2 -translate-x-1/2"
                )}
                style={{
                  zIndex: 1,
                  pointerEvents: location.pathname === '/tupiya' && loginPanelExpanded ? 'none' : 'auto',
                  width: '312px'
                }}
              >
                {loginLogoLoaded ? (
                  <img
                    src={import.meta.env.DEV ? '/denglu2.png' : './denglu2.png'}
                    alt="Logo"
                    className="w-[220px] h-[220px] mb-2 animate-in fade-in duration-300"
                  />
                ) : (
                  <div className="w-[220px] h-[220px] mb-2 flex items-center justify-center">
                    <RefreshCw className="w-12 h-12 text-white/30 animate-spin" />
                  </div>
                )}
                
                <h1 className="text-xl text-white mb-4 text-center translate-x-[5px]" style={{ fontFamily: 'AlibabaHealthFont2.0CN-85B, sans-serif' }}>
                  手机美化工作者 必备工具箱！
                </h1>
                
                <div className="text-center">
                  {/* 提示文字 - 只在未展开时显示 */}
                  {!loginPanelExpanded && (
                    <>
                      <p className="text-lg font-bold text-white mb-3" style={{ fontFamily: 'AlibabaHealthFont2.0CN-45R, sans-serif' }}>
                        请登录 TDF 会员
                      </p>
                      <p className="text-base text-white/60 mb-8" style={{ fontFamily: 'AlibabaHealthFont2.0CN-45R, sans-serif' }}>
                        登录后可使用完整功能
                      </p>
                    </>
                  )}
                  
                  {/* 出品信息 - 始终显示 */}
                  <p className="text-xs text-white/40 mb-8">主题戴工厂 出品</p>
                  
                  {/* 登录按钮 - 只在未展开时显示 */}
                  {!loginPanelExpanded && (
                    <Button
                      onClick={() => {
                        setLoginPanelExpanded(true)
                        if (!loginQrUrl) handleOpenLoginModal()
                      }}
                      className={cn(
                        "bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-500 hover:to-purple-500 text-white px-9 py-2.5 text-sm rounded-xl shadow-lg shadow-blue-500/30 border-0 transition-all duration-300 font-semibold",
                        loginPanelExpanded ? "opacity-0 pointer-events-none" : "opacity-100"
                      )}
                    >
                      <LogIn className="w-4 h-4 mr-2" />
                      微信扫码登录
                    </Button>
                  )}
                </div>
              </div>
              <div
                className={cn(
                  "absolute top-1/2 left-1/2 -translate-y-1/2 transition-all duration-500 ease-out",
                  loginPanelExpanded ? "opacity-100 -translate-x-1/2" : "opacity-0 translate-x-3 pointer-events-none",
                  location.pathname === '/tupiya' && loginPanelExpanded ? "opacity-0" : ""
                )}
                style={{
                  pointerEvents: location.pathname === '/tupiya' && loginPanelExpanded ? 'none' : 'auto'
                }}
              >
                <div className="h-[120px] w-px bg-gradient-to-b from-transparent via-white/40 to-transparent shadow-[0_0_10px_rgba(255,255,255,0.16)]" />
              </div>
              {/* 右侧面板：有记住账号显示快速登录，否则显示扫码 */}
              <div
                className="absolute transition-all duration-500 ease-out"
                style={
                  location.pathname === '/tupiya'
                    ? {
                        left: '50%',
                        top: '50%',
                        transform: 'translate(-50%, -50%)',
                        opacity: loginPanelExpanded ? 1 : 0,
                        pointerEvents: loginPanelExpanded ? 'auto' : 'none',
                        zIndex: 5,
                      }
                    : {
                        left: '80%',
                        top: '50%',
                        transform: 'translate(-50%, -50%)',
                        opacity: loginPanelExpanded ? 1 : 0,
                        pointerEvents: loginPanelExpanded ? 'auto' : 'none',
                        zIndex: 5,
                      }
                }
              >
                <div className="flex flex-col" style={{ width: '320px' }}>
                  {/* 提示文字 - 在卡片外面上方 */}
                  <div className="text-center mb-6">
                    <p className="text-base text-white/60 mb-2">登录后可使用完整功能</p>
                    <p className="text-xl font-bold text-white/90">请登录TDF会员</p>
                  </div>
                  {rememberedAccount ? (
                  /* 有记住账号：快速登录卡片 */
                  <div className="p-5 rounded-[24px] relative overflow-visible w-full" style={{ background: 'rgba(18, 18, 32, 0.75)', backdropFilter: 'blur(40px) saturate(1.4)', WebkitBackdropFilter: 'blur(40px) saturate(1.4)', border: '1px solid rgba(255,255,255,0.08)', boxShadow: '0 0 40px rgba(120,80,255,0.12), 0 20px 60px rgba(0,0,0,0.4)' }}>
                    <button
                      onClick={() => {
                        setLoginPanelExpanded(false)
                        setLoginQrUrl('')
                        setLoginScanStatus('waiting')
                        window.dispatchEvent(new Event('close-login-modal'))
                      }}
                      className="absolute top-3 right-3 w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/60 hover:text-white transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                    <div className="flex flex-col items-center">
                      <div className="flex items-center gap-3 mb-5">
                      <div className="w-14 h-14 rounded-full overflow-hidden shrink-0" style={{ border: '2px solid rgba(255,255,255,0.15)' }}>
                        {rememberedAccount.user_head ? (
                          <img src={rememberedAccount.user_head} alt="" className="w-full h-full object-cover" />
                        ) : (
                          <img src="./app1.png" alt="" className="w-full h-full object-cover" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-base font-bold text-white truncate">{rememberedAccount.user_nickname || 'TDF用户'}</p>
                        <p className="text-xs text-white/40 mt-1">上次登录的账号</p>
                      </div>
                    </div>
                    <div className="flex flex-col items-center gap-2 w-full">
                      <button
                        onClick={handleQuickLogin}
                        disabled={isQuickLogging}
                        className="py-2.5 px-8 rounded-xl text-sm font-bold text-white transition-all flex items-center justify-center gap-2"
                        style={{ background: 'linear-gradient(135deg, #6366F1, #A855F7)', boxShadow: '0 8px 24px rgba(139,92,246,0.35)' }}
                      >
                        {isQuickLogging ? (
                          <>
                            <RefreshCw className="w-4 h-4 animate-spin" />
                            登录中...
                          </>
                        ) : (
                          <>
                            <LogIn className="w-4 h-4" />
                            直接登录
                          </>
                        )}
                      </button>
                      <button
                        onClick={() => {
                          setRememberedAccount(null)
                          localStorage.removeItem('baodaren_remembered_account')
                          if (!loginQrUrl) handleOpenLoginModal()
                        }}
                        className="py-2 px-6 rounded-xl text-xs text-white/40 hover:text-white/70 transition-colors"
                      >
                        使用其他账号登录
                      </button>
                    </div>
                    </div>
                  </div>
                ) : (
                  /* 没有记住账号：扫码登录 */
                  <div className="p-5 rounded-[24px] relative w-full" style={{ background: 'rgba(18, 18, 32, 0.75)', backdropFilter: 'blur(40px) saturate(1.4)', WebkitBackdropFilter: 'blur(40px) saturate(1.4)', border: '1px solid rgba(255,255,255,0.08)', boxShadow: '0 0 40px rgba(120,80,255,0.12), 0 20px 60px rgba(0,0,0,0.4)' }}>
                    <button
                      onClick={() => {
                        setLoginPanelExpanded(false)
                        setLoginQrUrl('')
                        setLoginScanStatus('waiting')
                        window.dispatchEvent(new Event('close-login-modal'))
                      }}
                      className="absolute top-3 right-3 w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/60 hover:text-white transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                    <div className="text-center mb-4">
                      <h2 className="text-2xl font-bold text-white" style={{ fontFamily: 'YouSheBiaoTiHei, sans-serif' }}>
                        微信扫码登录
                      </h2>
                    </div>
                <div
                  className="w-48 h-48 mx-auto rounded-xl bg-white/10 border border-white/20 flex items-center justify-center overflow-hidden relative cursor-pointer"
                  onClick={() => {
                    if (loginScanStatus === 'expired') {
                      setLoginQrUrl('')
                      handleOpenLoginModal()
                    }
                  }}
                >
                  {loginScanStatus === 'waiting' && loginQrUrl && (
                    <QrCodeImage value={loginQrUrl} className="w-full h-full object-contain bg-white p-2" />
                  )}
                  {loginScanStatus === 'expired' && (
                    <>
                      <QrCodeImage value={loginQrUrl} className="w-full h-full object-contain bg-white p-2 opacity-30" />
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2">
                        <RefreshCw className="w-8 h-8 text-white/70" />
                        <span className="text-sm text-white/70">二维码已过期，点击刷新</span>
                      </div>
                    </>
                  )}
                  {loginScanStatus === 'scanned' && (
                    <div className="flex flex-col items-center gap-2">
                      <RefreshCw className="w-8 h-8 text-blue-400 animate-spin" />
                      <span className="text-sm text-white/70">登录中...</span>
                    </div>
                  )}
                  {loginScanStatus === 'confirmed' && (
                    <div className="flex flex-col items-center gap-2">
                      <Check className="w-10 h-10 text-green-400" />
                      <span className="text-sm text-green-400">登录成功</span>
                    </div>
                  )}
                  {loginScanStatus === 'waiting' && !loginQrUrl && (
                    <div className="flex flex-col items-center gap-2">
                      <RefreshCw className="w-8 h-8 text-white/50 animate-spin" />
                      <span className="text-sm text-white/60">正在获取二维码...</span>
                    </div>
                  )}
                </div>
                <div className="mt-4 text-center">
                  <p className="text-sm text-white/60">请使用微信扫码登录</p>
                </div>
                </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* 已登录用户信息弹窗 */}
      {isLoggedIn && tdfUser && (
        <div
          ref={userPanelRef}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 rounded-2xl"
          style={{
            width: useLocation().pathname === '/rename' ? '260px' : '290px',
            height: useLocation().pathname === '/rename' ? 'auto' : 'auto',
            left: '64px',
            bottom: '8px',
            background: 'rgba(18, 18, 32, 0.65)',
            backdropFilter: 'blur(40px) saturate(1.4)',
            WebkitBackdropFilter: 'blur(40px) saturate(1.4)',
            border: '1px solid rgba(255,255,255,0.1)',
            boxShadow: '0 0 40px rgba(120, 80, 255, 0.15), 0 0 80px rgba(80, 60, 200, 0.08), 0 20px 60px rgba(0,0,0,0.4)',
            transition: 'transform 0.35s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.35s cubic-bezier(0.4, 0, 0.2, 1)',
            transform: `scale(${useLocation().pathname === '/rename' ? 0.85 : 1}) ${showUserPanel ? 'translateY(0)' : 'translateY(20px)'}`,
            transformOrigin: 'bottom left',
            opacity: showUserPanel ? 1 : 0,
            pointerEvents: showUserPanel ? 'auto' : 'none',
          }}
        >
          <div className="p-5">
            {/* 顶部：头像 + 用户名 + QQ群 */}
            <div className="flex items-center gap-4 mb-5">
              <div className="relative group shrink-0">
                <div className="w-14 h-14 rounded-full flex items-center justify-center overflow-hidden bg-gradient-to-br from-purple-600/60 to-blue-600/60" style={{ border: '2px solid rgba(255,255,255,0.15)' }}>
                  {getDisplayAvatar(tdfUser) ? (
                    <img src={getDisplayAvatar(tdfUser)} alt="头像" className="w-full h-full object-cover" />
                  ) : (
                    <img src="./icon.png" alt="头像" className="w-full h-full object-cover" />
                  )}
                </div>
                <button
                  onClick={() => avatarInputRef.current?.click()}
                  className="absolute inset-0 rounded-full bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-all duration-200"
                >
                  <Camera className="w-4 h-4 text-white/90" />
                </button>
                <input ref={avatarInputRef} type="file" accept="image/*" onChange={handleAvatarChange} className="hidden" />
              </div>
              <div className="flex-1 min-w-0">
                {isEditingUsername ? (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={editingUserName}
                      onChange={(e) => setEditingUserName(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleSaveUsername()}
                      className="flex-1 rounded-lg px-2 py-1 text-white text-sm focus:outline-none min-w-0"
                      style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.15)' }}
                      autoFocus
                    />
                    <button onClick={handleSaveUsername} className="text-blue-400 hover:text-blue-300 text-xs shrink-0">保存</button>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 group/name cursor-pointer" onClick={() => { setIsEditingUsername(true); setEditingUserName(getDisplayUsername(tdfUser)) }}>
                    <span className="text-white font-bold text-base truncate">{getDisplayUsername(tdfUser)}</span>
                    <Pencil className="w-3 h-3 text-white/20 group-hover/name:text-blue-400 transition-colors shrink-0" />
                  </div>
                )}
                {isLoggedIn && tdfUser && (
                  <img 
                    src="./xz.png" 
                    alt="体验会员图标" 
                    className="w-5 h-5 relative top-[5px] cursor-pointer hover:scale-110 transition-transform" 
                    style={badgeGlowDismissed ? undefined : { filter: 'drop-shadow(0 0 4px rgba(255,215,0,0.5)) drop-shadow(0 0 8px rgba(255,184,28,0.3))' }}
                    onClick={() => {
                      setShowBadgeModal(true)
                      if (!badgeGlowDismissed) {
                        setBadgeGlowDismissed(true)
                        localStorage.setItem('baodaren_badge_glow_dismissed', '1')
                      }
                    }}
                  />
                )}
              </div>
            </div>
            {/* 会员信息 */}
            <div className="mb-4" style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}>
              <div className="flex items-end justify-between pt-3 mb-2">
                <div className="flex items-center gap-2">
                  <Coins className="w-4 h-4 text-white/50" />
                  <span className="text-sm font-bold text-white">会员信息</span>
                </div>
                <span className="text-[9px] font-medium px-2 py-0.5 rounded text-white/40" style={{ background: 'rgba(255,255,255,0.06)' }}>QQ群：878540145</span>
              </div>
              <div className="space-y-2 rounded-xl p-3" style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.06)' }}>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-white/50">会员状态</span>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium" style={{ color: getDisplayMemberStatus(tdfUser) === '优享会员' ? '#F5C842' : '#60A5FA' }}>{getDisplayMemberStatus(tdfUser)}</span>
                    <button
                      onClick={() => setShowUpgradeModal(true)}
                      className="h-[20px] px-2.5 text-[10px] font-bold rounded text-white"
                      style={{ background: 'linear-gradient(135deg, #6366F1, #A855F7)', boxShadow: '0 2px 8px rgba(139,92,246,0.4)' }}
                    >
                      升级
                    </button>
                  </div>
                </div>
                {getDisplayMemberStatus(tdfUser) === '优享会员' && getDisplayExpiry(tdfUser) && (
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-white/50">有效期至</span>
                    <span className="text-xs text-white/70">{getDisplayExpiry(tdfUser)}</span>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span className="text-xs text-white/50">积分</span>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold" style={{ color: '#F5C842' }}>{getAvailablePoints(tdfUser)} 拓垦</span>
                    <button
                      onClick={() => setShowExchangeModal(true)}
                      className="h-[20px] px-2.5 text-[10px] font-bold rounded text-white"
                      style={{ background: 'linear-gradient(135deg, #F59E0B, #EF4444)', boxShadow: '0 2px 8px rgba(245,158,11,0.4)' }}
                    >
                      兑换
                    </button>
                  </div>
                </div>
                <p className="text-[10px] text-white/25 text-right">每天 0 点刷新 10 拓垦</p>
              </div>
            </div>
            {/* 鼠标样式 */}
            <div className="mb-4" style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}>
              <div className="flex items-center gap-2 pt-3">
                <Mouse className="w-3.5 h-3.5 text-white/50 shrink-0" />
                <span className="text-sm font-bold text-white shrink-0">鼠标样式</span>
                <div className="flex items-center gap-1.5 ml-auto">
                  {cursorOptions.map(opt => (
                    <button
                      key={opt.id}
                      onClick={() => setUserInfo((prev: typeof userInfo) => ({ ...prev, cursor: opt.id }))}
                      className={cn(
                        "w-7 h-7 rounded-md flex items-center justify-center transition-all",
                        userInfo.cursor === opt.id ? "text-white" : "text-white/30 hover:text-white/60"
                      )}
                      style={userInfo.cursor === opt.id ? { background: 'rgba(255,255,255,0.12)', border: '1px solid rgba(255,255,255,0.15)' } : { background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.06)' }}
                      title={opt.label}
                    >
                      {opt.image ? (
                        <img src={opt.image} alt={opt.label} className="w-4 h-4 object-contain" />
                      ) : (
                        <opt.icon className="w-3.5 h-3.5" />
                      )}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            {/* 底部统计 */}
            <div className="grid grid-cols-2 gap-2 mb-3">
              <div className="text-center py-1.5 rounded-lg" style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.06)' }}>
                <div className="text-sm font-bold text-white">{albumsCount}</div>
                <div className="text-[9px] text-white/40">专辑数量</div>
              </div>
              <div className="text-center py-1.5 rounded-lg" style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.06)' }}>
                <div className="text-sm font-bold text-white">{packagesCount}</div>
                <div className="text-[9px] text-white/40">主题包数</div>
              </div>
            </div>
            {/* 检查更新 */}
            <div className="mb-3" style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}>
              <div className="flex items-center justify-between pt-3">
                <span className="text-xs text-white/40">v{appVersion || '...'}</span>
                {updateStatus === 'idle' && (
                  <button
                    onClick={handleCheckUpdate}
                    className="flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300 transition-colors"
                  >
                    <ArrowDownToLine className="w-3 h-3" />
                    检查更新
                  </button>
                )}
                {updateStatus === 'checking' && (
                  <span className="flex items-center gap-1 text-xs text-white/50">
                    <RefreshCw className="w-3 h-3 animate-spin" />
                    正在检查...
                  </span>
                )}
                {updateStatus === 'latest' && (
                  <span className="flex items-center gap-1 text-xs text-green-400">
                    <Check className="w-3 h-3" />
                    已是最新版本
                  </span>
                )}
                {updateStatus === 'available' && (
                  <button
                    onClick={handleDownloadUpdate}
                    className="flex items-center gap-1 text-xs text-yellow-400 hover:text-yellow-300 transition-colors"
                  >
                    <ArrowDownToLine className="w-3 h-3" />
                    更新并安装
                  </button>
                )}
                {updateStatus === 'downloading' && (
                  <div className="flex items-center gap-1.5 flex-1 ml-2">
                    <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.1)' }}>
                      <div
                        className="h-full rounded-full transition-all duration-200"
                        style={{ width: `${downloadPercent}%`, background: 'repeating-linear-gradient(90deg, #3B82F6 0 20px, #60A5FA 20px 40px, #8B5CF6 40px 60px)' }}
                      />
                    </div>
                    <span className="text-[10px] shrink-0 whitespace-nowrap"><span className="text-green-400">{formatPercent(downloadPercent)}</span>{downloadSpeed > 0 ? <> <span className="text-blue-400">{formatSpeed(downloadSpeed)}</span></> : ''}</span>
                  </div>
                )}
                {updateStatus === 'error' && (
                  <button
                    onClick={handleCheckUpdate}
                    className="flex items-center gap-1 text-xs text-red-400 hover:text-red-300 transition-colors"
                    title={updateError}
                  >
                    <RefreshCw className="w-3 h-3" />
                    重试
                  </button>
                )}
              </div>
            </div>
            {/* 退出登录 */}
            <button
              onClick={() => setShowLogoutConfirm(true)}
              className="w-full py-2 rounded-xl text-red-400/80 text-xs font-medium flex items-center justify-center gap-1.5 transition-all duration-200 hover:text-red-400"
              style={{ background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.1)' }}
            >
              <LogOut className="w-3 h-3" />
              退出登录，并取消授权该设备
            </button>
          </div>
        </div>
      )}
      {showPayModal && (
        <div className="fixed inset-0 z-[62] bg-black/55 flex items-center justify-center p-4" onClick={() => { if (!isPayPolling) closePayModal() }}>
          <div
            className="p-6 w-full max-w-[360px] rounded-2xl animate-in zoom-in-95 duration-200 relative"
            style={{
              background: 'rgba(18, 18, 32, 0.88)',
              backdropFilter: 'blur(40px) saturate(1.4)',
              WebkitBackdropFilter: 'blur(40px) saturate(1.4)',
              border: '1px solid rgba(255,255,255,0.08)',
              boxShadow: '0 0 40px rgba(120,80,255,0.12), 0 20px 60px rgba(0,0,0,0.4)',
            }}
            onClick={e => e.stopPropagation()}
          >
            <button
              onClick={closePayModal}
              className="absolute top-3 right-3 w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/60 hover:text-white transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="text-center mb-4">
              <h2 className="text-2xl font-bold text-white" style={{ fontFamily: 'YouSheBiaoTiHei, sans-serif' }}>
                {payContext === 'membership' ? '会员微信支付' : '微信支付'}
              </h2>
              <p className="text-sm text-white/60 mt-2">请使用微信扫码完成支付</p>
            </div>
            <div className="w-52 h-52 mx-auto rounded-xl bg-white border border-white/20 overflow-hidden">
              <QrCodeImage value={payCodeUrl} className="w-full h-full object-contain p-2 bg-white" />
            </div>
            <div className="mt-4 text-center space-y-1">
              <p className="text-base font-bold text-[#F5C842]">
                应付 ¥{payContext === 'membership' ? Number(payAmountFen).toFixed(2) : formatFenAmount(payAmountFen)}
              </p>
              <p className="text-xs text-white/40 break-all">订单号：{payOrderSn}</p>
              <p className="text-xs text-white/55">{isPayPolling ? '等待支付结果...' : '支付窗口已关闭'}</p>
            </div>
          </div>
        </div>
      )}
      {/* 拓垦兑换中心弹窗（仅充值） */}
      {showExchangeModal && tdfUser && (() => {
        const currentPoints = getAvailablePoints(tdfUser)
        const selectedOpt = selectedRechargeId ? rechargeOpts.find(o => o.id === selectedRechargeId) : null
        const selectedRechargeIndex = selectedOpt ? rechargeOpts.findIndex(o => o.id === selectedOpt.id) : -1
        const selectedRechargeDisplay = selectedOpt ? getRechargeDisplay(selectedOpt, selectedRechargeIndex) : null
        const displayPoints = selectedRechargeDisplay ? currentPoints + selectedRechargeDisplay.points : currentPoints
        return (
        <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4" onClick={() => { if (!isRecharging) { setShowExchangeModal(false); setSelectedRechargeId(null) } }}>
          <div
            className="p-6 w-[56.5vw] max-w-[727px] max-h-[72vh] overflow-hidden rounded-[14px] animate-in zoom-in-95 duration-200 relative"
            style={{
              background: 'rgba(14, 15, 27, 0.97)',
              backdropFilter: 'blur(40px) saturate(1.4)',
              WebkitBackdropFilter: 'blur(40px) saturate(1.4)',
              border: '1px solid rgba(255,255,255,0.08)',
              boxShadow: '0 0 40px rgba(120,80,255,0.12), 0 20px 60px rgba(0,0,0,0.4)',
            }}
            onClick={e => e.stopPropagation()}
          >
            <button
              onClick={() => { if (!isRecharging) { setShowExchangeModal(false); setSelectedRechargeId(null) } }}
              className="absolute top-3 right-3 w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/60 hover:text-white transition-colors z-10"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="text-center mb-5">
              <h2 className="text-2xl font-bold text-white">
                拓垦兑换中心
              </h2>
            </div>
            <div>
              <div className="mb-4 text-[13px] leading-[1.4] text-white/70">
                <p className="text-[15px] font-bold text-white">什么是拓垦?</p>
                <p className="font-semibold">拓垦是工具使用时的算力消耗代币，根据会员段位的不同，每天会自动赠送不同数量的拓垦。</p>
                <p className="mt-3 font-bold text-white">当前段位: <span className="text-white/90">体验会员</span>
                  <button type="button" onClick={() => { setShowExchangeModal(false); setShowUpgradeModal(true) }} className="ml-3 rounded-md bg-violet-600 px-3 py-1 text-xs font-bold text-white hover:bg-violet-500">进阶</button>
                </p>
                <p className="font-semibold text-white/60">进阶年费会员可获赠等价值拓垦，工具服务还可享受折扣优惠。</p>
              </div>
              <h3 className="hidden">充值拓垦算力</h3>
              <p className="hidden">
                拓垦是工具使用时的算力消耗代币，每天会自动更新 10 拓垦。<br/>
                基础功能也可以消耗拓垦使用，不用充值会员。
              </p>
              <div className="flex items-center gap-2 mb-4">
                <Coins className="w-4 h-4 text-yellow-400" />
                <span className="text-sm text-white/70">当前余额：</span>
                <span className="text-lg font-bold transition-all" style={{ color: '#F5C842' }}>{displayPoints} 拓垦</span>
                {selectedOpt && (
                  <span className="text-xs text-green-400">(+{selectedRechargeDisplay?.points || 0})</span>
                )}
              </div>
              <div className="mb-4 mt-4 border-t border-white/10 pt-4">
                <div className="custom-recharge-row flex items-center gap-5">
                  <span className="text-lg font-semibold text-white/70">自定义充值</span>
                  <div className="relative w-[220px]"><input aria-label="自定义充值金额" inputMode="decimal" placeholder="输入充值金额" className="h-11 w-full rounded-lg border border-white/20 bg-transparent px-4 pr-10 text-sm font-semibold text-white outline-none placeholder:text-white/45 focus:border-white/45" /><span className="absolute right-4 top-1/2 -translate-y-1/2 text-sm font-semibold text-white/45">元</span></div>
                </div>
                <p className="mt-5 text-base font-semibold text-white/50">2026年12月31日前限时活动：</p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-4">
                {rechargeOpts.map((opt, index) => {
                  const display = getRechargeDisplay(opt, index)
                  const apiTitle = '拓垦充值'
                  const bonusPoints = Number((opt as any).bonus_points ?? Math.max(0, display.points - Math.round(display.price * 10)))
                  const bonusYuan = Number((opt as any).bonus_amount ?? (bonusPoints / 10))
                  return (
                  <button
                    key={opt.id}
                    onClick={() => setSelectedRechargeId(opt.id)}
                    disabled={isRecharging}
                    className={cn(
                      "recharge-product-card relative aspect-[1.05/1] overflow-hidden flex flex-col items-start p-4 rounded-lg border transition-all text-left bg-transparent",
                      getRechargeColor(index),
                      index === 0 && "!bg-[#343845] !border-[#dce2ef]/80",
                      index === 1 && "!bg-[#1d4777] !border-[#68c8f5]/80",
                      index >= 2 && "!bg-[#5a4616] !border-[#f2ca49]/80",
                      "text-white disabled:opacity-50 hover:scale-[1.03] active:scale-[0.97]",
                      selectedRechargeId === opt.id ? "border-white/50 ring-2 ring-white/20 scale-[1.03]" : "border-white/10"
                    )}
                  >
                    <div className="absolute inset-0 bg-transparent pointer-events-none" />
                    <Gem className="absolute -right-2 -top-2 h-28 w-28 opacity-15" />
                    <div className="api-card-content relative z-10 flex h-full w-full flex-col items-start">
                      <span className="text-sm font-semibold text-white/60">{apiTitle}</span>
                      <span className="mt-2 text-[38px] leading-none font-bold">¥{display.price}</span>
                      <span className="mt-1.5 text-sm font-bold">充值满{display.price}元赠送{bonusYuan}元</span>
                      <span className="mt-1.5 text-xl font-bold break-words">获得{display.points}拓垦</span>
                      <div className="balance-panel mt-auto w-full border-t border-white/20 pt-2.5" data-balance={`${currentPoints + display.points} 拓垦`}>
                        <span className="text-sm font-semibold text-white/80">充值后</span>
                        <span className="mt-0.5 block text-[38px] leading-none font-bold break-words">{currentPoints + display.points} 拓垦</span>
                      </div>
                    </div>
                  </button>
                  )
                })}
              </div>
            </div>
            <button
              onClick={() => selectedRechargeId && handleRecharge(selectedRechargeId)}
              disabled={!selectedRechargeId || isRecharging}
              className={cn(
                "w-full mt-5 h-12 rounded-lg text-base font-bold transition-all flex items-center justify-center gap-2",
                selectedRechargeId
                  ? "bg-blue-600 hover:bg-blue-500 text-white"
                  : "bg-white/5 text-white/30 cursor-not-allowed"
              )}
            >
              {isRecharging ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  处理中...
                </>
              ) : selectedRechargeId ? (
                `确认充值 ¥${selectedOpt ? getRechargeDisplay(selectedOpt, rechargeOpts.findIndex(o => o.id === selectedOpt.id)).price : 0}`
              ) : (
                '请选择充值金额'
              )}
            </button>
          </div>
        </div>
        )
      })()}
      {/* 会员等级主弹窗 */}
      {showUpgradeModal && tdfUser && (
        <div
          className="fixed left-14 right-0 top-8 bottom-0 z-[60] bg-black/65 backdrop-blur-sm flex items-center justify-center p-2"
          onClick={() => { if (!isRecharging && !showPayModal) { setShowUpgradeModal(false); setSelectedMembershipId(null) } }}
        >
          <div
            className="w-full max-w-[1160px] max-h-[90vh] overflow-y-auto overflow-x-hidden rounded-xl animate-in zoom-in-95 duration-200 relative bg-[#101319] text-white shadow-2xl border border-white/10"
            onClick={e => e.stopPropagation()}
          >
            <style>{`@keyframes membership-card-reveal {
              from { opacity: 0; transform: translateY(14px) scale(.985); }
              to { opacity: 1; transform: translateY(0) scale(1); }
            }`}</style>
            <div className="sticky top-0 z-20 flex items-center justify-between px-7 py-3 bg-[#101319]/95 backdrop-blur-xl border-b border-white/10">
              <div className="flex items-end gap-3">
                <div className="flex items-center gap-2.5">
                  <Crown className="w-5 h-5 text-[#f2c75c]" />
                  <h2 className="text-xl font-bold">TDF 会员</h2>
                </div>
                <p className="text-xs text-white/45">选择适合你的创作档位</p>
              </div>
              <button
                aria-label="关闭会员升级"
                onClick={() => { if (!isRecharging && !showPayModal) { setShowUpgradeModal(false); setSelectedMembershipId(null) } }}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-white/45 hover:text-white hover:bg-white/10 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 p-4 bg-[#0c0f14]">
              {MEMBERSHIP_PLANS.map((plan, planIndex) => {
                const currentLevel = tdfUser.vip_info?.level || 1
                const opt = plan.level > 1
                  ? membershipOpts.find(item => Number(item.level) === plan.level && !item.is_leader)
                    || membershipOpts.find(item => (item.level || membershipOpts.indexOf(item) + 2) === plan.level)
                  : null
                const displayPlan = opt ? getMembershipPlan(opt, Math.max(0, planIndex - 1)) : plan
                const monthlyOpt = plan.level > 1
                  ? monthlyMembershipOpts.find(item => Number(item.level) === plan.level) || monthlyMembershipOpts[planIndex - 1]
                  : null
                // 购买资格由 checkVipUpgrade 统一校验，商品列表的 can_buy 仅作后端提示参考。
                // 商品资格以服务端 can_buy 为准：高等级会员及周期不匹配商品必须保持不可购买。
                const canBuy = isGoodsBuyable(opt)
                const canBuyMonthly = isGoodsBuyable(monthlyOpt)
                const isCurrent = plan.level === currentLevel
                const watermarkColor = plan.level === 1
                  ? 'rgba(240,243,247,0.13)'
                  : plan.level === 2
                    ? 'rgba(255,132,54,0.20)'
                  : plan.level === 3
                      ? 'rgba(246,182,35,0.20)'
                      : 'rgba(114,208,241,0.15)'
                return (
                  <section
                    key={plan.level}
                    className={cn(
                      "relative min-h-[660px] rounded-lg overflow-visible flex flex-col border transition-colors hover:z-50",
                      plan.level === 1 && "bg-[#20242a] border-[#e3e7ed]/35",
                      plan.level === 2 && "bg-[#29170f] border-[#ff8a3d]/60",
                      plan.level === 3 && "bg-[#050505] border-[#f2b72f]/65",
                      plan.level === 4 && "bg-[#101d29] border-[#63c3e9]/55",
                      isCurrent && plan.level === 1 && "ring-1 ring-[#eef1f5] border-[#eef1f5]/70",
                      isCurrent && plan.level === 2 && "ring-1 ring-[#ff9b52] border-[#ff9b52]/80",
                      isCurrent && plan.level === 3 && "ring-1 ring-[#f6c343] border-[#f6c343]/85",
                      isCurrent && plan.level === 4 && "ring-1 ring-[#69c8ec] border-[#69c8ec]/80"
                    )}
                    style={{
                      animation: 'membership-card-reveal 420ms cubic-bezier(.22,.8,.24,1) both',
                      animationDelay: `${planIndex * 90}ms`,
                    }}
                  >
                    <div className={cn(
                      "relative z-10 h-[258px] shrink-0 px-5 py-5 border-b flex flex-col bg-opacity-90 rounded-t-lg",
                      plan.level === 1 && "bg-[#292d33] border-[#edf0f4]/20",
                      plan.level === 2 && "bg-[#351d12] border-[#ff8a3d]/40",
                      plan.level === 3 && "bg-[#101010] border-[#f2b72f]/40",
                      plan.level === 4 && "bg-[#142a3b] border-[#d0b65a]/30"
                    )}>
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="text-xl font-semibold leading-tight text-white">{displayPlan.name}</h3>
                          <p className={cn(
                            "text-[10px] font-bold mt-1.5",
                            plan.level === 1 && "text-[#e4e8ed]",
                            plan.level === 2 && "text-[#ff9b52]",
                            plan.level === 3 && "text-[#f6c343]",
                            plan.level === 4 && "text-[#72d0f1]"
                          )}>{displayPlan.product}</p>
                        </div>
                        <div className="relative text-right whitespace-nowrap">
                          <span className="absolute top-0 -right-8 w-[220px] h-[176px] overflow-visible pointer-events-none">
                            <Crown
                              aria-hidden="true"
                              strokeWidth={0}
                              fill="currentColor"
                              className="absolute pointer-events-none w-40 h-40 max-w-none top-0 right-0 -rotate-45"
                              style={{ color: watermarkColor }}
                            />
                          </span>
                          <span className={cn(
                            "relative z-10 text-2xl font-semibold",
                            plan.level === 1 && "text-[#f1f3f6]",
                            plan.level === 2 && "text-[#ff9a4d]",
                            plan.level === 3 && "text-[#f7c33e]",
                            plan.level === 4 && "text-[#72d0f1]"
                          )}>¥{displayPlan.annualPrice}</span>
                          <span className="relative z-10 text-sm text-white/55"> /年</span>
                          {displayPlan.originalPrice && (
                            <p className="relative z-10 text-[11px] text-white/30 line-through mt-1">原价 ¥{displayPlan.originalPrice}/年</p>
                          )}
                        </div>
                      </div>
                      <p className="mt-4 h-[88px] overflow-hidden text-[12px] leading-5 text-white/60">{displayPlan.summary}</p>
                      {isCurrent ? (
                        <div className="mt-auto h-[54px]">
                          <button disabled className="w-full h-9 rounded-md border border-white/10 bg-white/[0.06] text-white/45 text-sm font-semibold cursor-default">
                            当前段位
                          </button>
                        </div>
                      ) : plan.level === 1 ? (
                        <div className="mt-auto h-[54px]">
                          <button disabled className="w-full h-9 rounded-md border border-white/10 bg-white/[0.04] text-white/30 text-sm font-semibold cursor-default">
                            体验段位
                          </button>
                        </div>
                      ) : (
                        <div className="mt-auto h-[54px] space-y-1.5">
                          <button
                            disabled={!canBuy || (isRecharging && purchasingGoodsId === opt?.id)}
                            onClick={() => {
                              if (!opt) return
                              void handlePurchaseMembership(opt)
                            }}
                            className={cn(
                              "w-full h-9 rounded-md text-sm font-semibold transition-colors disabled:bg-white/10 disabled:text-white/30",
                              plan.level === 2 && "bg-[#ff8a3d] hover:bg-[#ff9f5d] text-[#291008]",
                              plan.level === 3 && "bg-[#f2b72f] hover:bg-[#f8c84e] text-[#211500]",
                              plan.level === 4 && "bg-[#62c5e9] hover:bg-[#76d1f0] text-[#0d202a] border border-[#d7bd61]/60"
                            )}
                          >
                            {canBuy ? '进阶段位' : '当前不可购买'}
                          </button>
                          <button
                            disabled={!canBuyMonthly || (isRecharging && purchasingGoodsId === monthlyOpt?.id)}
                            onClick={() => {
                              if (!monthlyOpt) return
                              void handlePurchaseMembership(monthlyOpt)
                            }}
                            className={cn(
                              "ml-auto block w-fit text-right text-[11px] underline decoration-dashed underline-offset-4 disabled:text-white/25 disabled:no-underline whitespace-nowrap transition-colors",
                              plan.level === 2 && "text-[#ff9a4d] hover:text-[#ffbd86]",
                              plan.level === 3 && "text-[#f6c343] hover:text-[#ffda73]",
                              plan.level === 4 && "text-[#72d0f1] hover:text-[#a7e4f7]"
                            )}
                          >
                            <span>按月购买</span>
                            <span className="mx-1 opacity-45">·</span>
                            <span className="font-semibold">¥{displayPlan.monthlyPrice}/月</span>
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="relative z-10 flex-1 px-5 py-5 text-[13px] leading-7 text-white/70">
                      <ul className="space-y-1">
                        {plan.level === 1 ? (
                          <>
                            <li>• 所有工具使用权限（除第三方）</li>
                            <li>• 每天免费获取 <span className="text-[#78a5f5]">10 点</span>限时拓垦</li>
                            <li>• 按拓垦原价兑换所有服务</li>
                          </>
                        ) : (
                          <>
                            <li className="relative flex items-center gap-1.5">
                              <span>• 立即赠送 <span className="text-[#78a5f5]">{displayPlan.giftPoints} 点</span>永久拓垦</span>
                              <span className="relative inline-flex">
                                <button
                                  type="button"
                                  aria-label="查看赠送拓垦计算说明"
                                  onClick={() => setGiftTipLevel(giftTipLevel === plan.level ? null : plan.level)}
                                  onMouseEnter={() => setGiftTipLevel(plan.level)}
                                  onMouseLeave={() => setGiftTipLevel(current => current === plan.level ? null : current)}
                                  className="w-4 h-4 rounded-full text-[10px] leading-none text-white/55 hover:text-white border border-white/35 hover:border-white/70 inline-flex items-center justify-center transition-colors"
                                >
                                  <span className="font-bold leading-none">!</span>
                                </button>
                                {giftTipLevel === plan.level && (
                                  <span
                                    className="absolute left-1/2 bottom-full mb-2 -translate-x-1/2 z-[100] w-40 rounded-md border border-white/15 bg-[#0b0e13] px-3 py-1.5 text-[10px] leading-4 text-white/85 shadow-2xl"
                                    onMouseEnter={() => setGiftTipLevel(plan.level)}
                                    onMouseLeave={() => setGiftTipLevel(null)}
                                  >
                                    <span className="block">赠送拓垦计算公式：</span>
                                    <span className="block">实际支付金额 × 10 + 8。</span>
                                  </span>
                                )}
                              </span>
                            </li>
                            <li>• 所有工具使用权限</li>
                            <li>• 每天免费获取 <span className="text-[#78a5f5]">{displayPlan.dailyPoints} 点</span>限时拓垦</li>
                            <li>• 按<span className="text-[#e9b76b]">{displayPlan.discount}</span>拓垦价格兑换所有服务</li>
                          </>
                        )}
                      </ul>
                      {displayPlan.extra && <p className="mt-6 text-white/55 leading-5">• {displayPlan.extra}</p>}
                      {displayPlan.teamNote && <p className="mt-3 text-white/55 leading-5">• {displayPlan.teamNote}</p>}
                    </div>
                    <div className="relative z-10 h-[102px] shrink-0 overflow-hidden px-5 py-4 border-t border-white/10 text-xs leading-6 text-white/40 bg-transparent rounded-b-lg">
                      <p>• （计划中，未实装）云存储空间 {displayPlan.cloud}</p>
                      <p>• {plan.level === 1 ? '售后 QQ 群' : '专属客服'}</p>
                      {plan.level === 4 && <p>• 团队成员上限 30 人，增购 ¥298/人</p>}
                    </div>
                  </section>
                )
              })}
            </div>
            {/* 购买子弹窗；关闭后保留会员等级主弹窗 */}
            {selectedMembershipId && (() => {
              const source = selectedMembershipIsMonthly ? monthlyMembershipOpts : membershipOpts
              const opt = source.find(item => item.id === selectedMembershipId)
              if (!opt) return null
              const index = source.findIndex(item => item.id === selectedMembershipId)
              const plan = getMembershipPlan(opt, index, selectedMembershipIsMonthly)
              return (
                <div className="fixed left-14 right-0 top-8 bottom-0 z-[61] bg-black/55 flex items-center justify-center p-4" onClick={() => { if (!isRecharging && !showPayModal) setSelectedMembershipId(null) }}>
                  <div className="w-full max-w-[420px] bg-[#151922] text-white rounded-xl border border-white/10 shadow-2xl relative overflow-hidden" onClick={e => e.stopPropagation()}>
                    <button
                      aria-label="关闭购买窗口"
                      onClick={() => { if (!isRecharging && !showPayModal) setSelectedMembershipId(null) }}
                      className="absolute top-3 right-3 z-10 w-8 h-8 rounded-lg flex items-center justify-center text-white/40 hover:text-white hover:bg-white/10"
                    >
                      <X className="w-5 h-5" />
                    </button>
                    <div className="px-7 py-6 bg-[#1b202a] border-b border-white/10">
                      <div className="flex items-center gap-3">
                        <div className={cn(
                          "w-11 h-11 rounded-lg flex items-center justify-center",
                          plan.level === 2 && "bg-[#ff8a3d]/20",
                          plan.level === 3 && "bg-[#f2b72f]/20 border border-[#f2b72f]/30",
                          plan.level === 4 && "bg-[#62c5e9]/15 border border-[#d7bd61]/20"
                        )}>
                          <Crown className={cn(
                            "w-6 h-6",
                            plan.level === 2 && "text-[#ff9a4d]",
                            plan.level === 3 && "text-[#f7c33e]",
                            plan.level === 4 && "text-[#72d0f1]"
                          )} />
                        </div>
                        <div>
                          <h3 className="text-xl font-bold text-white">{plan.name}</h3>
                          <p className={cn(
                            "text-xs mt-1",
                            plan.level === 2 && "text-[#ff9a4d]",
                            plan.level === 3 && "text-[#f6c343]",
                            plan.level === 4 && "text-[#72d0f1]"
                          )}>{selectedMembershipIsMonthly ? `按月购买，每月${plan.purchasePrice}元` : '年度会员购买'}</p>
                        </div>
                      </div>
                    </div>
                    <div className="p-7">
                      <div className="grid grid-cols-2 gap-3 mb-5">
                        <div className="rounded-lg border border-white/10 bg-white/[0.03] p-3">
                          <Gift className="w-4 h-4 text-[#e9b76b] mb-2" />
                          <p className="text-xs text-white/40">开通赠送</p>
                          <p className="text-sm font-bold mt-1 text-white/90">{plan.giftPoints} 点拓垦</p>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-white/[0.03] p-3">
                          <CalendarDays className="w-4 h-4 text-[#78a5f5] mb-2" />
                          <p className="text-xs text-white/40">每日免费</p>
                          <p className="text-sm font-bold mt-1 text-white/90">{plan.dailyPoints} 点拓垦</p>
                        </div>
                      </div>
                      <ul className="text-sm leading-7 mb-6 text-white/65">
                        <li className="flex gap-2"><Check className="w-4 h-4 mt-1.5 text-[#55b981] shrink-0" />所有工具使用权限</li>
                        <li className="flex gap-2"><Check className="w-4 h-4 mt-1.5 text-[#55b981] shrink-0" />兑换服务享受{plan.discount}</li>
                        <li className="flex gap-2"><Check className="w-4 h-4 mt-1.5 text-[#55b981] shrink-0" />专属客服与 {plan.cloud} 云存储计划</li>
                      </ul>
                      <div className="flex items-end justify-between mb-5 border-t border-white/10 pt-5">
                        <span className="text-sm text-white/40">年度实付</span>
                        <div><span className={cn(
                          "text-3xl font-bold",
                          plan.level === 2 && "text-[#ff9a4d]",
                          plan.level === 3 && "text-[#f7c33e]",
                          plan.level === 4 && "text-[#72d0f1]"
                        )}>¥{selectedMembershipIsMonthly ? plan.purchasePrice : plan.annualPrice}</span><span className="text-sm text-white/40"> /{selectedMembershipIsMonthly ? '月' : '年'}</span></div>
                      </div>
                      <button
 onClick={() => { void handlePurchaseMembership() }}
                        disabled={isRecharging || showPayModal}
                        className={cn(
                          "w-full h-11 rounded-lg disabled:bg-white/10 disabled:text-white/30 font-bold flex items-center justify-center gap-2 transition-colors",
                          plan.level === 2 && "bg-[#ff8a3d] hover:bg-[#ff9f5d] text-[#291008]",
                          plan.level === 3 && "bg-[#f2b72f] hover:bg-[#f8c84e] text-[#211500]",
                          plan.level === 4 && "bg-[#62c5e9] hover:bg-[#76d1f0] text-[#0d202a] border border-[#d7bd61]/60"
                        )}
                      >
                        {isRecharging ? <><RefreshCw className="w-4 h-4 animate-spin" />处理中...</> : '微信扫码购买'}
                      </button>
                    </div>
                  </div>
                </div>
              )
            })()}
            {showUpgradeConfirm && (
              <div className="fixed left-14 right-0 top-8 bottom-0 z-[70] bg-black/60 flex items-center justify-center p-4" onClick={() => setShowUpgradeConfirm(false)}>
                <div className="w-full max-w-[520px] rounded-xl border border-white/10 bg-[#151922] p-6 text-white shadow-2xl" onClick={e => e.stopPropagation()}>
                  <h3 className="text-lg font-bold mb-4">会员升级确认</h3>
                  <p className="whitespace-pre-line text-sm leading-7 text-white/75">{upgradeConfirmText}</p>
                  <div className="mt-6 flex justify-end gap-3">
                    <button className="h-10 rounded-lg px-5 text-sm text-white/60 hover:text-white bg-white/[0.06]" onClick={() => setShowUpgradeConfirm(false)}>取消</button>
                    <button className="h-10 rounded-lg px-5 text-sm font-bold bg-[#62c5e9] text-[#0d202a] hover:bg-[#76d1f0]" onClick={() => { void handlePurchaseMembership() }}>确认升级</button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      {/* 优享会员续费确认弹窗 */}
      {showRenewConfirm && tdfUser && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4"
          style={{ background: 'rgba(0,0,0,0.50)' }}
          onClick={() => { setShowRenewConfirm(false); setSelectedMembershipId(null) }}
        >
          <div
            className="p-6 w-full max-w-[380px] rounded-2xl animate-in zoom-in-95 duration-200 relative"
            style={{
              background: 'rgba(18, 18, 32, 0.85)',
              backdropFilter: 'blur(40px) saturate(1.4)',
              WebkitBackdropFilter: 'blur(40px) saturate(1.4)',
              border: '1px solid rgba(255,255,255,0.08)',
              boxShadow: '0 0 40px rgba(120,80,255,0.12), 0 20px 60px rgba(0,0,0,0.4)',
            }}
            onClick={e => e.stopPropagation()}
          >
            <button
              onClick={() => { setShowRenewConfirm(false); setSelectedMembershipId(null) }}
              className="absolute top-3 right-3 w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/60 hover:text-white transition-colors z-10"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="text-center mb-5">
              <div className="w-16 h-16 mx-auto mb-3 rounded-full overflow-hidden" style={{ border: '2px solid rgba(245,200,66,0.4)', boxShadow: '0 0 20px rgba(245,200,66,0.2)' }}>
                {getDisplayAvatar(tdfUser) ? (
                  <img src={getDisplayAvatar(tdfUser)} alt="头像" className="w-full h-full object-cover" />
                ) : (
                  <img src="./icon.png" alt="头像" className="w-full h-full object-cover" />
                )}
              </div>
              <h2 className="text-xl font-bold text-white" style={{ fontFamily: 'YouSheBiaoTiHei, sans-serif' }}>
                您已是优享会员
              </h2>
              <p className="text-sm text-white/50 mt-2">续费后会员时长将在当前到期时间上叠加</p>
            </div>
            <div className="space-y-2.5 rounded-xl p-4 mb-5" style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)' }}>
              <div className="flex items-center justify-between">
                <span className="text-xs text-white/50">当前到期时间</span>
                <span className="text-sm font-bold" style={{ color: '#F5C842' }}>{getDisplayExpiry(tdfUser) || '未知'}</span>
              </div>
              {renewalEndTime && (
                <div className="flex items-center justify-between">
                  <span className="text-xs text-white/50">续费后到期时间</span>
                  <span className="text-sm font-bold text-green-400">{renewalEndTime}</span>
                </div>
              )}
              <div className="flex items-center justify-between" style={{ borderTop: '1px solid rgba(255,255,255,0.06)', paddingTop: '8px' }}>
                <span className="text-xs text-white/50">本次续费消耗</span>
                <span className="text-sm font-bold text-orange-400">{renewalCost} 拓垦</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-white/50">当前积分</span>
                <span className="text-sm font-bold" style={{ color: '#F5C842' }}>{getAvailablePoints(tdfUser)} 拓垦</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-white/50">续费后剩余</span>
                <span className={cn("text-sm font-bold", getAvailablePoints(tdfUser) - renewalCost >= 0 ? "text-green-400" : "text-red-400")}>
                  {getAvailablePoints(tdfUser) - renewalCost} 拓垦
                </span>
              </div>
            </div>
            <div className="flex gap-3">
              <button
                onClick={() => { setShowRenewConfirm(false); setSelectedMembershipId(null) }}
                className="flex-1 py-2.5 rounded-xl text-sm font-bold text-white/60 transition-all hover:text-white"
                style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)' }}
              >
                取消
              </button>
              <button
 onClick={() => { void handlePurchaseMembership() }}
                disabled={isRecharging}
                className="flex-1 py-2.5 rounded-xl text-sm font-bold text-white transition-all flex items-center justify-center gap-2"
                style={{ background: 'linear-gradient(135deg, #6366F1, #A855F7)', boxShadow: '0 8px 24px rgba(139,92,246,0.35)' }}
              >
                {isRecharging ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    处理中...
                  </>
                ) : (
                  '确认续费'
                )}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* 异地登录/断网 被挤下线提示弹窗 */}
      {showKickedModal && (
        <div
          className="fixed inset-0 z-[10002] flex items-center justify-center p-4"
          style={{ background: 'rgba(0,0,0,0.60)' }}
        >
          <div
            className="p-6 w-full max-w-[380px] rounded-2xl relative"
            style={{
              background: 'rgba(18, 18, 32, 0.92)',
              backdropFilter: 'blur(40px) saturate(1.4)',
              WebkitBackdropFilter: 'blur(40px) saturate(1.4)',
              border: '1px solid rgba(255,255,255,0.08)',
              boxShadow: '0 0 40px rgba(120,80,255,0.12), 0 20px 60px rgba(0,0,0,0.4)',
            }}
          >
            <div className="text-center mb-5">
              <div className="w-16 h-16 mx-auto mb-4 rounded-full flex items-center justify-center" style={{ background: 'linear-gradient(135deg, rgba(239,68,68,0.2), rgba(249,115,22,0.2))', border: '1px solid rgba(239,68,68,0.3)' }}>
                <LogOut className="w-7 h-7 text-red-400" />
              </div>
              <h2 className="text-xl font-bold text-white" style={{ fontFamily: 'YouSheBiaoTiHei, sans-serif' }}>
                {kickReason === 'network' ? '网络连接已断开' : '账号已在其他设备登录'}
              </h2>
              <p className="text-sm text-white/50 mt-3 leading-relaxed">
                {kickReason === 'network' ? (
                  <>检测到网络连接中断，<br />为保护您的账号安全，已自动退出登录。</>
                ) : (
                  <>您的账号已在另一台设备或窗口登录，<br />当前设备已被强制下线。</>
                )}
              </p>
            </div>
            <div className="rounded-xl p-4 mb-5" style={{ background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.12)' }}>
              <p className="text-xs text-white/60 leading-relaxed">
                {kickReason === 'network'
                  ? '请检查网络连接后重新登录。如果网络已恢复，请直接重新登录即可。'
                  : '如非本人操作，建议重新登录后联系管理员，以保障账号安全。'}
              </p>
            </div>
            <button
              onClick={() => setShowKickedModal(false)}
              className="w-full py-2.5 rounded-xl text-sm font-bold text-white transition-all"
              style={{ background: 'linear-gradient(135deg, #6366F1, #A855F7)', boxShadow: '0 8px 24px rgba(139,92,246,0.35)' }}
            >
              我知道了
            </button>
          </div>
        </div>
      )}
      {/* 退出登录确认弹窗 */}
      {showLogoutConfirm && (
        <div
          className="fixed inset-0 z-[10002] flex items-center justify-center p-4"
          style={{ background: 'rgba(0,0,0,0.60)' }}
          onClick={() => setShowLogoutConfirm(false)}
        >
          <div
            className="p-6 w-full max-w-[360px] rounded-2xl relative"
            style={{
              background: 'rgba(18, 18, 32, 0.92)',
              backdropFilter: 'blur(40px) saturate(1.4)',
              WebkitBackdropFilter: 'blur(40px) saturate(1.4)',
              border: '1px solid rgba(255,255,255,0.08)',
              boxShadow: '0 0 40px rgba(120,80,255,0.12), 0 20px 60px rgba(0,0,0,0.4)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-center mb-5">
              <div className="w-16 h-16 mx-auto mb-4 rounded-full flex items-center justify-center overflow-hidden" style={{ border: '2px solid rgba(255,255,255,0.15)', background: 'linear-gradient(135deg, rgba(99,102,241,0.3), rgba(168,85,247,0.3))' }}>
                {getDisplayAvatar(tdfUser) ? (
                  <img src={getDisplayAvatar(tdfUser)} alt="头像" className="w-full h-full object-cover" />
                ) : (
                  <img src="./icon.png" alt="头像" className="w-full h-full object-cover" />
                )}
              </div>
              <h2 className="text-lg font-bold text-white" style={{ fontFamily: 'YouSheBiaoTiHei, sans-serif' }}>
                确认退出登录？
              </h2>
              <p className="text-sm text-white/50 mt-2 leading-relaxed">
                {getDisplayUsername(tdfUser)}，退出后将取消授权该设备
              </p>
            </div>
            <div className="flex gap-3">
              <button
                onClick={() => setShowLogoutConfirm(false)}
                className="flex-1 py-2.5 rounded-xl text-sm font-medium text-white/70 hover:text-white transition-all"
                style={{ background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.1)' }}
              >
                取消
              </button>
              <button
                onClick={() => {
                  setShowLogoutConfirm(false)
                  handleLogout()
                }}
                className="flex-1 py-2.5 rounded-xl text-sm font-bold text-white transition-all flex items-center justify-center gap-1.5"
                style={{ background: 'linear-gradient(135deg, #EF4444, #DC2626)', boxShadow: '0 8px 24px rgba(239,68,68,0.3)' }}
              >
                <LogOut className="w-3.5 h-3.5" />
                确认退出
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
