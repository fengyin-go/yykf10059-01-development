<template>
  <section class="page pump-page" :data-device="card?.device.id ?? ''">
    <header class="page-head">
      <div>
        <h2>泵组保养履历</h2>
        <p class="page-desc">扫码读取设备卡；牌号换过也能按实物泵查回换牌前后的加注履历与领油依据。</p>
      </div>
      <div class="page-actions">
        <button class="btn" data-testid="print" type="button" @click="printPage">打印履历</button>
      </div>
    </header>

    <form class="scan-bar" @submit.prevent="scan">
      <label>
        <span>扫描 / 输入泵牌号</span>
        <input v-model="scanTag" data-testid="scan-tag" placeholder="例如 B42" autocomplete="off" />
      </label>
      <button class="btn primary" data-testid="scan-submit" type="submit">查看设备卡</button>
    </form>
    <p v-if="scanError" class="error-text" data-testid="scan-error">{{ scanError }}</p>

    <template v-if="card">
      <article class="device-card" data-testid="device-card">
        <div class="device-head">
          <div>
            <span class="device-eyebrow">设备卡 · {{ card.device.area }}</span>
            <strong class="device-name">{{ card.device.name }}</strong>
            <span class="device-model">{{ card.device.id }} · {{ card.device.model }}</span>
          </div>
          <div class="tag-block">
            <span class="tag-label">当前牌号</span>
            <span class="tag-chip" data-testid="current-tag">{{ card.currentTag ?? '未挂牌' }}</span>
            <span class="tag-history">换牌前后：{{ card.tags.join(' → ') || '—' }}</span>
          </div>
        </div>
        <div class="device-stats">
          <div><span>加注作业</span><strong>{{ card.fillCount }}</strong></div>
          <div><span>已核实加注</span><strong>{{ card.totalGrams }} g</strong></div>
          <div><span>待领油</span><strong data-testid="todo-grams">{{ todoGrams }} g</strong></div>
        </div>
      </article>

      <h3>加注履历</h3>
      <p class="hint">
        按采集时间排列。牌号只作为采集时的手写记录，归属按采集时点牌号所在的泵判定；
        下午挂到别的泵上的旧牌不会把历史作业带走。
      </p>
      <div class="table-scroll">
        <table class="data-table history-table">
          <thead>
            <tr>
              <th>采集日期</th>
              <th>采集牌号</th>
              <th>油点</th>
              <th>克数</th>
              <th>领料人</th>
              <th>状态</th>
              <th>关联领油单</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in history" :key="row.fillId" :data-testid="`fill-${row.fillId}`" :data-status="row.status">
              <td class="mono">{{ row.capturedAt }}</td>
              <td>
                <span class="tag-chip small">{{ row.tag }}</span>
                <span v-if="row.duplicateCount" class="dup-badge" :title="`同凭据重复提交 ${row.duplicateCount} 次，仅记一笔`">
                  合并 {{ row.duplicateCount }} 次重复
                </span>
              </td>
              <td>{{ row.oilPoint }}</td>
              <td class="mono">{{ row.grams }} g</td>
              <td>{{ row.requisitioner }}</td>
              <td>
                <span class="status-pill" :class="statusClass(row.status)">{{ row.status }}</span>
                <span v-if="!row.requisitionId && row.status === '已核实'" class="pending-hint">待开领油单</span>
              </td>
              <td>
                <button
                  v-if="row.requisition"
                  class="link"
                  type="button"
                  :data-testid="`requisition-${row.fillId}`"
                  @click="openRequisition(row.requisition.id)"
                >
                  {{ row.requisition.id }} · {{ row.requisition.grams }}g
                </button>
                <span v-else class="muted">—</span>
              </td>
            </tr>
            <tr v-if="!history.length">
              <td colspan="7" class="empty-state">这台泵还没有加注履历</td>
            </tr>
          </tbody>
        </table>
      </div>

      <p class="basis-line" v-for="row in history.filter((item) => item.tag !== card?.currentTag)" :key="`basis-${row.fillId}`">
        <span class="basis-tag">{{ row.tag }} →</span>{{ row.attributionBasis }}；领油单 {{ row.requisitionId ?? '未开' }}
      </p>

      <h3>领油待办</h3>
      <p class="hint">已核实的加注量会在这里累积；作业中断的加注仍指向原领油单，可接着查依据。</p>
      <div v-if="todo.length" class="todo-list">
        <article v-for="item in todo" :key="`${item.deviceId}-${item.oilPoint}`" class="todo-card" data-testid="todo-card">
          <div class="todo-head">
            <strong>{{ item.deviceName }} · {{ item.oilPoint }}</strong>
            <span class="todo-grams">{{ item.pendingGrams }} g 待领油</span>
          </div>
          <p class="todo-detail">
            来源加注：{{ item.fillIds.join('、') || '—' }}
            <span v-if="!item.fillIds.length">（无新的已核实加注）</span>
          </p>
          <div v-for="row in item.interrupted" :key="row.fillId" class="interrupted" :data-testid="`interrupted-${row.fillId}`">
            <span class="status-pill status-interrupted">{{ row.status }}</span>
            {{ row.capturedAt }} 已加 {{ row.grams }}g，原领油单
            <button v-if="row.requisition" class="link" type="button" @click="openRequisition(row.requisition.id)">
              {{ row.requisition.id }}
            </button>
            <span class="muted">可继续核实</span>
          </div>
        </article>
      </div>
      <p v-else class="empty-state">暂无待领油的加注量</p>
    </template>

    <div v-if="activeAudit" class="modal-backdrop" data-testid="requisition-modal" @click.self="closeRequisition">
      <article class="modal requisition-modal">
        <header class="req-head">
          <div>
            <span class="device-eyebrow">领油单</span>
            <strong class="req-id">{{ activeAudit.requisition.id }}</strong>
            <span class="muted">{{ activeAudit.requisition.deviceName }} · {{ activeAudit.requisition.oilPoint }}</span>
          </div>
          <span class="status-pill" :class="activeAudit.requisition.status === '已更正' ? 'status-amended' : 'status-verified'">
            {{ activeAudit.requisition.status }}
          </span>
        </header>

        <dl class="req-grid">
          <dt>发单时间</dt><dd>{{ activeAudit.requisition.issuedAt }}</dd>
          <dt>领油量</dt><dd class="mono">{{ activeAudit.requisition.grams }} g</dd>
          <dt>当时核定油点</dt><dd>{{ activeAudit.snapshot.oilPoint }}</dd>
          <dt>当时核定余量</dt><dd class="mono" data-testid="snapshot-balance">{{ activeAudit.snapshot.balance }} g</dd>
          <dt>余量核实时间</dt><dd>{{ activeAudit.snapshot.verifiedAt }}</dd>
        </dl>

        <section class="req-section">
          <h4>发单依据</h4>
          <p v-if="activeAudit.basisFill" data-testid="basis-fill">
            引用 {{ activeAudit.basisFill.capturedAt }} 采集的 {{ activeAudit.basisFill.grams }}g 加注
            （凭据 {{ activeAudit.basisFill.voucherId }}，采集牌号 {{ activeAudit.basisFill.capturedTag }}）——
            {{ activeAudit.basisFill.attributionBasis }}
          </p>
          <p v-else class="muted">本单未引用历史加注。</p>
        </section>

        <section class="req-section">
          <h4>余量更正</h4>
          <ul v-if="activeAudit.amendments.length" class="amendment-list">
            <li v-for="item in activeAudit.amendments" :key="item.fillId" :data-testid="`amendment-${item.fillId}`">
              {{ item.reason }}，更正后余量 <span class="mono">{{ item.correctedBalance }} g</span>
            </li>
          </ul>
          <p v-else class="muted">发单后无补回传作业，余量未变。</p>
          <p class="explain" data-testid="explanation">{{ activeAudit.explanation }}</p>
        </section>

        <footer class="page-actions">
          <button class="btn" type="button" data-testid="close-requisition" @click="closeRequisition">关闭</button>
        </footer>
      </article>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'

