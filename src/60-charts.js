/* ======================== Icônes & graphiques ======================== */
const ray = (r1, r2) => [0, 45, 90, 135, 180, 225, 270, 315].map((a) => { const r = (a * Math.PI) / 180; return `<line x1="${(r1 * Math.cos(r)).toFixed(1)}" y1="${(r1 * Math.sin(r)).toFixed(1)}" x2="${(r2 * Math.cos(r)).toFixed(1)}" y2="${(r2 * Math.sin(r)).toFixed(1)}"/>`; }).join('');
const ICON = {
  sun: `<circle r="6"/>${ray(9, 13)}`,
  home: '<path d="M-12,1 L0,-10 L12,1"/><path d="M-8,-2 V11 H8 V-2"/><path d="M-2.5,11 V4 H2.5 V11"/>',
  battery: '<rect x="-7" y="-10" width="14" height="22" rx="2"/><path d="M-3,-13 H3"/><path d="M-1.5,-4 L-3.5,2 H1.5 L-0.5,7"/>',
  grid: '<path d="M-8,12 L-2.5,-12 H2.5 L8,12"/><path d="M-11,-6 H11"/><path d="M-6,1 H6"/><path d="M-5.5,1 L4,8 M5.5,1 L-4,8"/>',
  inverter: '<rect x="-12" y="-12" width="24" height="24" rx="5"/><path d="M-7,1 C-5,-6 -2,-6 0,1 C2,8 5,8 7,1"/>',
  heater: '<path d="M0,-11 C6,-3 8,1 8,4 A8,8 0 0 1 -8,4 C-8,1 -6,-3 0,-11Z"/><path d="M-3,5 A3,3 0 0 0 1,8"/>',
  ac: '<path d="M0,-12 V12 M-10.4,-6 L10.4,6 M-10.4,6 L10.4,-6"/><path d="M-3,-10 L0,-7 L3,-10 M-3,10 L0,7 L3,10"/>',
  ev: '<path d="M-11,4 V-1 L-8,-7 H8 L11,-1 V4 Z"/><circle cx="-6" cy="6" r="2.5"/><circle cx="6" cy="6" r="2.5"/><path d="M-11,-1 H11"/>',
  plug: '<path d="M-5,-12 V-5 M5,-12 V-5 M-9,-5 H9 V0 A9,9 0 0 1 -9,0 Z M0,9 V13"/>',
  bolt: '<path d="M2,-12 L-7,2 H0 L-2,12 L7,-2 H0 Z"/>',
  pump: '<circle r="9"/><path d="M0,-9 C5,-4 5,4 0,9 M-9,0 H9"/>',
  gen: '<rect x="-11" y="-8" width="22" height="16" rx="3"/><path d="M-2,-4 L-5,1 H0 L-2,5"/><path d="M4,-3 V3"/>',
  gear: '<circle r="4"/><path d="M0,-11 V-7 M0,7 V11 M-11,0 H-7 M7,0 H11 M-7.8,-7.8 L-5,-5 M5,5 L7.8,7.8 M-7.8,7.8 L-5,5 M5,-5 L7.8,-7.8"/>',
  clock: '<circle r="10"/><path d="M0,-6 V0 L4,3"/>',
  custom: '<path d="M-9,-6 H9 M-9,0 H9 M-9,6 H9"/><circle cx="-3" cy="-6" r="2" fill="currentColor"/><circle cx="4" cy="0" r="2" fill="currentColor"/><circle cx="-1" cy="6" r="2" fill="currentColor"/>',
  mode: '<circle r="10"/><path d="M0,-10 A10,10 0 0 1 0,10 Z" fill="currentColor"/>',
};
const LOAD_ICONS = { heater: 'Chauffe-eau', ac: 'Climatisation', ev: 'Véhicule électrique', pump: 'Pompe / piscine', plug: 'Prise / appareil', bolt: 'Autre' };
const icon = (name, size = 20, sw = 1.8) => `<svg width="${size}" height="${size}" viewBox="-14 -14 28 28" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${ICON[name] || ICON.bolt}</svg>`;

/* Tracés limités à la plage visible [a, b] (minutes depuis le début de la période), avec un point de marge
   de chaque côté. st = pas des données en minutes (5 min, 1 h ou 1 jour). */
