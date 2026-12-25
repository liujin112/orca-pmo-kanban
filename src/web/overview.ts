import { html, useEffect, useRef, useState } from '../vendor/preact.mjs'
import { t } from '../i18n'
import {
  ARK_MAX_AGE,
  byCost,
  dayAt,
  idle,
  running,
  type Overview,
  type OverviewBot,
  type OverviewWorker,
  type Usage
} from '../overview'

function TreeIcon({ bot = false }: { bot?: boolean }) {
  return html`<svg
    viewBox="0 0 24 24"
    width="22"
    height="22"
    aria-hidden="true"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linejoin="round"
    stroke-linecap="round"
    fill="none"
  >
    ${
      bot
        ? html`<path d="M12 3v3m-2-3h4M2 11v4m20-4v4M9 12v2m6-2v2" /><rect x="5" y="6" width="14" height="14" rx="4" />`
        : html`<rect x="9" y="2" width="6" height="6" rx="1.5" /><path d="M12 8v4M5 16v-4h14v4" /><rect
              x="2"
              y="16"
              width="6"
              height="6"
              rx="1.5"
            /><rect x="16" y="16" width="6" height="6" rx="1.5" />`
    }
  </svg>`
}

const number = (n?: number | null) => (n == null ? '—' : n.toLocaleString(t().locale))
function money(amount?: number | null) {
  if (amount == null) return '—'
  if (amount > 0 && amount < 0.0001) return '<$0.0001'
  return (
    '$' + amount.toLocaleString(t().locale, { minimumFractionDigits: 2, maximumFractionDigits: amount < 0.01 ? 4 : 2 })
  )
}
const cost = (u?: Usage | null) => (u?.costKind === 'estimate' ? t().overview.estimate + ' ' : '') + money(u?.costUsd)
function tokens(u?: Usage | null) {
  const s = t().overview
  return number(u?.tokens) + (u?.coverage === 'partial' ? ' · ' + s.partial : '')
}
function usage(u?: Usage | null) {
  const s = t().overview
  return [
    number(u?.tokens) + ' ' + s.tokens,
    u?.costUsd != null ? cost(u) : null,
    u?.coverage === 'partial' ? s.partial : null
  ]
    .filter(Boolean)
    .join(' · ')
}

function duration(w: OverviewWorker, now: number) {
  const end = w.finishedAt ?? (w.state === 'running' || w.state === 'waiting' ? now : null)
  if (!w.startedAt || !end || end < w.startedAt) return '—'
  const m = Math.floor((end - w.startedAt) / 60000)
  return m < 1 ? '<1m' : m < 60 ? m + 'm' : Math.floor(m / 60) + 'h ' + (m % 60) + 'm'
}

function WorkerCard({ worker: w, now, expired }: { worker: OverviewWorker; now: number; expired: boolean }) {
  const s = t().overview
  const [detail, setDetail] = useState(false)
  const [result, setResult] = useState<'ready' | 'opening' | 'failed'>('ready')
  const open = async () => {
    if (result === 'opening') return
    setResult('opening')
    const reply = await orca.plugin.request('overview.open', { key: w.key }).catch(() => null)
    setResult(reply?.opened ? 'ready' : 'failed')
  }
  const host = w.host === 'local' ? s.local : (w.host ?? s.unknown)
  const title = w.title ?? s.untitled
  const model = [w.agent, w.model ?? s.model + ' —'].filter(Boolean).join(' · ')
  const progress = w.progress ?? s.noNote
  const age = (w.stateClock ? s.current : s.duration) + ' ' + duration(w, now)
  const updated = w.progressAt ? s.ago + ' ' + new Date(w.progressAt).toLocaleString(t().locale) : null
  const start = w.startedAt && !w.stateClock ? s.start + ' ' + new Date(w.startedAt).toLocaleString(t().locale) : null
  const cumulative = !expired && w.usage?.scope === 'worker'
  const used = usage(expired ? null : w.usage)
  const more = [model, host, age, start, updated, cumulative ? null : s.today + ' ' + used].filter(Boolean).join(' · ')
  return html`<article class=${`ov-leaf ov-${w.state}${detail ? ' expanded' : ''}`}>
    <button
      class="ov-task"
      onClick=${open}
      aria-busy=${result === 'opening'}
      aria-label=${s.open + ' · ' + title}
      title=${[s.open, title, progress, more].join('\n')}
    >
      <span class="ov-task-head"
        ><span class="ov-state"><i />${s.status[w.state]}</span><b>${title}</b></span
      >
      <span class="ov-note">${progress}</span>
      <span class="ov-meta"><span class="ov-tag">${model}</span><span>${age}</span></span>
      ${!expired && !cumulative ? html`<span class="ov-spend">${s.today} ${used}</span>` : null}
    </button>
    <button
      class="ov-toggle"
      aria-expanded=${detail}
      title=${s.details}
      aria-label=${s.details}
      onClick=${() => setDetail(!detail)}
    >
      <span class="ov-arrow" />
    </button>
    ${detail ? html`<div class="ov-detail">${more}<button onClick=${open}>${s.open} ↗</button></div>` : null}
    ${cumulative ? html`<div class="ov-worker-total"><span>${s.workerTotal}</span><b>${used}</b></div>` : null}
    ${result === 'failed' ? html`<div class="ov-error" role="alert">${s.noTarget}</div>` : null}
  </article>`
}

