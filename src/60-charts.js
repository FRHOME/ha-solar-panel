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

function pathOf(arr, x, y) {
  let d = '', pen = false;
  arr.forEach((v, i) => {
    if (!ok(v)) { pen = false; return; }
    d += `${pen ? 'L' : 'M'}${x(i * STEP + STEP / 2).toFixed(1)},${y(v).toFixed(1)}`; pen = true;
  });
  return d;
}
function areaOf(arr, x, y) {
  if (!arr?.length) return '';
  const pts = arr.map((v, i) => `${x(i * STEP + STEP / 2).toFixed(1)},${y(ok(v) ? Math.max(0, v) : 0).toFixed(1)}`);
  return `M${x(STEP / 2).toFixed(1)},${y(0).toFixed(1)}L${pts.join('L')}L${x((arr.length - 1) * STEP + STEP / 2).toFixed(1)},${y(0).toFixed(1)}Z`;
}

/* Courbe du jour : une seule échelle (kW) */
function dayChartSVG({ w, S, fc, minute, tg, mppts, sun }) {
  const H = 250, ml = 44, mr = 12, mt = 18, mb = 24, pw = w - ml - mr, ph = H - mt - mb;
  const imp = (S.grid || []).map((v) => (ok(v) ? Math.max(0, v) : null));
  const exp = (S.grid || []).map((v) => (ok(v) ? Math.max(0, -v) : null));
  const vis = [];
  if (tg.pv && !tg.strings) vis.push(...S.pv.filter(ok));
  if (tg.strings) (S.strings || []).forEach((a, k) => { if (mppts[k]?.panels !== 0) vis.push(...a.filter(ok)); });
  if (tg.load) vis.push(...S.load.filter(ok));
  if (tg.forecast) vis.push(...fc.map((p) => p.w));
  if (tg.import) vis.push(...imp.filter(ok));
  if (tg.export) vis.push(...exp.filter(ok));
  const ax = niceAxis((Math.max(800, ...vis) / 1000) * 1.06);
  const x = (m) => ml + (m / 1440) * pw;
  const y = (wv) => mt + ph - (wv / 1000 / ax.max) * ph;
  let g = '';
  for (let v = 0; v <= ax.max + 1e-9; v += ax.step) g += `<line class="gridl" x1="${ml}" x2="${w - mr}" y1="${y(v * 1000)}" y2="${y(v * 1000)}"/><text x="${ml - 8}" y="${y(v * 1000) + 4}" text-anchor="end">${nf1.format(v).replace(/,0$/, '')}</text>`;
  let xt = '';
  for (let h = 0; h <= 24; h += 3) xt += `<text x="${x(h * 60)}" y="${H - 6}" text-anchor="middle">${h}h</text>`;
  const band = sun ? `<rect x="${x(sun.sr)}" y="${mt}" width="${Math.max(0, x(sun.ss) - x(sun.sr))}" height="${ph}" fill="var(--solar)" opacity=".045"/>` : '';
  const fcPath = fc.length ? 'M' + fc.map((p) => `${x(p.m).toFixed(1)},${y(p.w).toFixed(1)}`).join('L') : '';
  const parts = [];
  if (tg.pv && !tg.strings) parts.push(`<path d="${areaOf(S.pv, x, y)}" fill="var(--solar-soft)"/><path d="${pathOf(S.pv, x, y)}" fill="none" stroke="var(--solar)" stroke-width="2" stroke-linejoin="round"/>`);
  if (tg.strings) (S.strings || []).forEach((a, k) => mppts[k]?.panels !== 0 && parts.push(`<path d="${pathOf(a, x, y)}" fill="none" stroke="${mppts[k]?.color || 'var(--solar)'}" stroke-width="2" stroke-linejoin="round"/>`));
  if (tg.forecast && fcPath) parts.push(`<path d="${fcPath}" fill="none" stroke="var(--solar)" stroke-width="1.6" stroke-dasharray="5 4" opacity=".9"/>`);
  if (tg.import) parts.push(`<path d="${pathOf(imp, x, y)}" fill="none" stroke="var(--gridc)" stroke-width="2"/>`);
  if (tg.export) parts.push(`<path d="${pathOf(exp, x, y)}" fill="none" stroke="var(--gridc)" stroke-width="2" stroke-dasharray="2 3"/>`);
  if (tg.load) parts.push(`<path d="${pathOf(S.load, x, y)}" fill="none" stroke="var(--home)" stroke-width="2" stroke-linejoin="round"/>`);
  const svg = `<svg viewBox="0 0 ${w} ${H}" height="${H}" role="img" aria-label="Puissances de la journée">
    <g class="axis">${g}${xt}<text x="${ml - 8}" y="8" text-anchor="end">kW</text></g>${band}${parts.join('')}
    <line class="nowline" x1="${x(minute)}" x2="${x(minute)}" y1="${mt}" y2="${mt + ph}"/>
    <line class="cross" data-cross y1="${mt}" y2="${mt + ph}"/></svg>`;
  return { svg, geo: { ml, pw, w } };
}
function socSVG({ w, soc, minute, reserve }) {
  const H = 78, ml = 44, mr = 12, mt = 6, ph = H - mt - 16, pw = w - ml - mr;
  const x = (m) => ml + (m / 1440) * pw, y = (v) => mt + ph - (v / 100) * ph;
  const pts = soc.map((v, i) => (ok(v) ? `${x(i * STEP + STEP / 2).toFixed(1)},${y(v).toFixed(1)}` : null)).filter(Boolean);
  const first = pts[0]?.split(',')[0], last = pts[pts.length - 1]?.split(',')[0];
  return `<svg viewBox="0 0 ${w} ${H}" height="${H}" aria-label="État de charge de la batterie">
    <g class="axis">${[0, 50, 100].map((v) => `<line class="gridl" x1="${ml}" x2="${w - mr}" y1="${y(v)}" y2="${y(v)}"/><text x="${ml - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('')}</g>
    ${ok(reserve) ? `<line x1="${ml}" x2="${w - mr}" y1="${y(reserve)}" y2="${y(reserve)}" stroke="var(--serious)" stroke-dasharray="4 3" opacity=".7"/>` : ''}
    ${pts.length ? `<path d="M${first},${y(0)}L${pts.join('L')}L${last},${y(0)}Z" fill="var(--battery-soft)"/><path d="M${pts.join('L')}" fill="none" stroke="var(--battery)" stroke-width="2"/>` : ''}
    <line class="nowline" x1="${x(minute)}" x2="${x(minute)}" y1="${mt}" y2="${mt + ph}"/>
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
  prod: { label: 'Production', segs: [['direct', 'Consommée sur place', 'var(--home)'], ['bc', 'Vers la batterie', 'var(--battery)'], ['exp', 'Injectée', 'var(--gridc)']] },
  cons: { label: 'Consommation', segs: [['direct', 'Solaire direct', 'var(--solar)'], ['bd', 'Batterie', 'var(--battery)'], ['imp', 'Réseau', 'var(--gridc)']] },
};
function histSVG({ w, buckets, mode, hasBattery }) {
  const H = 236, ml = 40, mr = 6, mt = 20, mb = 24, pw = w - ml - mr, ph = H - mt - mb;
  const segs = HIST_MODES[mode].segs.filter(([k]) => hasBattery || (k !== 'bc' && k !== 'bd'));
  const tot = buckets.map((b) => segs.reduce((s, [k]) => s + Math.max(0, b[k]), 0));
  const ax = niceAxis(Math.max(0.5, ...tot) * 1.05);
  const n = buckets.length, bw = pw / n, gap = Math.max(2, Math.min(10, bw * 0.28));
  const y = (v) => mt + ph - (v / ax.max) * ph;
  let g = '';
  for (let v = 0; v <= ax.max + 1e-9; v += ax.step) g += `<line class="gridl" x1="${ml}" x2="${w - mr}" y1="${y(v)}" y2="${y(v)}"/><text x="${ml - 6}" y="${y(v) + 4}" text-anchor="end">${fmtKWhShort(v)}</text>`;
  const every = n > 24 ? 5 : n > 12 ? 3 : 1;
  let bars = '';
  buckets.forEach((b, i) => {
    const bx = ml + i * bw + gap / 2, bwi = Math.max(1, bw - gap);
    let acc = 0;
    const visible = segs.filter(([k]) => b[k] > 0.0005);
    visible.forEach(([k, , col], j) => {
      const v = Math.max(0, b[k]);
      const y0 = y(acc), y1 = y(acc + v);
      let h = y0 - y1 - (j > 0 ? 2 : 0);
      if (h < 0.5) { acc += v; return; }
      const top = j === visible.length - 1;
      bars += top ? `<path d="${topRound(bx, y1, bwi, h)}" fill="${col}"/>` : `<rect x="${bx}" y="${y1}" width="${bwi}" height="${h}" fill="${col}"/>`;
      acc += v;
    });
    if (i % every === 0 || n <= 12) bars += `<text x="${bx + bwi / 2}" y="${H - 6}" text-anchor="middle">${esc(b.label)}</text>`;
    bars += `<rect class="bar-hit" data-i="${i}" x="${ml + i * bw}" y="${mt}" width="${bw}" height="${ph}"/>`;
  });
  return `<svg viewBox="0 0 ${w} ${H}" height="${H}" aria-label="Historique d'énergie"><g class="axis">${g}${bars}<text x="${ml - 6}" y="6" text-anchor="end">kWh</text></g></svg>`;
}