import { MAINTENANCE_SEED } from '@/data/maintenance'
import {
  findDeviceByTag,
  historyRows,
  oilTodo,
  requisitionAudit,
} from '@/domain/pump-maintenance'

const props = withDefaults(defineProps<{ deviceTag?: string; requisitionId?: string }>(), {
  deviceTag: 'B42',
  requisitionId: '',
})

const ledger = MAINTENANCE_SEED
const scanTag = ref(props.deviceTag)
const scannedTag = ref(props.deviceTag)
const scanError = ref('')
const activeRequisitionId = ref<string | null>(props.requisitionId || null)

const card = computed(() => findDeviceByTag(ledger, scannedTag.value))

const history = computed(() => (card.value ? historyRows(ledger, card.value.device.id) : []))

const todo = computed(() => (card.value ? oilTodo(ledger, card.value.device.id) : []))

const todoGrams = computed(() => todo.value.reduce((sum, item) => sum + item.pendingGrams, 0))

const activeAudit = computed(() =>
  activeRequisitionId.value ? requisitionAudit(ledger, activeRequisitionId.value) : null,
)

function scan() {
  const tag = scanTag.value.trim()
  if (!tag) {
    scanError.value = '请输入泵牌号'
    return
  }
  const found = findDeviceByTag(ledger, tag)
  if (!found) {
    scanError.value = `牌号 ${tag} 在台账里查不到挂载记录`
    return
  }
  scanError.value = ''
  scannedTag.value = tag
}

function openRequisition(id: string) {
  activeRequisitionId.value = id
}

function closeRequisition() {
  activeRequisitionId.value = null
}

function statusClass(status: string): string {
  if (status === '已核实') return 'status-verified'
  if (status === '作业中断') return 'status-interrupted'
  if (status === '待回传') return 'status-pending'
  return 'status-void'
}

function printPage() {
  window.print()
}
</script>

