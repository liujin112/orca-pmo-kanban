// PMO Briefing & Proposals Tab (`PMO` / `提案`) and wide `.pmoboard` collapsible PMO bar.
// Structured around 3 executive questions in narrow sidebars (320px) and responsive grids in wide views:
// 1. In Progress ("how active mainlines are doing")
// 2. Next Steps & Watchlist ("what still needs attention after completion")
// 3. Dispatchable Tasks (shown only when proposals exist, with 4-second undo dispatch)
import { html, useState } from '../vendor/preact.mjs'
import { ageLabel, whenLabel } from '../items'
import { t } from '../i18n'
import { followUpDismissKey, isFollowUpDismissed } from '../proposals'
import type { PmoDispatchedRecord, PmoFollowUpItem, PmoProgressItem, PmoProposal, ProposalsPayload } from '../protocol'
import type { DeliveryState } from './answer-queue'

function formatGeneratedAt(iso: string, now: number): string {
  const parsed = Date.parse(iso)
  if (!Number.isFinite(parsed)) return iso
  return now - parsed < 7 * 86_400_000 ? ageLabel(parsed, now) : whenLabel(parsed, now)
}

function ChatIcon() {
  return html`<svg
    class="icon"
    width="13"
    height="13"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path
      d="M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z"
    />
  </svg>`
}

function CheckIcon() {
  return html`<svg
    class="icon"
    width="12"
    height="12"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2.4"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M20 6 9 17l-5-5" />
  </svg>`
}

function DismissIcon() {
  return html`<svg
    class="icon"
    width="12"
    height="12"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2.2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M18 6 6 18" />
    <path d="m6 6 12 12" />
  </svg>`
}

function ProgressCard({ item, onOpenBotChat }: { item: PmoProgressItem; onOpenBotChat: (bot: string) => void }) {
  const strings = t().panel.pmo
  return html`<article class=${`pmo-card pmo-progress-card st-${item.status}`}>
    <div class="pmo-progress-head">
      <span class=${`pmo-tag st-${item.status}`}>
        <span class="pmo-status-dot" aria-hidden="true"></span>
        <span>${strings.progressStatus[item.status]}</span>
      </span>
      <h4 class="pmo-progress-title clamp1" title=${item.mainline}>${item.mainline}</h4>
      ${
        item.bot
          ? html`<button
              type="button"
              class="pmo-tag bot clickable"
              title=${strings.openBotChat(item.bot)}
              aria-label=${strings.openBotChat(item.bot)}
              onClick=${() => onOpenBotChat(item.bot!)}
            >
              <span class="pmo-tag-text">${item.bot}</span>
            </button>`
          : null
      }
    </div>
    <p class="pmo-brief-text">${item.summary}</p>
  </article>`
}

function FollowUpCard({
  item,
  onDismiss,
  onOpenBotChat
}: {
  item: PmoFollowUpItem
  onDismiss: () => void
  onOpenBotChat: (bot: string) => void
}) {
  const strings = t().panel.pmo
  return html`<article class=${`pmo-card pmo-followup-card kind-${item.kind}`}>
    <div class="pmo-followup-top">
      <div class="pmo-card-meta">
        <span class=${`pmo-tag kind-${item.kind}`}>${item.kind === 'next' ? strings.nextTag : strings.watchTag}</span>
        ${
          item.bot
            ? html`<button
                type="button"
                class="pmo-tag bot clickable"
                title=${strings.openBotChat(item.bot)}
                aria-label=${strings.openBotChat(item.bot)}
                onClick=${() => onOpenBotChat(item.bot!)}
              >
                <span class="pmo-tag-text">${item.bot}</span>
              </button>`
            : null
        }
        ${
          item.source
            ? html`<span class="pmo-tag source" title=${item.source}>
                <span class="pmo-tag-text">${item.source}</span>
              </span>`
            : null
        }
      </div>
      <div class="pmo-followup-actions">
        ${
          item.bot
            ? html`<button
                type="button"
                class="icon-button small"
                title=${strings.openBotChat(item.bot)}
                aria-label=${strings.openBotChat(item.bot)}
                onClick=${() => onOpenBotChat(item.bot!)}
              >
                <${ChatIcon} />
              </button>`
            : null
        }
        <button
          type="button"
          class="icon-button small"
          title=${strings.dismissFollowUp}
          aria-label=${strings.dismissFollowUp}
          onClick=${onDismiss}
        >
          <${DismissIcon} />
        </button>
      </div>
    </div>
    <h4 class="pmo-card-title clamp2" title=${item.title}>${item.title}</h4>
    ${item.detail ? html`<p class="pmo-brief-text">${item.detail}</p>` : null}
  </article>`
}

