import type { PointsGoods, VipGoods } from '@/lib/api'

function toNumber(value: number | string | null | undefined): number {
  if (typeof value === 'number') return value
  if (typeof value === 'string') {
    const parsed = Number(value.trim())
    return Number.isNaN(parsed) ? 0 : parsed
  }
  return 0
}

function normalizePriceYuan(value: number | string | null | undefined): number {
  const numeric = toNumber(value)
  if (numeric <= 0) return 0
  return numeric >= 100 ? numeric / 100 : numeric
}

export function selectRechargeGoods(goodsList: PointsGoods[]): PointsGoods[] {
  // 充值档位完全由接口配置决定，前端不再按固定金额筛选或补写商品。
  const apiGoods = goodsList
    .filter(item => Number(item.goods_type) === 1 || item.goods_type == null)
    .sort((a, b) => Number(a.sort || 0) - Number(b.sort || 0))
  return apiGoods.slice(0, 3)
}

export function selectMembershipGoods(goodsList: VipGoods[]): VipGoods[] {
  const levelGoods = [2, 3, 4]
    .map((level) => {
      // 年费卓越会员固定使用商品 7，避免被月费商品覆盖。
      if (level === 4) {
        return goodsList.find(item => String(item.id) === '7')
          || goodsList.find(item => item.level === level && !item.is_leader && Number(item.vip_days) > 31)
      }
      return goodsList.find((item) => item.level === level && !item.is_leader && Number(item.vip_days) > 31)
      || goodsList.find((item) => item.level === level && !item.is_leader)
    })
    .filter((item): item is VipGoods => Boolean(item))

  if (levelGoods.length === 3) {
    return levelGoods
  }

  const renewModes = [1, 2, 3]
  const picked: VipGoods[] = []
  const usedIds = new Set<number | string>()

  for (const renewMode of renewModes) {
    const match = goodsList.find((item) => !usedIds.has(item.id) && item.renew_mode === renewMode)
    if (match) {
      picked.push(match)
      usedIds.add(match.id)
    }
  }

  if (picked.length === renewModes.length) {
    return picked
  }

  const fallbacks = goodsList.filter((item) => !usedIds.has(item.id))
  return [...picked, ...fallbacks].slice(0, 3)
}

/** 按月入口复用旧会员弹窗的三个商品 ID，按原 renew_mode 1/2/3 顺序映射。 */
export function selectMonthlyMembershipGoods(goodsList: VipGoods[]): VipGoods[] {
  const fixedMonthlyGoods = [8, 9, 10]
    .map(id => goodsList.find(item => String(item.id) === String(id)))
    .filter((item): item is VipGoods => Boolean(item))
  if (fixedMonthlyGoods.length === 3) return fixedMonthlyGoods

  const usedIds = new Set<number | string>()
  const legacyGoods = [1, 2, 3]
    .map(renewMode => {
      const item = goodsList.find(goods => !usedIds.has(goods.id) && goods.renew_mode === renewMode)
      if (item) usedIds.add(item.id)
      return item
    })
    .filter((item): item is VipGoods => Boolean(item))

  if (legacyGoods.length === 3) return legacyGoods

  const monthlyGoods = goodsList
    .filter(item => !item.is_leader && Number(item.vip_days) <= 31 && !usedIds.has(item.id))
    .sort((a, b) => Number(a.level || 0) - Number(b.level || 0))

  const combined = [...legacyGoods, ...monthlyGoods]
  if (combined.length >= 3) return combined.slice(0, 3)

  return goodsList
    .filter(item => !item.is_leader && !combined.some(selected => selected.id === item.id))
    .reduce<VipGoods[]>((result, item) => result.length < 3 ? [...result, item] : result, combined)
    .slice(0, 3)
}