<style scoped>
.pump-page { padding: 24px 0; }
h3 { margin: 28px 0 6px; }
.hint { color: #50665e; font-size: 13px; margin: 0 0 10px; line-height: 1.6; }
.scan-bar { display: flex; gap: 12px; align-items: flex-end; flex-wrap: wrap; margin: 16px 0 8px; background: #fff; border: 1px solid #cfdbd5; border-radius: 10px; padding: 14px; }
.scan-bar label { flex: 1 1 220px; display: grid; gap: 4px; font-size: 12px; color: #50665e; }
.scan-bar input { font: inherit; border: 1px solid #9eafa4; border-radius: 6px; padding: 9px 10px; min-height: 42px; }
.btn { border: 1px solid #cfdbd5; background: #fff; border-radius: 8px; padding: 9px 16px; min-height: 42px; cursor: pointer; }
.btn.primary { background: #175849; border-color: #175849; color: #fff; }
.device-card { background: #fff; border: 1px solid #cfdbd5; border-radius: 14px; padding: 18px; }
.device-head { display: flex; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.device-eyebrow { display: block; font-size: 12px; color: #50665e; }
.device-name { display: block; font-size: 24px; margin: 2px 0; }
.device-model { font-size: 13px; color: #50665e; }
.tag-block { text-align: right; display: grid; gap: 4px; justify-items: end; }
.tag-label { font-size: 12px; color: #50665e; }
.tag-chip { background: #dce9cc; color: #163e32; border-radius: 999px; padding: 3px 12px; font-weight: 700; font-family: "IBM Plex Mono", monospace; }
.tag-chip.small { font-size: 12px; padding: 1px 8px; }
.tag-history { font-size: 12px; color: #50665e; }
.device-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin-top: 16px; border-top: 1px solid #e4ece7; padding-top: 12px; }
.device-stats span { display: block; font-size: 12px; color: #50665e; }
.device-stats strong { font-family: "IBM Plex Mono", monospace; font-size: 20px; }
.history-table td { vertical-align: top; }
.mono { font-family: "IBM Plex Mono", monospace; font-size: 12px; }
.dup-badge { display: block; font-size: 11px; color: #8a5a00; margin-top: 3px; }
.status-pill { display: inline-block; border-radius: 999px; padding: 2px 9px; font-size: 12px; font-weight: 600; }
.status-verified { background: #dcefe2; color: #14532d; }
.status-interrupted { background: #fde7cf; color: #8a4b0f; }
.status-pending { background: #e6edf7; color: #1e3a8a; }
.status-void { background: #f0f1f3; color: #4b5563; }
.status-amended { background: #fde7cf; color: #8a4b0f; }
.pending-hint { display: block; font-size: 11px; color: #50665e; margin-top: 3px; }
.link { border: none; background: none; color: #175849; cursor: pointer; padding: 0; font: inherit; text-decoration: underline; }
.muted { color: #7b8c85; font-size: 12px; }
.basis-line { font-size: 12px; color: #50665e; margin: 6px 0; line-height: 1.6; }
.basis-tag { font-family: "IBM Plex Mono", monospace; font-weight: 700; color: #163e32; }
.todo-list { display: grid; gap: 10px; }
.todo-card { background: #fff; border: 1px solid #cfdbd5; border-left: 4px solid #708c70; border-radius: 10px; padding: 14px 16px; }
.todo-head { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.todo-grams { font-family: "IBM Plex Mono", monospace; font-weight: 700; color: #14532d; }
.todo-detail { font-size: 12px; color: #50665e; margin: 6px 0; }
.interrupted { font-size: 13px; margin-top: 8px; padding-top: 8px; border-top: 1px dashed #cfdbd5; line-height: 1.6; }
.data-table th, .data-table td { border-bottom: 1px solid #cfdbd5; }
.table-scroll { border: 1px solid #cfdbd5; border-radius: 10px; overflow-x: auto; background: #fff; }
.data-table th { background: #e6ede7; }
.modal-backdrop { position: fixed; inset: 0; background: rgb(15 23 42 / 35%); display: grid; place-items: center; padding: 16px; z-index: 30; }
.modal.requisition-modal { width: min(620px, 100%); max-height: 90vh; overflow: auto; background: #fff; border-radius: 14px; padding: 20px; box-shadow: 0 20px 50px rgb(15 23 42 / 20%); }
.req-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 14px; }
.req-id { display: block; font-family: "IBM Plex Mono", monospace; font-size: 20px; }
.req-grid { display: grid; grid-template-columns: max-content 1fr; gap: 8px 16px; font-size: 13px; margin: 0 0 8px; }
.req-grid dt { color: #50665e; }
.req-grid dd { margin: 0; }
.req-section h4 { font-size: 14px; margin: 16px 0 6px; }
.req-section p { font-size: 13px; line-height: 1.65; }
.amendment-list { padding-left: 18px; margin: 0; font-size: 13px; line-height: 1.7; }
.explain { background: #f4f8f3; border: 1px solid #dbe7d8; border-radius: 8px; padding: 10px 12px; }
.page-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.error-text { color: #a22b28; }
.empty-state { text-align: center; color: #7b8c85; padding: 24px; }
@media (max-width: 720px) {
  .device-stats { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .tag-block { text-align: left; justify-items: start; }
  .history-table td, .history-table th { padding: 9px 8px; font-size: 12px; }
}
</style>
