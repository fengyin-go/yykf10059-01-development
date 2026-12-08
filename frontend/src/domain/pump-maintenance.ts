import type {
  MaintenanceFill,
  MaintenanceLedger,
  OilRequisition,
  PumpDevice,
  TagMount,
} from '@/data/maintenance'
import { MAINTENANCE_SEED } from '@/data/maintenance'

/**
 * 泵组保养履历的归属与对账规则。
 *
 * 所有「这台泵加过多少油」的计算都先经过 attributeFills：
 * 采集时点 -> 当时挂着的牌号 -> 台账里该牌号当时的设备。
 * 回传时牌号挂在哪台泵上不参与归属判断。
 */

export type AttributedFill = MaintenanceFill & {
  /** 归属的实物设备；采集时牌号处于空档期则为 null */
  deviceId: string | null
  deviceName: string | null
  /** 归属判定依据，便于履历里说明「为什么算在这台泵」 */
  attributionBasis: string
}

export type DeviceCard = {
  device: PumpDevice
  currentTag: string | null
  /** 换牌前后全部牌号，按挂载时间排序 */
  tags: string[]
  totalGrams: number
  fillCount: number
}

export type HistoryRow = {
  fillId: string
  voucherId: string
  capturedAt: string
  tag: string
  oilPoint: string
  grams: number
  requisitioner: string
  status: MaintenanceFill['status']
  requisitionId: string | null
  requisition: OilRequisition | null
  attributionBasis: string
  duplicateCount: number
}

export type OilTodoItem = {
  deviceId: string
  deviceName: string
  oilPoint: string
  /** 已核实、但还没开领油单的加注量合计 */
  pendingGrams: number
  fillIds: string[]
  /** 作业中断仍保留原领油单依据的作业 */
  interrupted: HistoryRow[]
}

export type RequisitionAmendment = {
  fillId: string
  capturedAt: string
  grams: number
  reason: string
  /** 更正后的余量；发出的领油量不变 */
  correctedBalance: number
}

export type RequisitionAudit = {
  requisition: OilRequisition
  basisFill: AttributedFill | null
  /** 发单时仓管核过的油点、余量、核实时间 */
  snapshot: { oilPoint: string; balance: number; verifiedAt: string }
  amendments: RequisitionAmendment[]
  explanation: string
}

const ACTIVE_END = '9999-12-31T23:59:59'

function timeValue(value: string | null | undefined): number {
  if (!value) return Number.POSITIVE_INFINITY
  const t = Date.parse(value)
  return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t
}

function inMountWindow(mount: TagMount, at: string): boolean {
  const t = timeValue(at)
  return timeValue(mount.mountedAt) <= t && t < timeValue(mount.removedAt ?? ACTIVE_END)
}

/** 牌号在某一时点挂在哪台泵；空档期返回 null，绝不按「现在挂着谁」兜底。 */
export function resolveTagMount(ledger: MaintenanceLedger, tag: string, at: string): TagMount | null {
  const matches = ledger.tagMounts
    .filter((mount) => mount.tag === tag && inMountWindow(mount, at))
    .sort((a, b) => timeValue(b.mountedAt) - timeValue(a.mountedAt))
  return matches[0] ?? null
}

/** 同一张加注凭据只产生一笔作业；旧机的重复提交记在 duplicates 里做审计。 */
export function canonicalFills(ledger: MaintenanceLedger): MaintenanceFill[] {
  const byVoucher = new Map<string, MaintenanceFill>()
  for (const fill of ledger.fills) {
    const existing = byVoucher.get(fill.voucherId)
    if (!existing || timeValue(fill.capturedAt) < timeValue(existing.capturedAt)) {
      byVoucher.set(fill.voucherId, fill)
    }
  }
  return [...byVoucher.values()]
}

