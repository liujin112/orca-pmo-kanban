// Orca-native styling using Orca theme CSS variables (`--orca-*`): narrow-sidebar-first
// (300px-380px) layout, and from 680px on (`.is-wide`) status columns that all fit the frame,
// across both dark and light color schemes. The frame is the viewport, so media queries measure the board.
import { OVERVIEW_CSS } from './overview-style'
import { MAX_PX } from './view'

export const STYLES = `
${OVERVIEW_CSS}
:root {
  --surface: var(--orca-card, #171717);
  --canvas: var(--orca-background, #121212);
  --fg: var(--orca-card-foreground, var(--orca-foreground, #f0f0f0));
  --muted-fg: var(--orca-muted-foreground, #acacac);
  --muted: var(--orca-muted, #262626);
  --hover: color-mix(in srgb, var(--orca-accent, #404040) 55%, transparent);
  --border: var(--orca-border, #ffffff14);
  --input: var(--orca-input, #ffffff26);
  --ring: var(--orca-ring, #a1a1a1);
  --destructive: var(--orca-destructive, #ff6568);
  --needs: #f59e0b;
  --progress: #eab308;
  --waiting: #8b93a7;
  --success: #22c55e;
  --fresh: #60a5fa;
  --lane-blue: #3b82f6;
  --lane-emerald: #10b981;
  --lane-violet: #8b5cf6;
  --lane-amber: #f59e0b;
  --lane-rose: #f43f5e;
  --lane-cyan: #06b6d4;
  --lane-slate: #64748b;
  --hover-solid: color-mix(in srgb, var(--orca-accent, #404040) 55%, var(--surface));
  color-scheme: dark;
}
:root.light {
  --needs: #d97706;
  --progress: #ca8a04;
  --waiting: #6b7280;
  --success: #16a34a;
  --fresh: #2563eb;
  color-scheme: light;
}
* { box-sizing: border-box; }
::-webkit-scrollbar { width: 8px; height: 8px; }
::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--muted-fg) 30%, transparent); border: 2px solid transparent; border-radius: 999px; background-clip: padding-box; }
html, body { margin: 0; background: var(--surface); color: var(--fg); overflow-x: hidden; }
html.wide-editor, html.wide-editor body { background: var(--canvas); }
body { font: 12px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; -webkit-font-smoothing: antialiased; }
button, select, input, textarea { font: inherit; color: inherit; }
.icon { flex: none; display: block; }
.muted { color: var(--muted-fg); }
.tabular { font-variant-numeric: tabular-nums; }
.clamp1, .clamp2 { display: -webkit-box; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
.clamp1 { -webkit-line-clamp: 1; }
.clamp2 { -webkit-line-clamp: 2; }

main { padding: 6px 8px 18px; display: flex; flex-direction: column; gap: 6px; min-height: 100vh; }
/* the space below lets the last row scroll clear of what Orca floats over the corner */
main.is-wide { padding: 8px 18px 64px; gap: 10px; max-width: ${MAX_PX}px; margin: 0 auto; }

/* Header: two short rows in a sidebar; a wide frame puts the health pill and the Done switch on the row of the tabs */
.head { display: flex; flex-direction: column; gap: 6px; }
.is-wide .head { flex-flow: row wrap; align-items: center; gap: 6px 8px; padding: 0 2px 6px; border-bottom: 1px solid var(--border); }
.is-wide .head :is(.topbar, .micro-health-wrap, .micro-health-row) { display: contents; }
.is-wide .head .top-tabs { order: 1; }
.is-wide .micro-pill { order: 2; }
.is-wide .micro-health-right { order: 3; }
.is-wide .head .top-actions { order: 4; margin: 0; }
.is-wide .health-drawer { order: 5; flex: 1 0 100%; }

/* Ultra-Compact Single-Row Top Bar (~36px) */
.topbar { display: flex; align-items: center; justify-content: space-between; gap: 4px; height: 34px; min-height: 34px; padding: 0 2px; border-bottom: 1px solid var(--border); }
.top-tabs { display: inline-flex; align-items: center; gap: 2px; min-width: 0; flex: 1; }
.top-tab { display: inline-flex; align-items: center; gap: 4px; height: 26px; padding: 0 7px; border: 0; border-radius: 6px; background: transparent; color: var(--muted-fg); font-size: 11.5px; font-weight: 500; white-space: nowrap; cursor: pointer; }
.top-tab:hover { background: var(--hover); color: var(--fg); }
.top-tab.active { background: var(--muted); color: var(--fg); font-weight: 600; }
.tab-badge { display: inline-flex; align-items: center; justify-content: center; min-width: 15px; height: 15px; padding: 0 4px; border-radius: 999px; background: color-mix(in srgb, var(--fg) 10%, transparent); color: var(--muted-fg); font-size: 10px; font-weight: 600; line-height: 1; }
.tab-badge.needs { background: color-mix(in srgb, var(--needs) 24%, transparent); color: var(--needs); }
.tab-badge.accent { background: color-mix(in srgb, var(--fresh) 24%, transparent); color: var(--fresh); }
.top-actions { display: inline-flex; align-items: center; gap: 1px; flex: none; }

.icon-button { flex: none; display: grid; place-items: center; width: 26px; height: 26px; border: 0; border-radius: 6px; background: transparent; color: var(--muted-fg); cursor: pointer; }
.icon-button.tiny { width: 24px; height: 24px; border-radius: 5px; }
.icon-button:hover { background: var(--hover); color: var(--fg); }
.icon-button:disabled { opacity: .45; cursor: default; }
.icon-button:focus-visible, .bot:focus-visible, .item:focus-visible, .group-head:focus-visible, .more:focus-visible, select:focus-visible, .view-tab:focus-visible, .top-tab:focus-visible, .micro-pill:focus-visible, .micro-chip:focus-visible, .lane-head:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; }
.spin { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@keyframes pulse-dot { 0%, 100% { opacity: .35; transform: scale(.85); } 50% { opacity: 1; transform: scale(1); } }
@media (prefers-reduced-motion: reduce) { .spin, .sync-dot, .health-dot.loading { animation: none; } }
.sync-dot { width: 5px; height: 5px; border-radius: 50%; background: var(--fresh); flex: none; animation: pulse-dot 1.2s ease-in-out infinite; }
.kcol-empty.loading-pill { display: inline-flex; align-items: center; justify-content: center; gap: 5px; width: 100%; }

/* Micro Health Pill (~24px) */
.micro-health-wrap { display: flex; flex-direction: column; gap: 5px; padding: 0 2px; }
.micro-health-row { display: flex; align-items: center; justify-content: space-between; gap: 6px; min-height: 24px; }
.micro-pill { display: inline-flex; align-items: center; gap: 5px; height: 22px; min-width: 0; padding: 0 7px; border: 1px solid var(--border); border-radius: 999px; background: color-mix(in srgb, var(--muted) 65%, transparent); color: var(--muted-fg); font-size: 11px; font-weight: 500; cursor: pointer; }
.micro-pill:hover, .micro-pill.open { background: var(--hover); color: var(--fg); }
.micro-pill.active { color: var(--fg); border-color: color-mix(in srgb, var(--success) 38%, var(--border)); }
.micro-pill.warn { color: var(--fg); border-color: color-mix(in srgb, var(--needs) 35%, var(--border)); }
.micro-caret { font-size: 9px; opacity: .7; margin-left: 1px; flex: none; }
.micro-health-right { display: inline-flex; align-items: center; gap: 4px; flex: none; }
.micro-chip { position: relative; display: inline-flex; align-items: center; gap: 4px; height: 22px; padding: 0 7px; border: 1px solid var(--border); border-radius: 999px; background: transparent; color: var(--muted-fg); font-size: 10.5px; font-weight: 500; white-space: nowrap; cursor: pointer; }
.micro-chip:hover { background: var(--hover); color: var(--fg); }
.micro-chip.done-toggle.on { color: var(--fg); background: color-mix(in srgb, var(--success) 16%, transparent); border-color: color-mix(in srgb, var(--success) 45%, transparent); }
.micro-chip.filter-btn { padding: 0 6px; }
.micro-chip.filter-btn.on { color: var(--fg); background: color-mix(in srgb, var(--fresh) 16%, transparent); border-color: color-mix(in srgb, var(--fresh) 45%, transparent); }
.filter-dot { width: 5px; height: 5px; border-radius: 50%; background: var(--fresh); }

.health-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--waiting); flex: none; }
.health-dot.loading { animation: pulse-dot 1.2s ease-in-out infinite; }
.health-dot.working { background: var(--success); box-shadow: 0 0 0 2px color-mix(in srgb, var(--success) 28%, transparent); }
.health-dot.idle { background: var(--needs); }
.health-drawer { padding: 8px 9px; border: 1px solid var(--border); border-radius: 8px; background: color-mix(in srgb, var(--muted) 65%, var(--surface)); display: flex; flex-direction: column; gap: 8px; }
.health-cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 8px; }
.health-section { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.health-section-title { margin: 0; font-size: 11px; font-weight: 600; display: flex; align-items: center; gap: 6px; }
.health-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; max-height: max(165px, 40vh); overflow-y: auto; }
.health-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; padding: 4px 6px; border: 0; border-radius: 6px; background: transparent; text-align: left; cursor: pointer; }
.health-row:hover { background: var(--hover); }
.health-row-main { min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.health-row-title { font-size: 11.5px; font-weight: 500; }
.health-row-sub { font-size: 10.5px; }
.health-age { flex: none; font-size: 10.5px; white-space: nowrap; }
.health-empty { margin: 2px 0 0; font-size: 11px; }

/* Collapsible Filter & Search Strip */
.filter-strip { display: flex; flex-direction: column; gap: 4px; padding: 4px 2px 2px; }
.is-wide .filter-strip { flex-flow: row wrap; align-items: center; gap: 8px 12px; padding: 0 2px; }
.search-row { display: flex; align-items: center; gap: 6px; min-width: 0; }
.is-wide .search-row { flex: 0 1 200px; }
.search-input { width: 100%; height: 26px; padding: 0 8px; border: 1px solid var(--border); border-radius: 6px; background: color-mix(in srgb, var(--muted) 55%, transparent); color: var(--fg); font-size: 11.5px; }
.search-input:focus { outline: none; border-color: var(--ring); background: var(--surface); }
.search-input::placeholder { color: var(--muted-fg); }
.clear-filter { white-space: nowrap; flex: none; }

/* Bot strip */
.bots { display: flex; gap: 3px; padding: 2px 2px; overflow-x: auto; scrollbar-width: none; flex: 1; min-width: 0; }
.bots::-webkit-scrollbar { display: none; }
.bots.fade-end { -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 22px), transparent); mask-image: linear-gradient(to right, #000 calc(100% - 22px), transparent); }
.bots.fade-start { -webkit-mask-image: linear-gradient(to left, #000 calc(100% - 22px), transparent); mask-image: linear-gradient(to left, #000 calc(100% - 22px), transparent); }
.bots.fade-start.fade-end { -webkit-mask-image: linear-gradient(to right, transparent, #000 22px, #000 calc(100% - 22px), transparent); mask-image: linear-gradient(to right, transparent, #000 22px, #000 calc(100% - 22px), transparent); }
.bot { position: relative; flex: none; display: grid; place-items: center; width: 30px; height: 30px; padding: 0; border: 0; border-radius: 8px; background: transparent; cursor: pointer; }
.bot:hover { background: var(--hover); }
.bot[aria-pressed="true"] { background: var(--hover); box-shadow: inset 0 0 0 1.5px var(--fg); }
.bot.all { color: var(--muted-fg); font-size: 11px; font-weight: 600; width: auto; padding: 0 8px; }
.bot.all[aria-pressed="true"] { color: var(--fg); }
.bot .count { position: absolute; top: -2px; right: -2px; min-width: 14px; height: 14px; padding: 0 3px; border-radius: 999px; background: var(--needs); color: #1c1200; font-size: 9px; font-weight: 700; line-height: 14px; text-align: center; box-shadow: 0 0 0 1.5px var(--surface); }
.avatar { flex: none; display: block; border-radius: 6px; object-fit: cover; background: var(--muted); }
.avatar.fallback { display: grid; place-items: center; color: var(--muted-fg); font-size: 9.5px; font-weight: 600; }
.faces { position: relative; display: block; flex: none; }
.face { position: absolute; display: block; border-radius: 999px; object-fit: cover; background: var(--muted); -webkit-mask-composite: source-in; mask-composite: intersect; }
.face.more { display: grid; place-items: center; color: var(--muted-fg); font-weight: 600; line-height: 1; }
.bot-face { position: relative; display: block; }
/* an agent of this bot is running now */
.bot-face.live::after { content: ""; position: absolute; right: -3px; bottom: -2px; width: 8px; height: 8px; border-radius: 50%; background: var(--success); box-shadow: 0 0 0 1.5px var(--surface); }
.bot-name { display: none; }
.is-wide .bots { flex: 1 1 300px; flex-wrap: wrap; overflow: visible; }
.is-wide .bot:not(.all) { display: inline-flex; align-items: center; gap: 7px; width: auto; max-width: 220px; padding: 0 9px 0 5px; }
.is-wide .bot-name { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; font-weight: 500; }
.is-wide .bot .count { position: static; min-width: 16px; height: 16px; font-size: 11px; line-height: 16px; box-shadow: none; }
.strip-divider { flex: none; align-self: center; width: 1px; height: 16px; margin: 0 2px; background: var(--border); }

.notice { margin: 0 2px; padding: 7px 9px; border-radius: 6px; border: 1px solid var(--border); background: var(--muted); font-size: 11px; }
.notice.danger { border-color: color-mix(in srgb, var(--destructive) 45%, transparent); }
.notice strong { display: block; margin-bottom: 2px; }

/* Inbox groups & compact 2-line rows. A wide frame reads what waits on you on the left, the rest on the right */
.inbox-wrap { display: flex; flex-direction: column; gap: 4px; }
.is-wide .inbox-wrap { display: grid; grid-template: repeat(5, auto) 1fr / repeat(2, minmax(0, 1fr)); gap: 0 18px; align-items: start; }
.is-wide .inbox-wrap > * { grid-column: 1 / -1; }
.is-wide .inbox-wrap > .group { grid-column: 2; margin-bottom: 10px; }
.is-wide .inbox-wrap > .group:first-child { grid-area: 1 / 1 / span 6 / auto; }
.is-wide .inbox-wrap > .group:is(:only-of-type, .group-done) { grid-column: 1 / -1; }
.is-wide .group-done .rows { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 1px 12px; align-items: start; }
.group { display: flex; flex-direction: column; }
.group-head { display: flex; align-items: center; gap: 6px; width: 100%; padding: 5px 5px; border: 0; border-radius: 6px; background: transparent; text-align: left; cursor: pointer; }
.group-head:hover { background: var(--hover); }
.group-head .chevron, .lane-head .chevron { color: var(--muted-fg); transition: transform .12s; flex: none; }
.group-head[aria-expanded="true"] .chevron, .lane-head[aria-expanded="true"] .chevron { transform: rotate(90deg); }
.group-label { font-size: 11.5px; font-weight: 600; }
.group-count { color: var(--muted-fg); font-size: 11px; }
.rows { list-style: none; margin: 1px 0 0; padding: 0; display: flex; flex-direction: column; gap: 1px; }

.item { display: grid; grid-template-columns: 26px minmax(0, 1fr) minmax(44px, max-content); gap: 8px; width: 100%; padding: 6px 5px; border: 0; border-radius: 7px; background: transparent; text-align: left; cursor: pointer; }
.item:hover { background: var(--hover); }
.item-lead { position: relative; width: 26px; height: 26px; flex: none; }
.row-status-badge { position: absolute; right: -3px; bottom: -3px; width: 13px; height: 13px; border-radius: 50%; background: var(--surface); display: grid; place-items: center; }
.item .text, .item .title:not(.clamp1), .item .ask:not(.clamp1) { display: block; min-width: 0; }
.item .title { margin: 0; font-size: 12px; font-weight: 500; line-height: 1.32; }
.item .number { color: var(--muted-fg); font-weight: 400; margin-right: 4px; }
.item .ask { margin: 1px 0 0; font-size: 11px; color: var(--muted-fg); line-height: 1.35; }
.item .by { color: var(--fg); opacity: .82; }
.item .side { display: flex; flex-direction: column; align-items: flex-end; gap: 3px; padding-top: 1px; }
.item .age, .kcard .age { display: inline-flex; align-items: center; gap: 3px; font-size: 10.5px; color: var(--muted-fg); white-space: nowrap; }
.done-item .title { color: var(--muted-fg); }
/* an open item says what it is and why it waits; a finished one keeps to one line until it is opened */
li:not(.done-item) > .item :is(.title, .ask).clamp1 { -webkit-line-clamp: 2; }
.is-wide .item .title { font-size: 13px; }
.is-wide .item .ask { font-size: 12px; }
.is-wide .done-item .title { font-size: 12.5px; }
.ask .lane-tag { height: auto; padding: 0; border: 0; background: none; color: inherit; font: inherit; vertical-align: baseline; }
.ask .lane-tag::before { content: ""; width: 7px; height: 7px; margin-right: 5px; border-radius: 50%; background: var(--lane-accent, var(--lane-slate)); }
.row-err-inline { display: block; margin: 2px 0 0; font-size: 10.5px; color: var(--destructive); font-weight: 500; }

/* How many items stand in each status: a strip in words for the board, rings and numbers for each lane */
.status-totals { display: flex; gap: 4px; }
.status-count { display: inline-flex; align-items: center; gap: 4px; }
.status-count b { font-weight: 600; }
.status-count.none { opacity: .55; }
.status-totals .status-count { flex: 1 1 0; min-width: 0; flex-wrap: wrap; justify-content: center; gap: 1px 5px; padding: 5px 2px 4px; border: 1px solid var(--border); border-radius: 7px; background: color-mix(in srgb, var(--muted) 26%, var(--surface)); }
.status-totals b { font-size: 14px; line-height: 1.2; }
.status-word { order: 1; flex: 1 0 100%; font-size: 10.5px; line-height: 1.3; color: var(--muted-fg); text-align: center; }
.is-wide .status-totals { gap: 8px; }
/* word and number on one line once five tiles have the width for it */
@media (min-width: 900px) {
  .status-totals .status-count { flex-wrap: nowrap; gap: 7px; padding: 7px 8px; }
  .status-totals b { font-size: 17px; }
  .status-word { order: 0; flex: none; font-size: 12.5px; }
}
.status-counts { display: inline-flex; flex: none; font-size: 11px; }
.status-counts .status-count { min-width: 31px; }
.is-wide .status-counts { font-size: 12px; }
.is-wide .status-counts .status-count { min-width: 40px; }

/* Lanes: a list of rows in a sidebar, status columns in a wide frame */
.lanes-wrap { display: flex; flex-direction: column; gap: 6px; }
.is-wide .lanes-wrap { gap: 10px; }
.lane { border: 1px solid var(--border); border-radius: 9px; background: color-mix(in srgb, var(--muted) 26%, var(--surface)); }
.lane-head { display: flex; align-items: center; gap: 6px; width: 100%; min-height: 32px; padding: 5px 8px; border: 0; border-radius: 8px; background: transparent; text-align: left; cursor: pointer; }
.lane-head:hover { background: var(--hover); }
.lane-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--lane-accent, var(--lane-slate)); flex: none; }
.lane-name { flex: 1; min-width: 0; font-size: 12px; font-weight: 600; }
.is-wide .lane-head { gap: 8px; padding: 7px 12px; }
.is-wide .lane-name { font-size: 13.5px; }
.lane-rows { border-top: 1px solid var(--border); padding: 3px 3px 4px; margin: 0; }
.lane-empty { margin: 0; padding: 8px 10px; border-top: 1px solid var(--border); font-size: 11px; text-align: center; }
.lane > .status-grid { padding: 8px 10px 10px; border-top: 1px solid var(--border); }
.layout-switch { display: flex; align-items: center; gap: 12px; margin-left: auto; }
@media (max-width: 899px) { .is-wide .filter-strip .bots { order: 1; flex-basis: 100%; } }
.view-tabs { display: inline-flex; padding: 2px; border: 1px solid var(--border); border-radius: 7px; background: color-mix(in srgb, var(--muted) 65%, transparent); gap: 2px; }
.view-tab { height: 24px; padding: 0 10px; border: 0; border-radius: 5px; background: transparent; color: var(--muted-fg); font-size: 12px; font-weight: 500; cursor: pointer; }
.view-tab:hover { color: var(--fg); }
.view-tab.active { background: var(--surface); color: var(--fg); font-weight: 600; box-shadow: 0 1px 2px rgba(0,0,0,.22); }

/* The columns come from the frame's size and what each status holds (renderStatuses) */
.status-grid { display: grid; gap: 10px; align-items: start; }
.kcol { min-width: 0; display: flex; flex-direction: column; gap: 6px; padding: 8px; border: 1px solid var(--border); border-top: 2px solid var(--tone); border-radius: 10px; background: color-mix(in srgb, var(--muted) 42%, var(--surface)); }
.kcol.whole { grid-column: 1 / -1; }
.lane .kcol { padding: 7px; border-width: 2px 0 0; border-radius: 8px; background: color-mix(in srgb, var(--muted) 45%, transparent); }
.kcol-needs_you { --tone: var(--needs); }
.kcol-in_progress { --tone: var(--progress); }
.kcol-waiting { --tone: var(--waiting); }
.kcol-planned { --tone: color-mix(in srgb, var(--waiting) 50%, transparent); }
.kcol-done { --tone: var(--success); }
.kcol-head { display: flex; align-items: center; gap: 7px; padding: 1px 2px 2px; white-space: nowrap; }
.kcol-title { font-size: 12.5px; font-weight: 600; }
.kcol-count { margin-left: auto; font-size: 12px; font-weight: 600; color: var(--muted-fg); padding: 0 7px; border-radius: 999px; background: var(--muted); line-height: 19px; }
.kcol-cards { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); gap: 7px; align-items: start; }
.kcol-empty { margin: 8px 4px; font-size: 11.5px; text-align: center; opacity: .75; }
.done-rows { display: grid; grid-template-columns: repeat(var(--across), minmax(0, 1fr)); gap: 1px 12px; align-items: start; }
.is-wide .done-rows .detail:not(.card-detail) { padding: 4px 8px 10px; }
.kcol-done:not(.whole) .title.clamp1 { -webkit-line-clamp: 2; }
.kcol .more { margin-left: 5px; }

.kcard { position: relative; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); transition: border-color .12s; }
.kcard:hover { border-color: color-mix(in srgb, var(--fg) 22%, var(--border)); }
.kcard.expanded { border-color: color-mix(in srgb, var(--fresh) 45%, var(--border)); background: color-mix(in srgb, var(--muted) 55%, var(--surface)); }
.kcard-btn { display: flex; flex-direction: column; gap: 5px; width: 100%; padding: 8px 9px; border: 0; border-radius: 8px; background: transparent; text-align: left; cursor: pointer; }
.kcard-btn:hover { background: transparent; }
.kcard-top { display: flex; align-items: center; gap: 6px; min-width: 0; width: 100%; }
.kcard-bot { flex: 1; min-width: 0; font-size: 12px; color: var(--muted-fg); font-weight: 500; }
.kcard-title { font-size: 13px; font-weight: 500; line-height: 1.38; overflow-wrap: anywhere; }
/* the chat and snooze buttons sit over the top line, not over the title */
.kcard.expanded .kcard-top { padding-right: 52px; }
.kcard.expanded .kcard-title { font-size: 13.5px; font-weight: 600; }
.kcard-ask { margin: 0; font-size: 12px; color: var(--muted-fg); line-height: 1.42; }
.kcard-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; margin-top: 2px; }
.kcard-bar { top: 6px; right: 6px; }
.kcard-quick { top: 6px; right: 6px; border-radius: 6px; background: var(--surface); box-shadow: 0 2px 8px rgba(0,0,0,.25); }
/* a tall window has the lines for whole titles and for why an item waits */
@media (min-height: 1100px) {
  .kcard-title.clamp2 { -webkit-line-clamp: 3; }
  .kcard-ask.clamp2 { -webkit-line-clamp: 5; }
  li:not(.done-item) > .item .ask.clamp1 { -webkit-line-clamp: 4; }
}
.detail.card-detail { padding: 4px 8px 10px; max-width: none; }

.sbadge { display: inline-flex; align-items: center; height: 18px; line-height: 1; padding: 0 7px; border-radius: 999px; font-size: 10.5px; font-weight: 600; white-space: nowrap; flex-shrink: 0; vertical-align: middle; }
.sbadge.needs { background: color-mix(in srgb, var(--needs) 22%, transparent); color: var(--needs); }
.lane-tag { display: inline-flex; align-items: center; height: 17px; line-height: 1; padding: 0 6px; border-radius: 999px; font-size: 11px; font-weight: 600; white-space: nowrap; flex-shrink: 0; vertical-align: middle; background: color-mix(in srgb, var(--lane-accent, var(--lane-slate)) 20%, transparent); color: var(--fg); border: 1px solid color-mix(in srgb, var(--lane-accent, var(--lane-slate)) 40%, transparent); }
.lane-c-blue { --lane-accent: var(--lane-blue); }
.lane-c-emerald { --lane-accent: var(--lane-emerald); }
.lane-c-violet { --lane-accent: var(--lane-violet); }
.lane-c-amber { --lane-accent: var(--lane-amber); }
.lane-c-rose { --lane-accent: var(--lane-rose); }
.lane-c-cyan { --lane-accent: var(--lane-cyan); }
.lane-c-slate { --lane-accent: var(--lane-slate); }
.snoozed-shelf { margin-top: 4px; padding: 4px 0; border-top: 1px solid var(--border); }

/* PMO Briefing & Proposals Tab + Wide Bar */
.pmo-wrap { display: flex; flex-direction: column; gap: 10px; padding: 2px; }
.pmo-head { display: flex; flex-direction: column; gap: 2px; padding: 2px 2px 4px; }
.pmo-head-top { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.pmo-window { font-size: 12.5px; font-weight: 600; min-width: 0; }
.pmo-time { font-size: 10.5px; white-space: nowrap; flex: none; }
.pmo-summary { margin: 0; font-size: 11px; line-height: 1.45; }
.pmo-source { font-size: 10.5px; opacity: .85; }
.pmo-alerts { display: flex; flex-direction: column; gap: 4px; }
.pmo-alert { display: flex; align-items: flex-start; gap: 6px; padding: 6px 8px; border-radius: 6px; border: 1px solid var(--border); font-size: 11px; line-height: 1.4; }
.pmo-alert-dot { width: 6px; height: 6px; border-radius: 50%; margin-top: 4px; flex: none; }
.pmo-alert.level-info { background: color-mix(in srgb, var(--fresh) 12%, transparent); border-color: color-mix(in srgb, var(--fresh) 35%, transparent); }
.pmo-alert.level-info .pmo-alert-dot { background: var(--fresh); }
.pmo-alert.level-warn { background: color-mix(in srgb, var(--needs) 14%, transparent); border-color: color-mix(in srgb, var(--needs) 40%, transparent); }
.pmo-alert.level-warn .pmo-alert-dot { background: var(--needs); }
.pmo-alert.level-error { background: color-mix(in srgb, var(--destructive) 14%, transparent); border-color: color-mix(in srgb, var(--destructive) 42%, transparent); }
.pmo-alert.level-error .pmo-alert-dot { background: var(--destructive); }

.pmo-section { display: flex; flex-direction: column; gap: 6px; }
.pmo-section-head { display: flex; align-items: center; gap: 6px; padding: 2px 2px 0; }
.pmo-section-title { font-size: 11px; font-weight: 600; color: var(--muted-fg); letter-spacing: .01em; }
.pmo-section-count { display: inline-flex; align-items: center; justify-content: center; min-width: 16px; height: 16px; padding: 0 5px; border-radius: 999px; background: var(--muted); color: var(--muted-fg); font-size: 10px; font-weight: 600; line-height: 1; }

.pmo-group { display: flex; flex-direction: column; gap: 6px; }
.pmo-group-head { display: flex; align-items: center; gap: 6px; padding: 2px 2px 0; font-size: 11px; font-weight: 600; color: var(--muted-fg); }
.pmo-group-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; }
.pmo-group-dot.gpu { background: var(--needs); }
.pmo-group-dot.cpu { background: var(--fresh); }
.pmo-group-title { color: var(--fg); }
.pmo-grid { display: flex; flex-direction: column; gap: 6px; }
.pmo-grid.wide { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 8px; }

.pmo-card { display: flex; flex-direction: column; gap: 5px; padding: 8px 9px; border: 1px solid var(--border); border-radius: 8px; background: color-mix(in srgb, var(--muted) 35%, var(--surface)); min-width: 0; }
.pmo-card.is-dispatched { border-color: color-mix(in srgb, var(--success) 40%, var(--border)); }
.pmo-card-head { display: flex; align-items: flex-start; gap: 6px; min-width: 0; }
.pmo-card-title { margin: 0; font-size: 12px; font-weight: 600; line-height: 1.35; }
.pmo-card-meta, .pmo-tags { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; margin-top: 4px; min-width: 0; }
.pmo-tag { display: inline-flex; align-items: center; gap: 4px; height: 20px; line-height: 1; padding: 0 6px; margin: 0; white-space: nowrap; flex-shrink: 0; vertical-align: middle; font-size: 11px; font-weight: 600; border-radius: 999px; border: 1px solid var(--border); background: var(--muted); color: var(--fg); max-width: 100%; min-width: 0; }
.pmo-tag-text { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.pmo-tag.clickable { cursor: pointer; }
.pmo-tag.clickable:hover { background: var(--hover); border-color: color-mix(in srgb, var(--fg) 26%, var(--border)); }
.pmo-tag.clickable:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; }
.pmo-tag.gpu { border-color: color-mix(in srgb, var(--needs) 42%, transparent); background: color-mix(in srgb, var(--needs) 18%, transparent); color: var(--needs); }
.pmo-tag.cpu { border-color: color-mix(in srgb, var(--fresh) 40%, transparent); background: color-mix(in srgb, var(--fresh) 16%, transparent); color: var(--fresh); }
.pmo-tag.eta { color: var(--muted-fg); font-weight: 500; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
.pmo-tag.kind-next { border-color: color-mix(in srgb, var(--fresh) 44%, transparent); background: color-mix(in srgb, var(--fresh) 18%, transparent); color: var(--fresh); }
.pmo-tag.kind-watch { border-color: var(--border); background: color-mix(in srgb, var(--muted) 80%, transparent); color: var(--muted-fg); font-weight: 500; }
.pmo-tag.source { color: var(--muted-fg); font-weight: 500; background: transparent; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
.pmo-tag.st-on_track { border-color: color-mix(in srgb, var(--success) 40%, transparent); background: color-mix(in srgb, var(--success) 15%, transparent); color: var(--success); }
.pmo-tag.st-attention { border-color: color-mix(in srgb, var(--needs) 44%, transparent); background: color-mix(in srgb, var(--needs) 18%, transparent); color: var(--needs); }
.pmo-tag.st-blocked { border-color: color-mix(in srgb, var(--destructive) 45%, transparent); background: color-mix(in srgb, var(--destructive) 16%, transparent); color: var(--destructive); }
.pmo-tag.st-done { border-color: color-mix(in srgb, var(--success) 26%, var(--border)); background: color-mix(in srgb, var(--success) 10%, var(--muted)); color: var(--muted-fg); }
.pmo-status-dot { width: 6px; height: 6px; border-radius: 50%; flex: none; background: currentColor; }

.pmo-progress-card { gap: 4px; padding: 7px 9px; }
.pmo-progress-card.st-attention { border-left: 2px solid var(--needs); }
.pmo-progress-card.st-blocked { border-left: 2px solid var(--destructive); }
.pmo-progress-head { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; min-width: 0; }
.pmo-progress-title { margin: 0; font-size: 12px; font-weight: 600; line-height: 20px; flex: 1 1 88px; min-width: 0; }
.pmo-brief-text { margin: 0; font-size: 11px; line-height: 1.45; color: var(--muted-fg); overflow-wrap: anywhere; }

.pmo-followup-card { gap: 4px; padding: 7px 9px; }
.pmo-followup-card.kind-next { border-left: 2px solid var(--fresh); }
.pmo-followup-top { display: flex; align-items: flex-start; gap: 6px; min-width: 0; }
.pmo-followup-top .pmo-card-meta { flex: 1; min-width: 0; margin-top: 0; }
.pmo-followup-actions { display: inline-flex; align-items: center; gap: 2px; flex: none; margin-top: -1px; }

.pmo-line { margin: 0; font-size: 11px; line-height: 1.4; color: var(--fg); }
.pmo-rationale { color: var(--muted-fg); }
.pmo-k { color: var(--muted-fg); font-weight: 500; }
.pmo-prompt-toggle { padding: 1px 0; font-size: 10.5px; }
.pmo-prompt-pre { margin: 0; padding: 7px 8px; border-radius: 6px; border: 1px solid var(--border); background: var(--surface); font: 10.5px/1.45 ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 180px; overflow-y: auto; }
.pmo-err { margin: 0; }
.pmo-actions { display: flex; align-items: center; gap: 6px; margin-top: 2px; flex-wrap: wrap; }
.pmo-chat-btn { margin-left: auto; }
.pmo-dispatched-badge { display: inline-flex; align-items: center; gap: 4px; height: 22px; padding: 0 8px; border-radius: 999px; background: color-mix(in srgb, var(--success) 18%, transparent); color: var(--success); font-size: 11px; font-weight: 600; }
.pmo-undo-bar { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; flex: 1; min-width: 0; }
.pmo-undo-text { font-size: 11px; color: var(--needs); font-weight: 500; }
.pmo-status { font-size: 11px; }
.pmo-dismissed { border-top: 1px solid var(--border); padding-top: 4px; }
.pmo-dismissed-list { list-style: none; margin: 4px 0 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
.pmo-dismissed-row { display: flex; align-items: center; gap: 8px; padding: 4px 6px; border-radius: 6px; background: color-mix(in srgb, var(--muted) 45%, transparent); font-size: 11px; }
.pmo-dismissed-row > :first-child { flex: 1; min-width: 0; }
.pmo-empty { padding: 20px 10px; gap: 8px; }
.pmo-empty-hint { font-size: 11px; line-height: 1.45; max-width: 44ch; }
.pmo-example-pre { width: 100%; max-width: 380px; margin: 4px 0 0; padding: 8px; border: 1px solid var(--border); border-radius: 7px; background: var(--muted); text-align: left; font: 10px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--muted-fg); }

.pmo-wide-bar { border: 1px solid var(--border); border-radius: 8px; background: color-mix(in srgb, var(--fresh) 7%, var(--surface)); padding: 6px 10px; display: flex; flex-direction: column; gap: 8px; }
.pmo-wide-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-width: 0; }
.pmo-wide-toggle { display: inline-flex; align-items: center; gap: 7px; border: 0; background: transparent; padding: 0; cursor: pointer; font-size: 11.5px; font-weight: 600; min-width: 0; text-align: left; }
.pmo-wide-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.pmo-wide-body { display: flex; flex-direction: column; gap: 8px; border-top: 1px solid var(--border); padding-top: 8px; }
.pmo-carrier-toggle { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 6px 0; font-size: 10.5px; border-top: 1px solid var(--border); margin-top: 6px; }

/* Swimlane Config Modal */
.modal-backdrop { position: fixed; inset: 0; z-index: 40; display: grid; place-items: center; padding: 12px; background: rgba(0, 0, 0, .58); backdrop-filter: blur(2px); }
.modal { width: min(620px, 100%); max-height: 90vh; display: flex; flex-direction: column; gap: 10px; padding: 14px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); color: var(--fg); box-shadow: 0 18px 48px rgba(0,0,0,.45); }
.modal-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.modal-title { margin: 0; font-size: 14px; font-weight: 600; }
.modal-sub { margin: 3px 0 0; font-size: 11.5px; }
.modal-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding-bottom: 6px; border-bottom: 1px solid var(--border); }
.modal-body { overflow-y: auto; display: flex; flex-direction: column; gap: 10px; padding-right: 2px; min-height: 120px; }
.modal-foot { display: flex; justify-content: flex-end; gap: 8px; padding-top: 8px; border-top: 1px solid var(--border); }
.lane-empty-box { padding: 20px 14px; border: 1px dashed var(--border); border-radius: 8px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 8px; }
.lane-editor-card { padding: 10px; border: 1px solid var(--border); border-radius: 9px; background: color-mix(in srgb, var(--muted) 45%, transparent); display: flex; flex-direction: column; gap: 9px; }
.lane-editor-top { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.lane-name-input { flex: 1 1 150px; font-weight: 600; }
.lane-order-btns { display: inline-flex; align-items: center; gap: 2px; }
.color-picker { display: inline-flex; align-items: center; gap: 4px; }
.swatch { width: 15px; height: 15px; padding: 0; border: 2px solid transparent; border-radius: 50%; background: var(--lane-accent, var(--lane-slate)); cursor: pointer; }
.swatch.active { border-color: var(--fg); transform: scale(1.12); }
.lane-field { display: flex; flex-direction: column; gap: 5px; }
.lane-field-label { font-size: 11px; font-weight: 600; color: var(--muted-fg); }
.bot-chip-grid { display: flex; flex-wrap: wrap; gap: 5px; }
.bot-pick-chip { height: 24px; padding: 0 9px; border: 1px solid var(--border); border-radius: 999px; background: var(--surface); color: var(--muted-fg); font-size: 11px; cursor: pointer; }
.bot-pick-chip:hover { color: var(--fg); border-color: var(--fg); }
.bot-pick-chip.picked { background: color-mix(in srgb, var(--fresh) 22%, transparent); color: var(--fg); border-color: var(--fresh); font-weight: 600; }
.add-bot-row { display: flex; gap: 6px; align-items: center; }
.add-bot-row .quiet { flex: none; }
.io-box { display: flex; flex-direction: column; gap: 6px; padding: 8px; border: 1px solid var(--border); border-radius: 8px; background: color-mix(in srgb, var(--muted) 60%, transparent); }
.io-textarea { width: 100%; padding: 8px; border: 1px solid var(--input); border-radius: 6px; background: var(--surface); color: var(--fg); font: 11px/1.45 ui-monospace, SFMono-Regular, Menlo, monospace; resize: vertical; }
.io-actions { display: flex; gap: 8px; align-items: center; }
.note.ok { color: var(--success); }

/* Chips, details, markdown, replies, quickbars */
.chip { display: inline-flex; align-items: center; height: 18px; line-height: 1; padding: 0 6px; border-radius: 999px; border: 1px solid var(--border); background: var(--muted); color: var(--fg); font-size: 10.5px; font-weight: 500; white-space: nowrap; flex-shrink: 0; vertical-align: middle; }
.chip.overdue, .chip.danger { border-color: transparent; background: color-mix(in srgb, var(--destructive) 22%, transparent); color: var(--destructive); }
.chip.success { border-color: transparent; background: color-mix(in srgb, var(--success) 18%, transparent); color: var(--fg); }
.chip.muted { background: none; color: var(--muted-fg); }
.more { margin: 2px 0 0 36px; font-weight: 500; padding: 4px 6px; border: 0; border-radius: 6px; background: transparent; color: var(--muted-fg); font-size: 11px; text-align: left; cursor: pointer; align-self: flex-start; }
.more:hover { background: var(--hover); color: var(--fg); }

.empty { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 28px 14px; text-align: center; }
.empty strong { font-size: 12.5px; }
.skeleton { height: 42px; margin: 0 2px; border-radius: 7px; background: linear-gradient(90deg, var(--muted), color-mix(in srgb, var(--muted) 60%, transparent), var(--muted)); background-size: 200% 100%; animation: shimmer 1.4s linear infinite; }
@keyframes shimmer { to { background-position: -200% 0; } }
@media (prefers-reduced-motion: reduce) { .skeleton { animation: none; } }

li.expanded { border-radius: 8px; background: color-mix(in srgb, var(--muted) 55%, transparent); }
li.expanded .item:hover { background: transparent; }
li.expanded .item .title { font-size: 12.5px; font-weight: 600; }
.detail { display: flex; flex-direction: column; gap: 9px; max-width: calc(62ch + 44px); padding: 0 10px 10px 12px; }
.is-wide .detail:not(.card-detail) { padding-left: 38px; }
.decision { display: flex; flex-direction: column; gap: 8px; }
.who { margin: 0; display: flex; align-items: center; gap: 6px; font-size: 11px; color: var(--muted-fg); }
.who strong { color: var(--fg); font-weight: 600; }
.dot { width: 6px; height: 6px; border-radius: 50%; background: var(--waiting); flex: none; }
.dot.needs_you { background: var(--needs); }
.dot.in_progress { background: var(--progress); }
.dot.done { background: var(--success); }
.ask-block { display: flex; flex-direction: column; gap: 5px; }
.q { margin: 0; font-size: 12.5px; font-weight: 600; line-height: 1.4; overflow-wrap: anywhere; }
.q.waits { font-size: 12px; font-weight: 500; }
.q-n { color: var(--muted-fg); font-weight: 500; margin-right: 4px; }
.replies { display: flex; flex-direction: column; margin: 0; padding: 6px; list-style: none; border: 1px solid var(--border); border-radius: 9px; background: color-mix(in srgb, var(--fg) 4%, transparent); }
.replies li { display: block; padding: 0; font-size: 12px; }
.reply { display: flex; align-items: center; gap: 7px; width: 100%; min-height: 30px; margin: 0; padding: 6px 7px; border: 0; border-radius: 6px; background: none; color: var(--fg); text-align: left; font-size: 12px; line-height: 17px; font-weight: inherit; cursor: pointer; }
.replies li.recommended .reply { background: var(--muted); }
.reply.static { cursor: default; }
.reply:not(.static):not(:disabled):hover { background: color-mix(in srgb, var(--fg) 5%, transparent); }
.replies li.recommended .reply:not(.static):not(:disabled):hover { background: color-mix(in srgb, var(--muted) 70%, transparent); }
.reply:disabled { cursor: default; }
.reply.chosen { background: color-mix(in srgb, var(--fg) 6%, transparent); }
.reply .label { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.reply :is(.star, .picked) { display: inline-flex; flex: none; color: var(--needs); }
.star svg { fill: currentColor; }
.k { display: inline-flex; align-items: center; justify-content: center; flex: none; min-width: 17px; height: 17px; padding: 0 4px; border: 1px solid transparent; border-radius: 4px; color: var(--muted-fg); font-size: 10px; line-height: 1; }
.k.key { border-color: var(--border); }
.reply:focus-visible, .own:focus-visible, .enter:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; }
.other .reply { cursor: text; }
.other .reply:focus-within { background: color-mix(in srgb, var(--fg) 5%, transparent); }
.enter { display: inline-flex; flex: none; padding: 0; border: 0; border-radius: 4px; background: none; cursor: pointer; }
.answered-line { margin: 0 -6px; }
.answered-line + .answered-line { margin-top: -6px; }
.answered { display: flex; align-items: center; gap: 7px; width: 100%; min-height: 28px; margin: 0; padding: 0 7px; border: 0; border-radius: 6px; background: none; color: var(--muted-fg); font-size: 11.5px; text-align: left; }
button.answered { cursor: pointer; }
button.answered:hover, button.answered:focus-visible { background: color-mix(in srgb, var(--fg) 5%, transparent); }
button.answered:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; }
.answered svg { flex: none; color: var(--success); }
.aq { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ar { flex: none; max-width: 45%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--fg); font-weight: 500; }
.change { flex: none; font-size: 10.5px; color: var(--muted-fg); opacity: 0; }
button.answered:hover .change, button.answered:focus-visible .change { opacity: 1; }
.upcoming { margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11.5px; color: var(--muted-fg); }
.pending { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px; width: 100%; margin: 0; font-size: 11.5px; color: var(--muted-fg); }
.pending-btns { display: inline-flex; align-items: center; gap: 5px; }
.answer-error-box { display: flex; flex-direction: column; gap: 6px; padding: 7px 9px; border-radius: 7px; border: 1px solid color-mix(in srgb, var(--destructive) 45%, transparent); background: color-mix(in srgb, var(--destructive) 12%, transparent); }
.own { width: 100%; height: 27px; padding: 0 8px; border: 1px solid var(--input); border-radius: 6px; background: transparent; color: var(--fg); font: inherit; font-size: 12px; }
.own.inline { flex: 1; min-width: 0; height: 18px; padding: 0; border: 0; font-size: 12px; outline: none; }
.own::placeholder { color: var(--muted-fg); }
.answer:disabled { opacity: .45; cursor: default; }
.sent { display: flex; align-items: center; gap: 6px; margin: 0; font-size: 11.5px; color: var(--success); }

.visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.free, .small { margin: 0; font-size: 11px; }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 2px; }
.answer { display: inline-flex; align-items: center; gap: 5px; height: 26px; padding: 0 11px; border: 0; border-radius: 6px; background: var(--orca-primary, #ededed); color: var(--orca-primary-foreground, #171717); font-size: 11.5px; font-weight: 600; cursor: pointer; }
.answer.compact { height: 24px; padding: 0 9px; font-size: 11px; }
.answer:hover { opacity: .9; }
.quiet { display: inline-flex; align-items: center; gap: 4px; height: 26px; padding: 0 8px; border: 0; border-radius: 6px; background: none; color: var(--muted-fg); font-size: 11.5px; cursor: pointer; }
.quiet.compact { height: 24px; padding: 0 7px; font-size: 11px; }
.quiet:hover, .quiet.on { background: var(--hover); color: var(--fg); }
.quiet.static { cursor: default; }
.quiet.static:hover { background: none; color: var(--muted-fg); }
.menu-anchor { position: relative; display: inline-flex; }
.menu { position: absolute; z-index: 15; top: 28px; left: 0; display: flex; flex-direction: column; min-width: 196px; padding: 4px; border: 1px solid var(--border); border-radius: 8px; background: var(--muted); box-shadow: 0 8px 24px rgba(0,0,0,.35); }
.menu button { display: flex; justify-content: space-between; gap: 10px; padding: 6px 8px; border: 0; border-radius: 5px; background: none; text-align: left; font-size: 11.5px; cursor: pointer; }
.menu button:hover, .menu button:focus-visible { background: var(--hover); outline: none; }
.answer:focus-visible, .quiet:focus-visible, .link:focus-visible, .fold-head:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
.explanation { display: flex; flex-direction: column; gap: 3px; }
.clamp3 { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; }
.clamp3 .md > * { display: inline; margin: 0; }
.clamp3 .md > * + *::before { content: " "; }
.link { align-self: flex-start; padding: 3px 0; border: 0; background: none; color: var(--muted-fg); font-size: 11px; font-weight: 500; text-decoration: underline; text-underline-offset: 2px; cursor: pointer; }
.link:hover { color: var(--fg); }

.md { max-width: 62ch; font-size: 11.5px; line-height: 1.5; color: var(--fg); overflow-wrap: anywhere; }
.explanation .md { color: var(--muted-fg); }
.explanation.news .md { color: var(--fg); }
li.expanded .item:focus-visible { outline-offset: -2px; border-radius: 8px 8px 0 0; }
.md > * { margin: 0 0 6px; }
.md > *:last-child { margin-bottom: 0; }
.md-h { font-weight: 600; margin-top: 8px; }
.md-h1, .md-h2 { font-size: 12px; }
.md-h3 { font-size: 11.5px; color: var(--muted-fg); }
.md ul, .md ol { padding-left: 16px; }
.md li { margin: 2px 0; }
.md li::marker { color: var(--muted-fg); }
.md code { padding: 0 4px; border-radius: 4px; background: var(--muted); font: 10.5px "SF Mono", SFMono-Regular, ui-monospace, Menlo, monospace; }
.md pre { margin: 0 0 6px; padding: 7px 9px; border-radius: 6px; background: var(--muted); white-space: pre-wrap; overflow-wrap: anywhere; }
.md pre code { padding: 0; background: none; }
.md hr { border: 0; border-top: 1px solid var(--border); margin: 8px 0; }
.md blockquote { margin-left: 0; padding-left: 9px; border-left: 2px solid var(--border); color: var(--muted-fg); }

.fold { border-top: 1px solid var(--border); padding-top: 5px; }
.fold-head { display: flex; align-items: center; gap: 6px; width: 100%; min-height: 26px; padding: 3px 5px; margin: 0 -5px; border-radius: 6px; border: 0; background: none; text-align: left; cursor: pointer; font-size: 11px; }
.fold-head:hover { background: var(--hover); }
.fold-head .chevron { color: var(--muted-fg); transition: transform .12s; }
.fold-head[aria-expanded="true"] .chevron { transform: rotate(90deg); }
.fold-label { font-weight: 600; }
.fold-body { display: flex; flex-direction: column; gap: 5px; padding: 5px 0 2px 14px; }
.events { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; font-size: 11px; }
.events li { display: grid; grid-template-columns: 44px minmax(0, 1fr); gap: 6px; }
.note { margin: 0; font-size: 11px; }
.note.error { color: var(--destructive); }
.skeleton.small { height: 32px; margin: 0; }
.fresh { display: inline-block; width: 6px; height: 6px; margin-right: 5px; border-radius: 50%; background: var(--fresh); vertical-align: 1px; }
.rows > li { position: relative; }
li.triage { border-radius: 8px; }
.cardbar { position: absolute; top: 5px; right: 5px; display: flex; align-items: center; gap: 2px; }
li.expanded:not(.kcard) .item .side { margin-right: 52px; }
.icon-button.on { color: var(--fg); }
.icon-button.static { cursor: default; }
.icon-button.err-btn { color: var(--destructive); background: color-mix(in srgb, var(--destructive) 20%, transparent); font-weight: 700; }
.menu.end { left: auto; right: 0; }
.menu button span { white-space: nowrap; }
.quickbar { position: absolute; top: 5px; right: 5px; width: 58px; display: flex; justify-content: flex-end; align-items: center; gap: 2px; background: var(--hover-solid); opacity: 0; pointer-events: none; border-radius: 6px; }
li.triage:hover .quickbar, li.triage:focus-within .quickbar, li.triage.selected .quickbar, .quickbar.active { opacity: 1; pointer-events: auto; }
li.triage:not(.kcard):hover .item, li.triage:not(.kcard):focus-within .item, li.triage:not(.kcard).selected .item { background: var(--hover-solid); }
li.selected { box-shadow: inset 2px 0 0 var(--fresh); }
.icon-button.small { width: 24px; height: 22px; }
.icon-button.send { position: relative; color: var(--fg); }
.icon-button.send::after { content: attr(data-tip); position: absolute; right: 0; bottom: calc(100% + 6px); z-index: 6; max-width: 240px; padding: 4px 8px; border: 1px solid var(--border); border-radius: 6px; background: var(--muted); color: var(--fg); font-size: 11px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; box-shadow: 0 4px 14px rgba(0,0,0,.3); opacity: 0; pointer-events: none; transition: opacity .08s; }
.icon-button.send:hover::after, .icon-button.send:focus-visible::after, li.selected .icon-button.send::after { opacity: 1; }
.icon-button.undo { width: auto; padding: 0 6px; font-size: 10.5px; color: var(--fg); }
.quickbar .quick-note { padding: 0 5px; }
/* seen wherever the page is scrolled to, and moves nothing */
.announce { position: fixed; z-index: 30; left: 50%; bottom: 14px; transform: translateX(-50%); width: max-content; max-width: calc(100% - 24px); margin: 0; padding: 7px 12px; border: 1px solid color-mix(in srgb, var(--success) 45%, var(--border)); border-radius: 8px; background: var(--surface); box-shadow: 0 6px 20px rgba(0,0,0,.3); font-size: 12px; color: var(--success); overflow-wrap: anywhere; }
.announce.failed { border-color: color-mix(in srgb, var(--destructive) 45%, var(--border)); color: var(--destructive); }
.announce:empty { display: none; }
kbd { font: 10px ui-monospace, SFMono-Regular, Menlo, monospace; padding: 0 4px; border: 1px solid var(--border); border-radius: 3px; color: inherit; opacity: .6; }
.quick-note { display: inline-flex; align-items: center; gap: 5px; padding: 0 4px; font-size: 11px; color: var(--muted-fg); }
.quick-note.sent { color: var(--success); }
.quick-note.error { color: var(--destructive); }
.keys { display: grid; grid-template-columns: auto 1fr; gap: 4px 10px; margin: 0 2px; padding: 8px 10px; border: 1px solid var(--border); border-radius: 8px; background: var(--muted); font-size: 11px; }
.keys dt { white-space: nowrap; }
.keys dd { margin: 0; color: var(--muted-fg); }
.prs { display: flex; flex-direction: column; gap: 2px; max-width: calc(62ch + 12px); margin: 0 -5px; font-size: 11.5px; }
.pr { display: grid; grid-template-columns: auto minmax(0, 1fr) auto 12px; align-items: center; gap: 6px; width: 100%; padding: 4px 5px; border: 0; border-radius: 6px; background: none; color: var(--fg); font: inherit; font-size: 11.5px; text-align: left; cursor: pointer; }
.pr:hover { background: var(--muted); }
.pr:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; }
.pr .muted { font-size: 10.5px; }
.pr-title.muted { font-size: 11.5px; }
.prs-head { margin: 0 0 2px; padding: 0 5px; font-size: 10.5px; font-weight: 600; color: var(--muted-fg); }
.pr-state { display: inline-flex; color: var(--muted-fg); }
.pr-state.open { color: var(--success); }
.pr-state.merged { color: #a371f7; }
.pr-state.closed { color: var(--destructive); }
:root.light .pr-state.merged { color: #8250df; }
.pr-ci { display: inline-flex; }
.pr-ci.success { color: var(--success); }
.pr-ci.failure { color: var(--destructive); }
.prs-more { align-self: flex-start; margin: 2px 5px 0; }
`