function pathOf(arr, x, y, a = 0, b = 1440, st = STEP) {
  let d = '', pen = false;
  const i0 = Math.max(0, Math.floor(a / st) - 1), i1 = Math.min((arr?.length || 0) - 1, Math.ceil(b / st) + 1);
  for (let i = i0; i <= i1; i++) {
    const v = arr[i];
    if (!ok(v)) { pen = false; continue; }
    d += `${pen ? 'L' : 'M'}${x(i * st + st / 2).toFixed(1)},${y(v).toFixed(1)}`; pen = true;
  }
  return d;
}
function areaOf(arr, x, y, a = 0, b = 1440, st = STEP) {
  if (!arr?.length) return '';
  const i0 = Math.max(0, Math.floor(a / st) - 1), i1 = Math.min(arr.length - 1, Math.ceil(b / st) + 1);
  if (i1 < i0) return '';
  // aire découpée là où les données manquent (futur, trous)
  let d = '', run = [];
  const flush = () => { if (run.length) { d += `M${run[0][0]},${y(0).toFixed(1)}L${run.map((p) => p.join(',')).join('L')}L${run[run.length - 1][0]},${y(0).toFixed(1)}Z`; run = []; } };
  for (let i = i0; i <= i1; i++) {
    if (!ok(arr[i])) { flush(); continue; }
    run.push([x(i * st + st / 2).toFixed(1), y(Math.max(0, arr[i])).toFixed(1)]);
  }
  flush();
  return d;
}
/* Graduations adaptées au zoom (au moins ~64 px entre deux étiquettes), sur une ou plusieurs journées. */
function timeTicks(a, b, pw, t0 = null) {
  const span = b - a, out = [];
  const dayOf = (m) => (t0 ? addDays(t0, Math.floor(m / 1440)) : null);
  if (span > 60 * 1440 && t0) {
    // plusieurs mois : un repère par mois (ou tous les 2, 3, 6 mois)
    const every = [1, 2, 3, 6, 12].find((k) => (pw * 30.4 * 1440 * k) / span >= 64) || 12;
    for (let d = pStartOfMonth(dayOf(a)); ; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
      const m = Math.round((d - t0) / P_DAY) * 1440;
      if (m > b) break;
      if (m >= a && d.getMonth() % every === 0) out.push({ m, l: cap1(fmtDate(d, { month: 'short', ...(d.getMonth() === 0 ? { year: '2-digit' } : {}) }).replace('.', '')) });
    }
    return out;
  }
  const step = [5, 10, 15, 30, 60, 120, 180, 240, 360, 720, 1440, 2880, 10080, 20160].find((st) => (pw * st) / span >= 64) || 20160;
  for (let m = Math.ceil(a / step) * step; m <= b + 1e-6; m += step) {
    let l;
    if (m % 1440 === 0 && t0 && (step >= 720 || span > 1440 || m > 0)) {
      const d = dayOf(m);
      l = step >= 10080 ? fmtDate(d, { day: 'numeric', month: 'short' }) : cap1(fmtDate(d, { weekday: 'short', day: 'numeric' }).replace('.', ''));
      if (span <= 1440 && step < 720) l = `${l} 0h`;
    } else l = step < 60 || m % 60 ? fmtHM(m % 1440) : `${Math.floor((m % 1440) / 60)}h`;
    out.push({ m, l });
  }
  return out;
}
const DAY_GEO = { H: 250, ml: 44, mr: 12, mt: 18, mb: 24 };