function ProposalCard({
  proposal,
  dispatched,
  deliveryState,
  now,
  onDispatch,
  onUndoDispatch,
  onSendNowDispatch,
  onDismiss,
  onOpenBotChat
}: {
  proposal: PmoProposal
  dispatched: PmoDispatchedRecord | undefined
  deliveryState: DeliveryState | undefined
  now: number
  onDispatch: () => void
  onUndoDispatch: () => void
  onSendNowDispatch: () => void
  onDismiss: () => void
  onOpenBotChat: () => void
}) {
  const [promptOpen, setPromptOpen] = useState(false)
  const strings = t().panel.pmo
  const panelStrings = t().panel
  const isDispatched = Boolean(dispatched) || deliveryState === 'sent'
  const failed = deliveryState && typeof deliveryState === 'object' ? deliveryState.error : null

  return html`<article class=${`pmo-card${isDispatched ? ' is-dispatched' : ''}`}>
    <div class="pmo-card-head">
      <h4 class="pmo-card-title clamp2" title=${proposal.title}>${proposal.title}</h4>
    </div>
    <div class="pmo-card-meta">
      <button
        type="button"
        class="pmo-tag bot clickable"
        title=${strings.openBotChat(proposal.bot)}
        aria-label=${strings.openBotChat(proposal.bot)}
        onClick=${onOpenBotChat}
      >
        <span class="pmo-tag-text">${proposal.bot}</span>
      </button>
      <span class=${`pmo-tag ${proposal.usesGpu ? 'gpu' : 'cpu'}`}>
        ${proposal.usesGpu ? strings.gpuTag : strings.cpuTag}
      </span>
      ${
        proposal.eta
          ? html`<span class="pmo-tag eta tabular" title=${proposal.eta}>
              <span class="pmo-tag-text">${proposal.eta}</span>
            </span>`
          : null
      }
    </div>
    ${
      proposal.rationale
        ? html`<p class="pmo-line pmo-rationale clamp2" title=${proposal.rationale}>
            <span class="pmo-k">${strings.rationaleLabel}:</span> ${proposal.rationale}
          </p>`
        : null
    }
    ${
      proposal.goal
        ? html`<p class="pmo-line clamp2" title=${proposal.goal}>
            <span class="pmo-k">${strings.goalLabel}:</span> ${proposal.goal}
          </p>`
        : null
    }
    ${
      proposal.deliverable
        ? html`<p class="pmo-line clamp1" title=${proposal.deliverable}>
            <span class="pmo-k">${strings.deliverableLabel}:</span> ${proposal.deliverable}
          </p>`
        : null
    }

    <button class="link pmo-prompt-toggle" aria-expanded=${promptOpen} onClick=${() => setPromptOpen(!promptOpen)}>
      ${promptOpen ? strings.hidePrompt : strings.previewPrompt}
    </button>
    ${promptOpen ? html`<pre class="pmo-prompt-pre">${proposal.prompt}</pre>` : null}
    ${failed ? html`<p class="note error pmo-err" role="alert">${strings.dispatchFailed}: ${failed}</p>` : null}

    <div class="pmo-actions">
      ${
        isDispatched
          ? html`<span class="pmo-dispatched-badge">
              <${CheckIcon} />
              ${dispatched ? strings.dispatchedAt(whenLabel(dispatched.at, now)) : strings.dispatched}
            </span>`
          : deliveryState === 'pending'
            ? html`<div class="pmo-undo-bar" role="status">
                <span class="pmo-undo-text">${strings.dispatchPending}</span>
                <button class="answer compact" onClick=${onUndoDispatch}>${panelStrings.undo}</button>
                <button class="quiet compact" onClick=${onSendNowDispatch}>${strings.dispatchNow}</button>
              </div>`
            : deliveryState === 'sending'
              ? html`<span class="pmo-status muted" role="status">${strings.dispatching}</span>`
              : html`<button class="answer compact" onClick=${onDispatch}>
                    ${failed ? strings.retry : strings.dispatch}
                  </button>
                  <button class="quiet compact" onClick=${onDismiss}>${strings.dismiss}</button>`
      }
      <button
        type="button"
        class="icon-button small pmo-chat-btn"
        title=${strings.openBotChat(proposal.bot)}
        aria-label=${strings.openBotChat(proposal.bot)}
        onClick=${onOpenBotChat}
      >
        <${ChatIcon} />
      </button>
    </div>
  </article>`
}

