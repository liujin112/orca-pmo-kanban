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

  // Verify key v0.2.0 + v0.2.1 Chinese labels are genuinely localized and crisp
  const zhPanel = TRANSLATIONS.zh.panel
  assert.equal(zhPanel.views.inbox, '待办')
  assert.equal(zhPanel.views.lanes, '泳道')
  assert.equal(zhPanel.views.pmo, '提案')
  assert.match(zhPanel.health.compactSummary(2, 1), /在跑 2.*闲置WT 1/)
  assert.equal(zhPanel.pmo.gpuGroup, '长耗时 / 占 GPU')
  assert.equal(zhPanel.pmo.cpuGroup, '零 GPU / 调研与准备')
  assert.equal(zhPanel.pmo.cpuTag, '零GPU')
  assert.equal(zhPanel.pmo.rationaleLabel, '依据')
  assert.equal(zhPanel.pmo.inProgressHeading, '在干的事怎么样了')
  assert.equal(zhPanel.pmo.followUpsHeading, '后续待办 & 可关注')
  assert.equal(zhPanel.pmo.proposalsHeading, '可派发后台任务')
  assert.equal(zhPanel.pmo.nextTag, '下一步')
  assert.equal(zhPanel.pmo.watchTag, '可关注')
  assert.deepEqual(zhPanel.pmo.progressStatus, {
    on_track: '正常',
    attention: '关注',
    blocked: '阻塞',
    done: '已完成'
  })
  assert.equal(zhPanel.pmo.dispatch, '派发')
  assert.equal(zhPanel.pmo.dispatched, '已派发')
  assert.equal(zhPanel.pmo.dismiss, '跳过')
  assert.match(zhPanel.pmo.wideBarBriefing(2, 1, 3, '晚间简报'), /进行中 3.*后续 1.*待派发 2/)

  // Verify English v0.2.0 + v0.2.1 labels
  const enPanel = TRANSLATIONS.en.panel
  assert.equal(enPanel.views.inbox, 'Inbox')
  assert.equal(enPanel.views.lanes, 'Lanes')
  assert.equal(enPanel.views.pmo, 'PMO')
  assert.equal(enPanel.health.compactSummary(2, 1), '2 active · 1 idle WT')
  assert.equal(enPanel.pmo.gpuGroup, 'Long-Running / GPU')
  assert.equal(enPanel.pmo.cpuGroup, 'Zero-GPU / Research & Prep')
  assert.equal(enPanel.pmo.cpuTag, '0-GPU')
  assert.equal(enPanel.pmo.rationaleLabel, 'Why now')
  assert.equal(enPanel.pmo.inProgressHeading, 'In Progress')
  assert.equal(enPanel.pmo.followUpsHeading, 'Next Steps & Watchlist')
  assert.equal(enPanel.pmo.proposalsHeading, 'Dispatchable Tasks')
  assert.equal(enPanel.pmo.nextTag, 'Next')
  assert.equal(enPanel.pmo.watchTag, 'Watch')
  assert.deepEqual(enPanel.pmo.progressStatus, {
    on_track: 'On track',
    attention: 'Attention',
    blocked: 'Blocked',
    done: 'Done'
  })
  assert.match(enPanel.pmo.wideBarBriefing(2, 1, 3, 'Evening Briefing'), /3 in progress.*1 follow-up.*2 tasks/)
})
