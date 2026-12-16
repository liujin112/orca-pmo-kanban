import { assert, test } from 'orca/testing'
import { emptyHealth, isBotHomeWorktree, parseWorktreeHealth } from './health'
import { NOW } from './test-fixtures'

test('isBotHomeWorktree identifies folder workspaces and folder: ids', () => {
  assert.equal(isBotHomeWorktree({ workspaceKind: 'folder-workspace', worktreeId: 'folder:123' }), true)
  assert.equal(isBotHomeWorktree({ workspaceKind: 'git', worktreeId: 'folder:456' }), true)
  assert.equal(isBotHomeWorktree({ workspaceKind: 'git', worktreeId: 'repo-1::/tmp/wt' }), false)
})

test('parseWorktreeHealth counts active workers and idle non-bot-home worktrees, deduplicating hosts', () => {
  const local = {
    worktrees: [
      // Bot home folder -> never counted as idle worktree
      {
        workspaceKind: 'folder-workspace',
        worktreeId: 'folder:bot-home-1',
        repo: 'frontend-bot',
        bot: 'frontend-bot',
        status: 'inactive',
        agents: [{ orcaSessionId: 's0', state: 'done' }]
      },
      // Main checkout -> not a disposable idle worktree
      {
        workspaceKind: 'git',
        worktreeId: 'wt-main',
        repo: 'web-app',
        branch: 'main',
        isMainWorktree: true,
        status: 'inactive',
        agents: []
      },
      // Archived worktree -> ignored
      {
        workspaceKind: 'git',
        worktreeId: 'wt-old',
        repo: 'web-app',
        branch: 'feat/old',
        isArchived: true,
        status: 'inactive',
        agents: []
      },
      // Active worker on git worktree
      {
        workspaceKind: 'git',
        worktreeId: 'wt-active-1',
        hostId: 'local',
        repo: 'web-app',
        branch: 'feat/kanban',
        displayName: 'Kanban MVP',
        bot: 'frontend-bot',
        status: 'working',
        agents: [
          {
            orcaSessionId: 'sess-1',
            state: 'working',
            agentType: 'claude',
            taskTitle: 'Build Kanban UI',
            stateStartedAt: NOW - 15 * 60_000
          },
          { orcaSessionId: 'sess-done', state: 'done', agentType: 'claude' }
        ]
      },
      // Worktree with status=working and empty agents -> fallback active worker
      {
        workspaceKind: 'git',
        worktreeId: 'wt-active-2',
        hostId: 'local',
        repo: 'ml-pipeline',
        branch: 'exp/v2',
        status: 'working',
        lastActivityAt: NOW - 30 * 60_000,
        agents: []
      },
      // Idle git worktree (stale)
      {
        workspaceKind: 'git',
        worktreeId: 'wt-idle-1',
        hostId: 'local',
        repo: 'web-app',
        branch: 'fix/css',
        path: '/workspace/web-app-fix-css',
        bot: 'frontend-bot',
        status: 'inactive',
        lastActivityAt: NOW - 6 * 3_600_000,
        agents: [{ orcaSessionId: 'sess-old', state: 'done' }]
      },
      // Remote worktree already visible from local host scope
      {
        workspaceKind: 'git',
        worktreeId: 'wt-idle-remote',
        hostId: 'build-box',
        repo: 'data-pipeline',
        branch: 'feat/ingest',
        path: '/remote/data-pipeline-ingest',
        status: 'inactive',
        lastActivityAt: NOW - 2 * 3_600_000,
        agents: []
      }
    ]
  }

  const remote = {
    worktrees: [
      // Same worktree returned by --environment build-box with its own local hostId -> deduplicated
      {
        workspaceKind: 'git',
        worktreeId: 'wt-idle-remote',
        hostId: 'local',
        repo: 'data-pipeline',
        branch: 'feat/ingest',
        path: '/remote/data-pipeline-ingest',
        status: 'inactive',
        lastActivityAt: NOW - 2 * 3_600_000,
        agents: []
      }
    ]
  }

  const health = parseWorktreeHealth(
    [
      { environment: null, result: local },
      { environment: 'build-box', result: remote }
    ],
    4,
    NOW
  )

  assert.equal(health.activeWorkers, 2)
  assert.equal(health.idleWorktrees, 2)
  assert.equal(health.needsYouCount, 4)
  assert.equal(health.error, null)
  // Longest-running worker first
  assert.deepEqual(
    health.workers.map((w) => [w.repo, w.branch]),
    [
      ['ml-pipeline', 'exp/v2'],
      ['web-app', 'feat/kanban']
    ]
  )
  // Stalest idle worktree first
  assert.deepEqual(
    health.idleList.map((w) => [w.repo, w.branch, w.host]),
    [
      ['web-app', 'fix/css', null],
      ['data-pipeline', 'feat/ingest', 'build-box']
    ]
  )

  const fallback = emptyHealth(1, NOW, 'cli missing')
  assert.deepEqual(fallback, {
    activeWorkers: 0,
    idleWorktrees: 0,
    needsYouCount: 1,
    workers: [],
    idleList: [],
    loadedAt: NOW,
    error: 'cli missing'
  })
})