type Options = { active: boolean; costFirst: boolean; now: number; expired: boolean }
function Branch({ bot: b, options }: { bot: OverviewBot; options: Options }) {
  const s = t().overview
  const { active, costFirst, now, expired } = options
  const [expanded, setExpanded] = useState(!idle(b))
  const [history, setHistory] = useState(false)
  const visible = b.workers.filter((w) => !active || w.state === 'running')
  if (costFirst && !expired) visible.sort(byCost)
  const current = visible.filter((w) => w.state !== 'done')
  const old = visible.filter((w) => w.state === 'done')
  const row = (w: OverviewWorker) => html`<${WorkerCard} key=${w.key} worker=${w} now=${now} expired=${expired} />`
  const count = running(b)
  const mode = count
    ? 'running'
    : b.main === 'failed' || b.workers.some((w) => w.state === 'failed')
      ? 'failed'
      : b.main === 'waiting' || b.workers.some((w) => w.state === 'waiting')
        ? 'waiting'
        : b.main
  const u = expired ? null : b.usage
  const host = b.host === 'local' ? s.local : b.host
  const main = [s.main, s.status[b.main], b.actualAgents.length ? s.actual + ' ' + b.actualAgents.join(', ') : null]
    .filter(Boolean)
    .join(' · ')
  const usageTitle = [
    s.direct + ' ' + number(u?.directTokens),
    'Worker ' + s.total + ' ' + number(u?.workerTokens)
  ].join(' · ')
  return html`<section class=${`ov-bot ov-${mode}`}>
    <button
      class="ov-parent"
      aria-expanded=${expanded}
      onClick=${() => setExpanded(!expanded)}
      title=${[b.name, main, usageTitle].join('\n')}
    >
      <span class="ov-symbol"><${TreeIcon} bot /></span>
      <span class="ov-name"><b>${b.name}</b><span>${host} · ${s.default} ${b.defaultAgent ?? '—'}</span></span>
      <span class="ov-count">${b.partial && !count ? '—' : count} ${s.active}</span>
      <span class="ov-arrow" />
      <span class="ov-bottom">
        <span>${s.today} ${number(u?.rounds)} ${s.rounds} · ${usage(u)}</span>
        ${b.main !== 'done' ? html`<span>${main}</span>` : null}
      </span>
      ${expanded && (u?.directTokens != null || u?.workerTokens != null) ? html`<span class="ov-bottom ov-breakdown">${usageTitle}</span>` : null}
    </button>
    ${
      expanded
        ? html`<div class="ov-children">
            ${current.map(row)}
            ${
              old.length
                ? html`<button class="ov-fold" aria-expanded=${history} onClick=${() => setHistory(!history)}>
                    ${s.history} · ${old.length}<span class="ov-arrow" />
                  </button>`
                : null
            }
            ${history ? old.map(row) : null}
            ${!visible.length ? html`<div class="ov-empty">${b.partial ? s.status.unknown : active ? s.noActive : s.none}</div>` : null}
          </div>`
        : null
    }
  </section>`
}

function Hub({ data, expired }: { data: Overview; expired: boolean }) {
  const s = t().overview
  const [open, setOpen] = useState(true)
  const count = data.bots.reduce((sum, b) => sum + running(b), 0)
  const partial = data.partial || data.bots.some((b) => b.partial)
  const u = expired ? null : data.ark
  const local = u?.local.tokens,
    remote = u?.devbox.tokens,
    total = u?.total.tokens
  const split = local != null && remote != null && total && local + remote === total ? (100 * local) / total : null
  const status = data.arkState === 'ready' ? 'stale' : data.arkState
  return html`<div class="ov-hub">
    <button class="ov-root" aria-expanded=${open} onClick=${() => setOpen(!open)}>
      <span class="ov-symbol"><${TreeIcon} /></span>
      <span class="ov-name"
        ><b>${s.mine}</b
        ><span
          >${s.summary(data.partial && !data.bots.length ? '—' : data.bots.length, partial && !count ? '—' : count)}</span
        ></span
      >
      <span class="ov-quota">${s.quota} <span>${money(u?.remainingUsd)}</span></span
      ><span class="ov-arrow" />
    </button>
    ${
      open
        ? html`<div class="ov-usage">
            <div class="ov-line">
              <b>${s.today} ${s.tokens} ${s.total}　${tokens(u?.total)}</b><span>${s.cost} ${cost(u?.total)}</span>
            </div>
            ${split !== null ? html`<div class="ov-bar"><span style=${{ width: split + '%' }} /></div>` : null}
            <div class="ov-line">
              <span class="ov-local">${s.local} ${tokens(u?.local)}</span
              ><span class="ov-remote">${s.remote} ${tokens(u?.devbox)}</span>
            </div>
            ${u ? html`<div class="ov-source"><span>${s.unassigned} ${usage(u.unattributed)}</span><span>${t().time(u.at)} · ${u.timeZone}</span></div>` : html`<div class="ov-source">${s[status]}</div>`}
          </div>`
        : null
    }
  </div>`
}

