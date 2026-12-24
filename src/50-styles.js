/* ============================== Styles ============================== */
const CSS = `
:host { display:block; height:100%; }
.root {
  --bg:#121211; --surface:#1a1a19; --surface-2:#232321; --surface-3:#2b2b28; --border:#2e2e2b;
  --text:#f0efec; --text-2:#c3c2b7; --muted:#8f8e86; --grid-line:#2b2b28;
  --solar:#c98500; --solar-soft:rgba(201,133,0,.22); --home:#2fa35e; --battery:#d6508a; --battery-soft:rgba(214,80,138,.22);
  --gridc:#3a86e0; --gen:#9085e9; --loads:#d95926; --good:#0ca30c; --warn:#fab219; --serious:#ec835a; --crit:#d03b3b; --accent:#3987e5;
  --shadow: 0 10px 40px rgba(0,0,0,.45);
  color-scheme:dark;
  font-family: Inter, "SF Pro Text", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  background:var(--bg); color:var(--text); min-height:100%; box-sizing:border-box; font-variant-numeric: tabular-nums;
  -webkit-font-smoothing: antialiased;
}
.root[data-theme="light"] {
  --bg:#f3f2ef; --surface:#fcfcfb; --surface-2:#f1f0ec; --surface-3:#e8e7e2; --border:#e2e1dc;
  --text:#0b0b0b; --text-2:#52514e; --muted:#76756f; --grid-line:#e8e7e3;
  --solar:#c98500; --solar-soft:rgba(237,161,0,.22); --home:#218a4a; --battery:#c23d78; --battery-soft:rgba(194,61,120,.2);
  --gridc:#2a72cc; --gen:#6250d6; --loads:#eb6834; --accent:#2a78d6; --shadow: 0 10px 40px rgba(0,0,0,.15);
  color-scheme:light;
}
* { box-sizing:border-box; }
button { font:inherit; color:inherit; }
header { display:flex; align-items:center; gap:14px; padding:12px 24px; position:sticky; top:0; z-index:20;
  background:color-mix(in srgb, var(--bg) 90%, transparent); backdrop-filter: blur(10px); border-bottom:1px solid var(--border); flex-wrap:wrap; }
.menu { display:none; background:none; border:0; font-size:22px; cursor:pointer; padding:4px 8px; }
.narrow .menu { display:block; }
h1 { font-size:20px; margin:0; font-weight:650; letter-spacing:-.01em; display:flex; align-items:center; gap:10px; }
h1 svg { color:var(--solar); }
.clock { color:var(--muted); font-size:12.5px; margin-top:2px; }
.spacer { flex:1; }
.chip { font-size:12px; padding:5px 10px; border-radius:999px; border:1px solid var(--border); color:var(--text-2); display:inline-flex; gap:6px; align-items:center; background:var(--surface); white-space:nowrap; }
.chip .dot { width:8px; height:8px; border-radius:50%; background:var(--good); flex:none; }
.chip.warn .dot { background:var(--warn); } .chip.crit .dot { background:var(--crit); } .chip.info .dot { background:var(--accent); }
.btn { background:var(--surface-2); border:1px solid var(--border); border-radius:10px; padding:7px 12px; cursor:pointer; font-size:13px; display:inline-flex; align-items:center; gap:6px; }
.btn:hover { background:var(--surface-3); }
.btn.primary { background:var(--accent); border-color:var(--accent); color:#fff; }
.btn.danger { background:var(--crit); border-color:var(--crit); color:#fff; }
.btn.icon { padding:7px 9px; }
.btn[disabled] { opacity:.5; cursor:default; }
.demo-bar { display:flex; align-items:center; gap:12px; font-size:12px; color:var(--text-2); flex-wrap:wrap; }
.demo-bar input[type=range] { width:170px; accent-color:var(--solar); }
.demo-bar output { font-weight:650; color:var(--text); min-width:40px; }
main { padding:18px 24px 40px; display:grid; gap:16px; grid-template-columns: repeat(12, minmax(0,1fr)); grid-auto-flow: row dense; max-width:1720px; margin:0 auto; }
.card { background:var(--surface); border:1px solid var(--border); border-radius:16px; padding:18px 20px; min-width:0; position:relative; }
.card[data-size="s"] { grid-column: span 4; } .card[data-size="m"] { grid-column: span 6; } .card[data-size="l"] { grid-column: span 8; } .card[data-size="xl"] { grid-column: span 12; }
@media (max-width: 1280px) { .card[data-size="s"] { grid-column: span 6; } .card[data-size="l"], .card[data-size="m"] { grid-column: span 12; } }
.compact main { grid-template-columns: 1fr; padding:12px; gap:12px; }
.compact .card { grid-column: 1 / -1 !important; padding:16px 14px; }
.card h2 { font-size:12.5px; font-weight:650; color:var(--text-2); margin:0 0 12px; text-transform:uppercase; letter-spacing:.07em; }
.card-head { display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; margin-bottom:10px; }
.card-head h2 { margin:0; }
.muted { color:var(--muted); } .small { font-size:12px; }
.empty { color:var(--muted); font-size:13px; padding:8px 0; }
.hint { font-size:12.5px; color:var(--text-2); background:var(--surface-2); border-radius:10px; padding:10px 12px; margin-top:10px; line-height:1.45; }
.hint b { color:var(--text); }
.seg { display:inline-flex; background:var(--surface-2); border:1px solid var(--border); border-radius:10px; padding:2px; gap:2px; flex-wrap:wrap; }
.seg button { border:0; background:none; padding:5px 10px; border-radius:8px; cursor:pointer; font-size:12.5px; color:var(--text-2); }
.seg button.on { background:var(--surface); color:var(--text); box-shadow:0 1px 3px rgba(0,0,0,.2); }
.toggles { display:flex; gap:6px; flex-wrap:wrap; }
.tg { border:1px solid var(--border); background:var(--surface); border-radius:999px; padding:4px 10px 4px 8px; font-size:12px; cursor:pointer; display:inline-flex; align-items:center; gap:6px; color:var(--muted); }
.tg.on { color:var(--text); border-color:var(--text-2); }
.tg i { width:12px; height:3px; border-radius:2px; display:inline-block; opacity:.35; }
.tg.on i { opacity:1; }
.tg i.dash { background: repeating-linear-gradient(90deg, var(--solar) 0 4px, transparent 4px 7px) !important; }

/* Flux */
.flow > svg { width:100%; height:auto; display:block; max-height:470px; }
.node circle.bg { fill:var(--surface-2); stroke-width:2; }
.node .lbl { font-size:12px; fill:var(--muted); font-weight:500; }
.node .val { font-size:20px; fill:var(--text); font-weight:650; }
.node .sub { font-size:11.5px; fill:var(--text-2); }
.flow .ico, .node .ico { fill:none; stroke-width:1.8; stroke-linecap:round; stroke-linejoin:round; }
.node.off { opacity:.35; }
.node.alert circle.bg, .node.alert .sk-box, .node.alert .orb-box { stroke:var(--crit) !important; }
.wire { fill:none; stroke:var(--grid-line); stroke-width:3; stroke-linecap:round; }
/* Points animés : taille et vitesse proportionnelles à la puissance (réglées en JS), période de 20 unités. */
.dots { fill:none; stroke-width:6; stroke-linecap:round; stroke-dasharray:0.1 19.9; opacity:0; transition:opacity .4s, stroke-width .6s; animation:flow 1s linear infinite; }
.dots.on { opacity:1; } .dots.rev { animation-name:flowrev; }
@keyframes flow { to { stroke-dashoffset:-20; } } @keyframes flowrev { to { stroke-dashoffset:20; } }
.root.anim-off .dots { animation:none; }
@media (prefers-reduced-motion: reduce) { .root:not(.anim-always) .dots { animation:none; } }
.compact .flow--classic .node .val { font-size:30px; } .compact .flow--classic .node .lbl { font-size:19px; } .compact .flow--classic .node .sub { font-size:17px; }

/* Flux : pied commun (puces MPPT / bridage / prévision) */
.flow-foot { display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; margin-top:10px; padding-top:10px; border-top:1px solid var(--border); }
.flow-foot:empty, .flow-foot:not(:has(.fpill:not([style*="display:none"]):not([style*="display: none"]))) { display:none; }
.flow-foot-mppts, .flow-foot-meta { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
.fpill { display:inline-flex; align-items:center; gap:6px; font-size:11.5px; color:var(--text-2); background:var(--surface-2); border:1px solid var(--border); border-radius:999px; padding:3px 9px; white-space:nowrap; }
.fpill b { color:var(--text); font-weight:600; }
.fpill i { width:7px; height:7px; border-radius:50%; display:inline-block; flex:none; }
.fpill.warn { border-color:color-mix(in srgb, var(--warn) 55%, var(--border)); background:color-mix(in srgb, var(--warn) 12%, var(--surface-2)); color:var(--text); font-weight:600; }

/* Template 1 : Distribution HA */
.flow--ha svg { max-height:460px; }
.ha-ring { stroke-width:3.2 !important; fill:var(--surface-2); }
.ha-wire { stroke-width:2.2; opacity:.55; transition:opacity .4s; }
.ha-wire.dim { opacity:.16; }
.ha-glow { transition:opacity .6s; pointer-events:none; }
.ha-val { font-size:15px !important; font-weight:700 !important; }
.ha-val-sm { font-size:13px !important; font-weight:700 !important; }
.ha-kwh { font-size:10px !important; fill:var(--text-2) !important; }
.ha-lbl { font-size:12.5px !important; fill:var(--text-2) !important; font-weight:600 !important; }
.ha-sub { font-size:11px !important; fill:var(--muted) !important; }
.ha-inv-pill rect { fill:var(--surface-2); stroke:var(--border); stroke-width:1; }
.ha-inv-pill text { font-size:11px; fill:var(--text-2); font-weight:500; }
.flow--ha circle[id^="ring-hm-"], .flow--ha #socRing { transition:stroke-dasharray .5s, stroke-dashoffset .5s; }

/* Template 3 : Flux Sankey */
.flow--sankey svg { max-height:370px; }
.sk-col { font-size:10.5px; font-weight:700; fill:var(--muted); letter-spacing:.09em; }
.sk-box { fill:var(--surface-2); stroke:var(--border); stroke-width:1.2; }
.sk-lbl { font-size:11.5px !important; font-weight:600 !important; fill:var(--text-2) !important; }
.sk-val { font-size:17px !important; font-weight:700 !important; }
.sk-val-sm { font-size:13px !important; font-weight:700 !important; }
.sk-sub { font-size:10.5px !important; fill:var(--muted) !important; }
.sk-rib { fill:none; stroke-linecap:butt; opacity:0; transition:stroke-width .5s, opacity .4s; }
.sk-rib.sk-curt { stroke-dasharray:7 5; }
.sk-dot { stroke-dasharray:0.1 19.9; }

/* Template 4 : Néon Orbital */
.flow--orbital svg { max-height:380px; }
.orb-wire { stroke-width:2.4; opacity:.6; }
.orb-box { fill:var(--surface-2); stroke:var(--border); stroke-width:1.2; }
.orb-lbl { font-size:10.5px !important; font-weight:700 !important; letter-spacing:.07em; fill:var(--muted) !important; }
.orb-val { font-size:21px !important; font-weight:700 !important; }
.orb-sub { font-size:11px !important; fill:var(--text-2) !important; }
.orb-hub-lbl { font-size:9.5px !important; letter-spacing:.08em; }
.orb-hub-val { font-size:22px !important; font-weight:750 !important; }
.orb-hub-sub { font-size:10px !important; }
.flow--orbital circle[id^="orb-"], .flow--orbital rect[id^="bar-orb-"] { transition:stroke-dasharray .5s, width .5s, x .5s; }

/* Template 5 : Cartes & Bus (mobile-first) */
.cb-mix-head { display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; font-size:12px; color:var(--text-2); margin-bottom:6px; }
.cb-mix-right { display:flex; align-items:center; gap:8px; }
.cb-mix-right b { color:var(--text); font-weight:650; }
.cb-mix { display:flex; height:10px; border-radius:999px; overflow:hidden; background:var(--grid-line); gap:2px; }
.cb-mix > div { height:100%; transition:width .5s; min-width:0; }
.cb-bus { width:100%; height:36px; display:block; margin:6px 0 10px; }
.cb-grid { display:grid; grid-template-columns:repeat(auto-fit, minmax(145px, 1fr)); gap:10px; }
.cb-tile { background:var(--surface-2); border:1px solid var(--border); border-top:3px solid var(--tc, var(--border)); border-radius:12px; padding:11px 13px; min-width:0; }
.cb-tile.alert { border-color:var(--crit); border-top-color:var(--crit); }
.cb-th { display:flex; align-items:center; gap:6px; font-size:12px; color:var(--text-2); font-weight:600; }
.cb-th svg { width:16px; height:16px; color:var(--tc, var(--text-2)); flex:none; }
.cb-th small { margin-left:auto; color:var(--muted); font-weight:500; font-size:11px; white-space:nowrap; }
.cb-tv { font-size:22px; font-weight:700; letter-spacing:-.02em; margin-top:4px; white-space:nowrap; color:var(--text); }
.cb-tv-sm { font-size:15px; margin-top:7px; white-space:normal; }
.cb-ts { font-size:11.5px; color:var(--text-2); margin-top:2px; line-height:1.35; }
.cb-mppts { display:flex; flex-direction:column; gap:5px; margin-top:8px; padding-top:7px; border-top:1px solid var(--border); }
.cb-mppt { display:grid; grid-template-columns:auto 1fr; gap:2px 8px; align-items:center; font-size:11px; color:var(--muted); }
.cb-mppt b { text-align:right; color:var(--text); font-weight:600; }
.cb-mtrack { grid-column:1 / -1; height:4px; border-radius:2px; background:var(--grid-line); overflow:hidden; }
.cb-mtrack > div { height:100%; border-radius:2px; transition:width .5s; }

/* Sélecteur visuel de templates (Réglages -> Affichage) */
.tpl-grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(185px, 1fr)); gap:10px; margin-bottom:14px; }
.tpl-card { display:flex; flex-direction:column; gap:6px; text-align:left; background:var(--surface-2); border:1.5px solid var(--border); border-radius:12px; padding:10px; cursor:pointer; transition:border-color .15s, background .15s, transform .15s; min-width:0; }
.tpl-card:hover { background:var(--surface-3); border-color:var(--text-2); }
.tpl-card.on { border-color:var(--accent); background:color-mix(in srgb, var(--accent) 10%, var(--surface-2)); box-shadow:0 0 0 1px var(--accent); }
.tpl-prev { background:var(--bg); border:1px solid var(--border); border-radius:8px; padding:6px; display:flex; align-items:center; justify-content:center; height:76px; overflow:hidden; }
.tpl-prev svg { width:100%; height:100%; display:block; }
.tpl-head { display:flex; align-items:center; justify-content:space-between; gap:6px; flex-wrap:wrap; }
.tpl-head b { font-size:13px; color:var(--text); font-weight:650; }
.tpl-tag { font-size:10.5px; color:var(--muted); background:var(--surface); border:1px solid var(--border); border-radius:999px; padding:1px 7px; white-space:nowrap; }
.tpl-card.on .tpl-tag { color:var(--accent); border-color:color-mix(in srgb, var(--accent) 50%, var(--border)); }
.tpl-desc { font-size:11.5px; color:var(--text-2); line-height:1.35; }

/* KPI */
.kpis { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px; }
.kpi { background:var(--surface-2); border-radius:12px; padding:12px 14px; min-width:0; }
.kpi .k { font-size:12px; color:var(--muted); display:flex; align-items:center; gap:6px; }
.kpi .k i { width:8px; height:8px; border-radius:2px; display:inline-block; flex:none; }
.kpi .v { font-size:25px; font-weight:650; letter-spacing:-.02em; margin-top:3px; white-space:nowrap; }
.kpi .v small { font-size:13.5px; font-weight:500; color:var(--text-2); margin-left:3px; }
.kpi .s { font-size:12px; color:var(--text-2); margin-top:3px; line-height:1.35; }
.meter { height:6px; border-radius:3px; background:var(--grid-line); margin-top:9px; overflow:hidden; }
.meter > div { height:100%; border-radius:3px; transition:width .5s; }

/* Graphiques */
.chart { position:relative; }
.chart svg { display:block; width:100%; overflow:visible; }
.axis text { font-size:11px; fill:var(--muted); }
.gridl { stroke:var(--grid-line); stroke-width:1; }
.cross { stroke:var(--text-2); stroke-width:1; stroke-dasharray:3 3; display:none; }
.nowline { stroke:var(--muted); stroke-width:1; }
.tip { position:absolute; pointer-events:none; background:var(--surface-2); border:1px solid var(--border); border-radius:10px; padding:8px 10px; font-size:12px; display:none; white-space:nowrap; box-shadow:var(--shadow); z-index:6; min-width:150px; }
.tip b { display:block; margin-bottom:4px; }
.tip .row { display:flex; justify-content:space-between; gap:14px; color:var(--text-2); }
.tip .row span:last-child { color:var(--text); font-weight:600; }
.tip i { width:8px; height:8px; border-radius:2px; display:inline-block; margin-right:6px; }
.subchart-title { font-size:12px; color:var(--muted); margin:8px 0 2px; }
details.data { margin-top:10px; font-size:12px; color:var(--text-2); }
details.data summary { cursor:pointer; color:var(--muted); padding:4px 0; }
details.data tr.total td { font-weight:650; color:var(--text); border-top:1px solid var(--border); }
.tscroll { overflow-x:auto; }
.hleg { display:flex; flex-wrap:wrap; gap:6px 22px; margin:4px 0 8px; font-size:12px; color:var(--text-2); }
.hleg .grp { display:inline-flex; flex-wrap:wrap; align-items:center; gap:4px 12px; }
.hleg b { color:var(--text); font-weight:600; }
.hleg span > i { display:inline-block; width:10px; height:10px; border-radius:3px; margin-right:5px; vertical-align:-1px; }
.hside { font-size:11px; font-weight:600; fill:var(--text-2); letter-spacing:.02em; }
.daynav { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
.datepick { position:relative; display:inline-flex; }
.datepick input { position:absolute; inset:0; width:100%; height:100%; opacity:0; pointer-events:none; border:0; padding:0; }
.btn.live .dot { width:8px; height:8px; border-radius:50%; background:var(--muted); }
.btn.live.on { color:var(--text); }
.btn.live.on .dot { background:var(--crit); animation:livepulse 2s ease-in-out infinite; }
@keyframes livepulse { 50% { opacity:.3; } }
@media (prefers-reduced-motion: reduce) { .btn.live.on .dot { animation:none; } }
.zoombar { display:flex; gap:4px; }
.zoombar .btn { min-width:34px; justify-content:center; }
#dayWrap { touch-action:pan-y; user-select:none; -webkit-user-select:none; cursor:crosshair; outline:none; border-radius:8px; }
#dayWrap.pan { cursor:grab; } #dayWrap.panning { cursor:grabbing; }
#dayWrap:focus-visible { box-shadow:0 0 0 2px var(--accent); }
#dayNav { touch-action:none; user-select:none; -webkit-user-select:none; cursor:pointer; margin-top:6px; }
#dayNav svg { display:block; width:100%; }
.dayinfo { display:flex; justify-content:space-between; gap:4px 16px; flex-wrap:wrap; font-size:12px; color:var(--text-2); margin-top:6px; }
.dayinfo b { color:var(--text); font-weight:600; }
.dayempty { position:absolute; top:40%; left:0; right:0; text-align:center; color:var(--muted); font-size:13px; pointer-events:none; }
.dayhint { position:absolute; left:50%; top:45%; transform:translate(-50%,-50%); background:var(--surface-2); border:1px solid var(--border); padding:7px 12px; border-radius:9px; font-size:12.5px; opacity:0; transition:opacity .2s; pointer-events:none; box-shadow:var(--shadow); }
.dayhint.show { opacity:1; }
table { border-collapse:collapse; width:100%; }
th, td { text-align:right; padding:5px 8px; border-bottom:1px solid var(--grid-line); font-size:12.5px; }
th { color:var(--muted); font-weight:500; }
th:first-child, td:first-child { text-align:left; }
.bar-hit { fill:transparent; cursor:default; }

/* Toiture */
.roof-wrap { display:flex; justify-content:center; padding:4px 0 10px; }
.roof { display:grid; gap:5px; padding:12px; border-radius:12px; background:linear-gradient(160deg, var(--surface-3), var(--surface-2)); }
.pnl { border-radius:5px; position:relative; display:flex; align-items:center; justify-content:center; flex-direction:column; font-size:10.5px; font-weight:600; color:#fff;
  background-image: linear-gradient(90deg, rgba(255,255,255,.07) 1px, transparent 1px), linear-gradient(rgba(255,255,255,.07) 1px, transparent 1px); background-size: 25% 33.3%; border:2px solid transparent; transition:background-color .5s; }
.pnl.empty { background:transparent !important; border:1px dashed var(--border); }
.pnl small { font-weight:500; opacity:.8; font-size:9.5px; }
.strs { display:grid; gap:10px; }
.str .h { display:flex; justify-content:space-between; font-size:13px; color:var(--text-2); gap:8px; }
.str .h b { color:var(--text); }
.str .d { font-size:11.5px; color:var(--muted); margin-top:2px; }
.sw { width:10px; height:10px; border-radius:3px; display:inline-block; margin-right:6px; vertical-align:-1px; }

/* Batterie */
.batt-top { display:flex; align-items:center; gap:18px; }
.batt-big { font-size:44px; font-weight:700; letter-spacing:-.03em; }
.batt-bar { height:14px; border-radius:7px; background:var(--grid-line); margin:12px 0 6px; position:relative; overflow:hidden; }
.batt-bar > div { position:absolute; inset:0 auto 0 0; background:var(--battery); border-radius:7px; transition:width .6s; }
.batt-bar .mk { position:absolute; top:0; bottom:0; width:2px; background:var(--text-2); opacity:.7; }
.stats { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:7px 16px; margin-top:10px; font-size:13px; }
.stats div { display:flex; justify-content:space-between; gap:8px; color:var(--text-2); }
.stats div b { color:var(--text); font-weight:600; text-align:right; }
.nobatt { display:flex; gap:14px; align-items:flex-start; }
.nobatt svg { flex:none; color:var(--muted); }

/* Alertes */
.alert { display:flex; gap:10px; padding:10px 0; border-bottom:1px solid var(--grid-line); font-size:13px; }
.alert:last-child { border-bottom:0; }
.alert .ic { width:22px; height:22px; border-radius:50%; flex:none; display:flex; align-items:center; justify-content:center; font-size:12px; font-weight:700; color:#111; }
.alert.crit .ic { background:var(--crit); color:#fff; } .alert.warn .ic { background:var(--warn); } .alert.info .ic { background:var(--accent); color:#fff; } .alert.ok .ic { background:var(--good); color:#fff; }
.alert .d { color:var(--text-2); font-size:12px; margin-top:2px; }
.statusrow { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:8px; margin-bottom:8px; }
.statusrow div { background:var(--surface-2); border-radius:10px; padding:8px 10px; font-size:12px; color:var(--muted); }
.statusrow b { display:block; color:var(--text); font-size:14px; margin-top:2px; }

/* Bilan */
.bal-row { margin-bottom:16px; }
.bal-row .t { font-size:13px; color:var(--text-2); margin-bottom:8px; display:flex; justify-content:space-between; }
.bal-row .t b { color:var(--text); }
.stack { display:flex; gap:2px; height:20px; border-radius:6px; overflow:hidden; }
.stack div { height:100%; min-width:2px; transition:flex-grow .6s; }
.bal-leg { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:6px; margin-top:8px; font-size:12px; color:var(--text-2); }
.bal-leg b { color:var(--text); font-size:14px; display:block; }
.bal-leg i { width:8px; height:8px; border-radius:2px; display:inline-block; margin-right:5px; }

/* Historique */
.hist-nav { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.hist-title { font-size:14px; font-weight:600; min-width:150px; text-align:center; }
.totals { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:8px; margin-top:12px; }
.totals div { background:var(--surface-2); border-radius:10px; padding:9px 11px; font-size:12px; color:var(--muted); }
.totals b { display:block; color:var(--text); font-size:16px; margin-top:2px; font-weight:650; }
.delta { font-size:11px; font-weight:600; margin-left:4px; }
.delta.up { color:var(--good); } .delta.down { color:var(--serious); }
.compact .totals { grid-template-columns:repeat(2,minmax(0,1fr)); }

/* Prévision */
.fc-top { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; margin-bottom:10px; }
.fc-top div { background:var(--surface-2); border-radius:10px; padding:9px 11px; font-size:12px; color:var(--muted); }
.fc-top b { display:block; color:var(--text); font-size:17px; margin-top:2px; }
.win { display:flex; gap:10px; align-items:center; font-size:12.5px; color:var(--text-2); padding:8px 0; border-top:1px solid var(--grid-line); }
.win b { color:var(--text); }
.win .tl { flex:1; height:10px; background:var(--grid-line); border-radius:5px; position:relative; overflow:hidden; min-width:80px; }
.win .tl span { position:absolute; top:0; bottom:0; background:var(--solar); border-radius:5px; }

/* Consommateurs */
.load { display:flex; align-items:center; gap:10px; padding:9px 0; border-bottom:1px solid var(--grid-line); font-size:13px; }
.load:last-child { border-bottom:0; }
.load .ic { width:32px; height:32px; border-radius:50%; background:var(--surface-2); display:flex; align-items:center; justify-content:center; flex:none; color:var(--loads); }
.load .nm { flex:1; min-width:0; }
.load .nm span { display:block; color:var(--muted); font-size:12px; }
.load .w { font-weight:650; text-align:right; }
.pill { font-size:10.5px; padding:2px 7px; border-radius:6px; background:var(--surface-2); color:var(--text-2); border:1px solid var(--border); margin-left:6px; white-space:nowrap; }
.pill.on { color:var(--good); border-color:color-mix(in srgb, var(--good) 40%, transparent); }

/* Pilotage */
.tabs { display:flex; gap:4px; border-bottom:1px solid var(--border); margin-bottom:6px; overflow-x:auto; scrollbar-width:none; }
.tabs button { border:0; background:none; padding:8px 12px; cursor:pointer; color:var(--muted); font-size:13px; border-bottom:2px solid transparent; white-space:nowrap; }
.tabs button.on { color:var(--text); border-bottom-color:var(--accent); }
.ctl { display:flex; align-items:center; justify-content:space-between; gap:14px; padding:10px 0; border-bottom:1px solid var(--grid-line); font-size:13px; }
.ctl:last-child { border-bottom:0; }
.ctl .lb { color:var(--text); flex:1; min-width:0; }
.ctl .lb .hp { display:block; color:var(--muted); font-size:11.5px; margin-top:2px; line-height:1.35; }
.ctl .w { display:flex; align-items:center; gap:8px; flex:none; }
.ctl.pending { opacity:.55; }
.ctl.na .lb { color:var(--muted); }
select, input[type=text], input[type=number], input[type=time], input[type=search], textarea {
  background:var(--surface-2); color:var(--text); border:1px solid var(--border); border-radius:8px; padding:6px 8px; font:inherit; font-size:13px; min-width:0; }
select:focus, input:focus, textarea:focus { outline:2px solid color-mix(in srgb, var(--accent) 60%, transparent); outline-offset:0; }
.ctl select { max-width:220px; }
.ctl input[type=range] { width:140px; accent-color:var(--accent); }
.ctl input[type=number] { width:92px; text-align:right; }
.compact .ctl input[type=range] { display:none; }
.unit { color:var(--muted); font-size:12px; min-width:18px; }
.tog { width:42px; height:24px; border-radius:12px; border:0; background:var(--surface-3); position:relative; cursor:pointer; flex:none; transition:background .2s; padding:0; }
.tog::after { content:""; position:absolute; top:3px; left:3px; width:18px; height:18px; border-radius:50%; background:var(--text); transition:left .2s; }
.tog.on { background:var(--good); }
.tog.on::after { left:21px; }
.tog[disabled] { opacity:.4; cursor:default; }
.badge { font-size:10.5px; padding:2px 6px; border-radius:6px; background:var(--surface-2); color:var(--text-2); margin-left:6px; border:1px solid var(--border); vertical-align:1px; }
.badge.danger { color:var(--serious); border-color:color-mix(in srgb, var(--serious) 45%, transparent); }
.tou-tl { position:relative; height:46px; border-radius:10px; overflow:hidden; display:flex; margin:10px 0 4px; border:1px solid var(--border); }
.tou-tl div { height:100%; border-right:2px solid var(--surface); display:flex; flex-direction:column; justify-content:center; padding:0 6px; font-size:11px; color:#fff; overflow:hidden; white-space:nowrap; min-width:0; }
.tou-tl div b { font-size:12px; }
.tou-axis { display:flex; justify-content:space-between; font-size:10.5px; color:var(--muted); margin-bottom:8px; }
.tou-table input[type=number] { width:78px; }
.tou-table td, .tou-table th { padding:6px 4px; }
.tou-table select { max-width:120px; }

/* Capteurs */
.sgroups { columns: 3 320px; column-gap:18px; }
.sgroup { break-inside: avoid; margin-bottom:14px; background:var(--surface-2); border-radius:12px; padding:10px 12px; }
.sgroup h3 { font-size:12px; text-transform:uppercase; letter-spacing:.06em; color:var(--muted); margin:0 0 6px; font-weight:600; display:flex; justify-content:space-between; }
.srow { display:flex; justify-content:space-between; gap:10px; font-size:12.5px; padding:4px 0; border-bottom:1px solid var(--grid-line); }
.srow:last-child { border-bottom:0; }
.srow span { color:var(--text-2); min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.srow b { font-weight:600; white-space:nowrap; }
.srow b.na { color:var(--muted); font-weight:400; }
.srow:hover span { color:var(--text); }

/* Popups */
.overlay { position:fixed; inset:0; background:rgba(0,0,0,.55); z-index:100; display:flex; align-items:center; justify-content:center; padding:20px; backdrop-filter: blur(3px); }
.dialog { background:var(--surface); border:1px solid var(--border); border-radius:18px; box-shadow:var(--shadow); width:min(1120px, 100%); height:min(860px, 100%); display:flex; flex-direction:column; overflow:hidden; }
.dialog.small { width:min(460px,100%); height:auto; }
.dlg-head { display:flex; align-items:center; gap:12px; padding:14px 18px; border-bottom:1px solid var(--border); }
.dlg-head h3 { margin:0; font-size:17px; flex:1; }
.dlg-body { flex:1; display:flex; min-height:0; }
.dlg-nav { width:210px; border-right:1px solid var(--border); padding:10px; overflow:auto; flex:none; }
.dlg-nav button { display:flex; width:100%; text-align:left; border:0; background:none; padding:9px 12px; border-radius:9px; cursor:pointer; color:var(--text-2); font-size:13.5px; gap:8px; align-items:center; }
.dlg-nav button.on { background:var(--surface-2); color:var(--text); font-weight:600; }
.dlg-main { flex:1; overflow:auto; padding:18px 22px 30px; }
.dlg-foot { display:flex; gap:10px; justify-content:flex-end; align-items:center; padding:12px 18px; border-top:1px solid var(--border); }
.dlg-foot .msg { flex:1; font-size:12.5px; color:var(--muted); }
.compact .dlg-body { flex-direction:column; }
.compact .dlg-nav { width:auto; display:flex; overflow-x:auto; border-right:0; border-bottom:1px solid var(--border); padding:6px; }
.compact .dlg-nav button { width:auto; white-space:nowrap; }
.compact .overlay { padding:0; }
.compact .dialog { border-radius:0; height:100%; }
.fs { margin-bottom:22px; }
.fs > h4 { font-size:12px; text-transform:uppercase; letter-spacing:.07em; color:var(--muted); margin:0 0 10px; font-weight:650; display:flex; align-items:center; gap:10px; justify-content:space-between; }
.fs > p { font-size:12.5px; color:var(--text-2); margin:-4px 0 12px; line-height:1.45; }
.grid2 { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px 16px; }
.grid3 { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:10px 16px; }
.compact .grid2, .compact .grid3 { grid-template-columns:1fr; }
.fld { display:flex; flex-direction:column; gap:4px; font-size:12.5px; color:var(--text-2); min-width:0; }
.fld input, .fld select, .fld textarea { width:100%; }
.fld .hp { font-size:11px; color:var(--muted); }
.chk { display:flex; align-items:center; gap:8px; font-size:13px; color:var(--text); cursor:pointer; }
.chk input { width:16px; height:16px; accent-color:var(--accent); }
.erow { display:grid; grid-template-columns: minmax(150px, 230px) minmax(0,1fr) minmax(90px, 150px); gap:10px; align-items:center; padding:5px 0; border-bottom:1px solid var(--grid-line); font-size:12.5px; }
.erow .lb { color:var(--text-2); }
.erow .lb small { display:block; color:var(--muted); font-size:10.5px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.erow input { width:100%; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size:12px; }
.erow .st { font-size:12px; text-align:right; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.st.okv { color:var(--text); } .st.bad { color:var(--crit); } .st.none { color:var(--muted); }
.compact .erow { grid-template-columns: 1fr; gap:4px; }
.compact .erow .st { text-align:left; }
.listrow { display:grid; gap:8px; align-items:end; padding:10px; background:var(--surface-2); border-radius:10px; margin-bottom:8px; }
.roof-edit { display:inline-grid; gap:5px; padding:10px; border-radius:12px; background:var(--surface-2); }
.roof-edit button { width:56px; height:38px; border-radius:5px; border:2px solid transparent; cursor:pointer; color:#fff; font-size:11px; font-weight:650; }
.roof-edit button.empty { background:transparent; border:1px dashed var(--muted); color:var(--muted); }
.check { font-size:12.5px; padding:6px 0; display:flex; gap:8px; }
.check.ok::before { content:"✓"; color:var(--good); font-weight:700; } .check.bad::before { content:"⚠"; color:var(--crit); } .check.na::before { content:"•"; color:var(--muted); }
.cardrow { display:grid; grid-template-columns: 28px 1fr 130px 70px; gap:10px; align-items:center; padding:6px 0; border-bottom:1px solid var(--grid-line); font-size:13px; }
textarea.json { width:100%; height:260px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size:11.5px; }
.toast { position:fixed; bottom:20px; left:50%; transform:translateX(-50%); background:var(--surface-3); color:var(--text); border:1px solid var(--border); padding:10px 16px; border-radius:12px; box-shadow:var(--shadow); font-size:13px; z-index:200; max-width:90vw; }
.toast.err { border-color:var(--crit); }
footer { text-align:center; color:var(--muted); font-size:11px; padding:0 0 24px; }
/* ------- Bandeau de période (comme le tableau Énergie de HA) ------- */
.pbar[hidden] { display:none; }
.pbar.incard { position:static; padding:0; }
.pbar.incard .pb-in { width:100%; max-width:none; box-shadow:none; }
.pbar { position:sticky; bottom:0; z-index:25; display:flex; justify-content:center; padding:8px 12px calc(10px + env(safe-area-inset-bottom)); pointer-events:none; }
.pb-in { pointer-events:auto; position:relative; width:min(100%, 600px); display:flex; align-items:center; gap:2px; background:var(--surface); border:1px solid var(--border); border-radius:14px; padding:4px 6px 4px 4px; box-shadow:0 6px 24px rgba(0,0,0,.28); }
.root[data-theme="light"] .pb-in { box-shadow:0 6px 24px rgba(0,0,0,.12); }
.pb-date { flex:1; min-width:0; display:flex; align-items:center; gap:12px; background:none; border:0; border-radius:10px; padding:6px 10px; cursor:pointer; text-align:left; }
@media (hover:hover) { .pb-date:hover { background:var(--surface-2); } }
.pb-cal { color:var(--text-2); display:flex; }
.pb-t { display:flex; flex-direction:column; min-width:0; }
.pb-t b { font-size:16px; font-weight:650; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.pb-t small { font-size:12px; color:var(--muted); }
.pb-spin { width:16px; height:16px; border:2px solid var(--border); border-top-color:var(--accent); border-radius:50%; animation:pbspin .8s linear infinite; flex:none; }
@keyframes pbspin { to { transform:rotate(360deg); } }
.pb-acts { display:flex; align-items:center; gap:2px; flex:none; }
.pb-now { border:0; border-radius:999px; padding:6px 12px; font-size:13px; font-weight:600; cursor:pointer; background:color-mix(in srgb, var(--accent) 18%, transparent); color:var(--accent); margin-right:4px; }
.pb-now:hover { background:color-mix(in srgb, var(--accent) 28%, transparent); }
.pb-ib { width:40px; height:40px; border:0; border-radius:50%; background:none; display:inline-flex; align-items:center; justify-content:center; cursor:pointer; color:var(--text-2); }
.pb-ib:hover { background:var(--surface-2); color:var(--text); }
.pb-ib:focus-visible, .pb-date:focus-visible, .pb-now:focus-visible, .pb-d:focus-visible, .pb-pre:focus-visible { outline:2px solid var(--accent); outline-offset:1px; }
.pb-backdrop { position:fixed; inset:0; background:transparent; pointer-events:auto; z-index:-1; }
.pb-backdrop.dim { background:rgba(0,0,0,.32); }
.pb-menu { position:absolute; right:0; bottom:calc(100% + 8px); min-width:240px; background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:6px; box-shadow:var(--shadow); display:flex; flex-direction:column; z-index:2; }
.pb-menu button { display:flex; align-items:center; gap:12px; border:0; background:none; text-align:left; padding:10px 12px; border-radius:8px; cursor:pointer; font-size:14px; }
.pb-menu button:hover { background:var(--surface-2); }
.pb-menu svg { color:var(--text-2); }
.pb-pop { position:absolute; left:0; bottom:calc(100% + 8px); background:var(--surface); border:1px solid var(--border); border-radius:18px; box-shadow:var(--shadow); z-index:2; overflow:hidden; width:min(470px, calc(100vw - 24px)); }
.pb-body { display:flex; }
.pb-presets { display:flex; flex-direction:column; border-right:1px solid var(--border); padding:8px 0; width:162px; flex:none; }
.pb-pre { border:0; background:none; text-align:left; padding:11px 14px; font-size:13.5px; cursor:pointer; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.pb-pre:hover { background:var(--surface-2); }
.pb-calbox { flex:1; padding:10px 12px 6px; min-width:0; }
.pb-calh { display:flex; align-items:center; gap:2px; margin-bottom:6px; }
.pb-calh b { flex:1; text-align:center; font-size:14px; font-weight:650; }
.pb-calh .pb-ib { width:34px; height:34px; }
.pb-grid { display:grid; grid-template-columns:repeat(7, 1fr); row-gap:4px; }
.pb-wd { text-align:center; font-size:11.5px; color:var(--muted); font-weight:600; padding:6px 0; }
.pb-d { border:0; background:none; padding:0; height:36px; cursor:pointer; display:flex; align-items:center; justify-content:center; font-size:13.5px; position:relative; }
.pb-d span { width:34px; height:34px; border-radius:50%; display:flex; align-items:center; justify-content:center; position:relative; z-index:1; }
.pb-d:hover span { background:var(--surface-2); }
.pb-d.out { color:var(--muted); opacity:.55; }
.pb-d.today span { box-shadow:inset 0 0 0 1px var(--text-2); }
.pb-d.in { background:color-mix(in srgb, var(--accent) 18%, transparent); }
.pb-d.s { border-radius:18px 0 0 18px; } .pb-d.e { border-radius:0 18px 18px 0; } .pb-d.s.e { border-radius:18px; }
.pb-d.s span, .pb-d.e span { background:var(--accent); color:#fff; box-shadow:none; }
.pb-foot { display:flex; justify-content:flex-end; gap:8px; padding:10px 12px; border-top:1px solid var(--border); }
.pb-txt { border:0; background:none; color:var(--accent); font-weight:600; padding:9px 14px; border-radius:999px; cursor:pointer; }
.pb-txt:hover { background:color-mix(in srgb, var(--accent) 12%, transparent); }
.pb-ok { border:0; background:var(--accent); color:#fff; font-weight:600; padding:9px 18px; border-radius:999px; cursor:pointer; }
.pb-ok[disabled] { opacity:.5; cursor:default; }
.pb-pop.narrow { width:calc(100vw - 24px); max-width:470px; }
.pb-pop.narrow .pb-body { flex-direction:column; }
.pb-pop.narrow .pb-presets { flex-direction:row; width:auto; overflow-x:auto; border-right:0; border-bottom:1px solid var(--border); padding:8px; gap:6px; scrollbar-width:none; }
.pb-pop.narrow .pb-pre { border:1px solid var(--border); border-radius:999px; padding:7px 12px; flex:none; }
/* Cartes « en direct » quand on consulte une autre période */
.livebadge { display:none; }
.root.past .card[data-live] > .livebadge { display:inline-flex; position:absolute; top:-10px; right:16px; z-index:1; }
.root.past .livebadge, .livebadge.inl { align-items:center; gap:4px; font-size:11px; font-weight:650; letter-spacing:.02em; padding:2px 9px; border-radius:999px; color:var(--crit); background:var(--surface); border:1px solid color-mix(in srgb, var(--crit) 45%, var(--border)); }
.livebadge.inl { display:inline-flex; }
.tg i.dot3 { background:repeating-linear-gradient(90deg,var(--text-2) 0 2px,transparent 2px 5px); }
b.strE { color:var(--solar); font-weight:650; }
`;