/* Courbe d'une journée : une seule échelle (kW), recalée sur la plage visible [a, b]. */
function dayChartSVG({ w, S, fc, minute, tg, sun, a = 0, b = 1440, sel, prev }) {
  const st = S.step || STEP;
  const { H, ml, mr, mt, mb } = DAY_GEO, pw = w - ml - mr, ph = H - mt - mb;
  const imp = (S.grid || []).map((v) => (ok(v) ? Math.max(0, v) : null));
  const exp = (S.grid || []).map((v) => (ok(v) ? Math.max(0, -v) : null));
  const i0 = Math.max(0, Math.floor(a / st)), i1 = Math.ceil(b / st);
  const vis = [];
  const take = (arr) => { for (let i = i0; i <= i1 && i < (arr?.length || 0); i++) if (ok(arr[i])) vis.push(arr[i]); };
  if (tg.pv) take(S.pv);
  if (tg.load) take(S.load);
  if (tg.forecast) fc.forEach((p) => { if (p.m >= a - 60 && p.m <= b + 60) vis.push(p.w); });
  if (tg.import) take(imp);
  if (tg.export) take(exp);
  if (prev && tg.pv) take(prev);
  const ax = niceAxis((Math.max(400, ...vis) / 1000) * 1.06);
  const x = (m) => ml + ((m - a) / (b - a)) * pw;
  const y = (wv) => mt + ph - (wv / 1000 / ax.max) * ph;
  let g = '';
  for (let v = 0; v <= ax.max + 1e-9; v += ax.step) g += `<line class="gridl" x1="${ml}" x2="${w - mr}" y1="${y(v * 1000)}" y2="${y(v * 1000)}"/><text x="${ml - 8}" y="${y(v * 1000) + 4}" text-anchor="end">${nf1.format(v).replace(/,0$/, '')}</text>`;
  const xt = timeTicks(a, b, pw, S.t0).map((t) => { const xx = x(t.m), an = xx < ml + 16 ? 'start' : xx > w - mr - 16 ? 'end' : 'middle'; return `<text x="${xx.toFixed(1)}" y="${H - 6}" text-anchor="${an}">${t.l}</text>`; }).join('');
  const band = sun ? `<rect x="${x(sun.sr)}" y="${mt}" width="${Math.max(0, x(sun.ss) - x(sun.sr))}" height="${ph}" fill="var(--solar)" opacity=".045"/>` : '';
  const fcPts = fc.filter((p) => p.m >= a - 90 && p.m <= b + 90);
  const fcPath = fcPts.length ? 'M' + fcPts.map((p) => `${x(p.m).toFixed(1)},${y(p.w).toFixed(1)}`).join('L') : '';
  const parts = [];
  if (prev && tg.pv) parts.push(`<path d="${pathOf(prev, x, y, a, b, st)}" fill="none" stroke="var(--text-2)" stroke-width="1.5" stroke-dasharray="1 3" stroke-linecap="round" opacity=".8"/>`);
  if (tg.pv) parts.push(`<path d="${areaOf(S.pv, x, y, a, b, st)}" fill="var(--solar-soft)"/><path d="${pathOf(S.pv, x, y, a, b, st)}" fill="none" stroke="var(--solar)" stroke-width="2" stroke-linejoin="round"/>`);
  if (tg.forecast && fcPath) parts.push(`<path d="${fcPath}" fill="none" stroke="var(--solar)" stroke-width="1.6" stroke-dasharray="5 4" opacity=".9"/>`);
  if (tg.import) parts.push(`<path d="${pathOf(imp, x, y, a, b, st)}" fill="none" stroke="var(--gridc)" stroke-width="2"/>`);
  if (tg.export) parts.push(`<path d="${pathOf(exp, x, y, a, b, st)}" fill="none" stroke="var(--gridc)" stroke-width="2" stroke-dasharray="2 3"/>`);
  if (tg.load) parts.push(`<path d="${pathOf(S.load, x, y, a, b, st)}" fill="none" stroke="var(--home)" stroke-width="2" stroke-linejoin="round"/>`);
  const now = ok(minute) && minute >= a && minute <= b ? `<line class="nowline" x1="${x(minute)}" x2="${x(minute)}" y1="${mt}" y2="${mt + ph}"/>` : '';
  const selR = sel ? `<rect x="${Math.min(x(sel[0]), x(sel[1]))}" y="${mt}" width="${Math.abs(x(sel[1]) - x(sel[0]))}" height="${ph}" fill="var(--text)" opacity=".08" stroke="var(--text-2)" stroke-dasharray="3 3"/>` : '';
  const svg = `<svg viewBox="0 0 ${w} ${H}" height="${H}" role="img" aria-label="Courbe de puissance">
    <defs><clipPath id="dayClip"><rect x="${ml}" y="0" width="${pw}" height="${H}"/></clipPath></defs>
    <g class="axis">${g}${xt}<text x="${ml - 8}" y="8" text-anchor="end">kW</text></g>
    <g clip-path="url(#dayClip)">${band}${parts.join('')}${now}${selR}</g>
    <line class="cross" data-cross y1="${mt}" y2="${mt + ph}"/><g data-dots></g></svg>`;
  return { svg, geo: { ml, pw, w, a, b, mt, ph, ymax: ax.max } };
}
/* Vue d'ensemble de la journée avec la fenêtre visible (glisser pour se déplacer). */
const NAV_H = 38;
function navSVG({ w, S, a, b, minute, fc = [] }) {
  const st = S.step || STEP, T = S.total || 1440;
  const ml = DAY_GEO.ml, mr = DAY_GEO.mr, pw = w - ml - mr, H = NAV_H, mt = 3, ph = H - 6;
  const mx = Math.max(400, ...(S.pv || []).filter(ok), ...(S.load || []).filter(ok), ...fc.map((p) => p.w));
  const x = (m) => ml + (m / T) * pw, y = (v) => mt + ph - (Math.max(0, v) / mx) * ph;
  const xa = x(a), xb = x(b), full = a <= 0 && b >= T;
  return `<svg viewBox="0 0 ${w} ${H}" height="${H}" aria-hidden="true">
    <rect x="${ml}" y="${mt}" width="${pw}" height="${ph}" rx="6" fill="var(--surface-2)"/>
    <path d="${areaOf(S.pv, x, y, 0, T, st)}" fill="var(--solar-soft)"/><path d="${pathOf(S.pv, x, y, 0, T, st)}" fill="none" stroke="var(--solar)" stroke-width="1.2"/>
    <path d="${pathOf(S.load, x, y, 0, T, st)}" fill="none" stroke="var(--home)" stroke-width="1" opacity=".8"/>
    ${fc.length ? `<path d="M${fc.map((p) => `${x(p.m).toFixed(1)},${y(p.w).toFixed(1)}`).join('L')}" fill="none" stroke="var(--solar)" stroke-width="1" stroke-dasharray="3 3"/>` : ''}
    ${ok(minute) ? `<line x1="${x(minute)}" x2="${x(minute)}" y1="${mt}" y2="${mt + ph}" stroke="var(--crit)" stroke-width="1.2"/>` : ''}
    ${full ? '' : `<rect x="${ml}" y="${mt}" width="${Math.max(0, xa - ml)}" height="${ph}" fill="var(--surface)" opacity=".72"/><rect x="${xb}" y="${mt}" width="${Math.max(0, ml + pw - xb)}" height="${ph}" fill="var(--surface)" opacity=".72"/>`}
    <rect data-nav="move" x="${xa}" y="${mt}" width="${Math.max(2, xb - xa)}" height="${ph}" rx="5" fill="${full ? 'transparent' : 'var(--text)'}" fill-opacity="${full ? 0 : 0.05}" stroke="var(--text-2)" stroke-width="1.4"/>
    <rect data-nav="l" x="${xa - 5}" y="${mt + ph / 2 - 9}" width="10" height="18" rx="3" fill="var(--surface)" stroke="var(--text-2)" stroke-width="1.2"/>
    <rect data-nav="r" x="${xb - 5}" y="${mt + ph / 2 - 9}" width="10" height="18" rx="3" fill="var(--surface)" stroke="var(--text-2)" stroke-width="1.2"/>
  </svg>`;
}
function socSVG({ w, soc, minute, reserve, a = 0, b = 1440, st = STEP }) {
  const H = 78, ml = DAY_GEO.ml, mr = DAY_GEO.mr, mt = 6, ph = H - mt - 16, pw = w - ml - mr;
  const x = (m) => ml + ((m - a) / (b - a)) * pw, y = (v) => mt + ph - (v / 100) * ph;
  const line = pathOf(soc, x, y, a, b, st);
  const area = line ? `${line}L${line.match(/([\d.]+),[\d.]+$/)?.[1] || ml},${y(0)}L${line.match(/^M([\d.]+)/)?.[1] || ml},${y(0)}Z` : '';
  return `<svg viewBox="0 0 ${w} ${H}" height="${H}" aria-label="État de charge de la batterie">
    <defs><clipPath id="socClip"><rect x="${ml}" y="0" width="${pw}" height="${H}"/></clipPath></defs>
    <g class="axis">${[0, 50, 100].map((v) => `<line class="gridl" x1="${ml}" x2="${w - mr}" y1="${y(v)}" y2="${y(v)}"/><text x="${ml - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('')}</g>
    ${ok(reserve) ? `<line x1="${ml}" x2="${w - mr}" y1="${y(reserve)}" y2="${y(reserve)}" stroke="var(--serious)" stroke-dasharray="4 3" opacity=".7"/>` : ''}
    <g clip-path="url(#socClip)">${line && !/L.*M/.test(line) ? `<path d="${area}" fill="var(--battery-soft)"/>` : ''}${line ? `<path d="${line}" fill="none" stroke="var(--battery)" stroke-width="2"/>` : ''}
    ${ok(minute) && minute >= a && minute <= b ? `<line class="nowline" x1="${x(minute)}" x2="${x(minute)}" y1="${mt}" y2="${mt + ph}"/>` : ''}</g>
    <line class="cross" data-cross y1="${mt}" y2="${mt + ph}"/></svg>`;
}
/* Barres arrondies (4 px) en haut, ancrées sur la ligne de base */
const topRound = (x, y, w, h, r = 4) => {
  if (h <= 0) return '';
  const rr = Math.min(r, h, w / 2);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
};
function forecastBarsSVG({ w, days }) {
  const H = 170, mt = 20, mb = 32, ml = 4, mr = 4, pw = w - ml - mr, ph = H - mt - mb;
  const ax = niceAxis(Math.max(1, ...days.map((d) => d.kwh)) * 1.1);
  const bw = pw / Math.max(days.length, 1), gap = Math.min(16, bw * 0.32);
  const bars = days.map((d, k) => {
    const h = (d.kwh / ax.max) * ph, bx = ml + k * bw + gap / 2, by = mt + ph - h, bwi = bw - gap;
    const lbl = k === 0 ? 'Auj.' : k === 1 ? 'Dem.' : cap1(fmtDate(d.date, { weekday: 'short' }).replace('.', ''));
    return `<path d="${topRound(bx, by, bwi, h)}" fill="var(--solar)" opacity="${k === 0 ? 1 : 0.6}"/>
      <text x="${bx + bwi / 2}" y="${by - 6}" text-anchor="middle" font-size="11.5" fill="var(--text)" font-weight="600">${fmtKWhShort(d.kwh)}</text>
      <text x="${bx + bwi / 2}" y="${H - 16}" text-anchor="middle" font-size="11" fill="var(--text-2)">${lbl}</text>
      <text x="${bx + bwi / 2}" y="${H - 3}" text-anchor="middle" font-size="10.5" fill="var(--muted)">${d.date.getDate()}</text>
      <rect class="bar-hit" data-i="${k}" x="${ml + k * bw}" y="${mt}" width="${bw}" height="${ph + 20}"/>`;
  }).join('');
  return `<svg viewBox="0 0 ${w} ${H}" height="${H}" aria-label="Prévision de production"><line class="gridl" x1="${ml}" x2="${w - mr}" y1="${mt + ph}" y2="${mt + ph}"/>${bars}</svg>`;
}
const HIST_MODES = {
  both: { label: 'Prod. et conso', segs: [] },
  prod: { label: 'Production', segs: [['direct', 'Consommée sur place', 'var(--home)'], ['bc', 'Vers la batterie', 'var(--battery)'], ['exp', 'Injectée', 'var(--gridc)']] },
  cons: { label: 'Consommation', segs: [['direct', 'Solaire direct', 'var(--solar)'], ['bd', 'Batterie', 'var(--battery)'], ['imp', 'Réseau', 'var(--gridc)']] },
};
/* Mode « Prod. et conso » : production au-dessus de l'axe, consommation en dessous (en miroir).
   Ce qui est produit et consommé sur place apparaît dans la même couleur des deux côtés. */
const HIST_UP = [['direct', 'Consommée sur place', 'var(--solar)', 1], ['bc', 'Stockée en batterie', 'var(--battery)', 1], ['exp', 'Injectée sur le réseau', 'var(--solar)', 0.4]];
const HIST_DOWN = [['direct', 'Solaire', 'var(--solar)', 1], ['bd', 'Batterie', 'var(--battery)', 1], ['imp', 'Réseau', 'var(--gridc)', 1]];
const botRound = (x, y, w, h, r = 4) => {
  if (h <= 0) return '';
  const rr = Math.min(r, h, w / 2);
  return `M${x},${y}H${x + w}V${y + h - rr}Q${x + w},${y + h} ${x + w - rr},${y + h}H${x + rr}Q${x},${y + h} ${x},${y + h - rr}Z`;
};
function histMirrorSVG({ w, buckets, hasBattery, prev }) {
  const H = 300, ml = 40, mr = 6, mt = 22, mb = 24, pw = w - ml - mr, ph = H - mt - mb;
  const noB = ([k]) => hasBattery || (k !== 'bc' && k !== 'bd');
  const up = HIST_UP.filter(noB), dn = HIST_DOWN.filter(noB);
  const tot = (b, st) => st.reduce((s, [k]) => s + Math.max(0, b[k] || 0), 0);
  const P = prev || [];
  const maxU = Math.max(0.2, ...buckets.map((b) => tot(b, up)), ...P.map((b) => (b ? tot(b, up) : 0))), maxD = Math.max(0.2, ...buckets.map((b) => tot(b, dn)), ...P.map((b) => (b ? tot(b, dn) : 0)));
  const ax = niceAxis(Math.max(maxU, maxD) * 1.05);
  // l'axe zéro est placé selon les maxima de chaque côté (avec un minimum de 25 % pour chaque moitié)
  const nu = Math.max(1, Math.ceil((maxU * 1.05) / ax.step)), nd = Math.max(1, Math.ceil((maxD * 1.05) / ax.step));
  const fr = clamp(nu / (nu + nd), 0.25, 0.75), y0 = mt + ph * fr, su = (ph * fr) / (nu * ax.step), sd = (ph * (1 - fr)) / (nd * ax.step);
  let g = '';
  for (let k = 1; k <= nu; k++) { const yy = y0 - k * ax.step * su; g += `<line class="gridl" x1="${ml}" x2="${w - mr}" y1="${yy}" y2="${yy}"/><text x="${ml - 6}" y="${yy + 4}" text-anchor="end">${fmtKWhShort(k * ax.step)}</text>`; }
  for (let k = 1; k <= nd; k++) { const yy = y0 + k * ax.step * sd; g += `<line class="gridl" x1="${ml}" x2="${w - mr}" y1="${yy}" y2="${yy}"/><text x="${ml - 6}" y="${yy + 4}" text-anchor="end">${fmtKWhShort(k * ax.step)}</text>`; }
  g += `<line x1="${ml}" x2="${w - mr}" y1="${y0}" y2="${y0}" stroke="var(--text-2)" stroke-width="1"/><text x="${ml - 6}" y="${y0 + 4}" text-anchor="end">0</text>`;
  const n = buckets.length, bw = pw / n, gap = Math.max(2, Math.min(12, bw * 0.3));
  const every = Math.max(1, Math.ceil(n / Math.max(1, pw / 42)));
  let bars = '';
  buckets.forEach((b, i) => {
    let bx = ml + i * bw + gap / 2, bwi = Math.max(1, bw - gap);
    if (prev) {
      // comparaison : période précédente en barre grisée à gauche, comme le tableau Énergie
      const gw = Math.max(1, bwi * 0.4), pb = P[i];
      if (pb) {
        const vu = tot(pb, up) * su, vd = tot(pb, dn) * sd;
        if (vu > 0.5) bars += `<path d="${topRound(bx, y0 - vu, gw, vu, Math.min(3, gw / 2))}" fill="var(--text-2)" fill-opacity=".28"/>`;
        if (vd > 0.5) bars += `<path d="${botRound(bx, y0, gw, vd, Math.min(3, gw / 2))}" fill="var(--text-2)" fill-opacity=".28"/>`;
      }
      bx += gw + 1; bwi = Math.max(1, bwi - gw - 1);
    }
    const r = Math.min(4, bwi / 2);
    for (const [st, dir] of [[up, -1], [dn, 1]]) {
      const vis = st.filter(([k]) => (b[k] || 0) > 0.0005);
      let acc = 0;
      vis.forEach(([k, , col, op], j) => {
        const v = Math.max(0, b[k]), sc = dir < 0 ? su : sd;
        const a0 = acc * sc + (j > 0 ? 1 : 0), h = v * sc - (j > 0 ? 1 : 0);
        acc += v;
        if (h < 0.5) return;
        const last = j === vis.length - 1, fo = op < 1 ? ` fill-opacity="${op}"` : '';
        const yy = dir < 0 ? y0 - a0 - h : y0 + a0;
        bars += last ? `<path d="${dir < 0 ? topRound(bx, yy, bwi, h, r) : botRound(bx, yy, bwi, h, r)}" fill="${col}"${fo}/>` : `<rect x="${bx}" y="${yy}" width="${bwi}" height="${h}" fill="${col}"${fo}/>`;
      });
    }
    if (i % every === 0) bars += `<text x="${ml + i * bw + bw / 2}" y="${H - 6}" text-anchor="middle">${esc(b.label)}</text>`;
    bars += `<rect class="bar-hit" data-i="${i}" x="${ml + i * bw}" y="${mt}" width="${bw}" height="${ph}"/>`;
  });
  const side = `<text x="${ml + 4}" y="${mt - 8}" class="hside">▲ Production</text><text x="${ml + 4}" y="${mt + ph + 0}" class="hside" dy="-4">▼ Consommation</text>`;
  return `<svg viewBox="0 0 ${w} ${H}" height="${H}" aria-label="Historique : production au-dessus de l'axe, consommation en dessous"><g class="axis">${g}${bars}<text x="${ml - 6}" y="8" text-anchor="end">kWh</text></g>${side}</svg>`;
}
function histSVG({ w, buckets, mode, hasBattery, prev }) {
  if (mode === 'both') return histMirrorSVG({ w, buckets, hasBattery, prev });
  const H = 236, ml = 40, mr = 6, mt = 20, mb = 24, pw = w - ml - mr, ph = H - mt - mb;
  const noB = ([k]) => hasBattery || (k !== 'bc' && k !== 'bd');
  const segs = HIST_MODES[mode].segs.filter(noB);
  const stacks = [segs.map(([k, , c]) => [k, c, 1])];
  const sumOf = (b) => (b ? Math.max(...stacks.map((st) => st.reduce((s, [k]) => s + Math.max(0, b[k] || 0), 0))) : 0);
  const tot = buckets.map(sumOf), ptot = (prev || []).map(sumOf);
  const ax = niceAxis(Math.max(0.5, ...tot, ...ptot) * 1.05);
  const n = buckets.length, bw = pw / n, gap = Math.max(2, Math.min(10, bw * 0.28));
  const y = (v) => mt + ph - (v / ax.max) * ph;
  let g = '';
  for (let v = 0; v <= ax.max + 1e-9; v += ax.step) g += `<line class="gridl" x1="${ml}" x2="${w - mr}" y1="${y(v)}" y2="${y(v)}"/><text x="${ml - 6}" y="${y(v) + 4}" text-anchor="end">${fmtKWhShort(v)}</text>`;
  const every = Math.max(1, Math.ceil(n / Math.max(1, pw / 42)));
  let bars = '';
  buckets.forEach((b, i) => {
    let bx = ml + i * bw + gap / 2, bwi = Math.max(1, bw - gap);
    if (prev) {
      // comparaison : période précédente en barre grisée à gauche, comme le tableau Énergie
      const gw = Math.max(1, bwi * 0.4), v = ptot[i] || 0;
      if (v > 0.0005) bars += `<path d="${topRound(bx, y(v), gw, y(0) - y(v), Math.min(3, gw / 2))}" fill="var(--text-2)" fill-opacity=".28"/>`;
      bx += gw + 1; bwi = Math.max(1, bwi - gw - 1);
    }
    const sw = bwi;
    stacks.forEach((st, si) => {
      const sx = bx + si * (sw + 2);
      let acc = 0;
      const visible = st.filter(([k]) => b[k] > 0.0005);
      visible.forEach(([k, col, op], j) => {
        const v = Math.max(0, b[k]);
        const y0 = y(acc), y1 = y(acc + v);
        const h = y0 - y1 - (j > 0 ? 2 : 0);
        if (h < 0.5) { acc += v; return; }
        const top = j === visible.length - 1;
        const fo = op < 1 ? ` fill-opacity="${op}"` : '';
        bars += top ? `<path d="${topRound(sx, y1, sw, h, Math.min(4, sw / 2))}" fill="${col}"${fo}/>` : `<rect x="${sx}" y="${y1}" width="${sw}" height="${h}" fill="${col}"${fo}/>`;
        acc += v;
      });
    });
    if (i % every === 0) bars += `<text x="${ml + i * bw + bw / 2}" y="${H - 6}" text-anchor="middle">${esc(b.label)}</text>`;
    bars += `<rect class="bar-hit" data-i="${i}" x="${ml + i * bw}" y="${mt}" width="${bw}" height="${ph}"/>`;
  });
  return `<svg viewBox="0 0 ${w} ${H}" height="${H}" aria-label="Historique d'énergie"><g class="axis">${g}${bars}<text x="${ml - 6}" y="6" text-anchor="end">kWh</text></g></svg>`;
}
