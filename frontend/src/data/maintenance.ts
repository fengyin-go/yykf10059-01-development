/**
 * 泵组保养 / 领油场景的本地数据模型。
 *
 * 归属规则：加注作业属于哪台实物泵，由「采集时刻」的牌号台账判定，
 * 而不是由回传时牌号当前挂在哪台泵上判定。牌号可以被拆下、换到别的泵上，
 * 因此履历查询、领油单和余量更正都必须围绕 deviceId（实物泵）而不是牌号。
 */

export type PumpDevice = {
  id: string
  name: string
  model: string
  area: string
}

/** 一块泵牌在某一时段挂在哪台泵上。removedAt 为空表示仍挂着。 */
export type TagMount = {
  id: string
  tag: string
  deviceId: string
  deviceName: string
  mountedAt: string
  removedAt: string | null
  note?: string
}

export type FillStatus = '已核实' | '待回传' | '作业中断' | '已作废'

/** 旧机对同一张凭据的重复提交，只做审计，不生成新作业。 */
export type DuplicateSubmission = {
  at: string
  source: string
  note: string
}

export type MaintenanceFill = {
  id: string
  /** 加注凭据编号：同一张凭据无论从哪台旧机提交，只记一笔 */
  voucherId: string
  /** 现场采集时间，也是牌号归属的判定时点 */
  capturedAt: string
  /** 采集时手写的牌号 */
  capturedTag: string
  oilPoint: string
  grams: number
  requisitioner: string
  /** 离线回传时间；未回传为空 */
  receivedAt: string | null
  /** 核实时间；未核实为空 */
  verifiedAt: string | null
  status: FillStatus
  /** 这笔作业消耗的是哪张领油单 */
  requisitionId: string | null
  duplicates: DuplicateSubmission[]
  note?: string
}

export type RequisitionStatus = '已发出' | '已更正'

/** 发单时仓管核过的油点与余量，发出后不再改写，只用更正记录解释差异。 */
export type OilRequisition = {
  id: string
  issuedAt: string
  deviceId: string
  deviceName: string
  oilPoint: string
  grams: number
  balanceSnapshot: number
  snapshotVerifiedAt: string
  /** 保养员引用的是哪一笔已核实加注 */
  basisFillId: string | null
  status: RequisitionStatus
  note?: string
}

export type MaintenanceLedger = {
  devices: PumpDevice[]
  tagMounts: TagMount[]
  fills: MaintenanceFill[]
  requisitions: OilRequisition[]
}