export function PmoView({
  payload,
  loading,
  now: displayNow,
  deliveryMap,
  isWide = false,
  onDispatch,
  onUndoDispatch,
  onSendNowDispatch,
  onDismiss,
  onRestore,
  onOpenBotChat
}: {
  payload: ProposalsPayload | null
  loading: boolean
  now?: number
  deliveryMap: ReadonlyMap<string, DeliveryState>
  isWide?: boolean
  onDispatch: (proposal: PmoProposal) => void
  onUndoDispatch: (id: string) => void
  onSendNowDispatch: (id: string) => void
  onDismiss: (id: string) => void
  onRestore: (id: string) => void
  onOpenBotChat: (bot: string) => void
}) {
  const [dismissedOpen, setDismissedOpen] = useState(false)
  const strings = t().panel.pmo
  const now = Math.max(payload?.loadedAt ?? 0, displayNow ?? 0) || Date.now()
  const feed = payload?.feed ?? null
  const dispatched = payload?.dispatched ?? {}
  const dismissedSet = new Set(payload?.dismissed ?? [])

  if (loading && !payload) {
    return html`<div class="pmo-wrap">
      <div class="skeleton small" role="status" aria-label=${strings.loading}></div>
      <div class="skeleton"></div>
    </div>`
  }

  if (!feed) {
    return html`<div class="pmo-wrap">
      ${payload?.error ? html`<div class="notice danger" role="alert">${payload.error}</div>` : null}
      <div class="empty pmo-empty">
        <strong>${strings.emptyTitle}</strong>
        <span class="muted pmo-empty-hint">${strings.emptyHint}</span>
        <pre class="pmo-example-pre">
${`\`\`\`pmo-proposals
{
  "version": 1,
  "generatedAt": "2026-01-15T17:30:00Z",
  "windowLabel": "Evening Briefing",
  "alerts": [],
  "inProgress": [{
    "id": "m1", "mainline": "Data Pipeline",
    "status": "on_track", "bot": "data-bot",
    "summary": "Batch run 2/3 finished with clean metrics."
  }],
  "followUps": [{
    "id": "f1", "kind": "next", "bot": "research-bot",
    "source": "After #42 completed",
    "title": "Review ablation table before release",
    "detail": "Confirm final numbers and sign off."
  }],
  "proposals": []
}
\`\`\``}</pre>
      </div>
    </div>`
  }

  const inProgress = feed.inProgress ?? []
  const allFollowUps = feed.followUps ?? []
  const activeFollowUps = allFollowUps.filter((item) => !isFollowUpDismissed(item.id, dismissedSet))
  const dismissedFollowUps = allFollowUps.filter((item) => isFollowUpDismissed(item.id, dismissedSet))

  const activeProposals = feed.proposals.filter((proposal) => !dismissedSet.has(proposal.id))
  const dismissedProposals = feed.proposals.filter((proposal) => dismissedSet.has(proposal.id))
  const gpuProposals = activeProposals.filter((proposal) => proposal.category === 'gpu')
  const cpuProposals = activeProposals.filter((proposal) => proposal.category === 'cpu')
  const showProposalSubgroups = gpuProposals.length > 0 && cpuProposals.length > 0

  const totalDismissed = dismissedFollowUps.length + dismissedProposals.length
  const hasVisibleContent =
    feed.alerts.length > 0 || inProgress.length > 0 || activeFollowUps.length > 0 || activeProposals.length > 0

  const sourceLabel =
    feed.source === 'item' && feed.sourceRef
      ? strings.sourceItem(feed.sourceRef)
      : feed.source === 'file'
        ? strings.sourceFile
        : null

  const renderProposalGrid = (items: PmoProposal[]) =>
    html`<div class=${`pmo-grid${isWide ? ' wide' : ''}`}>
      ${items.map(
        (proposal) =>
          html`<${ProposalCard}
            key=${proposal.id}
            proposal=${proposal}
            dispatched=${dispatched[proposal.id]}
            deliveryState=${deliveryMap.get(proposal.id)}
            now=${now}
            onDispatch=${() => onDispatch(proposal)}
            onUndoDispatch=${() => onUndoDispatch(proposal.id)}
            onSendNowDispatch=${() => onSendNowDispatch(proposal.id)}
            onDismiss=${() => onDismiss(proposal.id)}
            onOpenBotChat=${() => onOpenBotChat(proposal.bot)}
          />`
      )}
    </div>`

  const renderProposalGroup = (title: string, items: PmoProposal[], tone: 'gpu' | 'cpu') =>
    items.length
      ? html`<div class="pmo-group">
          <div class="pmo-group-head">
            <span class=${`pmo-group-dot ${tone}`}></span>
            <span class="pmo-group-title">${title}</span>
            <span class="muted tabular">${items.length}</span>
          </div>
          ${renderProposalGrid(items)}
        </div>`
      : null

  return html`<div class="pmo-wrap">
    <header class="pmo-head">
      <div class="pmo-head-top">
        <strong class="pmo-window clamp1">${feed.windowLabel ?? strings.defaultTitle}</strong>
        <span class="muted tabular pmo-time">${strings.updatedAgo(formatGeneratedAt(feed.generatedAt, now))}</span>
      </div>
      ${
        feed.summary || sourceLabel
          ? html`<p class="pmo-summary muted">
              ${feed.summary ?? ''}${feed.summary && sourceLabel ? ' · ' : ''}${
                sourceLabel ? html`<span class="pmo-source">${sourceLabel}</span>` : null
              }
            </p>`
          : null
      }
    </header>

    ${payload?.error ? html`<div class="notice danger" role="alert">${payload.error}</div>` : null}
    ${
      feed.alerts.length
        ? html`<div class="pmo-alerts" role="region">
            ${feed.alerts.map(
              (alert, idx) =>
                html`<div class=${`pmo-alert level-${alert.level}`} key=${idx}>
                  <span class="pmo-alert-dot" aria-hidden="true"></span>
                  <span>${alert.text}</span>
                </div>`
            )}
          </div>`
        : null
    }
    ${
      inProgress.length > 0
        ? html`<section class="pmo-section">
            <div class="pmo-section-head">
              <span class="pmo-section-title">${strings.inProgressHeading}</span>
              <span class="pmo-section-count tabular">${inProgress.length}</span>
            </div>
            <div class=${`pmo-grid${isWide ? ' wide' : ''}`}>
              ${inProgress.map(
                (item) => html`<${ProgressCard} key=${item.id} item=${item} onOpenBotChat=${onOpenBotChat} />`
              )}
            </div>
          </section>`
        : null
    }
    ${
      activeFollowUps.length > 0
        ? html`<section class="pmo-section">
            <div class="pmo-section-head">
              <span class="pmo-section-title">${strings.followUpsHeading}</span>
              <span class="pmo-section-count tabular">${activeFollowUps.length}</span>
            </div>
            <div class=${`pmo-grid${isWide ? ' wide' : ''}`}>
              ${activeFollowUps.map(
                (item) =>
                  html`<${FollowUpCard}
                    key=${item.id}
                    item=${item}
                    onDismiss=${() => onDismiss(followUpDismissKey(item.id))}
                    onOpenBotChat=${onOpenBotChat}
                  />`
              )}
            </div>
          </section>`
        : null
    }
    ${
      activeProposals.length > 0
        ? html`<section class="pmo-section">
            <div class="pmo-section-head">
              <span class="pmo-section-title">${strings.proposalsHeading}</span>
              <span class="pmo-section-count tabular">${activeProposals.length}</span>
            </div>
            ${
              showProposalSubgroups
                ? html`${renderProposalGroup(strings.gpuGroup, gpuProposals, 'gpu')}
                  ${renderProposalGroup(strings.cpuGroup, cpuProposals, 'cpu')}`
                : renderProposalGrid(activeProposals)
            }
          </section>`
        : null
    }
    ${
      !hasVisibleContent
        ? html`<div class="empty pmo-empty">
            <strong>${strings.emptyAllHandled}</strong>
          </div>`
        : null
    }
    ${
      totalDismissed > 0
        ? html`<section class="pmo-dismissed">
            <button class="group-head" aria-expanded=${dismissedOpen} onClick=${() => setDismissedOpen(!dismissedOpen)}>
              <span class="muted">${strings.dismissedCount(totalDismissed)}</span>
            </button>
            ${
              dismissedOpen
                ? html`<ul class="pmo-dismissed-list">
                    ${dismissedFollowUps.map(
                      (item) =>
                        html`<li key=${followUpDismissKey(item.id)} class="pmo-dismissed-row">
                          <span class="clamp1">${item.title}</span>
                          ${item.bot ? html`<span class="muted">${item.bot}</span>` : null}
                          <button
                            class="link"
                            onClick=${() =>
                              onRestore(
                                dismissedSet.has(followUpDismissKey(item.id)) ? followUpDismissKey(item.id) : item.id
                              )}
                          >
                            ${strings.restore}
                          </button>
                        </li>`
                    )}
                    ${dismissedProposals.map(
                      (proposal) =>
                        html`<li key=${proposal.id} class="pmo-dismissed-row">
                          <span class="clamp1">${proposal.title}</span>
                          <span class="muted">${proposal.bot}</span>
                          <button class="link" onClick=${() => onRestore(proposal.id)}>${strings.restore}</button>
                        </li>`
                    )}
                  </ul>`
                : null
            }
          </section>`
        : null
    }
  </div>`
}

/** Slim collapsible PMO briefing bar displayed above wide `.pmoboard` Kanban views. */
export function PmoWideBar({
  payload,
  now: displayNow,
  deliveryMap,
  onOpenPmoTab,
  onDispatch,
  onUndoDispatch,
  onSendNowDispatch,
  onDismiss,
  onOpenBotChat
}: {
  payload: ProposalsPayload | null
  now?: number
  deliveryMap: ReadonlyMap<string, DeliveryState>
  onOpenPmoTab: () => void
  onDispatch: (proposal: PmoProposal) => void
  onUndoDispatch: (id: string) => void
  onSendNowDispatch: (id: string) => void
  onDismiss: (id: string) => void
  onOpenBotChat: (bot: string) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const feed = payload?.feed
  if (!feed) return null
  const dismissedSet = new Set(payload?.dismissed ?? [])
  const dispatched = payload?.dispatched ?? {}
  const inProgress = feed.inProgress ?? []
  const activeFollowUps = (feed.followUps ?? []).filter((item) => !isFollowUpDismissed(item.id, dismissedSet))
  const pendingProposals = feed.proposals.filter(
    (proposal) => !dismissedSet.has(proposal.id) && !dispatched[proposal.id]
  )
  if (!pendingProposals.length && !activeFollowUps.length && !inProgress.length && !feed.alerts.length) return null
  const strings = t().panel.pmo
  const now = Math.max(payload?.loadedAt ?? 0, displayNow ?? 0) || Date.now()

  return html`<section class="pmo-wide-bar">
    <div class="pmo-wide-head">
      <button class="pmo-wide-toggle" aria-expanded=${expanded} onClick=${() => setExpanded(!expanded)}>
        <span class="pmo-group-dot cpu"></span>
        <span class="pmo-wide-title">
          ${strings.wideBarBriefing(
            pendingProposals.length,
            activeFollowUps.length,
            inProgress.length,
            feed.windowLabel ?? strings.defaultTitle
          )}
        </span>
        ${feed.alerts.length ? html`<span class="sbadge needs tabular">${feed.alerts.length}!</span>` : null}
        <span class="micro-caret">${expanded ? '▴' : '▾'}</span>
      </button>
      <button class="link" onClick=${onOpenPmoTab}>${strings.openTab}</button>
    </div>
    ${
      expanded
        ? html`<div class="pmo-wide-body">
            ${
              feed.alerts.length
                ? html`<div class="pmo-alerts">
                    ${feed.alerts.map(
                      (alert, idx) =>
                        html`<div class=${`pmo-alert level-${alert.level}`} key=${idx}>
                          <span class="pmo-alert-dot" aria-hidden="true"></span>
                          <span>${alert.text}</span>
                        </div>`
                    )}
                  </div>`
                : null
            }
            ${
              inProgress.length > 0
                ? html`<div class="pmo-section">
                    <div class="pmo-section-head">
                      <span class="pmo-section-title">${strings.inProgressHeading}</span>
                      <span class="pmo-section-count tabular">${inProgress.length}</span>
                    </div>
                    <div class="pmo-grid wide">
                      ${inProgress.map(
                        (item) => html`<${ProgressCard} key=${item.id} item=${item} onOpenBotChat=${onOpenBotChat} />`
                      )}
                    </div>
                  </div>`
                : null
            }
            ${
              activeFollowUps.length > 0
                ? html`<div class="pmo-section">
                    <div class="pmo-section-head">
                      <span class="pmo-section-title">${strings.followUpsHeading}</span>
                      <span class="pmo-section-count tabular">${activeFollowUps.length}</span>
                    </div>
                    <div class="pmo-grid wide">
                      ${activeFollowUps.map(
                        (item) =>
                          html`<${FollowUpCard}
                            key=${item.id}
                            item=${item}
                            onDismiss=${() => onDismiss(followUpDismissKey(item.id))}
                            onOpenBotChat=${onOpenBotChat}
                          />`
                      )}
                    </div>
                  </div>`
                : null
            }
            ${
              pendingProposals.length > 0
                ? html`<div class="pmo-section">
                    <div class="pmo-section-head">
                      <span class="pmo-section-title">${strings.proposalsHeading}</span>
                      <span class="pmo-section-count tabular">${pendingProposals.length}</span>
                    </div>
                    <div class="pmo-grid wide">
                      ${pendingProposals.map(
                        (proposal) =>
                          html`<${ProposalCard}
                            key=${proposal.id}
                            proposal=${proposal}
                            dispatched=${dispatched[proposal.id]}
                            deliveryState=${deliveryMap.get(proposal.id)}
                            now=${now}
                            onDispatch=${() => onDispatch(proposal)}
                            onUndoDispatch=${() => onUndoDispatch(proposal.id)}
                            onSendNowDispatch=${() => onSendNowDispatch(proposal.id)}
                            onDismiss=${() => onDismiss(proposal.id)}
                            onOpenBotChat=${() => onOpenBotChat(proposal.bot)}
                          />`
                      )}
                    </div>
                  </div>`
                : null
            }
          </div>`
        : null
    }
  </section>`
}
