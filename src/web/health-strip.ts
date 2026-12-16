// Compact Workspace & Worker Health Strip with click-to-expand popover listing active workers
// and idle worktrees so the user can spot running agents and stale worktrees immediately.
import { html, useState } from '../vendor/preact.mjs'
import { ageLabel } from '../items'
import { t } from '../i18n'
import type { WorkspaceHealth } from '../protocol'

export function HealthStrip({
  health,
  healthLoading = false,
  needsYouCount,
  doneCount,
  doneWindowDays,
  doneLoading = false,
  doneLoaded = false,
  showDone,
  onToggleDone,
  onOpenWorkspace
}: {
  health: WorkspaceHealth | undefined
  healthLoading?: boolean
  needsYouCount: number
  doneCount: number
  doneWindowDays: number
  doneLoading?: boolean
  doneLoaded?: boolean
  showDone: boolean
  onToggleDone: () => void
  onOpenWorkspace: (workspaceId: string, host: string | null) => void
}) {
  const [drawerOpen, setDrawerOpen] = useState(false)
  const strings = t().panel.health
  const now = health?.loadedAt ?? Date.now()
  const activeWorkers = health?.activeWorkers ?? 0
  const idleWorktrees = health?.idleWorktrees ?? 0
  const pendingInitialHealth = healthLoading && !health
  const pendingInitialDone = doneLoading && !doneLoaded

  return html`<section class="health-wrap" aria-label=${strings.stripLabel}>
    <div class="health-strip">
      ${
        pendingInitialHealth
          ? html`<span class="health-pill static loading" role="status">
              <span class="health-dot loading"></span>
              <span>${strings.loading}</span>
            </span>`
          : html`<button
                class=${`health-pill${activeWorkers > 0 ? ' active' : ''}${healthLoading ? ' loading' : ''}`}
                aria-expanded=${drawerOpen}
                onClick=${() => setDrawerOpen(!drawerOpen)}
              >
                <span
                  class=${`health-dot${activeWorkers > 0 ? ' working' : ''}${healthLoading ? ' loading' : ''}`}
                ></span>
                <span class="tabular">${strings.working(activeWorkers)}</span>
              </button>
              <button
                class=${`health-pill${idleWorktrees > 0 ? ' warn' : ''}${healthLoading ? ' loading' : ''}`}
                aria-expanded=${drawerOpen}
                onClick=${() => setDrawerOpen(!drawerOpen)}
              >
                <span class=${`health-dot${idleWorktrees > 0 ? ' idle' : ''}${healthLoading ? ' loading' : ''}`}></span>
                <span class="tabular">${strings.idle(idleWorktrees)}</span>
              </button>`
      }
      <span class=${`health-pill static${needsYouCount > 0 ? ' needs' : ''}`}>
        <span class=${`health-dot${needsYouCount > 0 ? ' needs' : ''}`}></span>
        <span class="tabular">${strings.needsYou(needsYouCount)}</span>
      </span>
      ${
        doneWindowDays > 0
          ? html`<button
              class=${`health-pill done-toggle${showDone ? ' on' : ''}${doneLoading ? ' loading' : ''}`}
              aria-pressed=${showDone}
              onClick=${onToggleDone}
            >
              <span class=${`health-dot done${doneLoading ? ' loading' : ''}`}></span>
              <span class="tabular">
                ${pendingInitialDone ? t().panel.doneLoadingPill(doneWindowDays) : t().doneCount(doneCount, doneWindowDays)}
              </span>
            </button>`
          : null
      }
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
