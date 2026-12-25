export const OVERVIEW_CSS = `
/* The fourth tab and live count badges must leave room for all three actions. */
main .topbar { height:auto; flex-wrap:wrap; padding:3px 0; }
main .top-tabs { flex:1 1 auto; flex-wrap:wrap; }
main .top-actions { margin-inline-start:auto; }
:root.light {
  --surface:var(--orca-card, #fff); --canvas:var(--orca-background, #fafbfc);
  --fg:var(--orca-card-foreground, var(--orca-foreground,#192638)); --muted-fg:var(--orca-muted-foreground,#596a80);
  --muted:var(--orca-muted,#edf2f7); --border:var(--orca-border,#dce4ed); --hover:var(--orca-accent,#eff4fa);
}
@media(max-width:440px){
  main .top-tab { padding-inline:4px; gap:2px; }
  main .top-tabs { gap:0; }
  main .top-tab:not(:first-child) .tab-badge { display:none }
}
@media(max-width:325px){
  main .top-tab { font-size:11px; padding-inline:3px; }
  main .icon-button.tiny { width:21px; }
}
.ov {
  --ov-blue:light-dark(#315bc1,#a4bcff); --ov-green:light-dark(#087454,#62dfb0);
  --ov-orange:light-dark(#9b5605,#ffca76); --ov-red:light-dark(#b73343,#ff919b);
  --ov-line:color-mix(in srgb,var(--ov-green) 35%,var(--border));
  --ov-card:var(--surface); --ov-radius:12px; --ov-gap:18px;
  font-variant-numeric:tabular-nums; font-size:13px; overflow-wrap:anywhere;
  container:overview / inline-size; display:flex; flex-direction:column; gap:10px;
}
.ov :where(button,select) { cursor:pointer; }
.ov :where(button,select,input):focus-visible { outline:2px solid var(--ov-blue); outline-offset:1px; }
.ov :is(.ov-tools,.ov-brand,.ov-actions,.ov-actions label,.ov-line,.ov-source,.ov-meta,.ov-task-head,.ov-bottom,.ov-fold) {
  display:flex; align-items:center; gap:8px; min-width:0;
}
.ov :is(.ov-tools,.ov-line,.ov-source,.ov-meta,.ov-bottom) { justify-content:space-between; flex-wrap:wrap; }
.ov-tools { padding:2px; }
.ov-brand svg,.ov-local { color:var(--ov-blue) }
.ov-brand h2 { font-size:16px; margin:0; font-weight:650; }
.ov-brand time,.ov-actions,.ov-help,.ov-source { font-size:12px; color:var(--muted-fg); }
.ov-actions { flex-wrap:wrap; }
.ov-actions select { border-radius:7px; border:1px solid var(--border); padding:5px 6px; color:var(--fg); background:var(--surface); }
.ov-actions label { cursor:pointer; min-height:30px; padding:0 5px; }
.ov-actions input { margin:0; width:14px; height:14px; accent-color:var(--ov-blue); }
.ov-decisions { padding:4px 9px; border:1px solid color-mix(in srgb,var(--ov-orange) 32%, var(--border)); background:color-mix(in srgb,var(--ov-orange) 4%,var(--ov-card)); border-radius:10px; }
.ov-decisions .group-head { color:var(--ov-orange); }
.ov-decisions .group-head .group-count { margin-left:0; }
.ov-canvas {
  padding:18px; border-radius:var(--ov-radius);
  background:radial-gradient(color-mix(in srgb,var(--muted-fg) 14%, transparent) .8px,transparent 1px) 0 0/16px 16px,
    color-mix(in srgb,var(--ov-blue) 3%,var(--canvas));
}
.ov-hub,.ov-parent,.ov-leaf,.ov-fold {
  text-align:left; border:1px solid var(--border); background:var(--ov-card);
  box-shadow:0 2px 5px #18273e06; border-radius:var(--ov-radius); color:var(--fg); width:100%; min-width:0;
}
.ov-hub { max-width:495px; margin:auto; border-color:color-mix(in srgb,var(--ov-blue) 32%,var(--border));
  background:linear-gradient(120deg,color-mix(in srgb,var(--ov-blue) 6%,var(--ov-card)),var(--ov-card)); }
.ov-root,.ov-parent { display:grid; width:100%; align-items:center; text-align:left; gap:8px;
  grid-template-columns:auto minmax(0,1fr) auto auto; padding:12px; }
.ov-root { background:none; border:0; border-radius:inherit; padding:14px; gap:12px; }
.ov-symbol { display:grid; place-items:center; border-radius:10px; height:34px; width:34px;
  color:var(--ov-blue); background:color-mix(in srgb,currentColor 9%,var(--ov-card)); }
.ov-root .ov-symbol { height:38px; width:38px; color:white; background:linear-gradient(135deg,#3459c9,#6855de); }
.ov-name { min-width:0; display:grid; gap:2px; color:var(--muted-fg); font-size:12px; }
.ov-name b { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.ov-name>span { overflow-wrap:anywhere; }
.ov-quota span { display:inline-block; max-width:100%; }
.ov-name b,.ov-task-head b { color:var(--fg); font-size:15px; font-weight:650; }
.ov-root b { font-size:16px; }
.ov-quota,.ov-count,.ov-tag { font-size:12px; background:color-mix(in srgb,currentColor 8%,var(--ov-card)); padding:4px 8px;
  border-radius:7px; font-weight:550; color:var(--ov-blue); min-width:0; }
.ov-quota,.ov-count { max-width:14em; }
.ov-arrow { display:block; width:7px; height:7px; border:solid var(--muted-fg); border-width:1.5px 1.5px 0 0; transform:rotate(45deg); margin:0 4px; flex:none; }
.ov [aria-expanded=true]>.ov-arrow { transform:rotate(135deg); margin-bottom:3px; }
.ov button:is(.ov-parent,.ov-root,.ov-task,.ov-toggle,.ov-fold):hover { background:var(--hover); }
.ov-usage { padding:10px 15px; border-top:1px solid var(--border); display:grid; gap:6px; }
.ov-remote { color:var(--ov-green); }
.ov-bar { display:flex; height:6px; border-radius:8px; overflow:hidden; background:var(--ov-green); }
.ov-bar span { background:var(--ov-blue); }
.ov-source { flex-wrap:wrap; justify-content:space-between; }
.ov-grid { --cols:3; display:grid; grid-template-columns:repeat(var(--cols), minmax(0,1fr)); gap:var(--ov-gap); align-items:start; position:relative; padding-top:32px; }
.ov-n1 { --cols:1; max-width:495px; margin:auto; }
.ov-n2 { --cols:2; }
.ov-canvas>.ov-grid::before,.ov-canvas>.ov-grid::after,.ov-canvas>.ov-n3>.ov-bot:nth-child(2)::before {
  content:""; position:absolute; pointer-events:none; top:0; left:50%; height:16px; border-left:1.5px solid var(--ov-line); }
.ov-canvas>.ov-grid::after { top:15px; left:calc((100% + var(--ov-gap)) / var(--cols) / 2 - var(--ov-gap) / 2);
  right:calc((100% + var(--ov-gap)) / var(--cols) / 2 - var(--ov-gap) / 2);
  border:1.5px solid var(--ov-line); border-bottom:0; border-radius:13px 13px 0 0; }
.ov-canvas>.ov-n1::before { height:32px; }
.ov-canvas>.ov-n1::after { display:none; }
.ov-canvas>.ov-n3>.ov-bot:nth-child(2)::before { top:-17px; height:17px; }
.ov-bot,.ov-leaf,.ov-fold { position:relative; min-width:0; }
.ov-running { --tone:var(--ov-green); }
.ov-waiting { --tone:var(--ov-orange); }
.ov-failed { --tone:var(--ov-red); }
.ov-unknown,.ov-done { --tone:var(--muted-fg); }
.ov-count,.ov-state { color:var(--tone); }
.ov-parent { border-color:color-mix(in srgb,var(--tone) 24%,var(--border)); }
.ov-bot:nth-child(even) .ov-symbol { color:var(--ov-green); }
.ov-bottom { grid-column:1/-1; font-size:12px; color:var(--muted-fg); line-height:1.55; }
.ov-breakdown { border-top:1px solid var(--border); padding-top:6px; }
.ov-children { padding:1px 0 0 22px; }
.ov-leaf,.ov-children>.ov-fold { margin-top:9px; border-radius:10px; }
.ov-leaf { display:grid; grid-template-columns:minmax(0,1fr) 28px; }
.ov-leaf:is(.ov-waiting,.ov-failed) { border-color:color-mix(in srgb,var(--tone) 35%,var(--border)); }
.ov-children>:is(.ov-leaf,.ov-fold)::before,.ov-children>:is(.ov-leaf,.ov-fold):not(:last-child)::after {
  content:""; position:absolute; pointer-events:none; top:-11px; left:-13px; width:12px; height:30px; border:solid var(--ov-line); border-width:0 0 1.5px 1.5px; border-radius:0 0 0 7px; }
.ov-children>:is(.ov-leaf,.ov-fold):not(:last-child)::after { height:calc(100% + 12px); width:0; border-bottom:none; border-radius:0; }
.ov-task { display:grid; gap:5px; min-width:0; grid-template-columns:minmax(0,1fr); padding:10px 0 10px 12px;
  color:var(--fg); background:none; border:0; text-align:left; border-radius:9px 0 0 9px; }
.ov-task-head b { font-size:13px; font-weight:600; }
.ov-state { display:inline-flex; gap:6px; align-items:center; font-size:12px; font-weight:600; flex:none; }
.ov-state i { height:7px; width:7px; border-radius:50%; background:currentColor; box-shadow:0 0 0 3px color-mix(in srgb,currentColor 10%,transparent); }
.ov-note,.ov-meta,.ov-spend,.ov-detail,.ov-empty,.ov-fold { color:var(--muted-fg); font-size:12px; }
.ov-note,.ov-task-head b,.ov-meta,.ov-detail { overflow-wrap:anywhere; min-width:0; }
.ov-leaf:not(.expanded) :is(.ov-note,.ov-task-head b,.ov-tag) { display:block; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.ov-tag { max-width:100%; border-radius:5px; padding:2px 6px; }
.ov-toggle { border:0; border-radius:0 9px 9px 0; background:none; display:grid; place-items:center; padding:0; }
.ov-detail,.ov-error,.ov-warn { grid-column:1/-1; padding:5px 12px 10px; line-height:1.6; font-size:12px; }
.ov-worker-total {
  grid-column:1/-1; margin:0 10px; padding:7px 0 9px; border-top:1px solid var(--border);
  display:flex; align-items:center; flex-wrap:wrap; gap:3px 12px; justify-content:space-between;
  color:var(--muted-fg); font-size:12px; line-height:1.5;
}
.ov-worker-total b { color:var(--fg); font-weight:600; }
.ov-detail button { display:block; padding:5px 0; color:var(--ov-blue); background:none; border:none; }
.ov-error { color:var(--ov-red); }
.ov-warn { color:var(--ov-orange); }
.ov-empty { text-align:center; padding:14px; }
.ov-fold { border-style:dashed; padding:10px 12px; justify-content:space-between; }
.ov-idle { margin-top:16px; }
.ov-idle .ov-grid { padding-top:10px; }
.ov-help { padding:0 3px; }
@container overview (max-width:995px) {
  .ov-n3 { --cols:2; }
  .ov-canvas>.ov-n3>.ov-bot:nth-child(2)::before { display:none; }
}
@container overview (max-width:655px) {
  .ov-grid { --cols:1; padding-top:16px; gap:12px; }
  .ov-canvas>.ov-grid::after { display:none; }
  .ov-canvas>.ov-grid::before { height:16px; }
  .ov-hub,.ov-n1 { max-width:none; }
  .ov-canvas { padding:10px; }
  .ov-tools { justify-content:space-between; }
}
.ov.compact { gap:7px; --ov-radius:9px; font-size:12px; }
.ov.compact .ov-canvas { padding:0; background:none; }
.ov.compact .ov-grid { --cols:1; padding-top:8px; gap:7px; }
.ov.compact .ov-grid::before,.ov.compact .ov-grid::after,.ov.compact .ov-canvas>.ov-n3>.ov-bot:nth-child(2)::before { display:none; }
.ov.compact .ov-parent,.ov.compact .ov-root { padding:9px; gap:6px; }
.ov.compact .ov-usage { padding:8px 10px; }
.ov.compact .ov-name b { font-size:13px; }
.ov.compact .ov-children { padding-left:14px; }
.ov.compact .ov-task { padding:8px 0 8px 9px; gap:4px; }
.ov.compact .ov-leaf { margin-top:6px; }
.ov.compact :is(.ov-tag,.ov-meta,.ov-count,.ov-state,.ov-source,.ov-name,.ov-bottom) { font-size:11px; }
.ov.compact .ov-symbol { display:none; }
.ov.compact .ov-root,.ov.compact .ov-parent { grid-template-columns:minmax(0,1fr) auto auto; }
.ov.compact .ov-idle { margin-top:8px; }
@container overview (max-width:330px) {
  .ov .ov-hub .ov-root { grid-template-columns:minmax(0,1fr) auto; }
  .ov-root .ov-quota { grid-column:1; grid-row:2; justify-self:start; max-width:none; }
  .ov-root .ov-arrow { grid-column:2; grid-row:1/3; }
}
@container overview (max-width:400px) {
  .ov-symbol { display:none; }
  .ov-root,.ov-parent { grid-template-columns:minmax(0,1fr) auto auto; padding:9px; gap:5px; }
  .ov-quota,.ov-count { max-width:11em; padding:4px 5px; font-size:11px; }
  .ov-name { font-size:11px; }
  .ov-name b { font-size:14px; }
  .ov-tools .ov-actions { width:100%; justify-content:space-between; }
  .ov-usage .ov-source { gap:2px; }
  .ov-decisions { padding:2px 4px; }
}
`
