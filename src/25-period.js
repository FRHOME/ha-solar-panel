/* ======================================================================
 * Période affichée : reprise à l'identique du sélecteur du tableau Énergie
 * de Home Assistant (hui-energy-period-selector, calc_date_range, shiftDateRange).
 * Une période = { start, end } : start à 00:00, end à 23:59:59.999 (jours entiers).
 * ==================================================================== */
const PERIOD_PRESETS = [
  ['today', "Aujourd'hui"], ['yesterday', 'Hier'], ['this_week', 'Cette semaine'], ['this_month', 'Ce mois-ci'],
  ['this_quarter', 'Ce trimestre'], ['this_year', 'Cette année'], ['now-7d', '7 derniers jours'],
  ['now-30d', '30 derniers jours'], ['now-365d', '365 derniers jours'], ['now-12m', '12 derniers mois'],
];
const P_DAY = 864e5;
const pEndOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
const pStartOfMonth = (d) => new Date(d.getFullYear(), d.getMonth(), 1);
const pEndOfMonth = (d) => new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999);
const pAddMonths = (d, n) => {
  const t = new Date(d.getFullYear(), d.getMonth() + n, 1, d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds());
  t.setDate(Math.min(d.getDate(), daysInMonth(t.getFullYear(), t.getMonth())));
  return t;
};
const pAddDaysKeep = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds());
/* Nombre de jours entiers entre deux dates (date-fns differenceInDays, sur le calendrier local) */
const pDiffDays = (a, b) => {
  const sign = a < b ? -1 : 1;
  const [x, y] = sign > 0 ? [a, b] : [b, a];
  let n = Math.round((startOfDay(x) - startOfDay(y)) / P_DAY);
  if (minuteOfDay(x) * 60e3 + x.getMilliseconds() < minuteOfDay(y) * 60e3 + y.getMilliseconds()) n -= 1;
  return sign * n;
};
/* Mois entiers entre deux dates (date-fns differenceInMonths) */
const pDiffMonths = (a, b) => {
  let n = (a.getFullYear() - b.getFullYear()) * 12 + a.getMonth() - b.getMonth();
  const ta = a.getDate() * P_DAY + (a - startOfDay(a)), tb = b.getDate() * P_DAY + (b - startOfDay(b));
  if (n > 0 && ta < tb) n -= 1;
  return n;
};
const pIsFirstDayOfMonth = (d) => d.getDate() === 1;
const pIsLastDayOfMonth = (d) => d.getDate() === daysInMonth(d.getFullYear(), d.getMonth());

/* Plage d'un raccourci, déjà ramenée à des jours entiers (comme après la sélection dans HA). */
function presetRange(key, now = new Date()) {
  const t = startOfDay(now);
  let s, e;
  switch (key) {
    case 'yesterday': s = addDays(t, -1); e = s; break;
    case 'this_week': s = startOfWeek(now); e = addDays(s, 6); break;
    case 'this_month': s = pStartOfMonth(now); e = pEndOfMonth(now); break;
    case 'this_quarter': s = new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1); e = pEndOfMonth(pAddMonths(s, 2)); break;
    case 'this_year': s = new Date(now.getFullYear(), 0, 1); e = new Date(now.getFullYear(), 11, 31); break;
    case 'now-7d': s = addDays(t, -7); e = t; break;
    case 'now-30d': s = addDays(t, -30); e = t; break;
    case 'now-365d': s = addDays(t, -365); e = t; break;
    case 'now-12m': s = pAddMonths(pStartOfMonth(now), -11); e = pEndOfMonth(now); break;
    default: s = t; e = t;
  }
  return { start: startOfDay(s), end: pEndOfDay(e) };
}

/* Nature de la plage (hui-energy-period-selector._simpleRange) */
function simpleRange(P) {
  const { start, end } = P;
  if (pDiffDays(end, start) === 0) return 'day';
  if (pIsFirstDayOfMonth(start) && pIsLastDayOfMonth(end)) {
    const m = pDiffMonths(end, start);
    if (m === 0) return 'month';
    if (m === 2 && start.getMonth() % 3 === 0) return 'quarter';
    if (m === 11) return end.getFullYear() === start.getFullYear() ? 'year' : '12month';
    return 'months';
  }
  return 'other';
}

/* Période précédente / suivante (shiftDateRange) */
function shiftRange(P, forward) {
  const { start, end } = P;
  if (pIsFirstDayOfMonth(start) && pIsLastDayOfMonth(end)) {
    const d = (pDiffMonths(end, start) + 1) * (forward ? 1 : -1);
    return { start: pAddMonths(start, d), end: pEndOfMonth(pAddMonths(end, d)) };
  }
  const d = (pDiffDays(end, start) + 1) * (forward ? 1 : -1);
  return { start: pAddDaysKeep(start, d), end: pAddDaysKeep(end, d) };
}

