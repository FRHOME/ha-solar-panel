/*
 * solar-panel.js — Tableau de bord solaire pour Home Assistant (panel_custom)
 *
 * Conçu pour l'onduleur hybride Deye SUN-8K-SG06LP1-EU-BM3 (3 MPPT), et utilisable avec
 * les autres Deye monophasés basse tension (SG0xLP1 / Sunsynk), avec les noms d'entités de l'intégration ha-solarman
 * (davidrapan/ha-solarman, profil deye_hybrid). Tout est configurable depuis
 * la popup ⚙ du panneau : n'importe quelle entité HA peut alimenter n'importe
 * quelle donnée (syntaxe « entity_id|attribut » acceptée).
 *
 * Fichier généré à partir de src/*.js (build.sh). Aucune dépendance.
 * Dépôt : https://github.com/FRHOME/ha-solar-panel
 */
const VERSION = '2.7.0';
const STEP = 5;                 // minutes par point de série
const N = 1440 / STEP;          // 288 points par jour
const STORAGE_KEY = 'solar_panel_config';

/* ------------------------------ Formatage ------------------------------ */
const NF = (d) => new Intl.NumberFormat('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
const nf0 = NF(0), nf1 = NF(1), nf2 = NF(2), nf3 = NF(3);
const ok = (v) => v != null && typeof v === 'number' && !Number.isNaN(v) && Number.isFinite(v);
const fmtW = (w) => {
  if (!ok(w)) return '—';
  const a = Math.abs(w);
  if (a >= 1000) return `${(a >= 10000 ? nf1 : nf2).format(w / 1000)} kW`;
  return `${nf0.format(w)} W`;
};
const fmtKWh = (v) => (!ok(v) ? '—' : `${(Math.abs(v) >= 100 ? nf0 : Math.abs(v) >= 10 ? nf1 : nf2).format(v)} kWh`);
const fmtKWhShort = (v) => (!ok(v) ? '—' : (Math.abs(v) >= 100 ? nf0 : nf1).format(v));
const fmtPct = (v) => (!ok(v) ? '—' : `${nf0.format(v)} %`);
const fmtMoney = (v, cur = 'EUR') => {
  if (!ok(v)) return '—';
  try { return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: cur || 'EUR' }).format(v); } catch { return `${nf2.format(v)} ${cur}`; }
};
const fmtHM = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(Math.floor(m % 60)).padStart(2, '0')}`;
const fmtH = (h) => `${h % 24}h`;
const fmtDur = (h) => {
  if (!ok(h) || h <= 0 || h > 200) return null;
  if (h >= 48) return `${nf0.format(h / 24)} j`;
  const hh = Math.floor(h), mm = Math.round((h - hh) * 60);
  return hh ? `${hh} h ${String(mm).padStart(2, '0')}` : `${mm} min`;
};
const fmtNum = (v, unit = '', d = null) => {
  if (!ok(v)) return '—';
  const dd = d ?? (Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2);
  return `${NF(dd).format(v)}${unit ? ` ${unit}` : ''}`;
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sum = (a) => (a || []).reduce((s, v) => s + (ok(v) ? v : 0), 0);
const cap1 = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
// Compare deux versions « x.y.z » : > 0 si a est plus récente que b
const cmpVer = (a, b) => {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d; }
  return 0;
};

/* -------------------------------- Dates -------------------------------- */
const dayOfYear = (d) => Math.floor((startOfDay(d) - new Date(d.getFullYear(), 0, 0)) / 864e5);
const minuteOfDay = (d) => d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const isoDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const FLOW_REF_W = 8000;      // puissance à laquelle les points du flux atteignent leur taille et vitesse max
const DAY_MIN_SPAN = 20;      // zoom maximal de la courbe du jour (minutes visibles)
const dayKey = (d) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
const startOfWeek = (d) => { const s = startOfDay(d); const dow = (s.getDay() + 6) % 7; return addDays(s, -dow); };
const daysInMonth = (y, m) => new Date(y, m + 1, 0).getDate();
const fmtDate = (d, o) => d.toLocaleDateString('fr-FR', o);

/* ------------------------------- Divers -------------------------------- */
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function niceAxis(maxV) {
  if (!(maxV > 0)) return { max: 1, step: 0.2 };
  const e = Math.pow(10, Math.floor(Math.log10(maxV)));
  const f = maxV / e;
  const C = [[1, 0.2], [1.2, 0.3], [1.5, 0.5], [2, 0.5], [2.5, 0.5], [3, 1], [4, 1], [5, 1], [6, 2], [8, 2], [10, 2]];
  const [n, st] = C.find(([v]) => f <= v + 1e-9);
  return { max: n * e, step: st * e };
}
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
function deepMerge(base, over) {
  if (!isObj(base)) return over === undefined ? base : over;
  const out = { ...base };
  for (const [k, v] of Object.entries(over || {})) {
    if (v === undefined) continue;
    out[k] = isObj(v) && isObj(base[k]) ? deepMerge(base[k], v) : v;
  }
  return out;
}
const clone = (o) => JSON.parse(JSON.stringify(o));
const getPath = (o, p) => p.split('.').reduce((a, k) => (a == null ? undefined : a[k]), o);
function setPath(o, p, v) {
  const ks = p.split('.');
  let cur = o;
  for (let i = 0; i < ks.length - 1; i++) {
    const k = ks[i];
    if (cur[k] == null || typeof cur[k] !== 'object') cur[k] = /^\d+$/.test(ks[i + 1]) ? [] : {};
    cur = cur[k];
  }
  cur[ks[ks.length - 1]] = v;
}

/* ------------------------ Lecture des entités HA ----------------------- */
// Une « référence » est un entity_id, ou « entity_id|attribut » pour lire un attribut.
const UNIT_SCALE = {
  power: { W: 1, kW: 1000, MW: 1e6, mW: 1e-3, VA: 1, kVA: 1000 },
  energy: { Wh: 0.001, kWh: 1, MWh: 1000 },
};
const BAD_STATES = new Set(['unavailable', 'unknown', '', 'none', 'None', 'null']);
function readRef(hass, ref) {
  if (!ref || !hass?.states) return null;
  const i = ref.indexOf('|');
  const id = (i >= 0 ? ref.slice(0, i) : ref).trim();
  const attr = i >= 0 ? ref.slice(i + 1).trim() : null;
  const st = hass.states[id];
  if (!st) return { missing: true, id };
  if (attr) {
    const v = st.attributes?.[attr];
    return { id, st, attr, state: v == null ? 'unavailable' : String(v), unit: null };
  }
  return { id, st, state: st.state, unit: st.attributes?.unit_of_measurement };
}
function numOf(hass, ref, kind) {
  const r = readRef(hass, ref);
  if (!r || r.missing || BAD_STATES.has(r.state)) return null;
  const v = parseFloat(r.state);
  if (Number.isNaN(v)) return null;
  const sc = UNIT_SCALE[kind];
  if (sc && r.unit && sc[r.unit] != null) return v * sc[r.unit];
  return v;
}
const isAvail = (hass, ref) => { const r = readRef(hass, ref); return !!r && !r.missing && !BAD_STATES.has(r.state); };
// Nom affiché : friendly_name, sinon registre des entités / appareils (HA 2026.11 annonce
// la dépréciation de friendly_name), sinon la référence brute.
const entityName = (hass, ref) => {
  const r = readRef(hass, ref);
  const fn = r?.st?.attributes?.friendly_name;
  if (fn) return fn;
  const id = r?.id || (ref || '').split('|')[0].trim();
  const e = hass?.entities?.[id];
  const d = e?.device_id ? hass?.devices?.[e.device_id] : null;
  const dn = d?.name_by_user || d?.name || '';
  const en = e?.name || '';
  if (en) return dn && !en.toLowerCase().startsWith(dn.toLowerCase()) ? `${dn} ${en}` : en;
  return dn || ref || '';
};
const domainOf = (id) => (id || '').split('.')[0];
