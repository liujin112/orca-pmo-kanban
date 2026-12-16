// PMO Proposals Tab (`PMO` / `提案`) and wide `.pmoboard` collapsible proposals bar.
// Fits cleanly at 320px narrow sidebar width and expands into a crisp two-column grid on wide views.
import { html, useState } from '../vendor/preact.mjs'
import { ageLabel, whenLabel } from '../items'
import { t } from '../i18n'
import type { PmoDispatchedRecord, PmoProposal, ProposalsPayload } from '../protocol'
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
    <div class="pmo-tags">
      <span class="pmo-tag bot">${proposal.bot}</span>
      <span class=${`pmo-tag ${proposal.usesGpu ? 'gpu' : 'cpu'}`}>
        ${proposal.usesGpu ? strings.gpuTag : strings.cpuTag}
      </span>
      ${proposal.eta ? html`<span class="pmo-tag eta tabular">${proposal.eta}</span>` : null}
    </div>
    ${
      proposal.goal
        ? html`<p class="pmo-line clamp1" title=${proposal.goal}>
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
  const now = payload?.loadedAt ?? Date.now()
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
  "generatedAt": "2026-01-01T17:30:00Z",
  "windowLabel": "Tonight Proposals",
  "alerts": [],
  "proposals": [{
    "id": "p1", "category": "cpu", "usesGpu": false,
    "title": "Audit test coverage", "bot": "research-bot",
    "goal": "Find untested edge cases", "eta": "30m",
    "deliverable": "Summary report", "prompt": "..."
  }]
}
\`\`\``}</pre>
      </div>
    </div>`
  }

  const active = feed.proposals.filter((proposal) => !dismissedSet.has(proposal.id))
  const dismissed = feed.proposals.filter((proposal) => dismissedSet.has(proposal.id))
  const gpuProposals = active.filter((proposal) => proposal.category === 'gpu')
  const cpuProposals = active.filter((proposal) => proposal.category === 'cpu')
  const sourceLabel =
    feed.source === 'item' && feed.sourceRef
      ? strings.sourceItem(feed.sourceRef)
      : feed.source === 'file'
        ? strings.sourceFile
        : null

  const renderGroup = (title: string, items: PmoProposal[], tone: 'gpu' | 'cpu') =>
    items.length
      ? html`<section class="pmo-group">
          <div class="pmo-group-head">
            <span class=${`pmo-group-dot ${tone}`}></span>
            <span class="pmo-group-title">${title}</span>
            <span class="muted tabular">${items.length}</span>
          </div>
          <div class=${`pmo-grid${isWide ? ' wide' : ''}`}>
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
          </div>
        </section>`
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
      active.length === 0
        ? html`<div class="empty pmo-empty">
            <strong>${strings.emptyAllHandled}</strong>
          </div>`
        : html`${renderGroup(strings.gpuGroup, gpuProposals, 'gpu')}
          ${renderGroup(strings.cpuGroup, cpuProposals, 'cpu')}`
    }
    ${
      dismissed.length
        ? html`<section class="pmo-dismissed">
            <button class="group-head" aria-expanded=${dismissedOpen} onClick=${() => setDismissedOpen(!dismissedOpen)}>
              <span class="muted">${strings.dismissedCount(dismissed.length)}</span>
            </button>
            ${
              dismissedOpen
                ? html`<ul class="pmo-dismissed-list">
                    ${dismissed.map(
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

/** Slim collapsible PMO bar displayed above wide `.pmoboard` Kanban views when proposals are active. */
export function PmoWideBar({
  payload,
  deliveryMap,
  onOpenPmoTab,
  onDispatch,
  onUndoDispatch,
  onSendNowDispatch,
  onDismiss,
  onOpenBotChat
}: {
  payload: ProposalsPayload | null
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
  const pendingProposals = feed.proposals.filter(
    (proposal) => !dismissedSet.has(proposal.id) && !dispatched[proposal.id]
  )
  if (!pendingProposals.length && !feed.alerts.length) return null
  const strings = t().panel.pmo
  const now = payload?.loadedAt ?? Date.now()

  return html`<section class="pmo-wide-bar">
    <div class="pmo-wide-head">
      <button class="pmo-wide-toggle" aria-expanded=${expanded} onClick=${() => setExpanded(!expanded)}>
        <span class="pmo-group-dot cpu"></span>
        <span class="pmo-wide-title">
          ${strings.wideBarLabel(pendingProposals.length, feed.windowLabel ?? strings.defaultTitle)}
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
  </section>`
}