export const MAINTENANCE_SEED: MaintenanceLedger = {
  devices: [
    { id: 'P-101', name: '1号循环泵', model: 'CP-80', area: '东区泵房' },
    { id: 'P-202', name: '2号循环泵', model: 'CP-80', area: '西区泵房' },
    { id: 'P-303', name: '3号循环泵', model: 'CP-65', area: '南区泵房' },
  ],
  tagMounts: [
    {
      id: 'TM-01',
      tag: 'A17',
      deviceId: 'P-101',
      deviceName: '1号循环泵',
      mountedAt: '2026-11-02T08:00:00',
      removedAt: '2026-12-08T12:00:00',
      note: '换牌前旧牌',
    },
    {
      id: 'TM-02',
      tag: 'B42',
      deviceId: 'P-101',
      deviceName: '1号循环泵',
      mountedAt: '2026-12-08T12:00:00',
      removedAt: null,
      note: 'A17 换牌为 B42',
    },
    {
      id: 'TM-03',
      tag: 'A17',
      deviceId: 'P-202',
      deviceName: '2号循环泵',
      mountedAt: '2026-12-08T15:00:00',
      removedAt: null,
      note: '旧牌下午改挂到另一台泵',
    },
  ],
  fills: [
    {
      id: 'F-20261207-01',
      voucherId: 'V-20261207-01',
      capturedAt: '2026-12-07T09:20:00',
      capturedTag: 'A17',
      oilPoint: 'OP-3',
      grams: 10,
      requisitioner: '王强',
      receivedAt: '2026-12-07T09:30:00',
      verifiedAt: '2026-12-07T09:32:00',
      status: '已核实',
      requisitionId: 'RQ-20261207-01',
      duplicates: [],
    },
    {
      id: 'F-20261208-18',
      voucherId: 'V-20261208-18',
      capturedAt: '2026-12-08T08:40:00',
      capturedTag: 'A17',
      oilPoint: 'OP-3',
      grams: 18,
      requisitioner: '李海',
      receivedAt: '2026-12-08T16:00:00',
      verifiedAt: '2026-12-08T16:02:00',
      status: '已核实',
      requisitionId: 'RQ-20261208-02',
      duplicates: [
        {
          at: '2026-12-08T16:03:00',
          source: '旧机（牌号 A17）',
          note: '同一张加注凭据重复提交，已合并，不重复计入',
        },
      ],
      note: '换牌前采集，换牌后由旧机回传；仍归 1号循环泵',
    },
    {
      id: 'F-20261208-12',
      voucherId: 'V-20261208-12',
      capturedAt: '2026-12-08T12:35:00',
      capturedTag: 'B42',
      oilPoint: 'OP-3',
      grams: 12,
      requisitioner: '周敏',
      receivedAt: '2026-12-08T12:50:00',
      verifiedAt: '2026-12-08T12:52:00',
      status: '已核实',
      requisitionId: 'RQ-20261208-01',
      duplicates: [],
    },
    {
      id: 'F-20261208-06',
      voucherId: 'V-20261208-06',
      capturedAt: '2026-12-08T14:20:00',
      capturedTag: 'B42',
      oilPoint: 'OP-3',
      grams: 6,
      requisitioner: '赵立',
      receivedAt: '2026-12-08T17:30:00',
      verifiedAt: '2026-12-08T17:32:00',
      status: '已核实',
      requisitionId: null,
      duplicates: [],
      note: '补回传的加注，形成待领油 6g',
    },
    {
      id: 'F-20261208-04',
      voucherId: 'V-20261208-04',
      capturedAt: '2026-12-08T18:10:00',
      capturedTag: 'B42',
      oilPoint: 'OP-3',
      grams: 4,
      requisitioner: '陈可',
      receivedAt: null,
      verifiedAt: null,
      status: '作业中断',
      requisitionId: 'RQ-20261208-02',
      duplicates: [],
      note: '离线作业中断，保留原领油单依据，可继续核实',
    },
  ],
  requisitions: [
    {
      id: 'RQ-20261207-01',
      issuedAt: '2026-12-07T08:30:00',
      deviceId: 'P-101',
      deviceName: '1号循环泵',
      oilPoint: 'OP-3',
      grams: 20,
      balanceSnapshot: 80,
      snapshotVerifiedAt: '2026-12-07T08:30:00',
      basisFillId: null,
      status: '已发出',
      note: '换牌前常规领油',
    },
    {
      id: 'RQ-20261208-01',
      issuedAt: '2026-12-08T12:20:00',
      deviceId: 'P-101',
      deviceName: '1号循环泵',
      oilPoint: 'OP-3',
      grams: 12,
      balanceSnapshot: 70,
      snapshotVerifiedAt: '2026-12-08T12:20:00',
      basisFillId: null,
      status: '已发出',
      note: '换牌当天下午作业领油',
    },
    {
      id: 'RQ-20261208-02',
      issuedAt: '2026-12-08T16:10:00',
      deviceId: 'P-101',
      deviceName: '1号循环泵',
      oilPoint: 'OP-3',
      grams: 18,
      balanceSnapshot: 40,
      snapshotVerifiedAt: '2026-12-08T16:10:00',
      basisFillId: 'F-20261208-18',
      status: '已更正',
      note: '引用换牌前 18g 加注开出的下一笔领油单',
    },
  ],
}