/* Bouton « Maintenant » : même type de période, ramenée à aujourd'hui (_pickNow) */
function nowRange(P, now = new Date()) {
  const r = simpleRange(P);
  if (r === 'month') return presetRange('this_month', now);
  if (r === 'quarter') return presetRange('this_quarter', now);
  if (r === 'year') return presetRange('this_year', now);
  if (r === '12month') return presetRange('now-12m', now);
  if (r === 'months') {
    const n = pDiffMonths(P.end, P.start);
    return { start: pAddMonths(pStartOfMonth(now), -n), end: pEndOfMonth(now) };
  }
  const ws = startOfWeek(P.end);
  if (startOfDay(P.start).getTime() === ws.getTime() && P.start.getTime() === ws.getTime() && pEndOfDay(addDays(ws, 6)).getTime() === P.end.getTime()) {
    return presetRange('this_week', now);
  }
  const n = pDiffDays(P.end, P.start);
  return { start: startOfDay(addDays(now, -n)), end: pEndOfDay(now) };
}

/* Période de comparaison « période précédente » (energy.ts, CompareMode.PREVIOUS) */
function compareRange(P) {
  const { start, end } = P;
  let s;
  if (pIsFirstDayOfMonth(start) && pIsLastDayOfMonth(end)) s = pAddMonths(start, -pDiffMonths(end, start) - 1);
  else s = pAddDaysKeep(start, -(pDiffDays(end, start) + 1));
  return { start: s, end: new Date(start.getTime() - 1) };
}

/* Regroupement des statistiques (energy.ts getSuggestedPeriod) */
function energyGrain(P) {
  const d = pDiffDays(P.end, P.start);
  return d > 35 ? 'month' : d > 2 ? 'day' : 'hour';
}
function powerGrain(P) {
  const d = pDiffDays(P.end, P.start);
  return d > 64 ? 'day' : d > 8 ? 'hour' : '5minute';
}

const pIncludesNow = (P, now = new Date()) => P.start <= now && now <= P.end;
const pDays = (P) => Math.round((startOfDay(P.end) - startOfDay(P.start)) / P_DAY) + 1;
const pIsToday = (P, now = new Date()) => simpleRange(P) === 'day' && dayKey(P.start) === dayKey(now);
const pEndEx = (P) => addDays(startOfDay(P.end), 1);

/* Libellé du bandeau, comme HA : titre + éventuellement l'année en sous-titre */
function periodLabel(P, now = new Date()) {
  const r = simpleRange(P);
  const y = (d) => `${d.getFullYear()}`;
  const ms = (d) => fmtDate(d, { month: 'short' });
  const vs = (d) => fmtDate(d, { day: 'numeric', month: 'short' });
  let title;
  if (r === 'year') title = y(P.start);
  else if (r === '12month' || r === 'months' || r === 'quarter') title = `${ms(P.start)}–${ms(P.end)}`;
  else if (r === 'month') title = fmtDate(P.start, { month: 'long' });
  else if (r === 'day') title = fmtDate(P.start, { weekday: 'short', day: 'numeric', month: 'short' });
  else title = `${vs(P.start)}–${vs(P.end)}`;
  const showStart = P.start.getFullYear() !== now.getFullYear();
  const both = P.end.getFullYear() !== P.start.getFullYear();
  const sub = r !== 'year' && (showStart || both) ? `${y(P.start)}${both ? `–${y(P.end)}` : ''}` : '';
  return { title, sub, kind: r };
}
/* Libellé court pour les titres de cartes (« aujourd'hui », « hier », « décembre 2026 »…) */
function periodShort(P, now = new Date()) {
  const r = simpleRange(P);
  if (r === 'day') {
    const d = Math.round((startOfDay(P.start) - startOfDay(now)) / P_DAY);
    if (d === 0) return "aujourd'hui";
    if (d === -1) return 'hier';
    if (d === 1) return 'demain';
  }
  const L = periodLabel(P, now);
  return `${L.title}${L.sub ? ` ${L.sub}` : ''}`;
}
/* Clé du raccourci correspondant exactement à la plage (pour la mémoriser comme HA), sinon null */
function presetOf(P, now = new Date()) {
  for (const [k] of PERIOD_PRESETS) {
    const R = presetRange(k, now);
    if (R.start.getTime() === P.start.getTime() && R.end.getTime() === P.end.getTime()) return k;
  }
  return null;
}
