// Micro Health Pill (~24px height): compresses workspace & worker health into a single slim
// clickable pill (`● 2 active · 1 idle WT` / `在跑 2 · 闲置WT 1`) with an optional expandable
// drawer listing active workers and idle non-bot-home worktrees.
import { html, useState } from '../vendor/preact.mjs'
import { ageLabel } from '../items'
import { t } from '../i18n'
import type { WorkspaceHealth } from '../protocol'

export function HealthStrip({
  health,
  healthLoading = false,
  now: displayNow,
  doneCount,
  doneWindowDays,
  doneLoading = false,
  doneLoaded = false,
  showDone,
  showFilterControl = false,
  filterOpen = false,
  filterActive = false,
  refreshing = false,
  onToggleDone,
  onToggleFilter,
  onOpenWorkspace
}: {
  health: WorkspaceHealth | undefined
  healthLoading?: boolean
  now?: number
  /** `30+` when more was finished than is listed. */
  doneCount: number | string
  doneWindowDays: number
  doneLoading?: boolean
  doneLoaded?: boolean
  showDone: boolean
  showFilterControl?: boolean
  filterOpen?: boolean
  filterActive?: boolean
  refreshing?: boolean
  onToggleDone: () => void
  onToggleFilter?: () => void
  onOpenWorkspace: (workspaceId: string, host: string | null) => void
}) {
  const [drawerOpen, setDrawerOpen] = useState(false)
  const strings = t().panel.health
  const now = Math.max(health?.loadedAt ?? 0, displayNow ?? 0) || Date.now()
  const activeWorkers = health?.activeWorkers ?? 0
  const idleWorktrees = health?.idleWorktrees ?? 0
  const pendingInitialHealth = healthLoading && !health
  const pendingInitialDone = doneLoading && !doneLoaded
  const dotClass =
    pendingInitialHealth || healthLoading ? 'loading' : activeWorkers > 0 ? 'working' : idleWorktrees > 0 ? 'idle' : ''

  return html`<section class="micro-health-wrap" aria-label=${strings.stripLabel}>
    <div class="micro-health-row">
      <button
        class=${`micro-pill${activeWorkers > 0 ? ' active' : idleWorktrees > 0 ? ' warn' : ''}${drawerOpen ? ' open' : ''}`}
        aria-expanded=${drawerOpen}
        title=${strings.stripLabel}
        onClick=${() => setDrawerOpen(!drawerOpen)}
      >
        <span class=${`health-dot ${dotClass}`.trim()}></span>
        <span class="tabular clamp1">
          ${pendingInitialHealth ? strings.loading : strings.compactSummary(activeWorkers, idleWorktrees)}
        </span>
        <span class="micro-caret" aria-hidden="true">${drawerOpen ? '▴' : '▾'}</span>
      </button>

      <div class="micro-health-right">
        ${refreshing ? html`<span class="sync-dot" title=${t().panel.refreshing} aria-label=${t().panel.refreshing}></span>` : null}
        ${
          doneWindowDays > 0
            ? html`<button
                class=${`micro-chip done-toggle${showDone ? ' on' : ''}${doneLoading ? ' loading' : ''}`}
                aria-pressed=${showDone}
                title=${t().doneWindow(doneWindowDays)}
                onClick=${onToggleDone}
              >
                <span class="tabular">
                  ${pendingInitialDone ? strings.doneCompactLoading(doneWindowDays) : strings.doneCompact(doneCount, doneWindowDays)}
                </span>
              </button>`
            : null
        }
        ${
          showFilterControl && onToggleFilter
            ? html`<button
                class=${`micro-chip filter-btn${filterOpen || filterActive ? ' on' : ''}`}
                aria-expanded=${filterOpen}
                aria-label=${t().panel.views.filterToggle}
                title=${t().panel.views.filterToggle}
                onClick=${onToggleFilter}
              >
                <svg
                  class="icon"
                  width="11"
                  height="11"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
                </svg>
                ${filterActive ? html`<span class="filter-dot" aria-hidden="true"></span>` : null}
              </button>`
            : null
        }
      </div>
    </div>
    ${
      drawerOpen
        ? html`<div class="health-drawer" role="region" aria-label=${strings.stripLabel}>
            ${health?.error ? html`<p class="note error">${strings.unavailable(health.error)}</p>` : null}
            <div class="health-cols">
              <div class="health-section">
                <p class="health-section-title">
                  ${strings.activeWorkersTitle} <span class="muted tabular">${activeWorkers}</span>
                </p>
                ${
                  health && health.workers.length
                    ? html`<ul class="health-list">
                        ${health.workers.map(
                          (worker) =>
                            html`<li>
                              <button
                                class="health-row"
                                title=${strings.openWorkspace}
                                onClick=${() => onOpenWorkspace(worker.worktreeId, worker.host)}
                              >
                                <span class="health-row-main">
                                  <span class="health-row-title clamp1">
                                    ${worker.repo}${worker.branch ? ` / ${worker.branch}` : ''}
                                  </span>
                                  <span class="health-row-sub clamp1 muted">
                                    ${
                                      [worker.agent, worker.bot, worker.task, worker.host]
                                        .filter(Boolean)
                                        .join(' · ') || worker.name
                                    }
                                  </span>
                                </span>
                                ${
                                  worker.startedAt
                                    ? html`<span class="muted tabular health-age"
                                        >${strings.runningFor(ageLabel(worker.startedAt, now))}</span
                                      >`
                                    : null
                                }
                              </button>
                            </li>`
                        )}
                      </ul>`
                    : html`<p class="muted health-empty">${strings.noActiveWorkers}</p>`
                }
              </div>
              <div class="health-section">
                <p class="health-section-title">
                  ${strings.idleWorktreesTitle} <span class="muted tabular">${idleWorktrees}</span>
                </p>
                ${
                  health && health.idleList.length
                    ? html`<ul class="health-list">
                        ${health.idleList.map(
                          (wt) =>
                            html`<li>
                              <button
                                class="health-row"
                                title=${wt.path ? `${wt.path}\n${strings.openWorkspace}` : strings.openWorkspace}
                                onClick=${() => onOpenWorkspace(wt.worktreeId, wt.host)}
                              >
                                <span class="health-row-main">
                                  <span class="health-row-title clamp1">
                                    ${wt.repo}${wt.branch ? ` / ${wt.branch}` : ` · ${wt.name}`}
                                  </span>
                                  <span class="health-row-sub clamp1 muted">
                                    ${[wt.bot, wt.host, wt.path].filter(Boolean).join(' · ') || wt.name}
                                  </span>
                                </span>
                                ${
                                  wt.lastActivityAt
                                    ? html`<span class="muted tabular health-age"
                                        >${strings.idleSince(ageLabel(wt.lastActivityAt, now))}</span
                                      >`
                                    : null
                                }
                              </button>
                            </li>`
                        )}
                      </ul>`
                    : html`<p class="muted health-empty">${strings.noIdleWorktrees}</p>`
                }
              </div>
            </div>
          </div>`
        : null
    }
  </section>`
}