export function OverviewView({
  compact,
  refresh,
  now,
  children
}: {
  compact: boolean
  refresh: number
  now: number
  children?: unknown
}) {
  const s = t().overview
  const [data, setData] = useState<Overview | null>(null)
  const [failed, setFailed] = useState(false)
  const [active, setActive] = useState(false)
  const [costFirst, setCostFirst] = useState(false)
  const [showIdle, setShowIdle] = useState(false)
  const root = useRef<HTMLElement | null>(null)
  useEffect(() => {
    let disposed = false,
      pending = false
    async function sync(force = false) {
      if (pending || (!force && (document.hidden || !root.current?.clientWidth))) return
      pending = true
      try {
        const next = await orca.plugin.request('board.overview', force ? { force } : undefined, { timeoutMs: 30000 })
        if (!disposed) {
          setData(next)
          setFailed(false)
        }
      } catch {
        if (!disposed) setFailed(true)
      } finally {
        pending = false
      }
    }
    void sync(refresh > 0)
    const wake = () => void sync()
    const timer = setInterval(wake, 30000)
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('focus', wake)
    return () => {
      disposed = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('focus', wake)
    }
  }, [refresh])
  const clock = Math.max(data?.loadedAt ?? 0, now, Date.now())
  const expired = !data?.ark || clock - data.ark.at > ARK_MAX_AGE || dayAt(clock, data.ark.timeZone) !== data.ark.day
  const bots = [...(data?.bots ?? [])]
  if (costFirst && !expired) bots.sort(byCost)
  else bots.sort((a, b) => running(b) - running(a) || Number(idle(a)) - Number(idle(b)))
  const others = bots.filter(idle)
  const shown = bots.filter((b) => (active ? running(b) > 0 || b.main === 'running' : !idle(b)))
  const options = { active, costFirst, now: failed && data ? data.loadedAt : clock, expired }
  const branches = (group: OverviewBot[]) =>
    html`<div class=${`ov-grid ov-n${Math.min(group.length, 3)}`}>
      ${group.map((bot) => html`<${Branch} key=${bot.key} bot=${bot} options=${options} />`)}
    </div>`
  return html`<section ref=${root} class=${`ov${compact ? ' compact' : ''}`}>
    <header class="ov-tools">
      <div class="ov-brand">
        <${TreeIcon} />
        <h2>${s.title}</h2>
        ${data ? html`<time>${t().time(data.loadedAt)} ${s.updated}</time>` : null}
      </div>
      <div class="ov-actions">
        <label><input type="checkbox" checked=${active} onChange=${() => setActive(!active)} />${s.only}</label>
        <select
          aria-label=${s.sort}
          value=${costFirst ? 'cost' : 'activity'}
          onChange=${(e: Event) => setCostFirst((e.target as HTMLSelectElement).value === 'cost')}
        >
          <option value="activity">${s.newest}</option>
          <option value="cost">${s.sort}</option>
        </select>
      </div>
    </header>
    ${children} ${failed ? html`<div class="ov-error" role="alert">${s.offline}</div>` : null}
    ${data?.unreachable.length ? html`<div class="ov-error">${s.unreachable} · ${data.unreachable.join(', ')}</div>` : null}
    ${data?.partial || data?.bots.some((b) => b.partial) ? html`<div class="ov-warn">${s.incomplete}</div>` : null}
    ${
      data
        ? html`<div class="ov-canvas">
            <${Hub} data=${data} expired=${expired} />
            ${shown.length ? branches(shown) : !data.bots.length && !data.partial ? html`<p class="ov-empty">${s.empty}</p>` : active ? html`<p class="ov-empty">${s.noActive}</p>` : null}
            ${
              !active && others.length
                ? html`<div class="ov-idle">
                    <button class="ov-fold" aria-expanded=${showIdle} onClick=${() => setShowIdle(!showIdle)}>
                      ${s.idle} · ${others.length}<span class="ov-arrow" />
                    </button>
                    ${showIdle ? branches(others) : null}
                  </div>`
                : null
            }
          </div>`
        : !failed
          ? html`<div class="ov-empty" role="status">${s.read}</div>`
          : null
    }
    <div class="ov-help">${s.key}</div>
  </section>`
}
