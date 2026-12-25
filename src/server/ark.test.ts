import { assert, test } from 'orca/testing'
import { mkdir, mkdtemp, writeFile, symlink, chmod, rm, rename } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArk, readArk } from './ark'
import { ARK_MAX_AGE } from '../overview'

const now = Date.parse('2026-01-01T15:59:30.000Z')
const botId = 'aaaaaaaa-0000-4000-8000-000000000001'
const fixture = {
  schemaVersion: 1,
  generatedAt: new Date(now).toISOString(),
  day: '2026-01-01',
  timeZone: 'Asia/Shanghai',
  total: { tokens: 80, coverage: 'complete', costUsd: 1.1, costKind: 'estimate' },
  local: { tokens: 30, coverage: 'complete' },
  devbox: { tokens: 50, coverage: 'complete' },
  bots: [{ botId, directTokens: 10, workerTokens: 40, tokens: 50, coverage: 'partial' }],
  workers: [{ botId, dispatchId: 'ctx_202', tokens: 40, coverage: 'partial' }],
  unattributed: { tokens: 30, coverage: 'partial' }
}
test('Ark v1 keeps coverage, pricing and unknown counters separate. No derived costs or raw text.', () => {
  const v = parseArk(
    {
      ...fixture,
      plan: { remainingUsd: 0, totalUsd: 10 },
      local: { tokens: 0, coverage: 'unavailable' },
      devbox: { tokens: 80, coverage: 'partial', costUsd: 123 },
      note: 'SECRET'
    },
    now
  )
  assert.equal(v.state, 'ready')
  assert.equal(v.summary?.remainingUsd, 0)
  assert.equal(v.summary?.total.costKind, 'estimate')
  assert.equal(v.summary?.devbox.costUsd, null)
  assert.equal(v.summary?.local.tokens, null)
  assert.equal(v.bots[0]?.rounds, null)
  assert.equal(v.workers[0]?.coverage, 'partial')
  assert.equal(JSON.stringify(v).includes('SECRET'), false)
})
test('Ark rejects mixed days, invalid zones and dates, bad ids, unsafe numbers and inconsistent totals', () => {
  for (const bad of [
    { schemaVersion: 2 },
    { timeZone: 'No/Such_Zone' },
    { day: '2026-02-04' },
    { generatedAt: '2026-02-31T10:22:33Z' },
    { generatedAt: '2026-01-02T10:00:00Z' },
    { bots: {} },
    { workers: 'no' },
    { bots: [{ botId: 'bot-name' }] },
    { workers: [{ botId, dispatchId: 'abc', worktreeId: '/path' }] },
    { total: { tokens: -3 } },
    { total: { tokens: 1.2 } },
    { total: { tokens: Number.MAX_SAFE_INTEGER + 1 } },
    { plan: { remainingUsd: Infinity } },
    { total: { costKind: 'guess' } },
    { total: { coverage: 'unknown' } },
    { total: { tokens: 79, coverage: 'complete' } },
    { bots: [{ ...fixture.bots[0], tokens: 80 }] }
  ]) {
    assert.equal(parseArk({ ...fixture, ...bad }, now).state, 'invalid', JSON.stringify(bad))
  }
  assert.equal(parseArk(fixture, now + 31_000).state, 'stale')
  assert.equal(parseArk({ ...fixture, timeZone: 'UTC' }, now + ARK_MAX_AGE + 1).state, 'stale')
})
test('only a private regular file inside the private cache is read. Limits also apply to symlinks and oversize files', async () => {
  const home = await mkdtemp(join(tmpdir(), 'pmo-ark-'))
  const dir = join(home, '.cache', 'orca-ark-quota'),
    path = join(dir, 'overview-v1.json')
  const state = async () => (await readArk(home, now)).state
  try {
    assert.equal(await state(), 'missing')
    await mkdir(dir, { recursive: true, mode: 0o700 })
    await writeFile(path, JSON.stringify(fixture), { mode: 0o600 })
    assert.equal(await state(), 'ready')
    if (process.platform !== 'win32') {
      await chmod(path, 0o644)
      assert.equal(await state(), 'invalid')
      await chmod(path, 0o600)
      await chmod(dir, 0o755)
      assert.equal(await state(), 'invalid')
      await chmod(dir, 0o700)
      await rename(path, path + '.save')
      await symlink(path + '.save', path)
      assert.equal(await state(), 'invalid')
      await rm(path)
      await rename(path + '.save', path)
      await rename(dir, dir + '-saved')
      await symlink(dir + '-saved', dir)
      assert.equal(await state(), 'invalid')
      await rm(dir)
      await rename(dir + '-saved', dir)
    }
    await writeFile(path, ' '.repeat(1024 * 1024) + JSON.stringify(fixture))
    assert.equal(await state(), 'invalid')
    await writeFile(path, '{')
    assert.equal(await state(), 'invalid')
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})
