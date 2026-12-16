import { assert, test } from 'orca/testing'
import { TRANSLATIONS } from './i18n'

function collectLeafTypes(obj: Record<string, unknown>, prefix = ''): Map<string, string> {
  const out = new Map<string, string>()
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      for (const [k, v] of collectLeafTypes(value as Record<string, unknown>, path)) out.set(k, v)
    } else {
      out.set(path, typeof value)
    }
  }
  return out
}

test('zh and en i18n tables have complete, type-matching keys and localized v0.2.0 strings', () => {
  const enLeaves = collectLeafTypes(TRANSLATIONS.en as unknown as Record<string, unknown>)
  const zhLeaves = collectLeafTypes(TRANSLATIONS.zh as unknown as Record<string, unknown>)

  assert.deepEqual([...zhLeaves.keys()].sort(), [...enLeaves.keys()].sort())
  for (const [key, type] of enLeaves) {
    assert.equal(zhLeaves.get(key), type, `i18n key "${key}" type mismatch`)
  }

  // Verify key v0.2.0 Chinese labels are genuinely localized and crisp
  const zhPanel = TRANSLATIONS.zh.panel
  assert.equal(zhPanel.views.inbox, '待办')
  assert.equal(zhPanel.views.lanes, '泳道')
  assert.equal(zhPanel.views.pmo, '提案')
  assert.match(zhPanel.health.compactSummary(2, 1), /在跑 2.*闲置WT 1/)
  assert.equal(zhPanel.pmo.gpuGroup, '长耗时 / 占 GPU')
  assert.equal(zhPanel.pmo.cpuGroup, '零 GPU / 调研与准备')
  assert.equal(zhPanel.pmo.dispatch, '派发')
  assert.equal(zhPanel.pmo.dispatched, '已派发')
  assert.equal(zhPanel.pmo.dismiss, '跳过')

  // Verify English v0.2.0 labels
  const enPanel = TRANSLATIONS.en.panel
  assert.equal(enPanel.views.inbox, 'Inbox')
  assert.equal(enPanel.views.lanes, 'Lanes')
  assert.equal(enPanel.views.pmo, 'PMO')
  assert.equal(enPanel.health.compactSummary(2, 1), '2 active · 1 idle WT')
  assert.equal(enPanel.pmo.gpuGroup, 'Long-Running / GPU')
  assert.equal(enPanel.pmo.cpuGroup, 'Zero-GPU / Research & Prep')
})