/** 采集时点定归属，一笔加注只会落在一台实物设备上。 */
export function attributeFills(ledger: MaintenanceLedger): AttributedFill[] {
  return canonicalFills(ledger).map((fill) => {
    const mount = resolveTagMount(ledger, fill.capturedTag, fill.capturedAt)
    return {
      ...fill,
      deviceId: mount?.deviceId ?? null,
      deviceName: mount?.deviceName ?? null,
      attributionBasis: mount
        ? `${fill.capturedAt} 采集时牌号 ${fill.capturedTag} 挂在 ${mount.deviceName}（${mount.deviceId}）`
        : `${fill.capturedAt} 采集时牌号 ${fill.capturedTag} 不在任何泵上，暂不归属`,
    }
  })
}

export function fillsForDevice(ledger: MaintenanceLedger, deviceId: string): AttributedFill[] {
  return attributeFills(ledger)
    .filter((fill) => fill.deviceId === deviceId)
    .sort((a, b) => timeValue(a.capturedAt) - timeValue(b.capturedAt))
}

export function deviceCards(ledger: MaintenanceLedger): DeviceCard[] {
  return ledger.devices.map((device) => {
    const fills = fillsForDevice(ledger, device.id)
    const mounts = ledger.tagMounts
      .filter((mount) => mount.deviceId === device.id)
      .sort((a, b) => timeValue(a.mountedAt) - timeValue(b.mountedAt))
    const tags = [...new Set(mounts.map((mount) => mount.tag))]
    const current = mounts.find((mount) => !mount.removedAt) ?? null
    return {
      device,
      currentTag: current?.tag ?? null,
      tags,
      totalGrams: fills.filter((f) => f.status === '已核实').reduce((sum, f) => sum + f.grams, 0),
      fillCount: fills.length,
    }
  })
}

/** 扫码得到的牌号 -> 设备卡；先找当前挂载，找不到再找最近一次挂载。 */
export function findDeviceByTag(ledger: MaintenanceLedger, tag: string): DeviceCard | null {
  const cards = deviceCards(ledger)
  const normalized = tag.trim().toUpperCase()
  const current = cards.find((card) => card.currentTag === normalized)
  if (current) return current
  const latest = ledger.tagMounts
    .filter((mount) => mount.tag === normalized)
    .sort((a, b) => timeValue(b.mountedAt) - timeValue(a.mountedAt))[0]
  return cards.find((card) => card.device.id === latest?.deviceId) ?? null
}

export function historyRows(ledger: MaintenanceLedger, deviceId: string): HistoryRow[] {
  return fillsForDevice(ledger, deviceId).map((fill) => ({
    fillId: fill.id,
    voucherId: fill.voucherId,
    capturedAt: fill.capturedAt,
    tag: fill.capturedTag,
    oilPoint: fill.oilPoint,
    grams: fill.grams,
    requisitioner: fill.requisitioner,
    status: fill.status,
    requisitionId: fill.requisitionId,
    requisition: ledger.requisitions.find((r) => r.id === fill.requisitionId) ?? null,
    attributionBasis: fill.attributionBasis,
    duplicateCount: fill.duplicates.length,
  }))
}

/** 领油待办：已核实但还没挂到领油单上的加注量，按泵+油点汇总；中断作业保留原依据。 */
export function oilTodo(ledger: MaintenanceLedger, deviceId?: string): OilTodoItem[] {
  const attributed = attributeFills(ledger)
  const groups = new Map<string, OilTodoItem>()

  for (const fill of attributed) {
    if (!fill.deviceId) continue
    if (deviceId && fill.deviceId !== deviceId) continue
    const key = `${fill.deviceId}|${fill.oilPoint}`
    let item = groups.get(key)
    if (!item) {
      item = {
        deviceId: fill.deviceId,
        deviceName: fill.deviceName ?? '',
        oilPoint: fill.oilPoint,
        pendingGrams: 0,
        fillIds: [],
        interrupted: [],
      }
      groups.set(key, item)
    }
    if (fill.status === '已核实' && !fill.requisitionId) {
      item.pendingGrams += fill.grams
      item.fillIds.push(fill.id)
    }
    if (fill.status === '作业中断' && fill.requisitionId) {
      item.interrupted.push({
        fillId: fill.id,
        voucherId: fill.voucherId,
        capturedAt: fill.capturedAt,
        tag: fill.capturedTag,
        oilPoint: fill.oilPoint,
        grams: fill.grams,
        requisitioner: fill.requisitioner,
        status: fill.status,
        requisitionId: fill.requisitionId,
        requisition: ledger.requisitions.find((r) => r.id === fill.requisitionId) ?? null,
        attributionBasis: fill.attributionBasis,
        duplicateCount: fill.duplicates.length,
      })
    }
  }

  return [...groups.values()]
    .filter((item) => item.pendingGrams > 0 || item.interrupted.length > 0)
    .sort((a, b) => a.deviceId.localeCompare(b.deviceId))
}

/**
 * 仓管查单：发单时的油点、余量快照原样保留；
 * 之后补回传的作业只作为余量更正记录附在后面，已发出的领油量不改写。
 */
export function requisitionAudit(ledger: MaintenanceLedger, requisitionId: string): RequisitionAudit | null {
  const requisition = ledger.requisitions.find((r) => r.id === requisitionId)
  if (!requisition) return null

  const attributed = attributeFills(ledger)
  const basisFill = requisition.basisFillId
    ? attributed.find((fill) => fill.id === requisition.basisFillId) ?? null
    : null

  const snapshotTime = timeValue(requisition.snapshotVerifiedAt)
  const laterFills = attributed
    .filter((fill) => fill.deviceId === requisition.deviceId)
    .filter((fill) => fill.oilPoint === requisition.oilPoint)
    .filter((fill) => fill.status === '已核实' && fill.verifiedAt)
    .filter((fill) => timeValue(fill.verifiedAt) > snapshotTime)
    .sort((a, b) => timeValue(a.capturedAt) - timeValue(b.capturedAt))

  let balance = requisition.balanceSnapshot
  const amendments: RequisitionAmendment[] = []
  for (const fill of laterFills) {
    balance -= fill.grams
    amendments.push({
      fillId: fill.id,
      capturedAt: fill.capturedAt,
      grams: fill.grams,
      reason: `补回传作业 ${fill.voucherId}（${fill.capturedAt} 采集）核实 ${fill.grams}g，余量据此下调`,
      correctedBalance: balance,
    })
  }

  const snapshot = {
    oilPoint: requisition.oilPoint,
    balance: requisition.balanceSnapshot,
    verifiedAt: requisition.snapshotVerifiedAt,
  }

  const parts: string[] = [
    `发出时核定 ${requisition.oilPoint} 余量 ${requisition.balanceSnapshot}g（核于 ${requisition.snapshotVerifiedAt}）`,
  ]
  if (basisFill) {
    parts.push(
      `依据 ${basisFill.capturedAt} 采集的 ${basisFill.grams}g 加注（凭据 ${basisFill.voucherId}，采集牌号 ${basisFill.capturedTag}，归 ${basisFill.deviceName}）`,
    )
  }
  if (amendments.length) {
    parts.push(`后续补回传 ${amendments.length} 笔，余量更正为 ${balance}g；已发出的 ${requisition.grams}g 领油量保持不变`)
  } else {
    parts.push('发单后无补回传作业，余量不变')
  }

  return {
    requisition,
    basisFill,
    snapshot,
    amendments,
    explanation: parts.join('；'),
  }
}

/** 发下一笔领油单前，仓管回查的依据：当时核过的油点与余量 + 已核实加注。 */
export function requisitionBasis(ledger: MaintenanceLedger, fillId: string) {
  const fill = attributeFills(ledger).find((item) => item.id === fillId)
  if (!fill) return null
  const previous = ledger.requisitions.find((r) => r.basisFillId === fill.id) ?? null
  return { fill, previous, audit: previous ? requisitionAudit(ledger, previous.id) : null }
}

export function defaultLedger(): MaintenanceLedger {
  return MAINTENANCE_SEED
}
