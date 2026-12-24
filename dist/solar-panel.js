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
const VERSION = '3.3.1';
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
/* ======================================================================
 * Catalogue des capteurs et commandes
 * Les suffixes « sfx » correspondent aux noms d'entités ha-solarman
 * (profil deye_hybrid) : <domaine>.<préfixe><suffixe>, ex. sensor.inverter_pv1_voltage
 * ==================================================================== */
const SENSOR_GROUPS = {
  pv: 'Photovoltaïque', grid: 'Réseau', load: 'Maison (charge)', inverter: 'Onduleur',
  battery: 'Batterie', bms: 'BMS batterie', gen: 'Port GEN / Smart load',
  today: "Énergie aujourd'hui", total: 'Énergie cumulée (compteurs)', status: 'État & alarmes', env: 'Environnement (optionnel)',
};
const KIND_UNIT = { power: 'W', energy: 'kWh', voltage: 'V', current: 'A', freq: 'Hz', temp: '°C', percent: '%' };

const SENSORS = [];
const S = (key, label, group, kind, sfx = [], extra = {}) => SENSORS.push({ key, label, group, kind, sfx, ...extra });
// Photovoltaïque
S('pv_power', 'Puissance PV totale', 'pv', 'power', ['pv_power']);
S('curtailment', 'Bridage solaire (zéro injection)', 'pv', 'binary', [], { ids: ['binary_sensor.solaire_bridage_actif'] });
S('surplus_est', 'Surplus solaire estimé', 'pv', 'power', [], { ids: ['sensor.solaire_surplus_estime'] });
for (let i = 1; i <= 4; i++) {
  S(`pv${i}_power`, `PV${i} — puissance`, 'pv', 'power', [`pv${i}_power`], { mppt: i });
  S(`pv${i}_voltage`, `PV${i} — tension`, 'pv', 'voltage', [`pv${i}_voltage`], { mppt: i });
  S(`pv${i}_current`, `PV${i} — courant`, 'pv', 'current', [`pv${i}_current`], { mppt: i });
}
// Réseau
S('grid_power', 'Puissance réseau (mesure onduleur)', 'grid', 'power', ['grid_power']);
S('grid_ct_power', 'Puissance réseau (CT externe)', 'grid', 'power', ['external_power']);
S('grid_voltage', 'Tension réseau', 'grid', 'voltage', ['grid_voltage', 'grid_l1_voltage']);
S('grid_current', 'Courant réseau', 'grid', 'current', ['grid_l1_current']);
S('grid_frequency', 'Fréquence réseau', 'grid', 'freq', ['grid_frequency']);
S('grid_connected', 'Réseau présent', 'grid', 'binary', ['grid']);
S('grid_ct_current', 'Courant au CT externe', 'grid', 'current', ['external_ct1_current']);
S('grid_reactive_power', 'Puissance réactive réseau', 'grid', 'number', ['grid_reactive_power'], { unit: 'var' });
S('ct_ratio', 'Rapport CT externe', 'grid', 'number', ['ct_ratio']);
// Maison
S('load_power', 'Consommation maison', 'load', 'power', ['load_power']);
S('load_voltage', 'Tension charge', 'load', 'voltage', ['load_l1_voltage', 'load_voltage']);
S('load_current', 'Courant charge', 'load', 'current', ['load_l1_current']);
S('load_frequency', 'Fréquence charge', 'load', 'freq', ['load_frequency']);
// Onduleur
S('inverter_power', 'Puissance de sortie onduleur', 'inverter', 'power', ['power']);
S('output_voltage', 'Tension de sortie', 'inverter', 'voltage', ['output_voltage', 'output_l1_voltage']);
S('output_current', 'Courant de sortie', 'inverter', 'current', ['output_l1_current']);
S('output_frequency', 'Fréquence de sortie', 'inverter', 'freq', ['output_frequency']);
S('power_losses', 'Pertes de conversion', 'inverter', 'power', ['power_losses']);
S('ac_temperature', 'Température radiateur (AC)', 'inverter', 'temp', ['temperature']);
S('dc_temperature', 'Température DC', 'inverter', 'temp', ['dc_temperature']);
S('rated_power', 'Puissance nominale', 'inverter', 'power', ['device_rated_power']);
S('ev_off_grid_soc', 'Borne VE — SoC hors réseau', 'inverter', 'percent', ['ev_off_grid_soc']);
// État
S('device_state', "État de l'onduleur", 'status', 'text', ['device_state']);
S('device_alarm', 'Alarme onduleur', 'status', 'text', ['device_alarm']);
S('device_fault', 'Défaut onduleur', 'status', 'text', ['device_fault']);
S('sd_card_status', 'Carte SD onduleur', 'status', 'text', ['sd_card_status']);
S('forced_off_grid', 'Mode îloté forcé (SG06)', 'status', 'binary', ['forced_off_grid']);
S('inverter_connected', 'Liaison avec l’onduleur', 'status', 'binary', ['connection']);
S('poll_interval', 'Intervalle de relevé', 'status', 'number', ['update_interval'], { unit: 's' });
S('battery_alarm', 'Alarme batterie', 'status', 'binary', ['battery_alarm']);
S('battery_fault', 'Défaut batterie', 'status', 'binary', ['battery_fault']);
// Batterie
S('battery_soc', 'État de charge (SoC)', 'battery', 'percent', ['battery']);
S('battery_power', 'Puissance batterie', 'battery', 'power', ['battery_power']);
S('battery_voltage', 'Tension batterie', 'battery', 'voltage', ['battery_voltage']);
S('battery_current', 'Courant batterie', 'battery', 'current', ['battery_current']);
S('battery_temperature', 'Température batterie', 'battery', 'temp', ['battery_temperature']);
S('battery_state', 'Statut batterie', 'battery', 'text', ['battery_state']);
S('battery_capacity_est', 'Capacité estimée', 'battery', 'energy', ['battery_capacity']);
S('battery_soh', 'État de santé (SoH)', 'battery', 'percent', ['deye_battery_soh']);
S('battery_cycles', 'Cycles', 'battery', 'number', []);
S('deye_battery_packs', 'Packs batterie Deye', 'battery', 'number', ['deye_battery_packs']);
S('deye_battery_remaining_ah', 'Capacité restante Deye', 'battery', 'number', ['deye_battery_remaining_capacity'], { unit: 'Ah' });
// BMS (souvent exposés en attributs : « sensor.inverter_battery|Nom de l'attribut »)
S('bms_soc', 'SoC BMS', 'bms', 'percent', []);
S('bms_voltage', 'Tension BMS', 'bms', 'voltage', []);
S('bms_current', 'Courant BMS', 'bms', 'current', []);
S('bms_charge_voltage', 'Tension de charge demandée', 'bms', 'voltage', []);
S('bms_charge_limit', 'Limite de courant de charge', 'bms', 'current', []);
S('bms_discharge_limit', 'Limite de courant de décharge', 'bms', 'current', []);
S('bms_temperature', 'Température BMS', 'bms', 'temp', []);
S('bms_cell_min', 'Tension cellule min', 'bms', 'voltage', []);
S('bms_cell_max', 'Tension cellule max', 'bms', 'voltage', []);
// Port GEN / Smart load
S('gen_power', 'Puissance port GEN', 'gen', 'power', ['generator_power']);
S('gen_voltage', 'Tension port GEN', 'gen', 'voltage', ['generator_voltage']);
S('gen_frequency', 'Fréquence port GEN', 'gen', 'freq', ['generator_frequency']);
S('gen_connected', 'Port GEN actif', 'gen', 'binary', ['generator']);
// Énergie du jour
S('today_pv', 'Production', 'today', 'energy', ['today_production']);
S('today_load', 'Consommation', 'today', 'energy', ['today_load_consumption']);
S('today_import', 'Soutirage réseau', 'today', 'energy', ['today_energy_import']);
S('today_export', 'Injection réseau', 'today', 'energy', ['today_energy_export']);
S('today_batt_charge', 'Charge batterie', 'today', 'energy', ['today_battery_charge']);
S('today_batt_discharge', 'Décharge batterie', 'today', 'energy', ['today_battery_discharge']);
S('today_gen', 'Port GEN', 'today', 'energy', ['generator_energy_today']);
S('today_losses', 'Pertes', 'today', 'energy', ['today_losses']);
S('today_inverter_energy', 'Sortie AC onduleur', 'today', 'energy', ['today_energy']);
// Énergie cumulée
S('total_pv', 'Production', 'total', 'energy', ['total_production']);
S('total_load', 'Consommation', 'total', 'energy', ['total_load_consumption']);
S('total_import', 'Soutirage réseau', 'total', 'energy', ['total_energy_import']);
S('total_export', 'Injection réseau', 'total', 'energy', ['total_energy_export']);
S('total_batt_charge', 'Charge batterie', 'total', 'energy', ['total_battery_charge']);
S('total_batt_discharge', 'Décharge batterie', 'total', 'energy', ['total_battery_discharge']);
S('total_gen', 'Port GEN', 'total', 'energy', ['generator_energy']);
S('total_losses', 'Pertes', 'total', 'energy', ['total_losses']);
S('total_inverter_energy', 'Sortie AC onduleur', 'total', 'energy', ['total_energy']);
// Environnement
S('outdoor_temperature', 'Température extérieure', 'env', 'temp', []);
S('irradiance', 'Irradiance', 'env', 'number', [], { unit: 'W/m²' });
S('cloud_cover', 'Couverture nuageuse', 'env', 'percent', []);
S('co2_intensity', 'Intensité CO₂ du réseau', 'env', 'number', [], { unit: 'gCO₂/kWh' });
const SENS = Object.fromEntries(SENSORS.map((s) => [s.key, s]));
const sensorDomain = (s) => (s.kind === 'binary' ? 'binary_sensor' : 'sensor');

/* ------------------------------ Commandes ------------------------------ */
const CONTROL_SECTIONS = {
  mode: { label: 'Fonctionnement', icon: 'mode' },
  battery: { label: 'Batterie', icon: 'battery', battery: true },
  tou: { label: 'Programmes horaires', icon: 'clock', battery: true },
  gen: { label: 'Port GEN / Smart load', icon: 'gen' },
  grid: { label: 'Réseau (installateur)', icon: 'grid', advanced: true },
  system: { label: 'Système', icon: 'inverter' },
  custom: { label: 'Personnalisées', icon: 'custom' },
};
const CONTROLS = [];
const C = (key, label, section, type, sfx, extra = {}) => CONTROLS.push({ key, label, section, type, sfx, ...extra });
// Fonctionnement
C('work_mode', 'Mode de travail', 'mode', 'select', ['work_mode'], { help: 'Export First : le surplus est injecté · Zero Export To Load : n’alimente que la sortie LOAD · Zero Export To CT : zéro injection mesurée par le CT.' });
C('energy_pattern', 'Priorité du PV', 'mode', 'select', ['energy_pattern'], { battery: true, help: 'Battery First : le PV recharge d’abord la batterie · Load First : le PV alimente d’abord la maison.' });
C('export_surplus', 'Injection du surplus', 'mode', 'switch', ['export_surplus']);
C('export_surplus_power', 'Puissance max injectée', 'mode', 'number', ['export_surplus_power']);
C('max_pv_power', 'Limite de puissance PV', 'mode', 'number', ['pv_power']);
C('zero_export_power', 'Consigne zéro injection', 'mode', 'number', ['zero_export_power'], { help: 'Puissance soutirée maintenue au CT en mode zéro injection (marge anti-injection).' });
C('import_power_limiter', 'Limite de soutirage (SG06)', 'mode', 'number', ['import_power_limiter'], { help: 'Registre 36 du protocole V120 : puissance maximale prise au réseau, en W.' });
C('grid_peak_shaving', 'Écrêtage du soutirage (peak shaving)', 'mode', 'switch', ['grid_peak_shaving']);
C('grid_peak_shaving_power', 'Puissance max soutirée', 'mode', 'number', ['grid_peak_shaving']);
C('charging_signal', 'Signal de charge', 'mode', 'select', ['charging_signal']);
// SG06 : « select » Disabled / Enabled / Generator ; anciens profils : interrupteur
C('meter', 'Compteur externe (Modbus)', 'mode', 'select', ['meter'], { danger: true, alt: ['switch'], help: 'Compteur d’énergie Modbus externe. Avec la pince CT fournie, il reste en général sur « Disabled ».' });
C('external_ct_direction_auto_detect', 'Auto-détection sens pince CT (SG06)', 'mode', 'switch', ['external_ct_direction_auto_detect'], { danger: true, help: 'Registre 281 du protocole V120 : détection automatique du sens de la pince CT externe.' });
C('ac_coupling', 'Couplage AC', 'mode', 'select', ['ac_coupling'], { danger: true });
C('ev_charge_solar_only', 'Borne VE : solaire seul (SG06)', 'mode', 'switch', ['ev_charge_solar_only'], { help: 'Registre 489, bit 0 du protocole V120 : charge véhicule électrique uniquement sur surplus solaire.' });
C('ev_charge_max_power', 'Borne VE : puissance max (SG06)', 'mode', 'number', ['ev_charge_max_power'], { help: 'Registre 490 du protocole V120 : puissance maximale de charge VE, en W.' });
// Batterie
C('battery_operation_mode', 'Gestion batterie', 'battery', 'select', ['battery_operation_mode'], { danger: true, always: true, help: '« No Battery » désactive totalement la batterie.' });
C('battery_control_mode', 'Technologie', 'battery', 'select', ['battery_control_mode'], { danger: true });
C('battery_bms_type', 'Protocole BMS', 'battery', 'select', ['battery_bms_type'], { danger: true });
C('battery_capacity_ah', 'Capacité déclarée', 'battery', 'number', ['battery_capacity'], { danger: true });
C('battery_max_charging_current', 'Courant de charge max', 'battery', 'number', ['battery_max_charging_current']);
C('battery_max_discharging_current', 'Courant de décharge max', 'battery', 'number', ['battery_max_discharging_current']);
C('battery_grid_charging', 'Charge depuis le réseau', 'battery', 'switch', ['battery_grid_charging']);
C('battery_grid_charging_current', 'Courant de charge réseau', 'battery', 'number', ['battery_grid_charging_current']);
C('battery_grid_charging_start', 'Charge réseau sous (SoC)', 'battery', 'number', ['battery_grid_charging_start']);
C('battery_generator_charging', 'Charge depuis le port GEN', 'battery', 'switch', ['battery_generator_charging']);
C('battery_generator_charging_current', 'Courant de charge GEN', 'battery', 'number', ['battery_generator_charging_current']);
C('battery_generator_charging_start', 'Charge GEN sous (SoC)', 'battery', 'number', ['battery_generator_charging_start']);
C('battery_shutdown_soc', 'Arrêt de la décharge (SoC)', 'battery', 'number', ['battery_shutdown_soc']);
C('battery_restart_soc', 'Reprise de la décharge (SoC)', 'battery', 'number', ['battery_restart_soc']);
C('battery_low_soc', 'Seuil batterie faible (SoC)', 'battery', 'number', ['battery_low_soc']);
C('battery_wake_up', 'Réveil batterie', 'battery', 'switch', ['battery_wake_up']);
// Programmes horaires (Time of Use)
C('time_of_use', 'Programmes horaires', 'tou', 'select', ['time_of_use'], { help: 'Active les 6 plages et choisit les jours concernés.' });
for (let p = 1; p <= 6; p++) {
  C(`program_${p}_time`, `Plage ${p} — début`, 'tou', 'time', [`program_${p}_time`], { prog: p, field: 'time' });
  C(`program_${p}_power`, `Plage ${p} — puissance`, 'tou', 'number', [`program_${p}_power`], { prog: p, field: 'power' });
  C(`program_${p}_soc`, `Plage ${p} — SoC cible`, 'tou', 'number', [`program_${p}_soc`], { prog: p, field: 'soc' });
  C(`program_${p}_charging`, `Plage ${p} — charge`, 'tou', 'select', [`program_${p}_charging`], { prog: p, field: 'charging' });
  C(`program_${p}_voltage`, `Plage ${p} — tension (plomb)`, 'tou', 'number', [`program_${p}_voltage`], { prog: p, field: 'voltage' });
}
// Port GEN / Smart load
C('io_mode', 'Fonction du port GEN', 'gen', 'select', ['io_mode'], { danger: true, help: 'Generator · SmartLoad (délestage piloté par le SoC / PV) · Microinverter (couplage AC).' });
C('smartload_on', 'Smart load : marche au-dessus de', 'gen', 'number', ['smartload_on']);
C('smartload_off', 'Smart load : arrêt en dessous de', 'gen', 'number', ['smartload_off']);
C('generator_min_pv_power', 'Smart load : PV minimum', 'gen', 'number', ['generator_min_pv_power']);
C('generator_force', 'Forcer le port GEN', 'gen', 'switch', ['generator']);
C('generator_on_grid', 'Smart load actif sur réseau', 'gen', 'switch', ['generator_on_grid']);
C('generator_grid_side', 'Port GEN raccordé côté réseau', 'gen', 'switch', ['generator_grid_side'], { danger: true });
C('generator_peak_shaving', 'Écrêtage générateur', 'gen', 'switch', ['generator_peak_shaving']);
C('generator_peak_shaving_power', 'Puissance max générateur', 'gen', 'number', ['generator_peak_shaving']);
C('microinverter_cutoff', 'Coupure micro-onduleurs', 'gen', 'switch', ['microinverter_export_cut_off']);
// Réseau (installateur)
C('off_grid', 'Mode îloté (off grid)', 'grid', 'switch', ['off_grid'], { danger: true });
C('grid_reconnection_time', 'Délai de reconnexion', 'grid', 'number', ['grid_reconnection_time'], { danger: true });
C('grid_frequency_setting', 'Fréquence réseau', 'grid', 'select', ['grid_frequency'], { danger: true });
C('grid_voltage_high', 'Protection surtension', 'grid', 'number', ['grid_voltage_protection_high'], { danger: true });
C('grid_voltage_low', 'Protection sous-tension', 'grid', 'number', ['grid_voltage_protection_low'], { danger: true });
C('grid_frequency_high', 'Protection sur-fréquence', 'grid', 'number', ['grid_frequency_protection_high'], { danger: true });
C('grid_frequency_low', 'Protection sous-fréquence', 'grid', 'number', ['grid_frequency_protection_low'], { danger: true });
// Système
C('low_noise_mode', 'Mode silencieux (SG06)', 'system', 'switch', ['low_noise_mode'], { help: 'Registre 34 : réduit le bruit du ventilateur, au prix d’une puissance un peu réduite à forte charge.' });
C('mppt_multi_point_scanning', 'Balayage MPPT multipoint (SG06)', 'system', 'switch', ['mppt_multi_point_scanning'], { help: 'Registre 28, bit 5 : recherche périodique du meilleur point MPPT, utile en cas d’ombrage partiel.' });
C('low_power_mode', 'Mode basse consommation', 'system', 'switch', ['low_power_mode'], { danger: true, help: 'Registre 28, bit 2 : mise en veille quand la batterie est faible.' });
C('inverter_switch', 'Onduleur en marche', 'system', 'switch', [''], { danger: true, help: 'Couper l’onduleur arrête la production et l’alimentation de secours.' });
C('self_check_time', 'Durée d’autotest', 'system', 'number', ['self_check_time'], { danger: true });
C('date_time', 'Horloge de l’onduleur', 'system', 'datetime', ['date_time']);
const CTL = Object.fromEntries(CONTROLS.map((c) => [c.key, c]));
const CONTROL_DOMAINS = {
  select: ['select', 'input_select'], number: ['number', 'input_number'], switch: ['switch', 'input_boolean'],
  time: ['time', 'input_datetime'], datetime: ['datetime', 'input_datetime'], button: ['button', 'input_button', 'script'],
};

/* ---------------------------- Cartes du panneau ---------------------------- */
const CARDS = {
  flow: 'Flux en temps réel', kpis: "Aujourd'hui", day: 'Courbe du jour', roof: 'Champ PV & strings',
  battery: 'Batterie', alerts: 'État & alertes', history: 'Historique (tableau Énergie)', forecast: 'Prévision',
  balance: 'Bilan du jour', loads: 'Consommateurs suivis', controls: 'Pilotage onduleur', sensors: 'Tous les capteurs',
};
const CARD_SIZES = { s: 4, m: 6, l: 8, xl: 12 };

/* ---------------------------- Config par défaut ---------------------------- */
const DEFAULT_CONFIG = {
  version: 2,
  general: { title: 'Solaire', theme: 'auto', demo: false, demo_battery: false, history_refresh_s: 300, forecast_refresh_s: 1800 },
  install: {
    // Onduleur — fiche technique Deye SUN-8K-SG06LP1-EU-BM3
    inverter_model: 'Deye SUN-8K-SG06LP1-EU-BM3', inverter_ac_w: 8000, inverter_pv_max_w: 12800, inverter_pv_access_w: 16000,
    mppt_count: 3, mppt_min_v: 150, mppt_max_v: 425, max_dc_v: 500, startup_v: 125, mppt_max_a: 36,
    mppt_currents: [36, 18, 18],      // courant max de fonctionnement par MPPT (A)
    mppt_strings_max: [2, 1, 1],      // nombre de strings acceptés par MPPT
    battery_v_min: 40, battery_v_max: 60, battery_max_a: 185,
    // Panneaux
    panel_model: '', panel_wp: 500, panel_vmp: 0, panel_voc: 0, panel_imp: 0, panel_isc: 0, panel_temp_coef_voc: -0.27,
    rows: 4, cols: 3, orientation: 'paysage', azimuth: 180, tilt: 30,
    strings: [
      { name: 'String 1', mppt: 2, color: '#c98500' },
      { name: 'String 2', mppt: 3, color: '#9085e9' },
    ],
    layout: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1],
  },
  battery: { mode: 'auto', capacity_kwh: 10, nominal_v: 51.2, reserve_soc: 20, model: '' },
  detect: { prefix: '' },
  entities: {},
  controls: {},
  custom_controls: [],
  extra_sensors: [],
  loads: [],
  sign: { grid_source: 'grid', grid_positive: 'import', battery_positive: 'discharge' },
  energy: { source: 'energy', pv_power_from_energy: true },
  tariffs: { mode: 'energy', currency: 'EUR', import_price: 0.20, export_price: 0.04, import_entity: '', export_entity: '' },
  forecast: { source: 'energy', now_entity: '', remaining_entity: '', today_entity: '', tomorrow_entity: '', window_h: 3 },
  thresholds: { inverter_temp_warn: 75, battery_temp_low: 5, battery_temp_high: 45, soc_low: 25, mismatch_pct: 20, full_power_pct: 97 },
  display: {
    cards: {
      flow: { show: true, size: 'l' }, kpis: { show: true, size: 's' }, day: { show: true, size: 'l' }, roof: { show: true, size: 's' },
      battery: { show: true, size: 's' }, alerts: { show: true, size: 's' }, history: { show: true, size: 'l' }, forecast: { show: true, size: 's' },
      balance: { show: true, size: 's' }, loads: { show: true, size: 's' }, controls: { show: true, size: 'l' }, sensors: { show: true, size: 'xl' },
    },
    order: ['flow', 'kpis', 'day', 'roof', 'battery', 'alerts', 'history', 'forecast', 'balance', 'loads', 'controls', 'sensors'],
    series: { pv: true, forecast: true, load: true, import: false, export: false, strings: false },
    history_period: 'week',
    flow_template: 'ha_energy',      // ha_energy | classic | sankey | orbital | compact
    flow_animation: 'auto',          // auto (suit le réglage « réduire les animations » du système), always, off
    colors: { solar: '', grid: '', home: '', battery: '' }, // vide = couleur du thème
    show_advanced_controls: false,
    confirm_controls: true,
    controls_locked: true,          // pilotage en lecture seule tant que les lectures ne sont pas vérifiées
  },
};

function normalizeConfig(cfg) {
  const c = deepMerge(clone(DEFAULT_CONFIG), cfg || {});
  const I = c.install;
  I.rows = clamp(Math.round(+I.rows || 1), 1, 12);
  I.cols = clamp(Math.round(+I.cols || 1), 1, 16);
  I.mppt_count = clamp(Math.round(+I.mppt_count || 1), 1, 4);
  if (!Array.isArray(I.strings) || !I.strings.length) I.strings = clone(DEFAULT_CONFIG.install.strings);
  // Limites par MPPT (ajoutées en 2.1.0) : complétées à partir de l'ancienne valeur unique
  const perMppt = (arr, fb) => Array.from({ length: I.mppt_count }, (_, k) => { const v = Number(Array.isArray(arr) ? arr[k] : NaN); return v > 0 ? v : fb; });
  I.mppt_currents = perMppt(I.mppt_currents, +I.mppt_max_a || 18);
  I.mppt_strings_max = perMppt(I.mppt_strings_max, 2);
  const slots = I.rows * I.cols;
  if (!Array.isArray(I.layout)) I.layout = [];
  I.layout = Array.from({ length: slots }, (_, k) => {
    const v = I.layout[k];
    return Number.isInteger(v) && v >= -1 && v < I.strings.length ? v : k < I.panel_count ? 0 : -1;
  });
  I.panel_count = I.layout.filter((v) => v >= 0).length;
  for (const k of Object.keys(CARDS)) if (!c.display.cards[k]) c.display.cards[k] = { show: true, size: 's' };
  c.display.order = [...new Set([...(c.display.order || []).filter((k) => CARDS[k]), ...Object.keys(CARDS)])];
  for (const k of ['custom_controls', 'extra_sensors', 'loads']) if (!Array.isArray(c[k])) c[k] = [];
  if (typeof FLOW_TEMPLATE_MAP !== 'undefined' && !FLOW_TEMPLATE_MAP[c.display.flow_template]) c.display.flow_template = DEFAULT_CONFIG.display.flow_template;
  return c;
}

/* ----------------------------- Auto-détection ----------------------------- */
// Trouve le préfixe ha-solarman le plus probable (ex. « inverter_ » ou « deye_ »).
function detectPrefix(hass) {
  const anchors = ['pv1_voltage', 'device_state', 'today_production', 'today_load_consumption', 'pv1_power'];
  const counts = new Map();
  for (const id of Object.keys(hass?.states || {})) {
    if (!id.startsWith('sensor.')) continue;
    const obj = id.slice(7);
    for (const a of anchors) if (obj.endsWith(a)) { const p = obj.slice(0, obj.length - a.length); counts.set(p, (counts.get(p) || 0) + 1); }
  }
  let best = null, n = 0;
  for (const [p, k] of counts) if (k > n) { best = p; n = k; }
  return n >= 2 ? best : null;
}
const candidateId = (dom, prefix, sfx) => `${dom}.${sfx ? prefix + sfx : prefix.replace(/_$/, '')}`;
function autodetect(hass, prefix, cfg, overwrite = false) {
  const found = { sensors: 0, controls: 0 };
  if (prefix == null) return found;
  for (const s of SENSORS) {
    if (!overwrite && cfg.entities[s.key]) continue;
    // Capteurs hors onduleur (modèles HA) : identifiants complets
    const full = (s.ids || []).find((id) => hass.states[id]);
    if (full) { cfg.entities[s.key] = full; found.sensors++; continue; }
    for (const sfx of s.sfx) {
      const id = candidateId(sensorDomain(s), prefix, sfx);
      if (hass.states[id]) { cfg.entities[s.key] = id; found.sensors++; break; }
    }
  }
  for (const c of CONTROLS) {
    if (!overwrite && cfg.controls[c.key]) continue;
    // Type attendu d'abord, puis types alternatifs selon les versions du profil (ex. meter : select ou switch)
    const doms = [c.type, ...(c.alt || [])].map((t) => CONTROL_DOMAINS[t][0]);
    search: for (const sfx of c.sfx) {
      for (const dom of doms) {
        const id = candidateId(dom, prefix, sfx);
        if (hass.states[id]) { cfg.controls[c.key] = id; found.controls++; break search; }
      }
    }
  }
  return found;
}
/* ======================================================================
 * Stockage de la configuration dans Home Assistant
 *  1. frontend/*_system_data (partagé entre utilisateurs, admin) si dispo
 *  2. sinon frontend/*_user_data (propre à l'utilisateur)
 * La config YAML du panel_custom sert de valeurs par défaut.
 * ==================================================================== */
const _CFG_CACHE = new WeakMap();
class ConfigStore {
  constructor() { this.scope = null; this.hasSaved = false; }
  async load(hass, yaml) {
    let saved = null, scope = null;
    if (hass?.callWS) {
      const fetchSaved = async () => {
        try {
          const r = await hass.callWS({ type: 'frontend/get_system_data', key: STORAGE_KEY });
          if (r?.value) return { value: r.value, scope: 'system' };
        } catch (e) { /* commande absente selon la version de HA */ }
        try {
          const r = await hass.callWS({ type: 'frontend/get_user_data', key: STORAGE_KEY });
          if (r?.value) return { value: r.value, scope: 'user' };
        } catch (e) { console.warn('[solar-panel] lecture config impossible', e); }
        return { value: null, scope: null };
      };
      let res;
      if (hass.connection && !hass.__demo) {
        const hit = _CFG_CACHE.get(hass.connection);
        if (hit && (hit.promise || Date.now() - hit.at < 5000)) {
          res = hit.promise ? await hit.promise : hit.res;
        } else {
          const promise = fetchSaved().then(
            (r) => { _CFG_CACHE.set(hass.connection, { at: Date.now(), res: r }); return r; },
            (err) => { _CFG_CACHE.delete(hass.connection); throw err; },
          );
          _CFG_CACHE.set(hass.connection, { promise });
          res = await promise;
        }
      } else res = await fetchSaved();
      saved = res.value; scope = res.scope;
    }
    this.scope = scope;
    this.hasSaved = !!saved;
    return normalizeConfig(deepMerge(deepMerge(clone(DEFAULT_CONFIG), yaml || {}), saved || {}));
  }
  async save(hass, cfg) {
    const value = clone(cfg);
    if (hass?.connection) _CFG_CACHE.delete(hass.connection);
    if (hass?.user?.is_admin) {
      try {
        await hass.callWS({ type: 'frontend/set_system_data', key: STORAGE_KEY, value });
        this.scope = 'system'; this.hasSaved = true;
        return 'system';
      } catch (e) { /* repli sur les données utilisateur */ }
    }
    await hass.callWS({ type: 'frontend/set_user_data', key: STORAGE_KEY, value });
    this.scope = 'user'; this.hasSaved = true;
    return 'user';
  }
}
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
/* ======================================================================
 * Modèle de données : lit hass + config, produit un « instantané »,
 * l'historique du jour, les statistiques long terme (tableau Énergie),
 * la prévision et les alertes.
 * ==================================================================== */
/* Cache WebSocket partagé entre cartes « section » d'un même dashboard (clé = hass.connection).
   Déduplique aussi les requêtes simultanées en vol. Inactif en mode démo et dans les tests sans connection. */
const _WS_CACHE = new WeakMap();
/* Une réponse n'est définitive que si elle a été lue après la fin de la période, une fois les
   statistiques de la dernière heure compilées par HA. Lue avant, elle est incomplète : elle expire. */
const SETTLE_MS = 15 * 60e3;
const settled = (at, end) => end != null && at >= +end + SETTLE_MS;
/* end : fin de la période demandée ; drop : ne pas garder la réponse en mémoire au-delà de ttlMs (données brutes). */
function wsCached(hass, key, ttlMs, fn, { end = null, drop = false } = {}) {
  if (!hass || hass.__demo || !hass.connection) return fn();
  let bag = _WS_CACHE.get(hass.connection);
  if (!bag) _WS_CACHE.set(hass.connection, (bag = new Map()));
  const hit = bag.get(key);
  if (hit) {
    if (hit.promise) return hit.promise;
    if (settled(hit.at, end) || Date.now() - hit.at < ttlMs) return Promise.resolve(hit.data);
  }
  const promise = Promise.resolve().then(fn).then(
    (data) => { if (bag.size > 120) bag.delete(bag.keys().next().value); const e = { at: Date.now(), data }; bag.set(key, e); if (drop) setTimeout(() => { if (bag.get(key) === e) bag.delete(key); }, ttlMs); return data; },
    (err) => { bag.delete(key); throw err; },
  );
  bag.set(key, { promise });
  return promise;
}
function wsCacheDelete(hass, key) { _WS_CACHE.get(hass?.connection)?.delete(key); }

class Model {
  constructor() {
    this.cfg = normalizeConfig({});
    this.hass = null;
    this.series = null;          // séries 5 min du jour (W / %)
    this.dayCache = new Map();   // journées passées déjà chargées
    this.prefs = null;           // préférences du tableau Énergie
    this.ep = null;              // préférences analysées
    this.fcHours = null;         // prévision horaire [{t, wh, dur}]
    this.statsCache = new Map();
    this._t = { hist: 0, fc: 0, prefs: 0 };
    this._busy = {};
    this.onChange = null;
    this.nowFn = null;           // horloge simulée (démo)
  }
  now() { return this.nowFn ? this.nowFn() : new Date(); }
  configure(cfg) { this.cfg = cfg; this.series = null; this.dayCache = new Map(); this.statsCache.clear(); this._t = { hist: 0, fc: 0, prefs: 0 }; }
  setHass(h) { this.hass = h; }

  /* ------------------------------ Accès ------------------------------ */
  ref(key) {
    const r = this.cfg.entities[key];
    if (r) return r;
    if (key === 'pv_power' && this.cfg.energy.pv_power_from_energy && this.ep?.pvRate?.length === 1) return this.ep.pvRate[0];
    return null;
  }
  n(key) {
    const kind = SENS[key]?.kind;
    const v = numOf(this.hass, this.ref(key), kind);
    // Valeur hors plage physique (ex. température DC à −38 °C relevée sur un SG06 sans batterie) : ignorée
    if (kind === 'temp' && ok(v) && (v < -30 || v > 120)) return null;
    return v;
  }
  t(key) { const r = readRef(this.hass, this.ref(key)); return r && !r.missing && !BAD_STATES.has(r.state) ? r.state : null; }
  b(key) { const s = this.t(key); return s == null ? null : ['on', 'true', '1', 'connected', 'home'].includes(String(s).toLowerCase()); }
  has(key) { return !!this.ref(key); }
  ctlId(key) { return this.cfg.controls[key] || null; }
  ctlSt(key) { const id = this.ctlId(key); return id ? this.hass?.states?.[id] : null; }
  gridKey() {
    const a = this.cfg.sign.grid_source === 'ct' ? 'grid_ct_power' : 'grid_power';
    const b = a === 'grid_power' ? 'grid_ct_power' : 'grid_power';
    return this.ref(a) ? a : this.ref(b) ? b : a;
  }
  gridSign() { return this.cfg.sign.grid_positive === 'export' ? -1 : 1; }
  battSign() { return this.cfg.sign.battery_positive === 'charge' ? -1 : 1; }
  kwc() { return (this.cfg.install.panel_count * this.cfg.install.panel_wp) / 1000; }

  /* ------------------------- Présence batterie ------------------------ */
  batteryPresence() {
    const m = this.cfg.battery.mode;
    if (m === 'on') return { present: true, reason: 'forcée dans la configuration' };
    if (m === 'off') return { present: false, reason: 'désactivée dans la configuration' };
    const om = this.ctlSt('battery_operation_mode')?.state;
    if (om && /no battery/i.test(om)) return { present: false, reason: 'onduleur en mode « No Battery »' };
    if (!this.has('battery_soc') && !this.has('battery_voltage') && !this.has('battery_power')) return { present: false, reason: 'aucun capteur batterie configuré' };
    const v = this.n('battery_voltage'), soc = this.n('battery_soc'), p = this.n('battery_power');
    if (ok(v)) return v >= 30 ? { present: true, reason: `tension batterie ${nf1.format(v)} V` } : { present: false, reason: `tension batterie ${nf1.format(v)} V (< 30 V)` };
    if (ok(p) && Math.abs(p) > 30) return { present: true, reason: 'puissance batterie mesurée' };
    if (ok(soc) && soc > 0) return { present: true, reason: 'SoC remonté' };
    return { present: false, reason: 'capteurs batterie indisponibles ou à zéro' };
  }

  /* ----------------------------- Strings ------------------------------ */
  mpptInfo() {
    const I = this.cfg.install;
    const out = [];
    for (let i = 1; i <= I.mppt_count; i++) {
      const strIdx = I.strings.map((s, k) => (Number(s.mppt) === i ? k : -1)).filter((k) => k >= 0);
      const panels = I.layout.filter((v) => strIdx.includes(v)).length;
      let w = this.n(`pv${i}_power`);
      const v = this.n(`pv${i}_voltage`), a = this.n(`pv${i}_current`);
      if (!ok(w) && ok(v) && ok(a)) w = v * a;
      out.push({
        mppt: i, strIdx, panels, wp: panels * I.panel_wp, w, v, a,
        name: strIdx.map((k) => I.strings[k].name).join(' + ') || `MPPT ${i}`,
        color: I.strings[strIdx[0]]?.color || '#c98500',
        configured: this.has(`pv${i}_power`) || (this.has(`pv${i}_voltage`) && this.has(`pv${i}_current`)),
      });
    }
    return out;
  }

  /* ---------------------------- Instantané ---------------------------- */
  snapshot() {
    const c = this.cfg;
    const mppts = this.mpptInfo();
    let pv = this.n('pv_power');
    if (!ok(pv) && mppts.some((m) => ok(m.w))) pv = sum(mppts.map((m) => m.w));
    const bp = this.batteryPresence();
    const hasBattery = bp.present;
    const gk = this.gridKey();
    let grid = this.n(gk);
    if (ok(grid)) grid *= this.gridSign();
    let battery = hasBattery ? this.n('battery_power') : 0;
    if (ok(battery) && hasBattery) battery *= this.battSign();
    if (!ok(battery)) battery = 0;
    let load = this.n('load_power');
    let derived = {};
    if (!ok(load) && ok(pv) && ok(grid)) { load = pv + grid + battery; derived.load = true; }
    if (!ok(grid) && ok(pv) && ok(load)) { grid = load - pv - battery; derived.grid = true; }
    const gen = this.n('gen_power');

    // Énergies du jour : capteurs, sinon intégration de l'historique
    const Sx = this.series || {};
    const dt = STEP / 60 / 1000;
    const integ = (a, f) => (a || []).reduce((s, v) => s + (ok(v) ? f(v) : 0), 0) * dt;
    const pick = (key, fb) => { const v = this.n(key); return ok(v) ? v : fb; };
    const today = {
      pv: pick('today_pv', integ(Sx.pv, (v) => Math.max(0, v))),
      load: pick('today_load', integ(Sx.load, (v) => Math.max(0, v))),
      import: pick('today_import', integ(Sx.grid, (v) => Math.max(0, v))),
      export: pick('today_export', integ(Sx.grid, (v) => Math.max(0, -v))),
      bc: hasBattery ? pick('today_batt_charge', integ(Sx.batt, (v) => Math.max(0, -v))) : 0,
      bd: hasBattery ? pick('today_batt_discharge', integ(Sx.batt, (v) => Math.max(0, v))) : 0,
      gen: this.n('today_gen'),
      losses: this.n('today_losses'),
    };
    const pr = this.prices();
    const kwc = this.kwc();
    const selfCons = today.pv > 0.05 ? clamp(((today.pv - today.export) / today.pv) * 100, 0, 100) : null;
    const selfSuff = today.load > 0.05 ? clamp(((today.load - today.import) / today.load) * 100, 0, 100) : null;
    const avoided = Math.max(0, today.load - today.import) * pr.imp;
    const revenue = today.export * pr.exp;
    let peak = null;
    if (Sx.pv?.length) { let mx = -1, im = -1; Sx.pv.forEach((v, i) => { if (ok(v) && v > mx) { mx = v; im = i; } }); if (im >= 0) peak = { w: mx, m: im * STEP + STEP / 2 }; }

    const loads = (c.loads || []).map((l) => {
      const st = l.state_entity ? this.hass?.states?.[l.state_entity.split('|')[0]] : null;
      const on = st ? ['on', 'heat', 'heating', 'eco', 'performance', 'high_demand', 'electric', 'cool', 'auto', 'dry', 'fan_only', 'heat_cool'].includes(String(readRef(this.hass, l.state_entity)?.state).toLowerCase()) : null;
      let w = numOf(this.hass, l.power_entity, 'power');
      if (!ok(w) && on != null) w = on ? +l.power_w || 0 : 0;
      return { ...l, on, w, kwh: numOf(this.hass, l.energy_entity, 'energy') };
    });

    const fc = this.forecastInfo();
    const snap = {
      pv, load, grid, battery, gen, hasBattery, batteryReason: bp.reason, derived, mppts,
      soc: hasBattery ? this.n('battery_soc') : null,
      gridConnected: this.b('grid_connected'),
      today, prices: pr, avoided, revenue, cost: today.import * pr.imp,
      selfCons, selfSuff, kwc, specYield: kwc > 0 ? today.pv / kwc : null, peak, loads, fc,
      invTempAC: this.n('ac_temperature'), invTempDC: this.n('dc_temperature'),
      inverterPower: this.n('inverter_power'), losses: this.n('power_losses'),
      state: this.t('device_state'), alarm: this.t('device_alarm'), fault: this.t('device_fault'), sdCard: this.t('sd_card_status'),
      curtailed: this.b('curtailment') === true, surplusEst: this.n('surplus_est'),
      battTemp: this.n('battery_temperature'), battV: this.n('battery_voltage'), battA: this.n('battery_current'),
      battState: this.t('battery_state'), battSoh: this.n('battery_soh'), battCycles: this.n('battery_cycles'),
    };
    snap.alerts = this.alerts(snap);
    return snap;
  }

  prices() {
    const T = this.cfg.tariffs;
    let imp = null, exp = null, src = 'fixe';
    if (T.mode === 'entity') { imp = numOf(this.hass, T.import_entity); exp = numOf(this.hass, T.export_entity); src = 'entité'; }
    else if (T.mode === 'energy' && this.ep) {
      imp = this.ep.priceImportEntity ? numOf(this.hass, this.ep.priceImportEntity) : this.ep.priceImport;
      exp = this.ep.priceExportEntity ? numOf(this.hass, this.ep.priceExportEntity) : this.ep.priceExport;
      src = 'tableau Énergie';
    }
    if (!ok(imp)) imp = +T.import_price || 0;
    if (!ok(exp)) exp = +T.export_price || 0;
    return { imp, exp, src, cur: T.currency || 'EUR' };
  }

  unavailable() {
    const out = [];
    const noBatt = !this.batteryPresence().present;
    const check = (label, ref) => { if (ref && !isAvail(this.hass, ref)) out.push({ label, ref }); };
    for (const s of SENSORS) {
      if (noBatt && (['battery', 'bms'].includes(s.group) || s.key === 'dc_temperature')) continue;
      if (s.mppt > this.cfg.install.mppt_count) continue;
      const ref = this.cfg.entities[s.key];
      if (!ref) continue;
      if ((s.key === 'total_gen' || s.key === 'total_losses') && readRef(this.hass, ref)?.state === 'unknown') continue;
      check(s.label, ref);
    }
    for (const x of this.cfg.extra_sensors || []) check(x.label || x.entity, x.entity);
    return out;
  }

  alerts(s) {
    const T = this.cfg.thresholds, I = this.cfg.install;
    const a = [];
    const push = (level, title, detail = '') => a.push({ level, title, detail });
    if (s.fault && !/^ok$/i.test(s.fault)) push('crit', `Défaut onduleur : ${s.fault}`);
    if (s.state && /fault|alarm/i.test(s.state)) push('crit', `Onduleur en état « ${s.state} »`);
    if (s.alarm && !/^ok$/i.test(s.alarm)) push('warn', `Alarme onduleur : ${s.alarm}`);
    if (s.sdCard && /fault/i.test(s.sdCard)) push('warn', 'Défaut carte SD onduleur');
    if (this.b('inverter_connected') === false) push('crit', 'Liaison perdue avec l’onduleur', 'Le module Wi-Fi / Solarman ne répond plus : les valeurs affichées ne sont plus à jour.');
    if (s.gridConnected === false) push('crit', 'Réseau absent', "L'onduleur alimente la sortie de secours (LOAD) seul.");
    if (s.hasBattery) {
      if (this.b('battery_fault')) push('crit', 'Défaut batterie (BMS)');
      if (this.b('battery_alarm')) push('warn', 'Alarme batterie (BMS)');
      if (ok(s.battTemp) && s.battTemp > T.battery_temp_high) push('warn', `Batterie chaude : ${nf0.format(s.battTemp)} °C`);
      if (ok(s.battTemp) && s.battTemp < T.battery_temp_low) push('warn', `Batterie froide : ${nf0.format(s.battTemp)} °C`, 'La charge peut être limitée par le BMS.');
      if (ok(s.soc) && s.soc < T.soc_low) push('info', `Batterie basse : ${nf0.format(s.soc)} %`);
    }
    const tmax = Math.max(s.invTempAC ?? -99, s.invTempDC ?? -99);
    if (tmax > T.inverter_temp_warn) push('warn', `Onduleur chaud : ${nf0.format(tmax)} °C`, 'Vérifie la ventilation, la puissance peut être réduite (derating).');
    const act = s.mppts.filter((m) => m.panels > 0 && ok(m.w));
    // Écart entre strings : dès que le meilleur produit vraiment (> 50 W par panneau), sauf en bridage zéro-export (MPPT bridés asymétriquement)
    if (!s.curtailed && act.length >= 2 && Math.max(...act.map((m) => m.w / m.panels)) > 50) {
      const per = act.map((m) => m.w / m.panels);
      const mx = Math.max(...per), mn = Math.min(...per);
      const d = ((mx - mn) / mx) * 100;
      if (d > T.mismatch_pct) {
        const lo = act[per.indexOf(mn)];
        push('warn', `Écart de ${nf0.format(d)} % entre MPPT`, `${lo.name} produit ${nf0.format(lo.w)} W (${ok(lo.a) ? `${nf1.format(lo.a)} A` : '— A'}) : ombrage, salissure, connecteur ou panneau défaillant ? À comparer avec l'écran de l'onduleur.`);
      }
    }
    if (s.curtailed) {
      push('info', 'Production bridée (zéro injection)', ok(s.surplusEst) && s.surplusEst > 30 ? `Surplus solaire estimé disponible : ≈ ${fmtW(s.surplusEst)}.` : 'L’onduleur limite la production à la consommation de la maison.');
    }
    for (const m of s.mppts) if (ok(m.v) && m.v > I.max_dc_v * 0.95) push('crit', `Tension ${m.name} proche du maximum : ${nf0.format(m.v)} V`, `Maximum onduleur : ${I.max_dc_v} V.`);
    const outW = ok(s.inverterPower) ? s.inverterPower : null;
    if (ok(outW) && outW >= (I.inverter_ac_w * T.full_power_pct) / 100) push('info', 'Onduleur à pleine puissance', `${fmtW(outW)} sur ${fmtW(I.inverter_ac_w)}.`);
    const un = this.unavailable();
    if (un.length) push('info', `${un.length} entité${un.length > 1 ? 's' : ''} indisponible${un.length > 1 ? 's' : ''}`, un.slice(0, 4).map((u) => u.label).join(', ') + (un.length > 4 ? '…' : ''));
    return a;
  }

  /* ----------------------------- Cadence ------------------------------ */
  async tick(force = false, { needHist = true, needFc = true } = {}) {
    if (!this.hass?.callWS) return;
    const t = Date.now();
    const jobs = [];
    if (force || t - this._t.prefs > 600e3) { this._t.prefs = t; jobs.push(this.loadPrefs()); }
    await Promise.all(jobs);
    if (needHist && (force || t - this._t.hist > this.cfg.general.history_refresh_s * 1000)) { this._t.hist = t; this.loadHistory(); }
    if (needFc && (force || t - this._t.fc > this.cfg.general.forecast_refresh_s * 1000)) { this._t.fc = t; this.loadForecast(); }
  }

  async loadPrefs() {
    try {
      this.prefs = await wsCached(this.hass, 'energy/get_prefs', 600e3, () => this.hass.callWS({ type: 'energy/get_prefs' }));
      this.ep = Model.parsePrefs(this.prefs);
    } catch (e) { this.prefs = null; this.ep = null; }
  }
  static parsePrefs(p) {
    const o = { pv: [], imp: [], exp: [], bd: [], bc: [], home: [], pvRate: [], fcEntries: [], devices: [], priceImport: null, priceExport: null, priceImportEntity: null, priceExportEntity: null, hasSolar: false, hasGrid: false, hasBattery: false, hasHome: false };
    for (const s of p?.energy_sources || []) {
      if (s.type === 'solar') {
        o.hasSolar = true;
        if (s.stat_energy_from) o.pv.push(s.stat_energy_from);
        if (s.stat_rate) o.pvRate.push(s.stat_rate);
        o.fcEntries.push(...(s.config_entry_solar_forecast || []));
      } else if (s.type === 'grid') {
        o.hasGrid = true;
        for (const f of s.flow_from || []) {
          if (f.stat_energy_from) o.imp.push(f.stat_energy_from);
          if (f.number_energy_price != null) o.priceImport = f.number_energy_price;
          if (f.entity_energy_price) o.priceImportEntity = f.entity_energy_price;
        }
        for (const f of s.flow_to || []) {
          if (f.stat_energy_to) o.exp.push(f.stat_energy_to);
          if (f.number_energy_price != null) o.priceExport = f.number_energy_price;
          if (f.entity_energy_price) o.priceExportEntity = f.entity_energy_price;
        }
        // Schéma HA 2026 : compteurs et prix directement sur la source réseau
        if (s.stat_energy_from) o.imp.push(s.stat_energy_from);
        if (s.stat_energy_to) o.exp.push(s.stat_energy_to);
        if (s.number_energy_price != null) o.priceImport = s.number_energy_price;
        if (s.entity_energy_price) o.priceImportEntity = s.entity_energy_price;
        if (s.number_energy_price_export != null) o.priceExport = s.number_energy_price_export;
        if (s.entity_energy_price_export) o.priceExportEntity = s.entity_energy_price_export;
      } else if (s.type === 'home') {
        // Consommation de la maison mesurée directement (HA 2026)
        o.hasHome = true;
        if (s.stat_energy_to) o.home.push(s.stat_energy_to);
      } else if (s.type === 'battery') {
        o.hasBattery = true;
        if (s.stat_energy_from) o.bd.push(s.stat_energy_from);
        if (s.stat_energy_to) o.bc.push(s.stat_energy_to);
        // HA 2026.12 : batterie mesurée par sens (sans totaux) → décharge = vers maison + vers réseau, charge = depuis réseau + depuis solaire.
        if (!s.stat_energy_from) for (const k of ['stat_energy_to_home', 'stat_energy_to_grid']) if (s[k] && !o.bd.includes(s[k])) o.bd.push(s[k]);
        if (!s.stat_energy_to) for (const k of ['stat_energy_from_grid', 'stat_energy_from_solar']) if (s[k] && !o.bc.includes(s[k])) o.bc.push(s[k]);
      }
    }
    o.devices = (p?.device_consumption || []).map((d) => ({ stat: d.stat_consumption, name: d.name }));
    return o;
  }

  _seriesRefs() {
    const want = {
      pv: this.ref('pv_power'), load: this.ref('load_power'), grid: this.ref(this.gridKey()),
      batt: this.ref('battery_power'), soc: this.ref('battery_soc'),
    };
    for (let i = 1; i <= this.cfg.install.mppt_count; i++) want[`s${i}`] = this.ref(`pv${i}_power`);
    return Object.entries(want).filter(([, r]) => r && !r.includes('|'));
  }

  /* Séries 5 min d'une journée (len points depuis start). Historique détaillé du recorder,
     sinon (jour purgé du recorder) moyennes horaires des statistiques longue durée. */
  async _fetchSeries(ents, start, len, hourlyFallback = false, prev = null) {
    const end = addDays(start, 1);
    // Rafraîchissement : on ne relit que depuis l'avant-dernier point connu, le reste vient de la série précédente
    const from = prev ? clamp(prev.len - 2, 0, len) : 0;
    const qStart = new Date(+start + from * STEP * 60000);
    const ids = [...new Set(ents.map(([, r]) => r))];
    const res = await wsCached(
      this.hass,
      `hist|${qStart.toISOString()}|${+end}|${ids.slice().sort().join(',')}`,
      Math.min(60e3, this.cfg.general.history_refresh_s * 1000),
      () => this.hass.callWS({
        type: 'history/history_during_period', start_time: qStart.toISOString(), end_time: end.toISOString(), entity_ids: ids,
        minimal_response: true, no_attributes: true, significant_changes_only: false,
      }),
      { drop: true },
    );
    const scaleOf = (ref, kind) => { const u = this.hass.states[ref]?.attributes?.unit_of_measurement; return UNIT_SCALE[kind]?.[u] ?? 1; };
    const conv = (k, r, unitScaled = true) => {
      const sc = unitScaled ? scaleOf(r, k === 'soc' ? 'percent' : 'power') : 1;
      const sign = k === 'grid' ? this.gridSign() : k === 'batt' ? this.battSign() : 1;
      return (v) => v * sc * sign;
    };
    const prevAt = (k) => (from ? (/^s\d$/.test(k) ? prev.strings[+k[1] - 1] : prev[k])?.[from - 1] ?? null : null);
    const bucket = (id, cv, k) => {
      const acc = Array.from({ length: len }, () => []);
      let first = null;
      for (const r of res?.[id] || []) {
        const v = parseFloat(r.s);
        if (Number.isNaN(v)) continue;
        const ts = r.lu ?? r.lc ?? r.last_updated;
        const t = typeof ts === 'number' ? new Date(ts * 1000) : new Date(ts);
        const i = Math.floor((t - start) / 60000 / STEP);
        if (i < from || t <= qStart) { first = v; continue; }
        if (i >= len) continue;
        acc[i].push(cv(v));
      }
      const out = [];
      let last = first != null ? cv(first) : prevAt(k);
      for (const a of acc) { if (a.length) last = a.reduce((s, x) => s + x, 0) / a.length; out.push(last); }
      return out;
    };
    const S = { res: '5min' };
    for (const [k, r] of ents) S[k] = bucket(r, conv(k, r), k);
    const empty = (a) => !a || !a.some(ok);
    if (hourlyFallback && empty(S.pv) && empty(S.load) && empty(S.grid)) {
      try {
        const st = await this.hass.callWS({
          type: 'recorder/statistics_during_period', start_time: start.toISOString(), end_time: end.toISOString(),
          statistic_ids: ids, period: 'hour', types: ['mean'], units: { power: 'W' },
        });
        let any = false;
        for (const [k, r] of ents) {
          const rows = st?.[r] || [];
          if (!rows.length) continue;
          const cv = conv(k, r, k === 'soc'), a = Array(len).fill(null);
          for (const row of rows) {
            if (!ok(row.mean)) continue;
            const t0 = typeof row.start === 'number' ? row.start : Date.parse(row.start);
            const i0 = Math.floor((t0 - start) / 60000 / STEP);
            for (let j = 0; j < 60 / STEP; j++) if (i0 + j >= 0 && i0 + j < len) a[i0 + j] = cv(row.mean);
          }
          S[k] = a; any = true;
        }
        if (any) S.res = 'hour';
      } catch (e) { /* statistiques indisponibles */ }
    }
    const z = () => Array(len).fill(null);
    S.strings = [];
    for (let i = 1; i <= this.cfg.install.mppt_count; i++) S.strings.push(S[`s${i}`] || z());
    if (empty(S.pv) && S.strings.some((a) => a.some(ok))) S.pv = Array.from({ length: len }, (_, i) => sum(S.strings.map((a) => a[i])));
    S.pv = S.pv || z(); S.grid = S.grid || z(); S.batt = S.batt || z(); S.soc = S.soc || z();
    if (!S.load) S.load = S.pv.map((p, i) => (ok(p) && ok(S.grid[i]) ? p + S.grid[i] + (S.batt[i] || 0) : null));
    if (from) {
      const join = (a, b) => (a || z()).slice(0, from).concat(b.slice(from));
      for (const k of ['pv', 'load', 'grid', 'batt', 'soc']) S[k] = join(prev[k], S[k]);
      S.strings = S.strings.map((a, i) => join(prev.strings[i], a));
    }
    S.len = len;
    return S;
  }

  async loadHistory() {
    if (this._busy.hist) return;
    const ents = this._seriesRefs();
    if (!ents.length) { this.series = { pv: [], load: [], grid: [], batt: [], soc: [], strings: [], len: 0 }; return; }
    this._busy.hist = true;
    try {
      const nowIdx = clamp(Math.floor(minuteOfDay(this.now()) / STEP), 0, N - 1);
      const day = startOfDay(this.now()), k = `${dayKey(day)}|${JSON.stringify(ents)}`;
      const prev = !this.hass.__demo && this.series && this._histKey === k && nowIdx + 1 >= this.series.len ? this.series : null;
      const cfg = this.cfg, S = await this._fetchSeries(ents, day, nowIdx + 1, false, prev);
      if (cfg !== this.cfg) return; // configuration changée pendant la lecture
      this.series = S; this._histKey = k;
      this.onChange?.('history');
    } catch (e) {
      console.warn('[solar-panel] historique indisponible', e);
    } finally { this._busy.hist = false; }
  }

  /* Journée passée complète (mise en cache : elle ne change plus). */
  async loadDay(date) {
    const d = startOfDay(date), k = dayKey(d);
    if (this.dayCache.has(k)) return this.dayCache.get(k);
    const ents = this._seriesRefs();
    const S = ents.length ? await this._fetchSeries(ents, d, N, true) : { pv: [], load: [], grid: [], batt: [], soc: [], strings: [], len: 0 };
    if (this.dayCache.size > 20) this.dayCache.delete(this.dayCache.keys().next().value);
    this.dayCache.set(k, S);
    return S;
  }

  /* Courbe de prévision (W au milieu de chaque pas) pour une journée donnée. */
  fcCurve(date) {
    const k = dayKey(date);
    return (this.fcHours || []).filter((x) => dayKey(x.t) === k).map((x) => ({ m: minuteOfDay(x.t) + (x.dur * 60) / 2, w: x.wh / x.dur, wh: x.wh }));
  }
  /* Dernier jour couvert par la prévision (pour naviguer vers les jours suivants). */
  fcLastDay() {
    const L = this.fcHours || [];
    if (!L.length) return null;
    return startOfDay(L.reduce((m, x) => (x.t > m ? x.t : m), L[0].t));
  }

  async loadForecast() {
    if (this.cfg.forecast.source !== 'energy') { this.fcHours = null; return; }
    try {
      const res = await wsCached(this.hass, 'energy/solar_forecast', Math.min(600e3, this.cfg.general.forecast_refresh_s * 1000), () => this.hass.callWS({ type: 'energy/solar_forecast' }));
      const entries = Object.entries(res || {});
      const filt = this.ep?.fcEntries?.length ? entries.filter(([k]) => this.ep.fcEntries.includes(k)) : entries;
      const map = new Map();
      for (const [, e] of (filt.length ? filt : entries)) for (const [iso, wh] of Object.entries(e?.wh_hours || {})) map.set(iso, (map.get(iso) || 0) + wh);
      const list = [...map.entries()].map(([iso, wh]) => ({ t: new Date(iso), wh })).sort((a, b) => a.t - b.t);
      // durée d'un pas (1 h en général, parfois 15/30 min)
      const diffs = list.slice(1).map((x, i) => (x.t - list[i].t) / 36e5).filter((d) => d > 0).sort((a, b) => a - b);
      const dur = diffs.length ? diffs[Math.floor(diffs.length / 2)] : 1;
      this.fcHours = list.map((x) => ({ ...x, dur: Math.min(dur, 1) }));
      this.onChange?.('forecast');
    } catch (e) {
      this.fcHours = null;
      console.warn('[solar-panel] prévision indisponible', e);
    }
  }

  forecastInfo() {
    const F = this.cfg.forecast, now = this.now(), tk = dayKey(now), tomk = dayKey(addDays(now, 1));
    const list = this.fcHours || [];
    const byDay = new Map();
    for (const x of list) { const k = dayKey(x.t); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(x); }
    const dayKwh = (k) => (byDay.get(k) || []).reduce((s, x) => s + x.wh, 0) / 1000;
    let today = byDay.has(tk) ? dayKwh(tk) : null;
    let tomorrow = byDay.has(tomk) ? dayKwh(tomk) : null;
    const eT = numOf(this.hass, F.today_entity, 'energy'); if (ok(eT)) today = eT;
    const eM = numOf(this.hass, F.tomorrow_entity, 'energy'); if (ok(eM)) tomorrow = eM;
    let nowW = numOf(this.hass, F.now_entity, 'power');
    if (!ok(nowW)) { const cur = list.find((x) => x.t <= now && now < new Date(x.t.getTime() + x.dur * 36e5)); if (cur) nowW = cur.wh / cur.dur; }
    let remaining = numOf(this.hass, F.remaining_entity, 'energy');
    if (!ok(remaining) && byDay.has(tk)) {
      remaining = byDay.get(tk).reduce((s, x) => {
        const end = x.t.getTime() + x.dur * 36e5;
        const f = end <= now ? 0 : x.t >= now ? 1 : (end - now) / (x.dur * 36e5);
        return s + x.wh * f;
      }, 0) / 1000;
    }
    const days = [];
    for (let k = 0; k < 7; k++) {
      const d = addDays(startOfDay(now), k), key = dayKey(d);
      if (byDay.has(key)) days.push({ date: d, kwh: dayKwh(key) });
      else if (k === 0 && ok(today)) days.push({ date: d, kwh: today });
      else if (k === 1 && ok(tomorrow)) days.push({ date: d, kwh: tomorrow });
    }
    const curve = (byDay.get(tk) || []).map((x) => ({ m: minuteOfDay(x.t) + (x.dur * 60) / 2, w: x.wh / x.dur }));
    const nh = clamp(+F.window_h || 3, 1, 12);
    const win = (k, fromMin) => {
      const h = Array(24).fill(0);
      for (const x of byDay.get(k) || []) h[x.t.getHours()] += x.wh;
      let best = null;
      for (let s = 0; s + nh <= 24; s++) {
        if (fromMin != null && s * 60 < Math.floor(fromMin / 60) * 60) continue;
        const v = h.slice(s, s + nh).reduce((a, b) => a + b, 0);
        if (v > 0 && (!best || v > best.wh)) best = { start: s, end: s + nh, wh: v };
      }
      return best ? { ...best, kwh: best.wh / 1000 } : null;
    };
    return {
      today, tomorrow, now: nowW, remaining, days, curve, hours: nh,
      winToday: win(tk, minuteOfDay(now)), winTomorrow: win(tomk, null),
      available: list.length > 0 || ok(today),
    };
  }

  /* ------------------- Statistiques long terme (Énergie) ------------------- */
  statIds() {
    if (this.cfg.energy.source === 'energy' && this.ep && (this.ep.pv.length || this.ep.imp.length)) {
      return { pv: this.ep.pv, imp: this.ep.imp, exp: this.ep.exp, bd: this.ep.bd, bc: this.ep.bc, home: this.ep.home || [], src: 'Tableau Énergie' };
    }
    const r = (k) => { const v = this.cfg.entities[k]; return v && !v.includes('|') ? [v] : []; };
    return { pv: r('total_pv'), imp: r('total_import'), exp: r('total_export'), bd: r('total_batt_discharge'), bc: r('total_batt_charge'), home: r('total_load'), src: 'Compteurs cumulés' };
  }
  /* Découpage d'une période en barres, avec le regroupement de HA (heure / jour / mois). */
  rangeSpec(P, stat = energyGrain(P)) {
    const start = startOfDay(P.start), endEx = pEndEx(P), starts = [];
    if (stat === 'hour') for (let d = start; d < endEx; d = addDays(d, 1)) for (let h = 0; h < 24; h++) starts.push(new Date(d.getFullYear(), d.getMonth(), d.getDate(), h));
    else if (stat === 'day') for (let d = start; d < endEx; d = addDays(d, 1)) starts.push(d);
    else for (let d = pStartOfMonth(start); d < endEx; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) starts.push(d);
    const n = starts.length, multiYear = start.getFullYear() !== P.end.getFullYear(), multiMonth = start.getMonth() !== P.end.getMonth() || multiYear;
    const label = (i) => {
      const t = starts[i];
      if (stat === 'hour') return n > 24 && t.getHours() === 0 ? cap1(fmtDate(t, { weekday: 'short', day: 'numeric' }).replace('.', '')) : `${t.getHours()}h`;
      if (stat === 'day') {
        if (n <= 7) return cap1(fmtDate(t, { weekday: 'short' }).replace('.', ''));
        return multiMonth && t.getDate() === 1 ? fmtDate(t, { day: 'numeric', month: 'short' }) : `${t.getDate()}`;
      }
      return cap1(fmtDate(t, { month: 'short', ...(multiYear && t.getMonth() === 0 ? { year: '2-digit' } : {}) }).replace('.', ''));
    };
    const when = (i) => {
      const t = starts[i];
      if (stat === 'hour') return `${n > 24 ? cap1(fmtDate(t, { weekday: 'long', day: 'numeric', month: 'long' })) + ' · ' : ''}${t.getHours()}h – ${t.getHours() + 1}h`;
      if (stat === 'day') return cap1(fmtDate(t, { weekday: 'long', day: 'numeric', month: 'long', ...(multiYear ? { year: 'numeric' } : {}) }));
      return cap1(fmtDate(t, { month: 'long', year: 'numeric' }));
    };
    const key = (t) => (stat === 'hour' ? `${dayKey(t)}|${t.getHours()}` : stat === 'day' ? dayKey(t) : `${t.getFullYear()}-${t.getMonth()}`);
    const idx = new Map(starts.map((t, i) => [key(t), i]));
    return { start, endEx, stat, n, starts, label, when, index: (t) => idx.get(key(t)) ?? -1 };
  }

  /* Bilan d'énergie d'une période, à partir des statistiques recorder (comme le tableau Énergie). */
  async stats(P, stat) {
    const R = this.rangeSpec(P, stat);
    const key = `${R.start.getTime()}|${R.endEx.getTime()}|${R.stat}`;
    const hit = this.statsCache.get(key);
    const now = this.now();
    if (hit && (settled(hit.at, R.endEx) || Date.now() - hit.at < 120e3)) return hit.data;
    const ids = this.statIds();
    const all = [...new Set([...ids.pv, ...ids.imp, ...ids.exp, ...ids.bd, ...ids.bc, ...(ids.home || [])])];
    if (!all.length) return { R, error: 'Aucune statistique d’énergie : configure le tableau Énergie de HA, ou renseigne les compteurs cumulés (onglet Capteurs).' };
    let res;
    try {
      res = R.start > now ? {} : await wsCached(
        this.hass,
        `stat|${R.start.getTime()}|${R.endEx.getTime()}|${R.stat}|${all.slice().sort().join(',')}`,
        120e3,
        () => this.hass.callWS({
          type: 'recorder/statistics_during_period', start_time: R.start.toISOString(), end_time: R.endEx.toISOString(),
          statistic_ids: all, period: R.stat, types: ['change'], units: { energy: 'kWh' },
        }),
        { end: R.endEx },
      );
    } catch (e) { return { R, error: `Statistiques indisponibles : ${e?.message || e}` }; }
    const B = Array.from({ length: R.n }, (_, i) => ({ i, label: R.label(i), pv: 0, imp: 0, exp: 0, bd: 0, bc: 0, home: 0, has: false }));
    const add = (field, list) => {
      for (const id of list) for (const row of res?.[id] || []) {
        const st = row.start;
        const t = typeof st === 'number' ? new Date(st < 1e12 ? st * 1000 : st) : new Date(st);
        const i = R.index(t);
        if (i >= 0 && ok(row.change)) { B[i][field] += row.change; B[i].has = true; }
      }
    };
    add('pv', ids.pv); add('imp', ids.imp); add('exp', ids.exp); add('bd', ids.bd); add('bc', ids.bc);
    // Consommation mesurée (source « home » du tableau Énergie ou compteur de charge), sinon déduite du bilan
    add('home', ids.home || []);
    for (const b of B) {
      b.direct = Math.max(0, b.pv - b.exp - b.bc);
      const bal = Math.max(0, b.pv + b.imp + b.bd - b.exp - b.bc);
      // Compteur « maison » pris s'il est complet ; s'il est nettement sous le bilan (compteur récent ou
      // interrompu sur la période), le bilan des autres compteurs est plus juste.
      b.load = (ids.home || []).length && b.home > 0 && b.home >= bal * 0.85 ? b.home : bal;
    }
    const T = B.reduce((t, b) => { for (const k of ['pv', 'imp', 'exp', 'bd', 'bc', 'direct', 'load']) t[k] += b[k]; return t; }, { pv: 0, imp: 0, exp: 0, bd: 0, bc: 0, direct: 0, load: 0 });
    T.selfCons = T.pv > 0 ? clamp(((T.pv - T.exp) / T.pv) * 100, 0, 100) : null;
    T.selfSuff = T.load > 0 ? clamp(((T.load - T.imp) / T.load) * 100, 0, 100) : null;
    const pr = this.prices();
    T.cost = T.imp * pr.imp; T.revenue = T.exp * pr.exp; T.avoided = Math.max(0, T.load - T.imp) * pr.imp;
    T.yield = this.kwc() > 0 ? T.pv / this.kwc() : null;
    T.has = B.some((b) => b.has);
    // Compteurs batterie présents mais toujours à zéro (pas de batterie) : pas de série batterie.
    const data = { R, buckets: B, totals: T, src: ids.src, hasBattery: ids.bd.length + ids.bc.length > 0 && T.bd + T.bc > 0.01 };
    if (this.statsCache.size > 60) this.statsCache.delete(this.statsCache.keys().next().value);
    this.statsCache.set(key, { at: Date.now(), data });
    return data;
  }

  /* Prévision (kWh) contenue dans une période, et sa courbe en minutes depuis le début de la période. */
  fcRange(P) {
    const s = startOfDay(P.start), e = pEndEx(P);
    const L = (this.fcHours || []).filter((x) => x.t >= s && x.t < e);
    return {
      kwh: L.length ? L.reduce((t, x) => t + x.wh, 0) / 1000 : null,
      curve: L.map((x) => ({ m: (x.t - s) / 60000 + (x.dur * 60) / 2, w: x.wh / x.dur, wh: x.wh })),
    };
  }

  /* Puissances sur plusieurs jours : statistiques recorder (moyennes 5 min / heure / jour), comme le
     graphique de puissance de HA. Repli sur un regroupement plus grossier si le détail a été purgé. */
  async powerRange(P, grain = powerGrain(P)) {
    const start = startOfDay(P.start), endEx = pEndEx(P), total = pDays(P) * 1440;
    const lm = (t) => Math.round((startOfDay(t) - start) / P_DAY) * 1440 + minuteOfDay(t); // minutes « horloge locale » depuis le début
    const key = `p|${start.getTime()}|${endEx.getTime()}|${grain}`;
    const now = this.now();
    const hit = this.dayCache.get(key);
    if (hit && (settled(hit.at, endEx) || Date.now() - hit.at < 120e3)) return hit.S;
    const ents = this._seriesRefs();
    const z = (len) => Array(len).fill(null);
    if (!ents.length || start > now) {
      const step = grain === '5minute' ? 5 : grain === 'hour' ? 60 : 1440, len = Math.round(total / step);
      return { pv: z(len), load: z(len), grid: z(len), batt: z(len), soc: z(len), strings: [], len: 0, step, t0: start, total, res: grain };
    }
    const ids = [...new Set(ents.map(([, r]) => r))];
    const unitOf = (r) => this.hass.states[r]?.attributes?.unit_of_measurement;
    const fetch = (period) => wsCached(
      this.hass,
      `pwr|${start.getTime()}|${endEx.getTime()}|${period}|${ids.slice().sort().join(',')}`,
      120e3,
      () => this.hass.callWS({
        type: 'recorder/statistics_during_period', start_time: start.toISOString(), end_time: endEx.toISOString(),
        statistic_ids: ids, period, types: ['mean', 'max'], units: { power: 'W' },
      }),
      { end: endEx },
    );
    const order = ['5minute', 'hour', 'day'];
    let res = null, used = grain;
    for (let k = order.indexOf(grain); k < order.length; k++) {
      used = order[k];
      try { res = await fetch(used); } catch (e) { res = null; }
      const n = ents.reduce((t, [, r]) => t + (res?.[r]?.length || 0), 0);
      if (n > 0) break;
    }
    const step = used === '5minute' ? 5 : used === 'hour' ? 60 : 1440;
    const len = Math.round(total / step);
    const S = { step, t0: start, total, res: used, len: now >= endEx ? len : Math.min(len, Math.max(0, Math.ceil(lm(now) / step))) };
    for (const [k, r] of ents) {
      const sign = k === 'grid' ? this.gridSign() : k === 'batt' ? this.battSign() : 1;
      const sc = k === 'soc' ? UNIT_SCALE.percent?.[unitOf(r)] ?? 1 : 1;
      const a = z(len);
      let peak = null;
      for (const row of res?.[r] || []) {
        if (!ok(row.mean)) continue;
        const t0 = typeof row.start === 'number' ? row.start : Date.parse(row.start);
        // index par l'heure locale (pas par la durée) pour rester juste aux changements d'heure
        const t = new Date(t0);
        const i = Math.floor(lm(t) / step);
        if (i >= 0 && i < len) a[i] = row.mean * sc * sign;
        if (k === 'pv' && ok(row.max) && (!peak || row.max > peak.w)) peak = { w: row.max, t };
      }
      S[k] = a;
      if (k === 'pv') S.peak = peak;
    }
    S.strings = [];
    for (let i = 1; i <= this.cfg.install.mppt_count; i++) S.strings.push(S[`s${i}`] || z(len));
    S.pv = S.pv || z(len); S.grid = S.grid || z(len); S.batt = S.batt || z(len); S.soc = S.soc || z(len);
    if (!S.load) S.load = S.pv.map((p, i) => (ok(p) && ok(S.grid[i]) ? p + S.grid[i] + (S.batt[i] || 0) : null));
    if (this.dayCache.size > 30) this.dayCache.delete(this.dayCache.keys().next().value);
    this.dayCache.set(key, { at: Date.now(), S });
    return S;
  }

  /* Énergie produite par chaque MPPT sur une période (moyennes horaires de puissance intégrées). */
  async stringEnergy(P) {
    const start = startOfDay(P.start), endEx = pEndEx(P), now = this.now();
    if (start > now) return null;
    const refs = [];
    for (let i = 1; i <= this.cfg.install.mppt_count; i++) { const r = this.ref(`pv${i}_power`); if (r && !r.includes('|')) refs.push([i, r]); }
    if (!refs.length) return null;
    const key = `se|${start.getTime()}|${endEx.getTime()}`;
    const hit = this.statsCache.get(key);
    if (hit && (settled(hit.at, endEx) || Date.now() - hit.at < 300e3)) return hit.data;
    const sids = refs.map(([, r]) => r);
    const res = await wsCached(
      this.hass,
      `se|${start.getTime()}|${endEx.getTime()}|${sids.slice().sort().join(',')}`,
      300e3,
      () => this.hass.callWS({
        type: 'recorder/statistics_during_period', start_time: start.toISOString(), end_time: endEx.toISOString(),
        // toujours des moyennes horaires : une moyenne journalière ne couvre que les heures où l'onduleur répond
        statistic_ids: sids, period: 'hour', types: ['mean'], units: { power: 'W' },
      }),
      { end: endEx },
    ).catch(() => null);
    const h = 1;
    const data = {};
    for (const [i, r] of refs) { const rows = res?.[r] || []; data[i] = rows.length ? rows.reduce((t, x) => t + (ok(x.mean) ? x.mean : 0), 0) * h / 1000 : null; }
    this.statsCache.set(key, { at: Date.now(), data });
    return data;
  }

  /* -------------- Ajout des capteurs Deye au tableau Énergie -------------- */
  async pushToEnergy(withBattery) {
    const prefs = await this.hass.callWS({ type: 'energy/get_prefs' }).catch(() => ({ energy_sources: [], device_consumption: [] }));
    const src = clone(prefs.energy_sources || []);
    const e = this.cfg.entities, strip = (r) => (r ? r.split('|')[0] : null);
    const changes = [];
    const pv = strip(e.total_pv);
    if (pv && !src.some((s) => s.type === 'solar' && s.stat_energy_from === pv)) {
      src.push({ type: 'solar', stat_energy_from: pv, config_entry_solar_forecast: null });
      changes.push(`Production solaire : ${pv}`);
    }
    const imp = strip(e.total_import), exp = strip(e.total_export);
    const pImp = +this.cfg.tariffs.import_price || null, pExp = +this.cfg.tariffs.export_price || null;
    if (imp || exp) {
      let g = src.find((s) => s.type === 'grid');
      // Ancien schéma (listes flow_from / flow_to) seulement s'il est déjà utilisé ; sinon schéma HA 2026 « à plat »
      const legacy = !!g && (Array.isArray(g.flow_from) || Array.isArray(g.flow_to));
      if (legacy) {
        g.flow_from = g.flow_from || []; g.flow_to = g.flow_to || [];
        if (imp && !g.flow_from.length) { g.flow_from.push({ stat_energy_from: imp, stat_cost: null, entity_energy_price: null, number_energy_price: pImp }); changes.push(`Soutirage réseau : ${imp}`); }
        if (exp && !g.flow_to.length) { g.flow_to.push({ stat_energy_to: exp, stat_compensation: null, entity_energy_price: null, number_energy_price: pExp }); changes.push(`Injection réseau : ${exp}`); }
      } else {
        if (!g) {
          g = { type: 'grid', stat_energy_from: null, stat_energy_to: null, stat_rate: null, stat_cost: null, stat_compensation: null, entity_energy_price: null, number_energy_price: null, entity_energy_price_export: null, number_energy_price_export: null };
          src.push(g);
        }
        // Un compteur déjà déclaré (ex. Linky pour le soutirage) n'est jamais remplacé
        if (imp && !g.stat_energy_from) {
          g.stat_energy_from = imp;
          if (g.number_energy_price == null && !g.entity_energy_price && !g.stat_cost) g.number_energy_price = pImp;
          changes.push(`Soutirage réseau : ${imp}`);
        }
        if (exp && !g.stat_energy_to) {
          g.stat_energy_to = exp;
          if (g.number_energy_price_export == null && !g.entity_energy_price_export && !g.stat_compensation) g.number_energy_price_export = pExp;
          changes.push(`Injection réseau : ${exp}`);
        }
      }
    }
    const bd = strip(e.total_batt_discharge), bc = strip(e.total_batt_charge);
    // Batterie déjà présente, au format total ou par sens (HA 2026.12) : ne pas l'ajouter une seconde fois.
    const battStats = (s) => ['stat_energy_from', 'stat_energy_to', 'stat_energy_from_grid', 'stat_energy_from_solar', 'stat_energy_to_home', 'stat_energy_to_grid'].map((k) => s[k]).filter(Boolean);
    if (withBattery && bd && bc && !src.some((s) => s.type === 'battery' && battStats(s).some((x) => x === bd || x === bc))) {
      src.push({ type: 'battery', stat_energy_from: bd, stat_energy_to: bc });
      changes.push(`Batterie : ${bc} / ${bd}`);
    }
    if (changes.length) {
      await this.hass.callWS({ type: 'energy/save_prefs', energy_sources: src });
      wsCacheDelete(this.hass, 'energy/get_prefs');
      await this.loadPrefs();
      this.statsCache.clear();
    }
    return changes;
  }
}
/* ======================================================================
 * Démo : un faux objet « hass » qui imite un Deye SG06LP1 (3 MPPT) remonté par
 * ha-solarman (préfixe « inverter_ »). Le panneau utilise exactement le
 * même code que pour un vrai Home Assistant : états, services, historique,
 * statistiques recorder, préférences Énergie, prévision.
 * ==================================================================== */
function demoSim(date, o) {
  const doy = dayOfYear(date);
  const r = mulberry32(date.getFullYear() * 1000 + doy);
  const lat = (48.85 * Math.PI) / 180;
  const decl = ((23.44 * Math.PI) / 180) * Math.sin((2 * Math.PI * (284 + doy)) / 365);
  const ha = Math.acos(clamp(-Math.tan(lat) * Math.tan(decl), -1, 1));
  const dayLenH = (2 * ha * 180) / Math.PI / 15;
  const noon = (12 - 2.35 / 15 - new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12).getTimezoneOffset() / 60) * 60;
  const sr = noon - dayLenH * 30, ss = noon + dayLenH * 30;
  const elev = Math.PI / 2 - lat + decl;
  const peak = o.kwc * 1000 * 0.86 * Math.min(1, 0.32 + 0.78 * Math.sin(elev));
  const dayCloud = Math.pow(r(), 1.3);
  const amp = 0.12 + 0.75 * dayCloud;
  const knots = Array.from({ length: 26 }, () => r());
  const fknots = Array.from({ length: N / 2 + 2 }, () => r());
  const interp = (arr, x) => { const i = Math.floor(x), t = x - i, k = (1 - Math.cos(t * Math.PI)) / 2; return arr[i] * (1 - k) + arr[i + 1] * k; };
  const shape = (m) => (m < sr || m > ss ? 0 : Math.pow(Math.sin((Math.PI * (m - sr)) / (ss - sr)), 1.2));
  const weekend = [0, 6].includes(date.getDay());
  const events = [
    { a: 440 + 30 * r(), d: 18, w: 1300 },              // espresso
    { a: 740 + 40 * r(), d: 35, w: 2000 },              // plaques
    { a: 820 + 120 * r(), d: 70, w: 1800 },             // lave-vaisselle
    { a: 1130 + 30 * r(), d: 45, w: 2300 },             // four
    { a: weekend ? 600 : 1230, d: 90, w: 2000 * (r() > 0.5 ? 1 : 0) }, // lave-linge
  ];
  const cap = o.battery ? o.capWh : 0;
  const dt = STEP / 60;
  const A = { pv: [], pv1: [], pv2: [], load: [], batt: [], grid: [], soc: [], heat1: [], heat2: [], fc: [], curt: [] };
  let s = o.battery ? 35 + 30 * r() : 0;
  const progs = (o.programs || []).slice().sort((a, b) => a.m - b.m);
  for (let i = 0; i < N; i++) {
    const m = i * STEP + STEP / 2;
    const h = m / 60;
    const slow = interp(knots, h), fast = interp(fknots, m / 10);
    const cloud = clamp(1 - amp * Math.pow(slow, 1.3) - (fast > 0.74 ? (fast - 0.74) * 1.6 * amp : 0), 0.12, 1);
    const sh = shape(m);
    let raw = sh > 0 ? peak * sh * cloud * (0.985 + 0.03 * r()) : 0;
    const slowF = interp(knots, clamp(h + 0.3, 0, 24.9));
    A.fc.push(peak * sh * clamp(1 - amp * 0.9 * Math.pow(slowF, 1.3), 0.15, 1) * 0.97);
    // String 2 : ombrage d'un arbre en fin d'après-midi
    const shade2 = m > 930 && m < 1000 ? 0.62 : 1;
    let p1 = raw * 0.5, p2 = raw * 0.5 * shade2;
    raw = p1 + p2;
    if (!o.inverterOn) raw = 0;
    raw = Math.min(raw, o.pvMax, o.acMax);

    let L = 260 + 80 * r() + 650 * Math.max(0, Math.sin((Math.PI * (m - 400)) / 130)) * (m > 400 && m < 530 ? 1 : 0) + 900 * (m > 1080 && m < 1320 ? Math.sin((Math.PI * (m - 1080)) / 240) : 0);
    for (const e of events) if (e.w && m >= e.a && m <= e.a + e.d) L += e.w * (0.9 + 0.2 * r());
    // Chauffe-eau pilotés par l'automatisation horaire (pas par le panneau)
    const h1 = m >= 660 && m < 780 ? o.heaterW : 0;
    const h2 = m >= 750 && m < 870 ? o.heaterW : 0;
    L += h1 + h2;
    A.heat1.push(h1); A.heat2.push(h2);

    let pv = raw, b = 0, g = 0;
    const prog = progs.length ? (progs.filter((p) => p.m <= m).pop() || progs[progs.length - 1]) : null;
    const floor = Math.max(o.shutdownSoc, o.tou && prog ? prog.soc : 0);
    if (o.battery) {
      const room = ((100 - s) / 100) * cap / dt;
      const avail = ((s - floor) / 100) * cap / dt;
      const maxB = o.maxChargeA * 51.2, maxD = o.maxDischargeA * 51.2;
      if (o.tou && prog && /grid|both/i.test(prog.charging) && s < prog.soc) {
        const ch = Math.min(prog.power, o.gridChargeA * 51.2, room);
        b = -ch; g = L - pv + ch;
        if (g < 0) { g = 0; }
      } else if (o.pattern === 'Battery First' && pv > 0) {
        const ch = Math.min(pv, maxB, room);
        b = -ch;
        const rest = pv - ch - L;
        g = rest >= 0 ? -Math.min(rest, o.exportAllowed ? o.exportMax : 0) : -rest;
        if (rest >= 0 && !o.exportAllowed) pv = ch + L;
      } else {
        const sur = pv - L;
        if (sur >= 0) {
          const ch = Math.min(sur, maxB, room);
          b = -ch;
          const ex = o.exportAllowed ? Math.min(sur - ch, o.exportMax) : 0;
          g = -ex;
          pv = L + ch + ex;
        } else {
          const dis = Math.max(0, Math.min(-sur, maxD, avail));
          b = dis; g = -sur - dis;
        }
      }
      s = clamp(s + ((b < 0 ? -b * 0.96 : -b / 0.96) * dt / cap) * 100, 0, 100);
    } else {
      const sur = pv - L;
      if (sur >= 0) {
        const ex = o.exportAllowed ? Math.min(sur, o.exportMax) : 0;
        g = o.exportAllowed ? -ex : Math.min(o.zeroExport, L);
        pv = L + ex - (o.exportAllowed ? 0 : g);
      } else g = -sur;
    }
    A.curt.push(Math.max(0, raw - pv));
    const k = raw > 0 ? pv / raw : 0;
    A.pv.push(pv); A.pv1.push(p1 * k); A.pv2.push(p2 * k);
    A.load.push(L); A.batt.push(b); A.grid.push(g); A.soc.push(s);
  }
  A.sun = { sr, ss };
  return A;
}

class DemoHass {
  constructor({ battery = false, onChange = null, minute = 13 * 60 } = {}) {
    this.battery = battery;
    this.onChange = onChange;
    this.minute = minute;
    this.P = 'inverter_';
    this.dark = true;
    this.cache = new Map();
    this.userData = {};
    try { this.userData = JSON.parse(localStorage.getItem('solar-panel-demo') || '{}'); } catch (e) { /* stockage indisponible */ }
    this.strings = [{ mppt: 2, panels: 6 }, { mppt: 3, panels: 6 }];
    this._mc = new WeakMap();
    this.ctl = this.defaultControls();
    this.prefs = this.defaultPrefs();
    this.compute();
  }

  /* ----------------------------- Commandes ----------------------------- */
  defaultControls() {
    const P = this.P, c = {};
    const sel = (sfx, state, options) => { c[`select.${P}${sfx}`] = { state, attributes: { options, friendly_name: `Inverter ${sfx.replace(/_/g, ' ')}` } }; };
    const num = (sfx, v, min, max, step, unit) => { c[`number.${P}${sfx}`] = { state: String(v), attributes: { min, max, step, unit_of_measurement: unit, mode: 'box', friendly_name: `Inverter ${sfx.replace(/_/g, ' ')}` } }; };
    const sw = (id, on) => { c[id] = { state: on ? 'on' : 'off', attributes: { friendly_name: id } }; };
    sel('work_mode', 'Export First', ['Export First', 'Zero Export To Load', 'Zero Export To CT']);
    sel('energy_pattern', 'Load First', ['Battery First', 'Load First']);
    sw(`switch.${P}export_surplus`, true);
    num('export_surplus_power', 6000, 0, 12000, 100, 'W');
    num('pv_power', 13000, 0, 13000, 100, 'W');
    num('zero_export_power', 20, -20, 500, 1, 'W');
    num('import_power_limiter', 14950, 0, 65535, 50, 'W');
    sw(`switch.${P}low_noise_mode`, false);
    sw(`switch.${P}mppt_multi_point_scanning`, true);
    sw(`switch.${P}low_power_mode`, false);
    sw(`switch.${P}grid_peak_shaving`, false);
    num('grid_peak_shaving', 9000, 0, 22000, 100, 'W');
    sel('charging_signal', 'Normal', ['Normal', 'Grid', 'Generator', 'Both']);
    sel('meter', 'Disabled', ['Disabled', 'Enabled', 'Generator']);
    sw(`switch.${P}external_ct_direction_auto_detect`, false);
    sel('ac_coupling', 'Disabled', ['Disabled', 'Grid', 'Load']);
    sw(`switch.${P}ev_charge_solar_only`, false);
    num('ev_charge_max_power', 3000, 0, 8000, 100, 'W');
    sel('battery_operation_mode', this.battery ? 'Capacity' : 'No Battery', ['Voltage', 'Capacity', 'No Battery']);
    sel('battery_control_mode', 'Lithium', ['Lead-Battery (four-stage charging)', 'Lithium']);
    sel('battery_bms_type', 'PYLON', ['PYLON', 'Tianbangda', 'KOK', 'Keith', 'Toppai', 'Peneng 485', 'Jeris 485', 'Sunwoda 485', 'Xinrui 485', 'Tianbangda 485', 'Shenggao Electric CAN']);
    num('battery_capacity', 200, 0, 2000, 1, 'Ah');
    num('battery_max_charging_current', 100, 0, 240, 1, 'A');
    num('battery_max_discharging_current', 100, 0, 240, 1, 'A');
    sw(`switch.${P}battery_grid_charging`, false);
    num('battery_grid_charging_current', 40, 0, 240, 1, 'A');
    num('battery_grid_charging_start', 30, 0, 100, 1, '%');
    sw(`switch.${P}battery_generator_charging`, false);
    num('battery_generator_charging_current', 40, 0, 240, 1, 'A');
    num('battery_generator_charging_start', 30, 0, 100, 1, '%');
    num('battery_shutdown_soc', 10, 0, 100, 1, '%');
    num('battery_restart_soc', 30, 0, 100, 1, '%');
    num('battery_low_soc', 20, 0, 100, 1, '%');
    sw(`switch.${P}battery_wake_up`, false);
    sel('time_of_use', 'Disabled', ['Disabled', 'Week', 'Weekdays', 'Weekend', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']);
    const times = ['00:00:00', '06:00:00', '10:00:00', '15:00:00', '18:00:00', '22:00:00'];
    const socs = [30, 30, 100, 100, 25, 25];
    const chg = ['Grid', 'Disabled', 'Disabled', 'Disabled', 'Disabled', 'Grid'];
    for (let p = 1; p <= 6; p++) {
      c[`time.${P}program_${p}_time`] = { state: times[p - 1], attributes: { friendly_name: `Program ${p} time` } };
      num(`program_${p}_power`, 5000, 0, 12000, 100, 'W');
      num(`program_${p}_soc`, socs[p - 1], 0, 100, 1, '%');
      num(`program_${p}_voltage`, 49, 0, 61, 0.1, 'V');
      sel(`program_${p}_charging`, chg[p - 1], ['Disabled', 'Grid', 'Generator', 'Both']);
    }
    sel('io_mode', 'SmartLoad', ['Generator', 'SmartLoad', 'Microinverter']);
    num('smartload_on', 95, 0, 100, 1, '%');
    num('smartload_off', 80, 0, 100, 1, '%');
    num('generator_min_pv_power', 500, 0, 8000, 100, 'W');
    sw(`switch.${P}generator`, false);
    sw(`switch.${P}generator_on_grid`, false);
    sw(`switch.${P}generator_grid_side`, false);
    sw(`switch.${P}generator_peak_shaving`, false);
    num('generator_peak_shaving', 8000, 0, 22000, 100, 'W');
    sw(`switch.${P}microinverter_export_cut_off`, false);
    sw(`switch.${P}off_grid`, false);
    num('grid_reconnection_time', 60, 1, 300, 1, 's');
    sel('grid_frequency', '50 Hz', ['50 Hz', '60 Hz']);
    num('grid_voltage_protection_high', 253, 100, 290, 0.1, 'V');
    num('grid_voltage_protection_low', 195.5, 100, 290, 0.1, 'V');
    num('grid_frequency_protection_high', 51.5, 45, 65, 0.01, 'Hz');
    num('grid_frequency_protection_low', 47.5, 45, 65, 0.01, 'Hz');
    sw('switch.inverter', true);
    num('self_check_time', 60, 0, 1000, 1, 's');
    c[`datetime.${P}date_time`] = { state: new Date().toISOString(), attributes: { friendly_name: 'Date & Time' } };
    return c;
  }
  defaultPrefs() {
    const P = this.P;
    const src = [
      { type: 'solar', stat_energy_from: `sensor.${P}total_production`, config_entry_solar_forecast: ['demo_helios'] },
      // Schéma du tableau Énergie de HA 2026 : réseau « à plat » avec ses prix, consommation de la maison mesurée
      { type: 'grid', stat_energy_from: `sensor.${P}total_energy_import`, stat_energy_to: `sensor.${P}total_energy_export`, stat_rate: `sensor.${P}grid_power`,
        stat_cost: null, stat_compensation: null, entity_energy_price: null, number_energy_price: 0.2016, entity_energy_price_export: null, number_energy_price_export: 0.04 },
      { type: 'home', stat_energy_to: `sensor.${P}total_load_consumption`, stat_rate: `sensor.${P}load_power` },
    ];
    if (this.battery) src.push({ type: 'battery', stat_energy_from: `sensor.${P}total_battery_discharge`, stat_energy_to: `sensor.${P}total_battery_charge` });
    return { energy_sources: src, device_consumption: [{ stat_consumption: 'sensor.chauffe_eau_etage_energy' }, { stat_consumption: 'sensor.chauffe_eau_rdc_energy' }] };
  }
  cs(id) { return this.ctl[id]?.state; }
  opts(today) {
    const P = this.P, g = (d, s) => this.cs(`${d}.${P}${s}`);
    const base = { kwc: 6, battery: this.battery, capWh: 10240, heaterW: 1200, acMax: 8000, shutdownSoc: 10, maxChargeA: 100, maxDischargeA: 100, gridChargeA: 40, inverterOn: true, pvMax: 13000, exportAllowed: true, exportMax: 6000, zeroExport: 20, pattern: 'Load First', tou: false, programs: [] };
    if (!today) return base;
    const wm = g('select', 'work_mode');
    return {
      ...base,
      inverterOn: this.cs('switch.inverter') !== 'off',
      pvMax: +g('number', 'pv_power'),
      exportAllowed: wm === 'Export First' && g('switch', 'export_surplus') === 'on',
      exportMax: +g('number', 'export_surplus_power'),
      zeroExport: Math.max(0, +g('number', 'zero_export_power')),
      pattern: g('select', 'energy_pattern'),
      maxChargeA: +g('number', 'battery_max_charging_current'),
      maxDischargeA: +g('number', 'battery_max_discharging_current'),
      gridChargeA: +g('number', 'battery_grid_charging_current'),
      shutdownSoc: +g('number', 'battery_shutdown_soc'),
      tou: g('select', 'time_of_use') !== 'Disabled',
      programs: [1, 2, 3, 4, 5, 6].map((p) => {
        const [hh, mm] = String(g('time', `program_${p}_time`) || '00:00').split(':').map(Number);
        return { m: hh * 60 + mm, soc: +g('number', `program_${p}_soc`), power: +g('number', `program_${p}_power`), charging: g('select', `program_${p}_charging`) };
      }),
    };
  }
  sim(date, today = false) {
    const o = this.opts(today);
    const key = `${dayKey(date)}|${this.battery}|${today ? JSON.stringify(o) : 'base'}`;
    if (!this.cache.has(key)) { if (this.cache.size > 900) this.cache.clear(); this.cache.set(key, demoSim(date, o)); }
    return this.cache.get(key);
  }

  /* ------------------------------- États ------------------------------- */
  compute() {
    const P = this.P, now = new Date();
    const A = this.sim(now, true);
    const i = clamp(Math.floor(this.minute / STEP), 0, N - 1);
    const st = {};
    const put = (id, state, unit, extra = {}) => { st[id] = { entity_id: id, state: String(state), attributes: { unit_of_measurement: unit, friendly_name: extra.name || id.split('.')[1].replace(/_/g, ' '), ...extra } }; };
    const r1 = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
    const jit = (Math.sin(Date.now() / 1700) + Math.sin(Date.now() / 2900)) * 0.006;
    let pv = A.pv[i] * (1 + jit);
    const MP = this.mpptArrays(A);
    const load = A.load[i];
    let batt = A.batt[i], grid = A.grid[i];
    if (this.battery) batt -= pv - A.pv[i]; else grid -= pv - A.pv[i];
    const soc = A.soc[i];
    const bv = this.battery ? 49.6 + soc * 0.045 : 0.3;
    const amb = 11 + 4 * Math.sin((Math.PI * (this.minute - 480)) / 720);
    put(`sensor.${P}pv_power`, Math.round(pv), 'W', { device_class: 'power', state_class: 'measurement' });
    for (let m = 1; m <= 4; m++) {
      const w = MP[m][i] * (1 + jit);
      const strs = this.strings.filter((s) => s.mppt === m);
      const n = strs[0]?.panels || 0;
      const v = w > 15 && n ? n * (39.3 + 3 * Math.sqrt(w / (n * 500 * strs.length))) + 1.5 * Math.sin(Date.now() / 3100 + m) : 6 * Math.random();
      put(`sensor.${P}pv${m}_power`, Math.round(w), 'W');
      put(`sensor.${P}pv${m}_voltage`, r1(v), 'V');
      put(`sensor.${P}pv${m}_current`, r1(w / Math.max(v, 1)), 'A');
    }
    put(`sensor.${P}grid_power`, Math.round(grid), 'W'); put(`sensor.${P}external_power`, Math.round(grid), 'W');
    put(`sensor.${P}grid_voltage`, r1(231 + 3 * Math.sin(Date.now() / 5000) - grid / 2500), 'V');
    put(`sensor.${P}grid_l1_current`, r1(Math.abs(grid) / 231), 'A');
    put(`sensor.${P}grid_frequency`, r1(50 + 0.02 * Math.sin(Date.now() / 4000), 2), 'Hz');
    st[`binary_sensor.${P}grid`] = { entity_id: `binary_sensor.${P}grid`, state: 'on', attributes: { device_class: 'power', friendly_name: 'Grid' } };
    put(`sensor.${P}load_power`, Math.round(load), 'W'); put(`sensor.${P}load_l1_voltage`, r1(230.4), 'V');
    put(`sensor.${P}load_l1_current`, r1(load / 230), 'A'); put(`sensor.${P}load_frequency`, 50, 'Hz');
    const out = pv + batt;
    put(`sensor.${P}power`, Math.round(out), 'W'); put(`sensor.${P}output_voltage`, 230.1, 'V');
    put(`sensor.${P}output_l1_current`, r1(Math.abs(out) / 230), 'A'); put(`sensor.${P}output_frequency`, 50, 'Hz');
    put(`sensor.${P}power_losses`, Math.round(28 + Math.abs(out) * 0.03), 'W');
    put(`sensor.${P}temperature`, r1(amb + 14 + pv / 260), '°C'); // Sans batterie, le SG06 remonte une température DC aberrante (≈ −38 °C) : reproduit ici
    put(`sensor.${P}dc_temperature`, this.battery ? r1(amb + 11 + (pv + Math.abs(batt)) / 330) : -38.5, '°C');
    put(`sensor.${P}device_rated_power`, 8000, 'W');
    put(`sensor.${P}device_state`, this.cs('switch.inverter') === 'off' ? 'Standby' : 'Normal');
    put(`sensor.${P}device_alarm`, 'OK'); put(`sensor.${P}device_fault`, 'OK');
    put(`sensor.${P}sd_card_status`, 'Normal');
    st[`binary_sensor.${P}forced_off_grid`] = { entity_id: `binary_sensor.${P}forced_off_grid`, state: 'off', attributes: {} };
    put(`sensor.${P}grid_reactive_power`, Math.round(90 + 30 * Math.sin(Date.now() / 6000)), 'var');
    put(`sensor.${P}ct_ratio`, 2000, '');
    put(`sensor.${P}ev_off_grid_soc`, 95, '%');
    put(`sensor.${P}deye_battery_packs`, this.battery ? 2 : 0, '');
    put(`sensor.${P}deye_battery_soh`, this.battery ? 99 : 0, '%');
    put(`sensor.${P}deye_battery_remaining_capacity`, this.battery ? Math.round((soc / 100) * 200) : 0, 'Ah');
    const curtW = Math.round(A.curt[i] || 0);
    st[`binary_sensor.${P}curtailment`] = { entity_id: `binary_sensor.${P}curtailment`, state: curtW > 150 ? 'on' : 'off', attributes: { friendly_name: 'Bridage solaire' } };
    put(`sensor.${P}surplus_estime`, curtW, 'W', { device_class: 'power', state_class: 'measurement', name: 'Surplus solaire estimé' });
    st[`binary_sensor.${P}battery_alarm`] = { entity_id: `binary_sensor.${P}battery_alarm`, state: 'off', attributes: { device_class: 'problem' } };
    st[`binary_sensor.${P}battery_fault`] = { entity_id: `binary_sensor.${P}battery_fault`, state: 'off', attributes: { device_class: 'problem' } };
    put(`sensor.${P}battery`, this.battery ? Math.round(soc) : 0, '%', {
      device_class: 'battery',
      ...(this.battery ? { 'Battery BMS SOC': Math.round(soc), 'Battery BMS Voltage': r1(bv, 2), 'Battery BMS Current': r1(-batt / bv), 'Battery BMS Charging Voltage': 56.8, 'Battery BMS Charging Current': 100, 'Battery BMS Discharging Current': 100 } : {}),
    });
    put(`sensor.${P}battery_power`, this.battery ? Math.round(batt) : 0, 'W');
    put(`sensor.${P}battery_voltage`, r1(bv, 2), 'V');
    put(`sensor.${P}battery_current`, this.battery ? r1(batt / bv) : 0, 'A');
    put(`sensor.${P}battery_temperature`, this.battery ? r1(17 + Math.abs(batt) / 900) : 0, '°C');
    put(`sensor.${P}battery_state`, !this.battery ? 'idle' : batt > 50 ? 'discharging' : batt < -50 ? 'charging' : 'idle');
    put(`sensor.${P}battery_capacity`, this.battery ? r1((soc / 100) * 10.24, 2) : 0, 'kWh');
    put(`sensor.${P}generator_power`, 0, 'W'); put(`sensor.${P}generator_voltage`, 0, 'V');
    st[`binary_sensor.${P}generator`] = { entity_id: `binary_sensor.${P}generator`, state: 'off', attributes: {} };
    st[`binary_sensor.${P}connection`] = { entity_id: `binary_sensor.${P}connection`, state: 'on', attributes: { device_class: 'connectivity' } };
    put(`sensor.${P}update_interval`, r1(4.9 + Math.random() * 0.2, 2), 's');
    put(`sensor.${P}external_ct1_current`, r1(Math.abs(A.grid[i]) / 231, 2), 'A');
    // Énergies
    const k = STEP / 60 / 1000;
    const acc = (a, f) => a.slice(0, i + 1).reduce((s, v) => s + f(v), 0) * k;
    const pos = (v) => Math.max(0, v), neg = (v) => Math.max(0, -v);
    const T = {
      today_production: acc(A.pv, pos), today_load_consumption: acc(A.load, pos), today_energy_import: acc(A.grid, pos),
      today_energy_export: acc(A.grid, neg), today_battery_charge: acc(A.batt, neg), today_battery_discharge: acc(A.batt, pos),
      today_losses: acc(A.pv, pos) * 0.03, generator_energy_today: 0, today_energy: acc(A.pv, pos) * 0.97,
    };
    for (const [id, v] of Object.entries(T)) put(`sensor.${P}${id}`, r1(v, 2), 'kWh', { device_class: 'energy', state_class: 'total' });
    const base = { total_production: 812.4, total_load_consumption: 1904.2, total_energy_import: 1388.7, total_energy_export: 296.9, total_battery_charge: this.battery ? 210.4 : 0, total_battery_discharge: this.battery ? 196.1 : 0, total_losses: 24.4, generator_energy: 0, total_energy: 788.0 };
    const map = { total_production: 'today_production', total_load_consumption: 'today_load_consumption', total_energy_import: 'today_energy_import', total_energy_export: 'today_energy_export', total_battery_charge: 'today_battery_charge', total_battery_discharge: 'today_battery_discharge', total_losses: 'today_losses', generator_energy: 'generator_energy_today', total_energy: 'today_energy' };
    for (const [id, v] of Object.entries(base)) put(`sensor.${P}${id}`, r1(v + T[map[id]], 2), 'kWh', { device_class: 'energy', state_class: 'total_increasing' });
    // Chauffe-eau (pilotés par une automatisation horaire)
    const he = (arr) => acc(arr, pos);
    st['switch.chauffe_eau_etage'] = { entity_id: 'switch.chauffe_eau_etage', state: A.heat1[i] > 0 ? 'on' : 'off', attributes: { friendly_name: 'Chauffe-eau Airbnb étage' } };
    st['switch.chauffe_eau_rdc'] = { entity_id: 'switch.chauffe_eau_rdc', state: A.heat2[i] > 0 ? 'on' : 'off', attributes: { friendly_name: 'Chauffe-eau Airbnb RDC' } };
    put('sensor.chauffe_eau_etage_power', Math.round(A.heat1[i]), 'W'); put('sensor.chauffe_eau_rdc_power', Math.round(A.heat2[i]), 'W');
    put('sensor.chauffe_eau_etage_energy', r1(he(A.heat1), 2), 'kWh', { state_class: 'total_increasing' });
    put('sensor.chauffe_eau_rdc_energy', r1(he(A.heat2), 2), 'kWh', { state_class: 'total_increasing' });
    put('sensor.temperature_exterieure', r1(amb), '°C', { name: 'Température extérieure' });
    // Commandes
    for (const [id, v] of Object.entries(this.ctl)) st[id] = { entity_id: id, ...v, attributes: { ...v.attributes } };
    // Entités sans rapport (pour tester les sélecteurs)
    put('sensor.salon_temperature', 20.4, '°C'); put('sensor.iphone_battery_level', 64, '%');
    // Entité sans friendly_name (dépréciation annoncée dans HA 2026.11) : nom lu dans le registre
    st['sensor.linky_puissance_apparente'] = { entity_id: 'sensor.linky_puissance_apparente', state: String(Math.round(Math.abs(grid) * 1.05)), attributes: { unit_of_measurement: 'VA' } };
    const entities = { 'sensor.linky_puissance_apparente': { entity_id: 'sensor.linky_puissance_apparente', name: 'Puissance apparente', device_id: 'demo_linky' } };
    const devices = { demo_linky: { id: 'demo_linky', name: 'Linky', name_by_user: null } };
    this.states = st;
    this.hass = {
      states: st, entities, devices, themes: { darkMode: this.dark }, user: { name: 'Démo', is_admin: true }, language: 'fr', locale: { language: 'fr' },
      callWS: (m) => this.callWS(m), callService: (d, s, data) => this.callService(d, s, data), __demo: this,
    };
    return this.hass;
  }
  /* Répartition des strings sur les MPPT, reprise de la config d'installation */
  setStrings(I) {
    const cnt = (k) => (I.layout || []).filter((v) => v === k).length;
    const list = (I.strings || []).map((s, k) => ({ mppt: clamp(+s.mppt || 1, 1, 4), panels: cnt(k) })).filter((s) => s.panels > 0);
    if (list.length) this.strings = list;
    this._mc = new WeakMap();
  }
  // Puissance par MPPT (W) sur la journée : la simulation produit deux moitiés de champ (pv1, pv2 ombrée l'après-midi)
  mpptArrays(A) {
    if (this._mc.has(A)) return this._mc.get(A);
    const tot = this.strings.reduce((a, s) => a + s.panels, 0) || 1;
    const out = { 1: new Array(N).fill(0), 2: new Array(N).fill(0), 3: new Array(N).fill(0), 4: new Array(N).fill(0) };
    for (let i = 0; i < N; i++) this.strings.forEach((s, k) => { out[s.mppt][i] += (k % 2 ? A.pv2[i] : A.pv1[i]) * ((2 * s.panels) / tot); });
    this._mc.set(A, out);
    return out;
  }
  setMinute(m) { this.minute = m; this.compute(); this.onChange?.(); }
  setBattery(b) {
    this.battery = !!b;
    this.ctl[`select.${this.P}battery_operation_mode`].state = b ? 'Capacity' : 'No Battery';
    this.prefs = this.defaultPrefs();
    this.cache.clear(); this.compute(); this.onChange?.('battery');
  }

  /* ------------------------------ Services ----------------------------- */
  async callService(domain, service, data = {}) {
    await new Promise((r) => setTimeout(r, 250));
    for (const id of [].concat(data.entity_id || [])) {
      const c = this.ctl[id];
      if (!c) throw new Error(`Entité inconnue dans la démo : ${id}`);
      if (service === 'select_option') c.state = data.option;
      else if (service === 'set_value') c.state = String(data.value ?? (data.time ? (data.time.length === 5 ? `${data.time}:00` : data.time) : data.datetime));
      else if (service === 'turn_on') c.state = 'on';
      else if (service === 'turn_off') c.state = 'off';
      else if (service === 'toggle') c.state = c.state === 'on' ? 'off' : 'on';
      if (id === `select.${this.P}battery_operation_mode`) { this.battery = c.state !== 'No Battery'; this.prefs = this.defaultPrefs(); }
    }
    this.compute(); this.onChange?.('service');
  }

  /* ----------------------------- WebSocket ----------------------------- */
  async callWS(m) {
    const P = this.P;
    switch (m.type) {
      case 'history/history_during_period': {
        const day = startOfDay(m.start_time ? new Date(m.start_time) : new Date()), isToday = dayKey(day) === dayKey(new Date());
        if (day > new Date() || day < addDays(startOfDay(new Date()), -400)) return {};
        const A = this.sim(day, isToday), i = isToday ? Math.floor(this.minute / STEP) : N - 1, start = day.getTime() / 1000;
        const f = {
          [`sensor.${P}pv_power`]: A.pv, [`sensor.${P}load_power`]: A.load, [`sensor.${P}grid_power`]: A.grid, [`sensor.${P}external_power`]: A.grid,
          [`sensor.${P}battery_power`]: this.battery ? A.batt : null, [`sensor.${P}battery`]: this.battery ? A.soc : null,
          ...Object.fromEntries([1, 2, 3, 4].map((m) => [`sensor.${P}pv${m}_power`, this.mpptArrays(A)[m]])),
        };
        const out = {};
        for (const id of m.entity_ids || []) {
          const arr = f[id];
          out[id] = [];
          for (let k = 0; k <= i; k++) out[id].push({ s: String(arr ? Math.round(arr[k]) : 0), lu: start + (k * STEP + 2) * 60 });
        }
        return out;
      }
      case 'recorder/statistics_during_period': {
        if ((m.types || []).includes('mean')) {
          // Statistiques de puissance (moyenne / max par 5 min, heure ou jour), comme le recorder
          const start = new Date(m.start_time), end = new Date(m.end_time), now = new Date();
          const step = m.period === '5minute' ? 5 : m.period === 'hour' ? 60 : 1440, g = step / STEP;
          const out = {};
          for (const id of m.statistic_ids) out[id] = [];
          for (let d = startOfDay(start); d < end && d <= now; d = addDays(d, 1)) {
            if (d < addDays(startOfDay(now), m.period === '5minute' ? -10 : -400)) continue;
            const isToday = dayKey(d) === dayKey(now), A = this.sim(d, isToday), lim = isToday ? Math.floor(this.minute / STEP) : N - 1;
            const f = {
              [`sensor.${P}pv_power`]: A.pv, [`sensor.${P}load_power`]: A.load, [`sensor.${P}grid_power`]: A.grid, [`sensor.${P}external_power`]: A.grid,
              [`sensor.${P}battery_power`]: this.battery ? A.batt : null, [`sensor.${P}battery`]: this.battery ? A.soc : null,
              ...Object.fromEntries([1, 2, 3, 4].map((k) => [`sensor.${P}pv${k}_power`, this.mpptArrays(A)[k]])),
            };
            for (let j = 0; j * g <= lim; j++) {
              const t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, j * step).getTime();
              for (const id of m.statistic_ids) {
                const arr = f[id]; if (!arr) continue;
                const sl = arr.slice(j * g, Math.min((j + 1) * g, lim + 1));
                if (!sl.length) continue;
                out[id].push({ start: t, end: t + step * 60000, mean: sl.reduce((a, b) => a + b, 0) / sl.length, max: Math.max(...sl), min: Math.min(...sl) });
              }
            }
          }
          return out;
        }
        const fld = { total_production: 'pv', total_energy_import: 'imp', total_energy_export: 'exp', total_battery_charge: 'bc', total_battery_discharge: 'bd', total_load_consumption: 'load' };
        const start = new Date(m.start_time), end = new Date(m.end_time), now = new Date();
        const out = {};
        const dayVals = (d) => {
          const isToday = dayKey(d) === dayKey(now);
          const A = this.sim(d, isToday);
          const lim = isToday ? Math.floor(this.minute / STEP) : N - 1;
          const h = Array.from({ length: 24 }, () => ({ pv: 0, imp: 0, exp: 0, bc: 0, bd: 0, load: 0 }));
          const k = STEP / 60 / 1000;
          for (let s = 0; s <= lim; s++) {
            const b = h[Math.floor((s * STEP) / 60)];
            b.pv += A.pv[s] * k; b.load += A.load[s] * k;
            b.imp += Math.max(0, A.grid[s]) * k; b.exp += Math.max(0, -A.grid[s]) * k;
            b.bd += Math.max(0, A.batt[s]) * k; b.bc += Math.max(0, -A.batt[s]) * k;
          }
          return { h, lim: isToday ? Math.floor(this.minute / 60) : 23 };
        };
        const rows = {};
        for (const id of m.statistic_ids) rows[id] = [];
        for (let d = startOfDay(start); d < end && d <= now; d = addDays(d, 1)) {
          const { h, lim } = dayVals(d);
          for (const id of m.statistic_ids) {
            const f = fld[id.replace(`sensor.${P}`, '')];
            if (!f) continue;
            if (m.period === 'hour') for (let x = 0; x <= lim; x++) rows[id].push({ start: d.getTime() + x * 36e5, end: d.getTime() + (x + 1) * 36e5, change: h[x][f] });
            else {
              const tot = h.reduce((s, b) => s + b[f], 0);
              const key = m.period === 'month' ? new Date(d.getFullYear(), d.getMonth(), 1).getTime() : d.getTime();
              const last = rows[id][rows[id].length - 1];
              if (m.period === 'month' && last && last.start === key) last.change += tot;
              else rows[id].push({ start: key, end: key + 864e5, change: tot });
            }
          }
        }
        for (const id of m.statistic_ids) out[id] = rows[id];
        return out;
      }
      case 'energy/get_prefs': return clone(this.prefs);
      case 'energy/save_prefs': this.prefs = { ...this.prefs, ...clone(m) }; delete this.prefs.type; return this.prefs;
      case 'energy/solar_forecast': {
        const wh = {};
        for (let k = 0; k < 7; k++) {
          const d = addDays(startOfDay(new Date()), k);
          const A = this.sim(d, k === 0);
          for (let h = 0; h < 24; h++) {
            const v = A.fc.slice(h * 12, h * 12 + 12).reduce((s, x) => s + x, 0) / 12;
            if (v > 0) wh[new Date(d.getTime() + h * 36e5).toISOString()] = Math.round(v);
          }
        }
        return { demo_helios: { wh_hours: wh } };
      }
      case 'frontend/get_system_data': throw { code: 'unknown_command', message: 'Unknown command.' };
      case 'frontend/get_user_data': return { value: this.userData[m.key] ?? null };
      case 'frontend/set_user_data':
        this.userData[m.key] = m.value;
        try { localStorage.setItem('solar-panel-demo', JSON.stringify(this.userData)); } catch (e) { /* ignore */ }
        return null;
      default: throw { code: 'unknown_command', message: `Commande non simulée : ${m.type}` };
    }
  }
}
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
/* ======================================================================
 * Templates du flux en temps réel (registre extensible, prêt pour les
 * futurs thèmes globaux du tableau de bord).
 *
 * Contrat d'un template :
 *  - id, name, tag, desc
 *  - preview() : miniature SVG pour le sélecteur des réglages
 *  - build(ctx, fm) : construit le DOM/SVG une seule fois par signature de layout
 *  - update(root, ctx, fm) : met à jour uniquement les valeurs/styles en place
 *    (zéro innerHTML en boucle -> animations fluides, 0 scintillement).
 * ==================================================================== */

function computeFlowModel(s, model, cfg) {
  const pv = s.pv;
  const pvPos = Math.max(0, ok(pv) ? pv : 0);
  const grid = s.grid;
  const gridOk = ok(grid);
  const gImp = gridOk && grid > 0;
  const gridImp = gridOk ? Math.max(0, grid) : 0;
  const gridExp = gridOk ? Math.max(0, -grid) : 0;
  const load = s.load;
  const loadPos = Math.max(0, ok(load) ? load : 0);
  const hasBattery = !!s.hasBattery;
  const battery = hasBattery && ok(s.battery) ? s.battery : 0;
  const battChg = hasBattery ? Math.max(0, -battery) : 0;
  const battDis = hasBattery ? Math.max(0, battery) : 0;
  const loads = s.loads || [];
  const hasLoads = loads.length > 0;
  const loadsW = hasLoads ? sum(loads.map((l) => l.w)) : 0;
  const loadsOn = loads.filter((l) => l.on || (l.w || 0) > 20);
  const hasGen = model.has('gen_power') && (Math.abs(s.gen || 0) > 5 || model.b('gen_connected'));
  const gen = hasGen && ok(s.gen) ? Math.max(0, s.gen) : 0;
  const genMode = hasGen ? (model.ctlSt('io_mode')?.state || '') : '';

  // Décomposition physique des flux dirigés (pour courbes HA, Sankey, barres de mix)
  const pvToBatt = Math.min(pvPos, battChg);
  const pvAfterBatt = Math.max(0, pvPos - pvToBatt);
  const pvToHome = Math.min(pvAfterBatt, loadPos);
  const pvToGrid = Math.max(0, Math.min(pvAfterBatt - pvToHome, gridExp));
  const battToHome = Math.min(battDis, Math.max(0, loadPos - pvToHome));
  const battToGrid = Math.max(0, Math.min(battDis - battToHome, gridExp - pvToGrid));
  const gridToBatt = Math.max(0, battChg - pvToBatt);
  const gridToHome = Math.max(0, gridImp - gridToBatt);
  const genToHome = gen;
  const homeToLoads = Math.min(loadPos, Math.max(0, loadsW || 0));

  // Part de chaque source dans la consommation instantanée de la maison
  const mixDen = pvToHome + battToHome + gridToHome + genToHome;
  const shareSolar = mixDen > 10 ? (pvToHome / mixDen) * 100 : 0;
  const shareBatt = mixDen > 10 ? (battToHome / mixDen) * 100 : 0;
  const shareGen = mixDen > 10 ? (genToHome / mixDen) * 100 : 0;
  const shareGrid = mixDen > 10 ? Math.max(0, 100 - shareSolar - shareBatt - shareGen) : 0;

  const autonomyPct = ok(load) && load > 0 ? clamp(((load - Math.max(0, grid || 0)) / load) * 100, 0, 100) : null;
  const kwc = s.kwc || 0;
  const pvPct = ok(pv) && kwc > 0 ? clamp((pv / (kwc * 1000)) * 100, 0, 120) : null;
  const curtailed = !!s.curtailed;
  const surplusEst = ok(s.surplusEst) && s.surplusEst > 30 ? s.surplusEst : 0;
  const fcNow = ok(s.fc?.now) ? s.fc.now : null;

  // Strings / MPPT actifs (ex. PV2 et PV3 sur Deye 3 MPPT)
  const activeMppts = (s.mppts || []).filter((m) => m.panels > 0 || (ok(m.w) && m.w > 15));

  // Textes normalisés réutilisables par tous les templates
  const curtTxt = curtailed ? `Bridé${surplusEst ? ` (+${fmtW(surplusEst)} dispo)` : ''} · ` : '';
  const pvSub = ok(pv)
    ? `${curtTxt}${nf0.format(pvPct || 0)} % de ${nf1.format(kwc)} kWc${ok(fcNow) ? ` · prévu ${fmtW(fcNow)}` : ''}`
    : model.ref('pv_power') ? 'indisponible' : 'non configuré';
  const pvSubCompact = ok(pv)
    ? `${curtTxt}${nf0.format(pvPct || 0)} % de ${nf1.format(kwc)} kWc`
    : model.ref('pv_power') ? 'indisponible' : 'non configuré';
  const gridVal = s.gridConnected === false ? 'Coupé' : gridOk ? fmtW(Math.abs(grid)) : '—';
  const gridSub = s.gridConnected === false
    ? 'Fonctionnement en secours'
    : !gridOk ? (model.ref(model.gridKey()) ? 'indisponible' : 'non configuré')
    : Math.abs(grid) < 15 ? 'Aucun échange'
    : gImp ? 'Soutirage' : 'Injection';
  const homeSub = ok(autonomyPct) ? `${nf0.format(autonomyPct)} % sans réseau${s.derived?.load ? ' (calculé)' : ''}` : '';
  const battSub = Math.abs(battery) < 20 ? 'Au repos' : battery > 0 ? `Décharge ${fmtW(battery)}` : `Charge ${fmtW(-battery)}`;
  const loadsSub = loadsOn.length ? loadsOn.map((l) => l.name.replace(/^Chauffe-eau\s*/i, 'CE ')).slice(0, 2).join(' · ') : 'À l’arrêt';
  const tmax = Math.max(s.invTempAC ?? -99, s.invTempDC ?? -99);
  const invSub = [s.state, tmax > -99 ? `${nf0.format(tmax)} °C` : null].filter(Boolean).join(' · ');

  return {
    pv, pvPos, pvPct, kwc, curtailed, surplusEst, fcNow,
    grid, gridOk, gImp, gridImp, gridExp, gridConnected: s.gridConnected,
    load, loadPos, autonomyPct, derivedLoad: !!s.derived?.load,
    hasBattery, soc: s.soc, battery, battChg, battDis,
    hasLoads, loads, loadsW, loadsOn,
    hasGen, gen, genMode,
    pvToBatt, pvToHome, pvToGrid, battToHome, battToGrid, gridToBatt, gridToHome, genToHome, homeToLoads,
    shareSolar, shareBatt, shareGen, shareGrid,
    activeMppts,
    today: s.today || {},
    invState: s.state || '', invTemp: tmax > -99 ? tmax : null, invSub,
    pvSub, pvSubCompact, gridVal, gridSub, homeSub, battSub, loadsSub,
    inverterModel: cfg?.install?.inverter_model || 'Onduleur',
  };
}

function applyDotFlow(el, w, rev = false, opts = null) {
  if (!el) return;
  const a = Math.abs(w || 0);
  const minW = opts?.minW ?? 15;
  el.classList.toggle('on', a > minW);
  el.classList.toggle('rev', !!rev);
  const r = Math.sqrt(clamp(a, 0, FLOW_REF_W) / FLOW_REF_W);
  const sw = ((opts?.minSw ?? 3.5) + (opts?.spanSw ?? 7) * r).toFixed(1);
  if (el.style.strokeWidth !== sw) el.style.strokeWidth = sw;
  const dur = 20 / (14 + 186 * r);
  const cur = parseFloat(el.style.animationDuration) || 0;
  if (!cur || Math.abs(cur - dur) / dur > 0.08) el.style.animationDuration = `${dur.toFixed(3)}s`;
}

function setArc(el, C, frac, offsetFrac = 0) {
  if (!el) return;
  const len = Math.max(0, clamp(frac, 0, 1) * C);
  const off = -clamp(offsetFrac, 0, 1) * C;
  const da = len > 0.4 ? `${len.toFixed(1)} ${(C + 4).toFixed(1)}` : `0 ${(C + 4).toFixed(1)}`;
  if (el.getAttribute('stroke-dasharray') !== da) el.setAttribute('stroke-dasharray', da);
  const df = off.toFixed(1);
  if (el.getAttribute('stroke-dashoffset') !== df) el.setAttribute('stroke-dashoffset', df);
}

/* ======================================================================
 * 1. DISTRIBUTION HA — Inspiré de la carte Énergie native de HA, enrichi
 *    pour l'installation Deye (temps réel W + kWh du jour, anneau Maison
 *    multi-source, détail MPPT2/MPPT3 et badge bridage zéro-export).
 * ==================================================================== */
const FLOW_TPL_HA = {
  id: 'ha_energy',
  name: 'Distribution HA',
  tag: 'Style HA',
  desc: 'Anneaux épurés, courbes fluides, jauge Maison multi-source et détail MPPT + bridage.',
  preview: () => `<svg viewBox="0 0 120 74" aria-hidden="true">
    <path d="M57,26 C57,46 52,50 31,50" fill="none" stroke="var(--gen)" stroke-width="1.6" opacity=".65"/>
    <path d="M63,26 C63,46 68,50 89,50" fill="none" stroke="var(--solar)" stroke-width="2"/>
    <path d="M31,55 L89,55" fill="none" stroke="var(--gridc)" stroke-width="1.8"/>
    <circle cx="60" cy="16" r="11" fill="var(--surface-2)" stroke="var(--solar)" stroke-width="2.2"/>
    <circle cx="20" cy="52" r="11" fill="var(--surface-2)" stroke="var(--gridc)" stroke-width="2.2"/>
    <circle cx="100" cy="52" r="11" fill="var(--surface-2)" stroke="var(--gridc)" stroke-width="2.2"/>
    <path d="M100,41 A11,11 0 0 1 111,52" fill="none" stroke="var(--solar)" stroke-width="2.5"/>
    <circle cx="77" cy="50" r="2.2" fill="var(--solar)"/><circle cx="58" cy="55" r="2.2" fill="var(--gridc)"/>
  </svg>`,
  layoutKey(ctx, fm) {
    return `${fm.hasBattery}|${fm.hasLoads}|${fm.hasGen}|${ctx.compact}|${fm.activeMppts.length}`;
  },
  build(ctx, fm) {
    const cp = ctx.compact;
    const hasB = fm.hasBattery, hasL = fm.hasLoads, hasG = fm.hasGen;
    const H = hasB ? 464 : 362;
    const R = 50, RB = 44, RS = 42;
    const C_HOME = (2 * Math.PI * R).toFixed(2);
    const C_BATT = (2 * Math.PI * (RB + 6)).toFixed(2);
    // Coordonnées équilibrées façon carte Distribution d'énergie HA
    const pv = { x: 320, y: 84 };
    const gr = { x: 120, y: 256 };
    const hm = { x: 520, y: 256 };
    const bt = { x: 320, y: 378 };
    const ld = { x: 520, y: 84 };
    const gn = { x: 120, y: 84 };

    const wire = (id, d, color) =>
      `<path class="wire ha-wire" id="w-${id}" d="${d}" style="stroke:${color}"/><path class="dots" id="f-${id}" d="${d}" style="stroke:${color}"/>`;

    // Courbes organiques façon HA
    const dPvHome = `M${pv.x + 10},${pv.y + R} C${pv.x + 10},${hm.y - 12} ${pv.x + 48},${hm.y - 8} ${hm.x - R},${hm.y - 8}`;
    const dPvGrid = `M${pv.x - 10},${pv.y + R} C${pv.x - 10},${gr.y - 12} ${pv.x - 48},${gr.y - 8} ${gr.x + R},${gr.y - 8}`;
    const dGridHome = `M${gr.x + R},${gr.y + 10} L${hm.x - R},${hm.y + 10}`;
    const dPvBatt = `M${pv.x},${pv.y + R} L${bt.x},${bt.y - RB}`;
    const dBattHome = `M${bt.x + RB},${bt.y} C${hm.x - 42},${bt.y} ${hm.x - 24},${hm.y + 72} ${hm.x - 16},${hm.y + R - 2}`;
    const dGridBatt = `M${gr.x + 16},${gr.y + R - 2} C${gr.x + 24},${bt.y - 16} ${gr.x + 62},${bt.y} ${bt.x - RB},${bt.y}`;
    const dLoads = `M${hm.x},${hm.y - R} L${ld.x},${ld.y + RS}`;
    const dGen = `M${gn.x},${gn.y + RS} C${gn.x},${hm.y - 72} ${pv.x - 60},${hm.y - 34} ${hm.x - R},${hm.y - 24}`;

    // Mini-puces MPPT sous/à côté du solaire (adaptées au Deye 3 MPPT)
    const mpptRow = fm.activeMppts.length
      ? `<div class="flow-foot-mppts" id="ha-mppts">${fm.activeMppts.map((m) => `<span class="fpill" data-mppt="${m.mppt}"><i style="background:${m.color}"></i><b>MPPT ${m.mppt}</b> <span id="v-mppt-${m.mppt}">—</span></span>`).join('')}</div>`
      : '';

    return `<div class="flow flow--ha" data-flow-tpl="ha_energy">
      <svg viewBox="0 0 640 ${H}" role="img" aria-label="Distribution d'énergie en temps réel">
        <defs>
          <radialGradient id="haGlowSun" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="var(--solar)" stop-opacity=".22"/>
            <stop offset="100%" stop-color="var(--solar)" stop-opacity="0"/>
          </radialGradient>
        </defs>
        <!-- Courbes de flux -->
        ${wire('pv-grid', dPvGrid, 'var(--gen)')}
        ${wire('pv', dPvHome, 'var(--solar)')}
        ${wire('grid', dGridHome, 'var(--gridc)')}
        ${hasB ? wire('pv-batt', dPvBatt, 'var(--solar)') + wire('batt', dBattHome, 'var(--battery)') + wire('grid-batt', dGridBatt, 'var(--gridc)') : ''}
        ${hasL ? wire('loads', dLoads, 'var(--loads)') : ''}
        ${hasG ? wire('gen', dGen, 'var(--gen)') : ''}

        <!-- Solaire (haut centre) -->
        <g class="node ha-node" id="n-pv" transform="translate(${pv.x},${pv.y})">
          <circle r="66" fill="url(#haGlowSun)" class="ha-glow" id="g-pv"/>
          <circle class="bg ha-ring" r="${R}" style="stroke:var(--solar)"/>
          <g class="ico" style="stroke:var(--solar)" transform="translate(0,-22) scale(.95)">${ICON.sun}</g>
          <text class="val ha-val" id="v-pv" x="0" y="7" text-anchor="middle">—</text>
          <text class="sub ha-kwh" id="s-pv-kwh" x="0" y="25" text-anchor="middle"></text>
          <text class="lbl ha-lbl" x="0" y="-${R + 12}" text-anchor="middle">Solaire</text>
          <text class="sub ha-meta" id="s-pv" x="0" y="${R + (hasB ? 16 : 18)}" text-anchor="middle" style="display:none"></text>
        </g>

        <!-- Réseau (bas gauche) -->
        <g class="node ha-node" id="n-grid" transform="translate(${gr.x},${gr.y})">
          <circle class="bg ha-ring" r="${R}" style="stroke:var(--gridc)"/>
          <g class="ico" style="stroke:var(--gridc)" transform="translate(0,-24) scale(.88)">${ICON.grid}</g>
          <text class="val ha-val" id="v-grid" x="0" y="6" text-anchor="middle">—</text>
          <text class="sub ha-kwh" id="s-grid-kwh" x="0" y="24" text-anchor="middle"></text>
          <text class="lbl ha-lbl" x="0" y="${R + 18}" text-anchor="middle">Réseau</text>
          <text class="sub ha-sub" id="s-grid" x="0" y="${R + 34}" text-anchor="middle"></text>
        </g>

        <!-- Maison (bas droite) — anneau multi-source façon HA -->
        <g class="node ha-node" id="n-home" transform="translate(${hm.x},${hm.y})">
          <circle class="bg" r="${R}" style="stroke:var(--grid-line);stroke-width:4"/>
          <circle id="ring-hm-solar" r="${R}" fill="none" stroke="var(--solar)" stroke-width="4.5" transform="rotate(-90)" stroke-dasharray="0 ${C_HOME}"/>
          <circle id="ring-hm-batt" r="${R}" fill="none" stroke="var(--battery)" stroke-width="4.5" transform="rotate(-90)" stroke-dasharray="0 ${C_HOME}"/>
          <circle id="ring-hm-gen" r="${R}" fill="none" stroke="var(--gen)" stroke-width="4.5" transform="rotate(-90)" stroke-dasharray="0 ${C_HOME}"/>
          <circle id="ring-hm-grid" r="${R}" fill="none" stroke="var(--gridc)" stroke-width="4.5" transform="rotate(-90)" stroke-dasharray="0 ${C_HOME}"/>
          <g class="ico" style="stroke:var(--text)" transform="translate(0,-22) scale(.92)">${ICON.home}</g>
          <text class="val ha-val" id="v-home" x="0" y="7" text-anchor="middle">—</text>
          <text class="sub ha-kwh" id="s-home-kwh" x="0" y="25" text-anchor="middle"></text>
          <text class="lbl ha-lbl" x="0" y="${R + 18}" text-anchor="middle">Maison</text>
          <text class="sub ha-sub" id="s-home" x="0" y="${R + 34}" text-anchor="middle"></text>
        </g>

        ${hasB ? `<!-- Batterie (bas centre) -->
        <g class="node ha-node" id="n-batt" transform="translate(${bt.x},${bt.y})">
          <circle r="${RB + 6}" fill="none" stroke="var(--grid-line)" stroke-width="3.5"/>
          <circle id="socRing" r="${RB + 6}" fill="none" stroke="var(--battery)" stroke-width="3.5" stroke-linecap="round" transform="rotate(-90)" stroke-dasharray="0 ${C_BATT}"/>
          <circle class="bg ha-ring" r="${RB}" style="stroke:var(--battery)"/>
          <g class="ico" style="stroke:var(--battery)" transform="translate(0,-20) scale(.84)">${ICON.battery}</g>
          <text class="val ha-val" id="v-batt" x="0" y="7" text-anchor="middle">—</text>
          <text class="sub ha-kwh" id="s-batt" x="0" y="23" text-anchor="middle"></text>
          <text class="lbl ha-lbl" x="0" y="${RB + 22}" text-anchor="middle">Batterie</text>
        </g>` : ''}

        ${hasL ? `<!-- Consommateurs suivis (haut droite, emplacement secondaire HA) -->
        <g class="node ha-node" id="n-loads" transform="translate(${ld.x},${ld.y})">
          <circle class="bg ha-ring" r="${RS}" style="stroke:var(--loads)"/>
          <g class="ico" style="stroke:var(--loads)" transform="translate(0,-16) scale(.76)">${ICON.heater}</g>
          <text class="val ha-val-sm" id="v-loads" x="0" y="9" text-anchor="middle">—</text>
          <text class="sub ha-kwh" id="s-loads" x="0" y="23" text-anchor="middle"></text>
          <text class="lbl ha-lbl" x="0" y="-${RS + 10}" text-anchor="middle">${cp ? 'Suivis' : 'Consommateurs'}</text>
        </g>` : ''}

        ${hasG ? `<!-- Port GEN (haut gauche) -->
        <g class="node ha-node" id="n-gen" transform="translate(${gn.x},${gn.y})">
          <circle class="bg ha-ring" r="${RS}" style="stroke:var(--gen)"/>
          <g class="ico" style="stroke:var(--gen)" transform="translate(0,-16) scale(.76)">${ICON.gen}</g>
          <text class="val ha-val-sm" id="v-gen" x="0" y="9" text-anchor="middle">—</text>
          <text class="sub ha-kwh" id="s-gen" x="0" y="23" text-anchor="middle"></text>
          <text class="lbl ha-lbl" x="0" y="-${RS + 10}" text-anchor="middle">Port GEN</text>
        </g>` : ''}

        <!-- Badge discret onduleur au centre -->
        <g class="ha-inv-pill" id="n-inv" transform="translate(320,${hasB ? 210 : 326})">
          <rect x="-82" y="-13" width="164" height="26" rx="13"/>
          <text id="s-inv" x="0" y="4" text-anchor="middle">—</text>
        </g>
      </svg>
      <div class="flow-foot">
        ${mpptRow}
        <div class="flow-foot-meta">
          <span class="fpill warn" id="ha-curt" style="display:none"></span>
          <span class="fpill" id="ha-fc" style="display:none"></span>
        </div>
      </div>
    </div>`;
  },
  update(root, ctx, fm) {
    const q = (s) => root.querySelector(s);
    const set = (id, txt) => { const e = q('#' + id); if (e && e.textContent !== txt) e.textContent = txt; };
    const wireVis = (id, w, rev = false) => {
      const a = Math.abs(w || 0);
      const wr = q('#w-' + id);
      if (wr) wr.classList.toggle('dim', a <= 15);
      applyDotFlow(q('#f-' + id), w, rev);
    };

    // Solaire
    set('v-pv', fmtW(fm.pv));
    set('s-pv-kwh', ok(fm.today.pv) ? fmtKWh(fm.today.pv) : '');
    set('s-pv', ctx.compact ? fm.pvSubCompact : fm.pvSub);
    const gPv = q('#g-pv');
    if (gPv) gPv.style.opacity = fm.pvPos > 50 ? String(clamp(0.35 + (fm.pvPos / Math.max(1000, fm.kwc * 1000)) * 0.65, 0.35, 1).toFixed(2)) : '0';

    // Réseau (flèche directionnelle style HA)
    const dir = fm.gridConnected === false ? '' : !fm.gridOk || Math.abs(fm.grid) < 15 ? '' : fm.gImp ? '→ ' : '← ';
    set('v-grid', `${dir}${fm.gridVal}`);
    const grKwh = ok(fm.today.import) || ok(fm.today.export)
      ? `→${fmtKWhShort(fm.today.import)} · ←${fmtKWhShort(fm.today.export)}`
      : '';
    set('s-grid-kwh', grKwh);
    set('s-grid', fm.gridSub);
    q('#n-grid')?.classList.toggle('alert', fm.gridConnected === false);

    // Maison + anneau multi-source dynamique
    set('v-home', fmtW(fm.load));
    set('s-home-kwh', ok(fm.today.load) ? fmtKWh(fm.today.load) : '');
    set('s-home', fm.homeSub);
    const C = 2 * Math.PI * 50;
    const fSol = fm.shareSolar / 100, fBat = fm.shareBatt / 100, fGen = fm.shareGen / 100, fGrd = fm.shareGrid / 100;
    setArc(q('#ring-hm-solar'), C, fSol, 0);
    setArc(q('#ring-hm-batt'), C, fBat, fSol);
    setArc(q('#ring-hm-gen'), C, fGen, fSol + fBat);
    setArc(q('#ring-hm-grid'), C, fGrd, fSol + fBat + fGen);

    // Flux animés
    wireVis('pv', fm.pvToHome);
    wireVis('pv-grid', fm.pvToGrid);
    wireVis('grid', fm.gridToHome);

    if (fm.hasBattery) {
      set('v-batt', ok(fm.soc) ? `${nf0.format(fm.soc)} %` : '—');
      set('s-batt', fm.battSub);
      const ring = q('#socRing');
      if (ring && ok(fm.soc)) setArc(ring, 2 * Math.PI * 50, fm.soc / 100, 0);
      wireVis('pv-batt', fm.pvToBatt);
      wireVis('batt', fm.battToHome);
      if (fm.gridToBatt > 15) wireVis('grid-batt', fm.gridToBatt, false);
      else wireVis('grid-batt', fm.battToGrid, true);
    }
    if (fm.hasLoads) {
      set('v-loads', fmtW(fm.loadsW));
      set('s-loads', fm.loadsSub.length > 16 ? fm.loadsSub.slice(0, 15) + '…' : fm.loadsSub);
      wireVis('loads', fm.loadsW);
    }
    if (fm.hasGen) {
      set('v-gen', fmtW(fm.gen));
      set('s-gen', fm.genMode);
      wireVis('gen', fm.gen);
    }

    // Onduleur + pilules MPPT / bridage / prévision
    set('s-inv', fm.invSub ? `Deye · ${fm.invSub}` : 'Onduleur');
    for (const m of fm.activeMppts) {
      set(`v-mppt-${m.mppt}`, ok(m.w) ? fmtW(m.w) : '—');
    }
    const curtEl = q('#ha-curt');
    if (curtEl) {
      curtEl.style.display = fm.curtailed ? '' : 'none';
      if (fm.curtailed) curtEl.textContent = `⚡ Bridé${fm.surplusEst ? ` · +${fmtW(fm.surplusEst)} dispo` : ' (zéro-export)'}`;
    }
    const fcEl = q('#ha-fc');
    if (fcEl) {
      const showFc = ok(fm.fcNow) && fm.fcNow > 10;
      fcEl.style.display = showFc ? '' : 'none';
      if (showFc) fcEl.textContent = `Prévu maintenant : ${fmtW(fm.fcNow)} · ${nf0.format(fm.pvPct || 0)} % de ${nf1.format(fm.kwc)} kWc`;
    }
  },
};

/* ======================================================================
 * 2. CLASSIQUE (Étoile Deye) — Le schéma historique centré onduleur.
 * ==================================================================== */
const FLOW_TPL_CLASSIC = {
  id: 'classic',
  name: 'Classique Deye',
  tag: 'Étoile',
  desc: 'L’onduleur au centre, fils droits et points proportionnels style UniFi.',
  preview: () => `<svg viewBox="0 0 120 74" aria-hidden="true">
    <path d="M60,18 L60,37 M26,37 L94,37 M60,37 L60,57" fill="none" stroke="var(--grid-line)" stroke-width="2"/>
    <path d="M60,18 L60,37" fill="none" stroke="var(--solar)" stroke-width="2" stroke-dasharray="1 5"/>
    <path d="M26,37 L53,37" fill="none" stroke="var(--gridc)" stroke-width="2" stroke-dasharray="1 5"/>
    <path d="M67,37 L94,37" fill="none" stroke="var(--home)" stroke-width="2" stroke-dasharray="1 5"/>
    <circle cx="60" cy="12" r="8" fill="var(--surface-2)" stroke="var(--solar)" stroke-width="1.8"/>
    <circle cx="18" cy="37" r="8" fill="var(--surface-2)" stroke="var(--gridc)" stroke-width="1.8"/>
    <circle cx="102" cy="37" r="8" fill="var(--surface-2)" stroke="var(--home)" stroke-width="1.8"/>
    <circle cx="60" cy="37" r="6" fill="var(--surface-2)" stroke="var(--text-2)" stroke-width="1.6"/>
    <circle cx="60" cy="62" r="7" fill="var(--surface-2)" stroke="var(--battery)" stroke-width="1.5" opacity=".7"/>
  </svg>`,
  layoutKey(ctx, fm) {
    return `${fm.hasBattery}|${fm.hasLoads}|${fm.hasGen}|${ctx.compact}`;
  },
  build(ctx, fm) {
    const cp = ctx.compact;
    const node = (id, x, y, ic, color, label, align) => {
      const tx = align === 'right' ? 56 : align === 'left' ? -56 : 0;
      const ty = align === 'below' ? (cp ? 84 : 72) : align === 'above' ? (cp ? -70 : -62) : -6;
      const lg = cp ? 27 : 20, sg = cp ? 22 : 17;
      const anchor = align === 'right' ? 'start' : align === 'left' ? 'end' : 'middle';
      return `<g class="node" id="n-${id}" transform="translate(${x},${y})">
        ${id === 'batt' ? `<circle r="43" fill="none" stroke="var(--grid-line)" stroke-width="4"/><circle id="socRing" r="43" fill="none" stroke="var(--battery)" stroke-width="4" stroke-linecap="round" transform="rotate(-90)" stroke-dasharray="0 999"/>` : ''}
        <circle class="bg" r="36" style="stroke:${color}"/>
        <g class="ico" style="stroke:${color}" transform="scale(1.35)">${ICON[ic]}</g>
        <text class="lbl" x="${tx}" y="${ty - lg}" text-anchor="${anchor}">${label}</text>
        <text class="val" id="v-${id}" x="${tx}" y="${ty}" text-anchor="${anchor}">—</text>
        <text class="sub" id="s-${id}" x="${tx}" y="${ty + sg}" text-anchor="${anchor}"></text>
      </g>`;
    };
    const wire = (id, d, color) => `<path class="wire" d="${d}"/><path class="dots" id="f-${id}" d="${d}" style="stroke:${color}"/>`;
    const H = fm.hasBattery || fm.hasLoads || fm.hasGen ? (cp ? 490 : 470) : 330;
    return `<div class="flow flow--classic" data-flow-tpl="classic"><svg viewBox="0 0 640 ${H}" role="img" aria-label="Flux d'énergie">
      ${wire('pv', 'M320,98 L320,183', 'var(--solar)')}
      ${wire('grid', 'M136,215 L288,215', 'var(--gridc)')}
      ${wire('home', 'M352,215 L504,215', 'var(--home)')}
      ${fm.hasBattery ? wire('batt', 'M320,247 L320,323', 'var(--battery)') : ''}
      ${fm.hasLoads ? wire('loads', 'M540,251 L540,334', 'var(--loads)') : ''}
      ${fm.hasGen ? wire('gen', 'M128,348 L292,236', 'var(--gen)') : ''}
      ${node('pv', 320, 60, 'sun', 'var(--solar)', 'Solaire', 'right')}
      ${node('grid', 100, 215, 'grid', 'var(--gridc)', 'Réseau', 'below')}
      ${node('home', 540, 215, 'home', 'var(--home)', 'Maison', 'above')}
      ${fm.hasBattery ? node('batt', 320, 366, 'battery', 'var(--battery)', 'Batterie', 'right') : ''}
      ${fm.hasLoads ? node('loads', 540, 370, 'heater', 'var(--loads)', cp ? 'Suivis' : 'Consommateurs suivis', 'below') : ''}
      ${fm.hasGen ? node('gen', 100, 370, 'gen', 'var(--gen)', 'Port GEN', 'below') : ''}
      <g class="node" transform="translate(320,215)">
        <circle class="bg" r="30" style="stroke:var(--text-2)"/>
        <g class="ico" style="stroke:var(--text-2)" transform="scale(1.1)">${ICON.inverter}</g>
        <text class="sub" x="-42" y="-30" text-anchor="end">Onduleur</text>
        <text class="sub" id="s-inv" x="-42" y="-14" text-anchor="end"></text>
      </g>
    </svg></div>`;
  },
  update(root, ctx, fm) {
    const q = (s) => root.querySelector(s);
    const set = (id, txt) => { const e = q('#' + id); if (e && e.textContent !== txt) e.textContent = txt; };
    set('v-pv', fmtW(fm.pv));
    set('s-pv', ctx.compact ? fm.pvSubCompact : fm.pvSub);
    applyDotFlow(q('#f-pv'), fm.pv);
    set('v-grid', fm.gridVal);
    set('s-grid', fm.gridSub);
    q('#n-grid')?.classList.toggle('alert', fm.gridConnected === false);
    applyDotFlow(q('#f-grid'), fm.grid, !fm.gImp);
    set('v-home', fmtW(fm.load));
    set('s-home', fm.homeSub);
    applyDotFlow(q('#f-home'), fm.load);
    if (fm.hasBattery) {
      set('v-batt', ok(fm.soc) ? `${nf0.format(fm.soc)} %` : '—');
      set('s-batt', fm.battSub);
      applyDotFlow(q('#f-batt'), fm.battery, fm.battery > 0);
      const ring = q('#socRing');
      if (ring && ok(fm.soc)) setArc(ring, 2 * Math.PI * 43, fm.soc / 100, 0);
    }
    if (fm.hasLoads) {
      set('v-loads', fmtW(fm.loadsW));
      set('s-loads', fm.loadsSub);
      applyDotFlow(q('#f-loads'), fm.loadsW);
    }
    if (fm.hasGen) {
      set('v-gen', fmtW(fm.gen));
      set('s-gen', fm.genMode);
      applyDotFlow(q('#f-gen'), fm.gen);
    }
    set('s-inv', fm.invSub);
  },
};

/* ======================================================================
 * 3. FLUX SANKEY — Rubans proportionnels Sources -> Usages + bridage.
 * ==================================================================== */
const FLOW_TPL_SANKEY = {
  id: 'sankey',
  name: 'Flux Sankey',
  tag: 'Proportionnel',
  desc: 'L’épaisseur de chaque ruban suit les watts réels des sources vers les usages (y compris le bridage).',
  preview: () => `<svg viewBox="0 0 120 74" aria-hidden="true">
    <path d="M24,20 C56,20 64,26 96,26" fill="none" stroke="var(--solar)" stroke-width="11" opacity=".35"/>
    <path d="M24,20 C56,20 64,26 96,26" fill="none" stroke="var(--solar)" stroke-width="1.6"/>
    <path d="M24,52 C56,52 64,42 96,42" fill="none" stroke="var(--gridc)" stroke-width="7" opacity=".35"/>
    <path d="M24,52 C56,52 64,42 96,42" fill="none" stroke="var(--gridc)" stroke-width="1.6"/>
    <path d="M24,26 C56,26 64,58 96,58" fill="none" stroke="var(--battery)" stroke-width="4" opacity=".35"/>
    <rect x="10" y="10" width="14" height="22" rx="3" fill="var(--solar)"/>
    <rect x="10" y="42" width="14" height="20" rx="3" fill="var(--gridc)"/>
    <rect x="96" y="14" width="14" height="36" rx="3" fill="var(--home)"/>
    <rect x="96" y="54" width="14" height="10" rx="3" fill="var(--battery)"/>
  </svg>`,
  layoutKey(ctx, fm) {
    return `${fm.hasBattery}|${fm.hasLoads}|${fm.hasGen}|${ctx.compact}|${fm.activeMppts.length}`;
  },
  build(ctx, fm) {
    const hasB = fm.hasBattery, hasL = fm.hasLoads, hasG = fm.hasGen;
    const H = hasB || hasL || hasG ? 344 : 272;
    const syPv = 64, syGrid = hasB ? 256 : 196, syBatt = 160, syGen = 304;
    const dyHome = 92, dyBatt = 198, dyLoads = hasB ? 276 : 204, dyExp = hasB || hasL ? 316 : 230;
    const lx = 164, rx = 476, mx1 = 290, mx2 = 350;
    const curve = (y1, y2) => `M${lx},${y1} C${mx1},${y1} ${mx2},${y2} ${rx},${y2}`;
    const rib = (id, y1, y2, color, dashed = false) => {
      const d = curve(y1, y2);
      return `<path class="sk-rib${dashed ? ' sk-curt' : ''}" id="r-${id}" d="${d}" style="stroke:${color}"/>
              <path class="dots sk-dot" id="f-${id}" d="${d}" style="stroke:${color}"/>`;
    };
    const pill = (side, id, y, color, ic, label, valId, subId) => {
      const x = side === 'L' ? 10 : 482;
      const barX = side === 'L' ? 148 : 0;
      return `<g class="node sk-node" id="n-${id}" transform="translate(${x},${y - 32})">
        <rect class="sk-box" width="154" height="64" rx="12"/>
        <rect x="${barX}" y="6" width="6" height="52" rx="3" fill="${color}"/>
        <g class="ico" style="stroke:${color}" transform="translate(${side === 'L' ? 24 : 28},22) scale(.72)">${ICON[ic]}</g>
        <text class="lbl sk-lbl" x="${side === 'L' ? 42 : 46}" y="22">${label}</text>
        <text class="val sk-val" id="${valId}" x="${side === 'L' ? 16 : 20}" y="44">—</text>
        <text class="sub sk-sub" id="${subId}" x="${side === 'L' ? 16 : 20}" y="58"></text>
      </g>`;
    };
    const mppts = fm.activeMppts.map((m) => `<span class="fpill"><i style="background:${m.color}"></i><b>MPPT ${m.mppt}</b> <span id="v-mppt-${m.mppt}">—</span></span>`).join('');
    return `<div class="flow flow--sankey" data-flow-tpl="sankey">
      <svg viewBox="0 0 640 ${H}" role="img" aria-label="Bilan de flux Sankey en temps réel">
        <text class="sk-col" x="14" y="16">SOURCES</text>
        <text class="sk-col" x="626" y="16" text-anchor="end">USAGES</text>

        <!-- Rubans proportionnels -->
        ${rib('pv', syPv, dyHome - 12, 'var(--solar)')}
        ${rib('grid', syGrid, dyHome + 14, 'var(--gridc)')}
        ${rib('pv-grid', syPv + 14, dyExp, 'var(--gen)')}
        ${rib('curt', syPv + 22, dyExp - 28, 'var(--warn)', true)}
        ${hasB ? rib('pv-batt', syPv + 8, dyBatt - 8, 'var(--solar)') + rib('batt', syBatt, dyHome + 2, 'var(--battery)') + rib('grid-batt', syGrid - 10, dyBatt + 8, 'var(--gridc)') : ''}
        ${hasL ? `<path class="wire" d="M559,${dyHome + 32} L559,${dyLoads - 32}"/><path class="dots" id="f-loads" d="M559,${dyHome + 32} L559,${dyLoads - 32}" style="stroke:var(--loads)"/>` : ''}
        ${hasG ? rib('gen', syGen, dyHome + 22, 'var(--gen)') : ''}

        <!-- Nœuds Sources -->
        ${pill('L', 'pv', syPv, 'var(--solar)', 'sun', 'Solaire', 'v-pv', 's-pv')}
        ${hasB ? pill('L', 'batt-src', syBatt, 'var(--battery)', 'battery', 'Batterie', 'v-batt-src', 's-batt-src') : ''}
        ${pill('L', 'grid', syGrid, 'var(--gridc)', 'grid', 'Réseau', 'v-grid', 's-grid')}
        ${hasG ? pill('L', 'gen', syGen, 'var(--gen)', 'gen', 'Port GEN', 'v-gen', 's-gen') : ''}

        <!-- Nœuds Usages -->
        ${pill('R', 'home', dyHome, 'var(--home)', 'home', 'Maison', 'v-home', 's-home')}
        ${hasB ? pill('R', 'batt', dyBatt, 'var(--battery)', 'battery', 'Batterie', 'v-batt', 's-batt') : ''}
        ${hasL ? pill('R', 'loads', dyLoads, 'var(--loads)', 'heater', 'Suivis', 'v-loads', 's-loads') : ''}
        <g class="node sk-mini" id="n-grid-exp" transform="translate(482,${dyExp - 14})">
          <rect class="sk-box" width="154" height="28" rx="9"/>
          <rect x="0" y="4" width="5" height="20" rx="2.5" fill="var(--gen)"/>
          <text class="lbl sk-lbl" x="14" y="18">Injection</text>
          <text class="val sk-val-sm" id="v-grid-exp" x="144" y="18" text-anchor="end">0 W</text>
        </g>
      </svg>
      <div class="flow-foot">
        <div class="flow-foot-mppts">
          <span class="fpill"><b id="s-inv">Onduleur</b></span>
          ${mppts}
        </div>
        <div class="flow-foot-meta">
          <span class="fpill warn" id="sk-curt" style="display:none"></span>
        </div>
      </div>
    </div>`;
  },
  update(root, ctx, fm) {
    const q = (s) => root.querySelector(s);
    const set = (id, txt) => { const e = q('#' + id); if (e && e.textContent !== txt) e.textContent = txt; };
    const total = Math.max(800, fm.pvPos + fm.gridImp + fm.battDis + fm.gen);
    const rib = (id, w, rev = false) => {
      const a = Math.max(0, w || 0);
      const r = q('#r-' + id);
      if (r) {
        const sw = a > 15 ? clamp((a / total) * 44, 4, 44).toFixed(1) : '0';
        if (r.style.strokeWidth !== sw) r.style.strokeWidth = sw;
        r.style.opacity = a > 15 ? '0.32' : '0';
      }
      applyDotFlow(q('#f-' + id), a, rev, { minSw: 2.5, spanSw: 4.5 });
    };

    set('v-pv', fmtW(fm.pv));
    set('s-pv', ok(fm.pvPct) ? `${nf0.format(fm.pvPct)} % · ${fmtKWh(fm.today.pv)}` : fm.pvSubCompact);
    set('v-grid', fm.gridConnected === false ? 'Coupé' : fmtW(fm.gridImp));
    set('s-grid', fm.gridConnected === false ? 'Secours' : fm.gridImp > 15 ? 'Soutirage' : fm.gridExp > 15 ? 'En injection' : 'Équilibre');
    q('#n-grid')?.classList.toggle('alert', fm.gridConnected === false);
    set('v-home', fmtW(fm.load));
    set('s-home', fm.homeSub || fmtKWh(fm.today.load));
    set('v-grid-exp', fmtW(fm.gridExp));
    q('#n-grid-exp')?.classList.toggle('off', fm.gridExp <= 15);

    rib('pv', fm.pvToHome);
    rib('grid', fm.gridToHome);
    rib('pv-grid', fm.pvToGrid);
    rib('curt', fm.curtailed ? fm.surplusEst : 0);

    if (fm.hasBattery) {
      set('v-batt', ok(fm.soc) ? `${nf0.format(fm.soc)} %` : '—');
      set('s-batt', fm.battChg > 20 ? `Charge ${fmtW(fm.battChg)}` : fm.battSub);
      set('v-batt-src', fmtW(fm.battDis));
      set('s-batt-src', fm.battDis > 20 ? `Décharge · ${ok(fm.soc) ? nf0.format(fm.soc) + ' %' : ''}` : 'Veille');
      q('#n-batt-src')?.classList.toggle('off', fm.battDis <= 20);
      rib('pv-batt', fm.pvToBatt);
      rib('batt', fm.battToHome);
      rib('grid-batt', fm.gridToBatt);
    }
    if (fm.hasLoads) {
      set('v-loads', fmtW(fm.loadsW));
      set('s-loads', fm.loadsSub);
      applyDotFlow(q('#f-loads'), fm.homeToLoads);
    }
    if (fm.hasGen) {
      set('v-gen', fmtW(fm.gen));
      set('s-gen', fm.genMode || 'Actif');
      rib('gen', fm.genToHome);
    }
    set('s-inv', fm.invSub ? `Deye · ${fm.invSub}` : 'Onduleur');
    for (const m of fm.activeMppts) set(`v-mppt-${m.mppt}`, ok(m.w) ? fmtW(m.w) : '—');
    const cEl = q('#sk-curt');
    if (cEl) {
      cEl.style.display = fm.curtailed ? '' : 'none';
      if (fm.curtailed) cEl.textContent = `⚡ Surplus bridé${fm.surplusEst ? ` : ~${fmtW(fm.surplusEst)}` : ''}`;
    }
  },
};

/* ======================================================================
 * 4. NÉON ORBITAL (Cockpit) — Cadran central d'autonomie + 4 cartes-angles
 *    reliées par bus orthogonaux arrondis, pensé pour tablette murale.
 * ==================================================================== */
const FLOW_TPL_ORBITAL = {
  id: 'orbital',
  name: 'Néon Orbital',
  tag: 'Cockpit',
  desc: 'Cadran central d’autonomie entouré de 4 cartes d’angle reliées par pistes lumineuses.',
  preview: () => `<svg viewBox="0 0 120 74" aria-hidden="true">
    <path d="M36,20 H50 Q55,20 55,25 V30 M84,20 H70 Q65,20 65,25 V30 M36,54 H50 Q55,54 55,49 V44 M84,54 H70 Q65,54 65,49 V44" fill="none" stroke="var(--grid-line)" stroke-width="1.8"/>
    <path d="M36,20 H50 Q55,20 55,25 V30" fill="none" stroke="var(--solar)" stroke-width="1.8"/>
    <path d="M84,20 H70 Q65,20 65,25 V30" fill="none" stroke="var(--home)" stroke-width="1.8"/>
    <rect x="6" y="10" width="30" height="20" rx="4" fill="var(--surface-2)" stroke="var(--solar)" stroke-width="1.3"/>
    <rect x="84" y="10" width="30" height="20" rx="4" fill="var(--surface-2)" stroke="var(--home)" stroke-width="1.3"/>
    <rect x="6" y="44" width="30" height="20" rx="4" fill="var(--surface-2)" stroke="var(--gridc)" stroke-width="1.3"/>
    <rect x="84" y="44" width="30" height="20" rx="4" fill="var(--surface-2)" stroke="var(--battery)" stroke-width="1.3"/>
    <circle cx="60" cy="37" r="12" fill="var(--surface-2)" stroke="var(--home)" stroke-width="2.2"/>
    <circle cx="60" cy="37" r="15" fill="none" stroke="var(--solar)" stroke-width="1.4" stroke-dasharray="28 99"/>
  </svg>`,
  layoutKey(ctx, fm) {
    return `${fm.hasBattery}|${fm.hasLoads}|${fm.hasGen}|${ctx.compact}|${fm.activeMppts.length}`;
  },
  build(ctx, fm) {
    const hasB = fm.hasBattery, hasL = fm.hasLoads, hasG = fm.hasGen;
    const brKind = hasB ? 'batt' : hasL ? 'loads' : 'summary';
    const wire = (id, d, color) => `<path class="wire orb-wire" d="${d}"/><path class="dots" id="f-${id}" d="${d}" style="stroke:${color}"/>`;
    const card = (id, x, y, color, ic, label, valId, subId, extra = '') => `<g class="node orb-card" id="n-${id}" transform="translate(${x},${y})">
      <rect class="orb-box" width="206" height="92" rx="14"/>
      <rect x="0" y="14" width="4" height="64" rx="2" fill="${color}"/>
      <g class="ico" style="stroke:${color}" transform="translate(26,24) scale(.78)">${ICON[ic]}</g>
      <text class="lbl orb-lbl" x="44" y="28">${label}</text>
      <text class="val orb-val" id="${valId}" x="18" y="57">—</text>
      <text class="sub orb-sub" id="${subId}" x="18" y="76"></text>
      ${extra}
    </g>`;

    const C_OUT = (2 * Math.PI * 66).toFixed(2);
    const C_IN = (2 * Math.PI * 54).toFixed(2);
    const mpptFooter = fm.activeMppts.map((m) => `<span class="fpill"><i style="background:${m.color}"></i><b>MPPT ${m.mppt}</b> <span id="v-mppt-${m.mppt}">—</span></span>`).join('');
    const extraFoot = [
      hasB && hasL ? `<span class="fpill" id="n-loads"><i style="background:var(--loads)"></i><b>Suivis</b> <span id="v-loads">—</span> · <span id="s-loads"></span></span>` : '',
      hasG ? `<span class="fpill" id="n-gen"><i style="background:var(--gen)"></i><b>GEN</b> <span id="v-gen">—</span> <span id="s-gen"></span></span>` : '',
    ].filter(Boolean).join('');

    return `<div class="flow flow--orbital" data-flow-tpl="orbital">
      <svg viewBox="0 0 640 356" role="img" aria-label="Cockpit flux orbital">
        <defs>
          <radialGradient id="orbHalo" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="var(--home)" stop-opacity=".18"/>
            <stop offset="70%" stop-color="var(--solar)" stop-opacity=".06"/>
            <stop offset="100%" stop-color="var(--bg)" stop-opacity="0"/>
          </radialGradient>
        </defs>

        <!-- Pistes orthogonales arrondies -->
        ${wire('pv', 'M222,68 H282 Q296,68 296,82 V122', 'var(--solar)')}
        ${wire('home', 'M344,122 V82 Q344,68 358,68 H418', 'var(--home)')}
        ${wire('grid', 'M222,288 H282 Q296,288 296,274 V234', 'var(--gridc)')}
        ${brKind === 'batt' ? wire('batt', 'M344,234 V274 Q344,288 358,288 H418', 'var(--battery)') : ''}
        ${brKind === 'loads' ? wire('loads', 'M344,234 V274 Q344,288 358,288 H418', 'var(--loads)') : ''}

        <!-- Hub Orbital central -->
        <g transform="translate(320,178)">
          <circle r="90" fill="url(#orbHalo)"/>
          <circle r="66" fill="none" stroke="var(--grid-line)" stroke-width="4" opacity=".6"/>
          <circle id="orb-pv-arc" r="66" fill="none" stroke="var(--solar)" stroke-width="4.5" stroke-linecap="round" transform="rotate(-90)" stroke-dasharray="0 ${C_OUT}"/>
          <circle r="54" fill="var(--surface-2)" stroke="var(--grid-line)" stroke-width="4"/>
          <circle id="orb-auto-arc" r="54" fill="none" stroke="var(--home)" stroke-width="4.5" stroke-linecap="round" transform="rotate(-90)" stroke-dasharray="0 ${C_IN}"/>
          <text class="lbl orb-hub-lbl" x="0" y="-18" text-anchor="middle">AUTONOMIE</text>
          <text class="val orb-hub-val" id="v-orb-auto" x="0" y="9" text-anchor="middle">—</text>
          <text class="sub orb-hub-sub" id="s-inv" x="0" y="28" text-anchor="middle">—</text>
        </g>

        <!-- 4 cartes d'angle -->
        ${card('pv', 16, 22, 'var(--solar)', 'sun', 'SOLAIRE', 'v-pv', 's-pv',
          `<rect x="18" y="82" width="170" height="4" rx="2" fill="var(--grid-line)"/><rect id="bar-orb-pv" x="18" y="82" width="0" height="4" rx="2" fill="var(--solar)"/>`)}
        ${card('home', 418, 22, 'var(--home)', 'home', 'MAISON', 'v-home', 's-home',
          `<rect x="18" y="82" width="170" height="4" rx="2" fill="var(--grid-line)"/><rect id="bar-orb-hs" x="18" y="82" width="0" height="4" rx="2" fill="var(--solar)"/><rect id="bar-orb-hb" x="18" y="82" width="0" height="4" rx="2" fill="var(--battery)"/><rect id="bar-orb-hg" x="18" y="82" width="0" height="4" rx="2" fill="var(--gridc)"/>`)}
        ${card('grid', 16, 242, 'var(--gridc)', 'grid', 'RÉSEAU', 'v-grid', 's-grid')}
        ${brKind === 'batt'
          ? card('batt', 418, 242, 'var(--battery)', 'battery', 'BATTERIE', 'v-batt', 's-batt',
            `<rect x="18" y="82" width="170" height="4" rx="2" fill="var(--grid-line)"/><rect id="bar-orb-batt" x="18" y="82" width="0" height="4" rx="2" fill="var(--battery)"/>`)
          : brKind === 'loads'
          ? card('loads', 418, 242, 'var(--loads)', 'heater', 'SUIVIS', 'v-loads', 's-loads')
          : card('today', 418, 242, 'var(--solar)', 'bolt', 'BILAN DU JOUR', 'v-orb-day', 's-orb-day')}
      </svg>
      <div class="flow-foot">
        <div class="flow-foot-mppts">${mpptFooter}${extraFoot}</div>
        <div class="flow-foot-meta"><span class="fpill warn" id="orb-curt" style="display:none"></span></div>
      </div>
    </div>`;
  },
  update(root, ctx, fm) {
    const q = (s) => root.querySelector(s);
    const set = (id, txt) => { const e = q('#' + id); if (e && e.textContent !== txt) e.textContent = txt; };
    const setW = (id, x, w) => { const e = q('#' + id); if (!e) return; e.setAttribute('x', x.toFixed(1)); e.setAttribute('width', Math.max(0, w).toFixed(1)); };

    set('v-pv', fmtW(fm.pv));
    set('s-pv', ok(fm.pvPct) ? `${nf0.format(fm.pvPct)} % de ${nf1.format(fm.kwc)} kWc${ok(fm.fcNow) ? ` · prév. ${fmtW(fm.fcNow)}` : ''}` : fm.pvSubCompact);
    setW('bar-orb-pv', 18, clamp((fm.pvPct || 0) / 100, 0, 1) * 170);
    applyDotFlow(q('#f-pv'), fm.pv);

    set('v-home', fmtW(fm.load));
    set('s-home', fm.homeSub);
    const ws = (fm.shareSolar / 100) * 170, wb = (fm.shareBatt / 100) * 170, wg = (fm.shareGrid / 100) * 170;
    setW('bar-orb-hs', 18, ws);
    setW('bar-orb-hb', 18 + ws, wb);
    setW('bar-orb-hg', 18 + ws + wb, wg);
    applyDotFlow(q('#f-home'), fm.load);

    set('v-grid', fm.gridVal);
    set('s-grid', fm.gridSub);
    q('#n-grid')?.classList.toggle('alert', fm.gridConnected === false);
    applyDotFlow(q('#f-grid'), fm.grid, !fm.gImp);

    // Hub central
    set('v-orb-auto', ok(fm.autonomyPct) ? `${nf0.format(fm.autonomyPct)} %` : '—');
    set('s-inv', fm.invSub || 'Deye');
    setArc(q('#orb-pv-arc'), 2 * Math.PI * 66, clamp((fm.pvPct || 0) / 100, 0, 1), 0);
    setArc(q('#orb-auto-arc'), 2 * Math.PI * 54, ok(fm.autonomyPct) ? fm.autonomyPct / 100 : 0, 0);

    if (fm.hasBattery) {
      set('v-batt', ok(fm.soc) ? `${nf0.format(fm.soc)} %` : '—');
      set('s-batt', fm.battSub);
      setW('bar-orb-batt', 18, ok(fm.soc) ? (fm.soc / 100) * 170 : 0);
      applyDotFlow(q('#f-batt'), fm.battery, fm.battery > 0);
    } else if (fm.hasLoads) {
      set('v-loads', fmtW(fm.loadsW));
      set('s-loads', fm.loadsSub);
      applyDotFlow(q('#f-loads'), fm.loadsW);
    } else {
      set('v-orb-day', ok(fm.today.pv) ? fmtKWh(fm.today.pv) : '—');
      set('s-orb-day', `Conso ${fmtKWh(fm.today.load)} · Imp. ${fmtKWh(fm.today.import)}`);
    }
    if (fm.hasBattery && fm.hasLoads) { set('v-loads', fmtW(fm.loadsW)); set('s-loads', fm.loadsSub); }
    if (fm.hasGen) { set('v-gen', fmtW(fm.gen)); set('s-gen', fm.genMode); }
    for (const m of fm.activeMppts) set(`v-mppt-${m.mppt}`, ok(m.w) ? fmtW(m.w) : '—');
    const cEl = q('#orb-curt');
    if (cEl) {
      cEl.style.display = fm.curtailed ? '' : 'none';
      if (fm.curtailed) cEl.textContent = `⚡ Bridé${fm.surplusEst ? ` · +${fmtW(fm.surplusEst)} dispo` : ''}`;
    }
  },
};

/* ======================================================================
 * 5. CARTES & BUS — Minimaliste moderne, ultra-lisible sur mobile & sections.
 * ==================================================================== */
const FLOW_TPL_COMPACT = {
  id: 'compact',
  name: 'Cartes & Bus',
  tag: 'Mobile-first',
  desc: 'Barre de mix énergétique en direct, bus animé horizontal et tuiles lisibles sur tous les écrans.',
  preview: () => `<svg viewBox="0 0 120 74" aria-hidden="true">
    <rect x="8" y="8" width="104" height="7" rx="3.5" fill="var(--gridc)"/>
    <rect x="8" y="8" width="66" height="7" rx="3.5" fill="var(--solar)"/>
    <line x1="14" y1="24" x2="106" y2="24" stroke="var(--grid-line)" stroke-width="2"/>
    <line x1="14" y1="24" x2="60" y2="24" stroke="var(--solar)" stroke-width="2" stroke-dasharray="1 5"/>
    <line x1="60" y1="24" x2="106" y2="24" stroke="var(--home)" stroke-width="2" stroke-dasharray="1 5"/>
    <rect x="8" y="33" width="32" height="32" rx="6" fill="var(--surface-2)" stroke="var(--solar)" stroke-width="1.4"/>
    <rect x="44" y="33" width="32" height="32" rx="6" fill="var(--surface-2)" stroke="var(--gridc)" stroke-width="1.4"/>
    <rect x="80" y="33" width="32" height="32" rx="6" fill="var(--surface-2)" stroke="var(--home)" stroke-width="1.4"/>
  </svg>`,
  layoutKey(ctx, fm) {
    return `${fm.hasBattery}|${fm.hasLoads}|${fm.hasGen}|${fm.activeMppts.length}`;
  },
  build(ctx, fm) {
    const mpptBars = fm.activeMppts.length
      ? `<div class="cb-mppts">${fm.activeMppts.map((m) => `<div class="cb-mppt"><span>MPPT ${m.mppt}</span><b id="v-mppt-${m.mppt}">—</b><div class="cb-mtrack"><div id="b-mppt-${m.mppt}" style="background:${m.color}"></div></div></div>`).join('')}</div>`
      : '';
    return `<div class="flow flow--compact" data-flow-tpl="compact">
      <div class="cb-mix-head">
        <span>Mix maison en direct</span>
        <span class="cb-mix-right">
          <span class="fpill warn" id="cb-curt" style="display:none"></span>
          <b id="cb-auto">—</b>
        </span>
      </div>
      <div class="cb-mix" role="img" aria-label="Répartition des sources de la maison">
        <div id="mix-s" style="background:var(--solar)"></div>
        <div id="mix-b" style="background:var(--battery)"></div>
        <div id="mix-g" style="background:var(--gridc)"></div>
      </div>

      <!-- Bus d'énergie SVG animé -->
      <svg class="cb-bus" viewBox="0 0 600 38" role="img" aria-label="Bus de flux en temps réel">
        <path class="wire" d="M24,19 L280,19 M320,19 L576,19"/>
        <path class="dots" id="f-pv" d="M24,12 L280,12" style="stroke:var(--solar)"/>
        <path class="dots" id="f-grid" d="M24,26 L280,26" style="stroke:var(--gridc)"/>
        <path class="dots" id="f-home" d="M320,19 L576,19" style="stroke:var(--home)"/>
        ${fm.hasBattery ? `<path class="dots" id="f-batt" d="M320,29 L576,29" style="stroke:var(--battery)"/>` : ''}
        <circle cx="300" cy="19" r="14" fill="var(--surface-2)" stroke="var(--text-2)" stroke-width="1.8"/>
        <g class="ico" style="stroke:var(--text-2)" transform="translate(300,19) scale(.62)">${ICON.inverter}</g>
      </svg>

      <div class="cb-grid">
        <div class="cb-tile" id="n-pv" style="--tc:var(--solar)">
          <div class="cb-th">${icon('sun', 16)}<span>Solaire</span><small id="s-pv-kwh"></small></div>
          <div class="cb-tv" id="v-pv">—</div>
          <div class="cb-ts" id="s-pv"></div>
          ${mpptBars}
        </div>
        <div class="cb-tile" id="n-grid" style="--tc:var(--gridc)">
          <div class="cb-th">${icon('grid', 16)}<span>Réseau</span><small id="s-grid-kwh"></small></div>
          <div class="cb-tv" id="v-grid">—</div>
          <div class="cb-ts" id="s-grid"></div>
        </div>
        <div class="cb-tile" id="n-home" style="--tc:var(--home)">
          <div class="cb-th">${icon('home', 16)}<span>Maison</span><small id="s-home-kwh"></small></div>
          <div class="cb-tv" id="v-home">—</div>
          <div class="cb-ts" id="s-home"></div>
        </div>
        ${fm.hasBattery ? `<div class="cb-tile" id="n-batt" style="--tc:var(--battery)">
          <div class="cb-th">${icon('battery', 16)}<span>Batterie</span></div>
          <div class="cb-tv" id="v-batt">—</div>
          <div class="cb-ts" id="s-batt"></div>
          <div class="meter"><div id="bar-cb-batt" style="background:var(--battery)"></div></div>
        </div>` : `<div class="cb-tile" id="n-inv" style="--tc:var(--text-2)">
          <div class="cb-th">${icon('inverter', 16)}<span>Onduleur</span></div>
          <div class="cb-tv cb-tv-sm" id="s-inv">—</div>
          <div class="cb-ts" id="s-inv-sub"></div>
        </div>`}
        ${fm.hasLoads ? `<div class="cb-tile" id="n-loads" style="--tc:var(--loads)">
          <div class="cb-th">${icon('heater', 16)}<span>Suivis</span></div>
          <div class="cb-tv" id="v-loads">—</div>
          <div class="cb-ts" id="s-loads"></div>
        </div>` : ''}
        ${fm.hasGen ? `<div class="cb-tile" id="n-gen" style="--tc:var(--gen)">
          <div class="cb-th">${icon('gen', 16)}<span>Port GEN</span></div>
          <div class="cb-tv" id="v-gen">—</div>
          <div class="cb-ts" id="s-gen"></div>
        </div>` : ''}
      </div>
    </div>`;
  },
  update(root, ctx, fm) {
    const q = (s) => root.querySelector(s);
    const set = (id, txt) => { const e = q('#' + id); if (e && e.textContent !== txt) e.textContent = txt; };
    const pctW = (id, pct) => { const e = q('#' + id); if (e) e.style.width = `${clamp(pct, 0, 100).toFixed(1)}%`; };

    pctW('mix-s', fm.shareSolar);
    pctW('mix-b', fm.shareBatt);
    pctW('mix-g', fm.shareGrid);
    set('cb-auto', ok(fm.autonomyPct) ? `${nf0.format(fm.autonomyPct)} % autonome` : '—');
    const cEl = q('#cb-curt');
    if (cEl) {
      cEl.style.display = fm.curtailed ? '' : 'none';
      if (fm.curtailed) cEl.textContent = `⚡ Bridé${fm.surplusEst ? ` +${fmtW(fm.surplusEst)}` : ''}`;
    }

    applyDotFlow(q('#f-pv'), fm.pv);
    applyDotFlow(q('#f-grid'), fm.grid, !fm.gImp);
    applyDotFlow(q('#f-home'), fm.load);
    if (fm.hasBattery) applyDotFlow(q('#f-batt'), fm.battery, fm.battery > 0);

    set('v-pv', fmtW(fm.pv));
    set('s-pv-kwh', ok(fm.today.pv) ? fmtKWh(fm.today.pv) : '');
    set('s-pv', ok(fm.pvPct) ? `${nf0.format(fm.pvPct)} % de ${nf1.format(fm.kwc)} kWc${ok(fm.fcNow) ? ` · prévu ${fmtW(fm.fcNow)}` : ''}` : fm.pvSubCompact);
    for (const m of fm.activeMppts) {
      set(`v-mppt-${m.mppt}`, ok(m.w) ? fmtW(m.w) : '—');
      pctW(`b-mppt-${m.mppt}`, ok(m.w) && m.wp > 0 ? (m.w / m.wp) * 100 : 0);
    }

    set('v-grid', fm.gridVal);
    set('s-grid-kwh', ok(fm.today.import) ? `↓${fmtKWhShort(fm.today.import)} kWh` : '');
    set('s-grid', fm.gridSub);
    q('#n-grid')?.classList.toggle('alert', fm.gridConnected === false);

    set('v-home', fmtW(fm.load));
    set('s-home-kwh', ok(fm.today.load) ? fmtKWh(fm.today.load) : '');
    set('s-home', fm.homeSub);

    if (fm.hasBattery) {
      set('v-batt', ok(fm.soc) ? `${nf0.format(fm.soc)} %` : '—');
      set('s-batt', fm.battSub);
      pctW('bar-cb-batt', ok(fm.soc) ? fm.soc : 0);
    } else {
      set('s-inv', fm.invSub || 'Normal');
      set('s-inv-sub', fm.inverterModel);
    }
    if (fm.hasLoads) { set('v-loads', fmtW(fm.loadsW)); set('s-loads', fm.loadsSub); }
    if (fm.hasGen) { set('v-gen', fmtW(fm.gen)); set('s-gen', fm.genMode); }
  },
};

/* ----------------------------- Registre ----------------------------- */
const FLOW_TEMPLATES = [FLOW_TPL_HA, FLOW_TPL_CLASSIC, FLOW_TPL_SANKEY, FLOW_TPL_ORBITAL, FLOW_TPL_COMPACT];
const FLOW_TEMPLATE_MAP = Object.fromEntries(FLOW_TEMPLATES.map((t) => [t.id, t]));
function getFlowTemplate(id) { return FLOW_TEMPLATE_MAP[id] || FLOW_TPL_HA; }
/* ======================================================================
 * Élément <solar-panel>
 * ==================================================================== */
class SolarPanel extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this.model = new Model();
    this.store = new ConfigStore();
    this.cfg = normalizeConfig({});
    this.ui = { ctlTab: null, histMode: 'both', series: null, demoMinute: 13 * 60, view: { a: 0, b: 1440 }, dayTable: false };
    this._sig = {};
    this._pending = new Map();
    this._narrow = false;
  }

  /* ------------------------ Propriétés HA ------------------------ */
  _upgradeProps() {
    // Si HA a créé l'élément avant customElements.define() (ex. import asynchrone via loader.js),
    // les propriétés propres panel/narrow/hass masquent les setters du prototype : on les réapplique.
    for (const p of ['panel', 'narrow', 'hass']) {
      if (Object.prototype.hasOwnProperty.call(this, p)) {
        const v = this[p];
        delete this[p];
        this[p] = v;
      }
    }
  }
  set hass(h) {
    this._realHass = h;
    if (this._autoDemo && h) {
      this._autoDemo = false;
      this._loaded = false;
      this._initing = false;
      this._init();
      return;
    }
    if (!this._loaded) { this._init(); return; }
    if (!this._demo) { this.model.setHass(h); this._throttle(); }
    this._applyTheme();
  }
  get hass() { return this._realHass; }
  set panel(p) { this._panel = p; this._yaml = p?.config || {}; }
  get panel() { return this._panel; }
  set narrow(n) { this._narrow = !!n; this._root?.classList.toggle('narrow', this._narrow); }
  get narrow() { return this._narrow; }
  set route(_) {}

  connectedCallback() {
    this._upgradeProps();
    if (!this._root) this.shadowRoot.innerHTML = `<style>${CSS}</style><div class="root" data-theme="dark"><main><section class="card" data-size="xl"><div class="empty">Chargement du tableau de bord solaire…</div></section></main></div>`;
    this._root = this._root || this.shadowRoot.querySelector('.root');
    this._timer = setInterval(() => this._tick(), 2000);
    if (this._loaded && this.period && !this._periodSub) { this._initPeriod(); this._applyPeriod(PERIOD_SHARED.period); }
    this._ro = new ResizeObserver(() => { const w = this.clientWidth; if (w === this._lastW) return; this._lastW = w; this._compact(); this._sig = {}; this._render(); this._renderBar?.(); });
    this._ro.observe(this);
    // Vérifie si une version plus récente du fichier a été installée (HACS)
    this._updT = setTimeout(() => this._checkUpdate(), 15e3);
    this._updI = setInterval(() => this._checkUpdate(), 30 * 60e3);
    // Hors de Home Assistant (aperçu), on démarre la démo seule.
    this._demoT = setTimeout(() => { if (!this._loaded && !this._realHass) this._init(); }, 400);
  }
  disconnectedCallback() { clearInterval(this._timer); clearInterval(this._updI); clearTimeout(this._updT); clearTimeout(this._demoT); this._ro?.disconnect(); if (this._periodSub) { PERIOD_SHARED.bus.removeEventListener('change', this._periodSub); this._periodSub = null; } }

  /* ------------------- Nouvelle version installée ? ------------------- */
  async _checkUpdate() {
    if (this._isCard()) return;
    try {
      const u = new URL(import.meta.url);
      u.searchParams.set('_', Date.now());
      const r = await fetch(u, { cache: 'no-store' });
      if (!r.ok) return;
      const m = (await r.text()).match(/const VERSION = '([^']+)'/);
      if (m && cmpVer(m[1], VERSION) > 0) { this._newVersion = m[1]; this._showUpdate(); }
    } catch (e) { /* hors HA ou fichier inaccessible */ }
  }
  _showUpdate() {
    const b = this.$('#upd');
    if (!b || !this._newVersion) return;
    b.style.display = '';
    b.lastElementChild.textContent = `v${this._newVersion} installée · recharger`;
  }
  async _reloadForUpdate() {
    try { await fetch(import.meta.url, { cache: 'reload' }); } catch (e) { /* ignore */ }
    location.reload();
  }

  async _init() {
    if (this._initing) return;
    this._initing = true;
    let cfg;
    if (this._realHass) {
      this._autoDemo = false;
      cfg = await this.store.load(this._realHass, this._yaml);
    } else {
      this._autoDemo = true;
      this._demoHass = new DemoHass({ battery: !!this._yaml?.general?.demo_battery });
      cfg = await this.store.load(this._demoHass.hass, deepMerge({ general: { demo: true } }, this._yaml || {}));
      cfg.general.demo = true;
    }
    this._loaded = true;
    this._applyConfig(cfg);
  }
  _storeHass() { return this._realHass || this._demoHass?.hass; }
  _hass() { return this._demo ? this._demoHass.hass : this._realHass; }

  _applyConfig(cfg) {
    this.cfg = normalizeConfig(cfg);
    this._demo = !!this.cfg.general.demo || !this._realHass;
    if (this._demo) {
      if (!this._demoHass) this._demoHass = new DemoHass({ battery: !!this.cfg.general.demo_battery });
      this._demoHass.onChange = (why) => { this.model.setHass(this._demoHass.hass); if (why === 'service' || why === 'battery') { this.model.statsCache.clear(); this.model.tick(true); } this._render(); };
      this._demoHass.minute = this.ui.demoMinute;
      this._demoHass.setStrings(this.cfg.install);
      if (this._demoHass.battery !== !!this.cfg.general.demo_battery) this._demoHass.setBattery(!!this.cfg.general.demo_battery);
      this._demoHass.compute();
    }
    this.ui.series = { ...this.cfg.display.series };
    if (!this.period) this._initPeriod();
    this.model.configure(this._demo ? this._demoConfig(this.cfg) : this.cfg);
    this.model.setHass(this._hass());
    this.model.nowFn = this._demo ? () => { const d = startOfDay(new Date()); d.setMinutes(this.ui.demoMinute); return d; } : null;
    this.model.onChange = () => { this._sig = {}; this._render(); };
    this._buildShell();
    const needs = this._tickNeeds();
    if (needs.any) this.model.tick(true, needs).then(() => { this._sig = {}; this._render(); });
    this._render();
  }
  _tickNeeds() {
    const cards = this.cfg.display.cards || {};
    const shown = Object.keys(cards).filter((k) => cards[k]?.show);
    const needHist = shown.some((k) => ['day', 'kpis', 'roof', 'balance', 'battery', 'loads'].includes(k));
    const needFc = shown.some((k) => ['day', 'kpis', 'forecast', 'flow'].includes(k));
    return { any: shown.length > 0, needHist, needFc };
  }
  _demoConfig(cfg) {
    const c = clone(cfg);
    c.entities = {}; c.controls = {};
    autodetect(this._demoHass.hass, 'inverter_', c, true);
    Object.assign(c.entities, {
      outdoor_temperature: 'sensor.temperature_exterieure',
      curtailment: 'binary_sensor.inverter_curtailment',
      surplus_est: 'sensor.inverter_surplus_estime',
      bms_soc: 'sensor.inverter_battery|Battery BMS SOC', bms_voltage: 'sensor.inverter_battery|Battery BMS Voltage',
      bms_current: 'sensor.inverter_battery|Battery BMS Current', bms_charge_voltage: 'sensor.inverter_battery|Battery BMS Charging Voltage',
      bms_charge_limit: 'sensor.inverter_battery|Battery BMS Charging Current', bms_discharge_limit: 'sensor.inverter_battery|Battery BMS Discharging Current',
    });
    c.loads = [
      { name: 'Chauffe-eau Airbnb étage', icon: 'heater', power_entity: 'sensor.chauffe_eau_etage_power', state_entity: 'switch.chauffe_eau_etage', energy_entity: 'sensor.chauffe_eau_etage_energy', power_w: 1200, note: 'Programmé 11:00 – 13:00' },
      { name: 'Chauffe-eau Airbnb RDC', icon: 'heater', power_entity: 'sensor.chauffe_eau_rdc_power', state_entity: 'switch.chauffe_eau_rdc', energy_entity: 'sensor.chauffe_eau_rdc_energy', power_w: 1200, note: 'Programmé 12:30 – 14:30' },
    ];
    c.sign = clone(DEFAULT_CONFIG.sign);
    c.display = { ...c.display, controls_locked: false };
    c.battery.mode = 'auto';
    c.forecast = { ...c.forecast, source: 'energy', now_entity: '', remaining_entity: '', today_entity: '', tomorrow_entity: '' };
    c.energy.source = 'energy';
    return c;
  }

  _tick() {
    this._avoidOverlay?.();
    if (!this._loaded || document.hidden) return; // onglet masqué : rien à rafraîchir, reprise au tick suivant
    this._followToday();
    const needs = this._tickNeeds();
    if (!needs.any) return;
    if (this._demo) { this._demoHass.compute(); this.model.setHass(this._demoHass.hass); }
    this.model.tick(false, needs);
    for (const [id, t] of this._pending) if (Date.now() - t > 8000) this._pending.delete(id);
    this._render();
  }
  _throttle() {
    if (this._thr) return;
    this._thr = setTimeout(() => { this._thr = null; this._render(); }, 900);
  }
  _compact() { this._root?.classList.toggle('compact', this.clientWidth < 760); }
  _applyTheme() {
    if (!this._root) return;
    const t = this.cfg.general.theme;
    let dark = true;
    if (t === 'light') dark = false;
    else if (t === 'auto') dark = this._realHass?.themes?.darkMode ?? !(window.matchMedia?.('(prefers-color-scheme: light)').matches);
    this._root.dataset.theme = dark ? 'dark' : 'light';
    const D = this.cfg.display || {};
    this._root.classList.toggle('anim-always', D.flow_animation === 'always');
    this._root.classList.toggle('anim-off', D.flow_animation === 'off');
    const C = D.colors || {};
    for (const [k, v, soft] of [['solar', C.solar, '--solar-soft'], ['gridc', C.grid], ['home', C.home], ['battery', C.battery, '--battery-soft']]) {
      if (/^#[0-9a-f]{6}$/i.test(v || '')) {
        this._root.style.setProperty(`--${k}`, v);
        if (soft) this._root.style.setProperty(soft, `${v}38`);
      } else { this._root.style.removeProperty(`--${k}`); if (soft) this._root.style.removeProperty(soft); }
    }
  }
  $(s) { return this.shadowRoot.querySelector(s); }
  $$(s) { return [...this.shadowRoot.querySelectorAll(s)]; }
  toast(msg, err = false) {
    const t = document.createElement('div');
    t.className = 'toast' + (err ? ' err' : '');
    t.textContent = msg;
    this._root.appendChild(t);
    setTimeout(() => t.remove(), err ? 6000 : 3000);
  }

  /* ---------------------------- Squelette ---------------------------- */
  _buildShell() {
    const c = this.cfg;
    const cards = c.display.order.filter((k) => c.display.cards[k]?.show).map((k) =>
      `<section class="card" data-card="${k}" data-size="${c.display.cards[k].size}" id="card-${k}"${LIVE_CARDS.includes(k) ? ' data-live' : ''}>${LIVE_CARDS.includes(k) ? '<span class="livebadge" title="Cette carte montre toujours l’instant présent">● Direct</span>' : ''}<div class="cb" id="cb-${k}"></div></section>`).join('');
    this.shadowRoot.innerHTML = `<style>${CSS}</style>
      <div class="root ${this._narrow ? 'narrow' : ''} ${this.period && !pIncludesNow(this.period, this.model.now()) ? 'past' : ''}" data-theme="dark">
        <header>
          <button class="menu" data-act="menu" aria-label="Menu">☰</button>
          <div>
            <h1>${icon('sun', 22)}${esc(c.general.title)}</h1>
            <div class="clock" id="clock"></div>
          </div>
          <div class="spacer"></div>
          ${this._demo ? `<div class="demo-bar">
              <label for="dm">Heure simulée</label><input id="dm" type="range" min="0" max="1435" step="5" value="${this.ui.demoMinute}" data-act="demo-min"><output id="dmo">${fmtHM(this.ui.demoMinute)}</output>
              <label class="chk"><input type="checkbox" data-act="demo-batt" ${c.general.demo_battery ? 'checked' : ''}>Batterie simulée</label>
            </div>` : ''}
          <button class="chip info" id="upd" data-act="reload-update" style="display:none;cursor:pointer" title="Une nouvelle version du panneau a été installée"><span class="dot"></span><span></span></button>
          <span class="chip" id="chip-state"><span class="dot"></span><span></span></span>
          <span class="chip" id="chip-alerts" data-act="goto-alerts" style="cursor:pointer"><span class="dot"></span><span></span></span>
          <button class="btn icon" data-act="settings" title="Configuration" aria-label="Configuration">${icon('gear', 18)}</button>
        </header>
        <main>${!this._demo && !Object.keys(c.entities || {}).length ? `<section class="card" data-size="xl" id="onboard">
          <h2>Bienvenue</h2><div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap"><div style="flex:1;min-width:260px;font-size:13.5px;line-height:1.5;color:var(--text-2)">Aucune entité n'est encore associée. Si ton Deye remonte via <b>ha-solarman</b>, la détection automatique remplit tous les capteurs et commandes en un clic. Tu peux aussi activer le <b>mode démo</b> dans l'onglet Général pour explorer le panneau.</div>
          <button class="btn primary" data-act="settings" data-tab="sensors">Configurer les capteurs</button></div></section>` : ''}${cards}</main>
        <nav class="pbar" id="pbar" aria-label="Période affichée"></nav>
        <footer><a href="https://github.com/FRHOME/ha-solar-panel" target="_blank" rel="noopener" style="color:inherit">solar-panel</a> v${VERSION}${this._demo ? ' · mode démo (données simulées)' : ''} · ${esc(c.install.inverter_model)}</footer>
      </div>`;
    this._root = this.shadowRoot.querySelector('.root');
    this._applyTheme();
    this._compact();
    this._sig = {};
    if (!this._bound) { this._bindEvents(); this._bound = true; }
    this._showUpdate();
    this._renderBar();
  }

  /* ------------------------------ Rendu ------------------------------ */
  _render() {
    if (!this._loaded || !this.model.hass || !this._root) return;
    let s;
    try { s = this.model.snapshot(); } catch (e) { console.error('[solar-panel]', e); return; }
    this._snap = s;
    this._renderHeader(s);
    const on = (k) => this.cfg.display.cards[k]?.show && this.$(`#cb-${k}`);
    const show = (k, v) => { const el = this.$(`#card-${k}`); if (el) el.style.display = v ? '' : 'none'; };
    const safe = (k, fn) => { if (!on(k)) return; try { fn(); } catch (e) { console.error(`[solar-panel] carte ${k}`, e); } };
    safe('flow', () => this.renderFlow(s));
    safe('kpis', () => this.renderKpis(s));
    safe('day', () => this.renderDay(s));
    safe('roof', () => this.renderRoof(s));
    show('battery', s.hasBattery); if (s.hasBattery) safe('battery', () => this.renderBattery(s));
    safe('alerts', () => this.renderAlerts(s));
    safe('history', () => this.renderHistory());
    safe('forecast', () => this.renderForecast(s));
    safe('balance', () => this.renderBalance(s));
    show('loads', (this.model.cfg.loads || []).length > 0); safe('loads', () => this.renderLoads(s));
    safe('controls', () => this.renderControls(s));
    safe('sensors', () => this.renderSensors(s));
  }

  _renderHeader(s) {
    const now = new Date();
    const m = this._demo ? this.ui.demoMinute : minuteOfDay(now);
    const clock = this.$('#clock');
    if (clock) clock.textContent = `${cap1(fmtDate(now, { weekday: 'long', day: 'numeric', month: 'long' }))} · ${fmtHM(m)}${this._demo ? ' (simulé)' : ''}`;
    const st = this.$('#chip-state');
    if (st) {
      const state = s.state || (this._demo ? 'Normal' : null);
      const bad = s.alerts.some((a) => a.level === 'crit');
      st.className = 'chip ' + (bad ? 'crit' : this._demo ? 'warn' : '');
      st.lastElementChild.textContent = `${this._demo ? 'Démo · ' : ''}Onduleur ${state ? state.toLowerCase() : this.model.ref('device_state') || this.model.ref('pv_power') ? 'injoignable' : 'non configuré'}`;
      if (!state && !this._demo && (this.model.ref('device_state') || this.model.ref('pv_power'))) st.className = 'chip crit';
    }
    const al = this.$('#chip-alerts');
    if (al) {
      const crit = s.alerts.filter((a) => a.level === 'crit').length, warn = s.alerts.filter((a) => a.level === 'warn').length;
      al.className = 'chip ' + (crit ? 'crit' : warn ? 'warn' : s.alerts.length ? 'info' : '');
      al.lastElementChild.textContent = s.alerts.length ? `${s.alerts.length} alerte${s.alerts.length > 1 ? 's' : ''}` : 'Aucune alerte';
    }
  }

  /* ------------------------------ Flux ------------------------------- */
  renderFlow(s) {
    const el = this.$('#cb-flow');
    const tpl = getFlowTemplate(this.cfg.display.flow_template);
    const ctx = { compact: this._root.classList.contains('compact'), cfg: this.cfg };
    const fm = computeFlowModel(s, this.model, this.cfg);
    const lay = `${tpl.id}|${tpl.layoutKey(ctx, fm)}`;
    if (this._sig.flowLayout !== lay) {
      this._sig.flowLayout = lay;
      el.innerHTML = `<h2>Flux en temps réel</h2>${tpl.build(ctx, fm)}`;
    }
    tpl.update(el, ctx, fm);
  }

  /* ------------------------------ KPI -------------------------------- */
  /* Totaux de la période : compteurs du jour en direct pour aujourd'hui, statistiques sinon. */
  _periodTotals(s) {
    const P = this.period, now = this.model.now();
    if (pIsToday(P, now)) {
      const t = s.today;
      return { live: true, pv: t.pv, load: t.load, imp: t.import, exp: t.export, bc: t.bc, bd: t.bd, selfCons: s.selfCons, selfSuff: s.selfSuff, avoided: s.avoided, revenue: s.revenue, cost: s.cost, yield: s.specYield };
    }
    const k = this._periodKey(P), c = this._totCache;
    if (c?.k === k && (c.d || c.loading)) return c.d || null;
    this._totCache = { k, loading: true };
    this.model.stats(P).then((d) => {
      if (this._totCache?.k !== k) return;
      const T = d.error ? null : d.totals;
      this._totCache = { k, d: T ? { live: false, pv: T.pv, load: T.load, imp: T.imp, exp: T.exp, bc: T.bc, bd: T.bd, selfCons: T.selfCons, selfSuff: T.selfSuff, avoided: T.avoided, revenue: T.revenue, cost: T.cost, yield: T.yield, has: T.has, hasBattery: d.hasBattery, err: null } : { err: d.error } };
      for (const x of ['kpis', 'bal', 'roof']) this._sig[x] = null;
      this._render();
    });
    return null;
  }
  renderKpis(s) {
    const P = this.period, now = this.model.now(), today = pIsToday(P, now);
    const t = this._periodTotals(s), pr = s.prices;
    const fcR = this.model.fcRange(P), fcK = today ? s.fc.today : pDays(P) <= 8 ? fcR.kwh : null; // la prévision ne couvre que quelques jours
    const title = today ? "Aujourd'hui" : cap1(periodShort(P, now));
    const sig = JSON.stringify([this._periodKey(), t, fcK, today && s.fc.remaining, pr]).slice(0, 2400);
    if (sig === this._sig.kpis) return;
    this._sig.kpis = sig;
    const el = this.$('#cb-kpis');
    if (!t) { el.innerHTML = `<h2>${esc(title)}</h2><div class="empty">Chargement des statistiques…</div>`; return; }
    if (t.err) { el.innerHTML = `<h2>${esc(title)}</h2><div class="hint">${esc(t.err)}</div>`; return; }
    const tile = (k, color, v, unit, sub, meter) => `<div class="kpi"><div class="k">${color ? `<i style="background:${color}"></i>` : ''}${k}</div>
      <div class="v">${v}${unit ? `<small>${unit}</small>` : ''}</div>${sub ? `<div class="s">${sub}</div>` : ''}
      ${meter != null ? `<div class="meter"><div style="width:${clamp(meter, 0, 100)}%;background:${color || 'var(--text-2)'}"></div></div>` : ''}</div>`;
    const future = startOfDay(P.start) > now;
    const fcPct = ok(fcK) && fcK > 0 && !future ? (t.pv / fcK) * 100 : null;
    const gain = (t.avoided || 0) + (t.revenue || 0);
    const hasB = today ? s.hasBattery : t.hasBattery;
    el.innerHTML = `<h2>${esc(title)}</h2><div class="kpis">${[
      tile('Production', 'var(--solar)', future ? '—' : fmtKWhShort(t.pv), future ? '' : 'kWh', ok(fcK) ? `Prévu ${fmtKWh(fcK)}${today && ok(s.fc.remaining) ? ` · reste ${fmtKWh(s.fc.remaining)}` : ''}` : 'Pas de prévision', fcPct),
      tile('Consommation', 'var(--home)', future ? '—' : fmtKWhShort(t.load), future ? '' : 'kWh', future ? '' : `Réseau ${fmtKWh(t.imp)}${hasB ? ` · batterie ${fmtKWh(t.bd)}` : ''}`, null),
      tile('Autoconsommation', 'var(--solar)', ok(t.selfCons) ? nf0.format(t.selfCons) : '—', '%', 'Production utilisée sur place', t.selfCons),
      tile('Autoproduction', 'var(--battery)', ok(t.selfSuff) ? nf0.format(t.selfSuff) : '—', '%', 'Besoins couverts sans le réseau', t.selfSuff),
      tile('Réseau', 'var(--gridc)', future ? '—' : fmtKWhShort(t.imp), future ? '' : 'kWh', future ? '' : `Soutiré · injecté ${fmtKWh(t.exp)}`, null),
      tile(today ? 'Gain du jour' : 'Gain', null, future ? '—' : fmtMoney(gain, pr.cur), '', `Évité ${fmtMoney(t.avoided, pr.cur)} · vendu ${fmtMoney(t.revenue, pr.cur)}<br><span class="muted">Tarifs : ${nf3.format(pr.imp)} / ${nf3.format(pr.exp)} ${pr.cur === 'EUR' ? '€' : pr.cur}/kWh (${pr.src})</span>`, null),
    ].join('')}</div>`;
  }

  /* ------------------------------- Courbe -------------------------------- */
  /* Suit la période du bandeau : un jour (5 min, zoomable) ou plusieurs jours (statistiques 5 min,
     horaires ou journalières, comme le graphique de puissance de HA). Plage visible : this.ui.view
     = { a, b } en minutes depuis le début de la période. */
  _dayTotal() { return this._day?.total || pDays(this.period) * 1440; }
  _nowMin(P = this.period) {
    const now = this.model.now();
    if (!pIncludesNow(P, now)) return null;
    return Math.round((startOfDay(now) - startOfDay(P.start)) / P_DAY) * 1440 + minuteOfDay(now);
  }
  _seriesFor(P) {
    // Renvoie la série si elle est prête, sinon lance son chargement et renvoie null.
    const k = this._periodKey(P), single = simpleRange(P) === 'day', now = this.model.now();
    if (single && pIsToday(P, now)) {
      const S = this.model.series;
      return S ? { ...S, step: STEP, t0: startOfDay(P.start), total: 1440 } : null;
    }
    if (single && startOfDay(P.start) > now) return { pv: [], load: [], grid: [], batt: [], soc: [], strings: [], len: 0, step: STEP, t0: startOfDay(P.start), total: 1440, res: 'fc' };
    const c = (this._seriesCache = this._seriesCache || new Map()).get(k);
    // Une courbe lue avant la fin de sa période est relue toutes les 2 min (l'ancienne reste affichée en attendant)
    if (c && (c.busy || settled(c.at, pEndEx(P)) || Date.now() - c.at < 120e3)) return c.S || (c.err ? { err: c.err } : null);
    this._seriesCache.set(k, { ...c, busy: true });
    (single ? this.model.loadDay(P.start).then((S) => ({ ...S, step: STEP, t0: startOfDay(P.start), total: 1440 })) : this.model.powerRange(P))
      .then((S) => this._seriesCache.set(k, { S, at: Date.now() }))
      .catch((e) => this._seriesCache.set(k, { S: c?.S, err: String(e?.message || e), at: Date.now() }))
      .finally(() => { if (this._seriesCache.size > 12) this._seriesCache.delete(this._seriesCache.keys().next().value); this._sig.day = null; this._sig.roof = null; this._render(); });
    return c?.S || null;
  }

  renderDay(s) {
    const el = this.$('#cb-day');
    const P = this.period, now = this.model.now();
    const single = simpleRange(P) === 'day';
    const S0 = this._seriesFor(P);
    const future = startOfDay(P.start) > now;
    const prevP = this.compare ? compareRange(P) : null;
    const prevS = prevP ? this._seriesFor({ start: startOfDay(prevP.start), end: pEndOfDay(prevP.end) }) : null;
    const minute = this._nowMin(P);
    const w = Math.max(320, (el.clientWidth || 700));
    const tg = future ? { ...this.ui.series, forecast: true } : this.ui.series;
    const fcR = this.model.fcRange(P);
    const fc = fcR.curve;
    const sig = `${this._periodKey()}|${w}|${S0 ? `${S0.len}|${S0.res}|${S0.err || ''}` : -1}|${prevS ? prevS.len : -1}|${ok(minute) ? Math.floor(minute / 5) : ''}|${JSON.stringify(tg)}|${fc.length}|${s.hasBattery}|${this._root.dataset.theme}`;
    if (sig === this._sig.day) return;
    if (this._dayDrag || this._navDrag || this._pinch) return; // pas de reconstruction pendant un geste
    this._sig.day = sig;
    const T = [['pv', 'Production', 'var(--solar)'], ['forecast', 'Prévision', 'dash'], ['load', 'Consommation', 'var(--home)'], ['import', 'Soutirage', 'var(--gridc)'], ['export', 'Injection', 'var(--gridc)']];
    const head = `<div class="card-head"><h2>Courbe de puissance</h2>
        <div class="zoombar"><button class="btn icon" data-act="day-zoom" data-z="out" aria-label="Dézoomer" title="Dézoomer">−</button><button class="btn icon" data-act="day-zoom" data-z="in" aria-label="Zoomer" title="Zoomer">+</button><button class="btn icon" data-act="day-zoom" data-z="reset" aria-label="Toute la période" title="Toute la période (double-clic)">⤢</button></div></div>
      <div class="toggles" style="margin-bottom:6px">${T.map(([key, l, c]) => `<button class="tg ${tg[key] ? 'on' : ''}" data-act="tg" data-k="${key}" aria-pressed="${!!tg[key]}"><i class="${c === 'dash' ? 'dash' : ''}" style="background:${c === 'dash' ? '' : c}${key === 'export' ? ';background:repeating-linear-gradient(90deg,var(--gridc) 0 2px,transparent 2px 4px)' : ''}"></i>${l}</button>`).join('')}${this.compare ? '<span class="tg on" style="cursor:default"><i class="dot3"></i>Période précédente</span>' : ''}</div>`;
    if (!S0 || S0.err) {
      this._day = null;
      el.innerHTML = head + `<div class="empty">${S0?.err ? `Historique indisponible : ${esc(S0.err)}` : 'Chargement de l’historique…'}</div>`;
      return;
    }
    const total = S0.total || pDays(P) * 1440;
    if (this.ui.view.b > total || this.ui.view.b - this.ui.view.a <= 0) this.ui.view = { a: 0, b: total };
    const hasData = S0.pv.some(ok) || S0.load.some(ok);
    const sun = this._demo && single && pIsToday(P, now) ? this._demoHass.sim(new Date(), true).sun : null;
    const soc = s.hasBattery && S0.soc.some(ok);
    const prev = prevS && !prevS.err && (prevS.step || STEP) === (S0.step || STEP) ? prevS.pv : null;
    this._day = { S: S0, fc, minute, sun, w, soc, future, tg, total, single, prev };
    // Tableau : par heure (un jour), par jour (jusqu'à 35 jours) ou par mois
    const st = S0.step || STEP, grain = single ? 'hour' : pDays(P) <= 35 ? 'day' : 'month';
    const groups = new Map();
    const gKey = (m) => {
      const d = addDays(S0.t0, Math.floor(m / 1440));
      return grain === 'hour' ? Math.floor(m / 60) : grain === 'day' ? Math.floor(m / 1440) : d.getFullYear() * 12 + d.getMonth();
    };
    const gLabel = (m) => {
      const d = addDays(S0.t0, Math.floor(m / 1440));
      if (grain === 'hour') { const h = Math.floor(m / 60); return `${h}h–${h + 1}h`; }
      if (grain === 'day') return cap1(fmtDate(d, { weekday: 'short', day: 'numeric', month: 'short' }));
      return cap1(fmtDate(d, { month: 'long', year: 'numeric' }));
    };
    const len = Math.round(total / st);
    for (let i = 0; i < len; i++) {
      const m = i * st, k = gKey(m);
      let g = groups.get(k);
      if (!g) groups.set(k, (g = { l: gLabel(m), pv: null, ld: null, im: null, ex: null, fc: null }));
      const add = (f, v) => { if (ok(v)) g[f] = (g[f] || 0) + (v * st) / 60 / 1000; };
      add('pv', S0.pv[i]); add('ld', S0.load[i]);
      if (ok(S0.grid[i])) { add('im', Math.max(0, S0.grid[i])); add('ex', Math.max(0, -S0.grid[i])); }
    }
    for (const p of fc) { const g = groups.get(gKey(p.m)); if (g) g.fc = (g.fc || 0) + p.wh / 1000; }
    const rows = [], tot = { pv: 0, fc: 0, ld: 0, im: 0, ex: 0 };
    const c = (v) => (ok(v) ? nf2.format(v) : '—');
    for (const g of groups.values()) {
      if (![g.pv, g.ld, g.fc].some(ok)) continue;
      tot.pv += g.pv || 0; tot.fc += g.fc || 0; tot.ld += g.ld || 0; tot.im += g.im || 0; tot.ex += g.ex || 0;
      rows.push(`<tr><td>${g.l}</td><td>${c(g.pv)}</td><td>${c(g.fc)}</td><td>${c(g.ld)}</td><td>${c(g.im)}</td><td>${c(g.ex)}</td></tr>`);
    }
    if (rows.length) rows.push(`<tr class="total"><td>Total</td>${[tot.pv, fc.length ? tot.fc : null, tot.ld, tot.im, tot.ex].map((v) => `<td>${ok(v) ? nf2.format(v) : '—'}</td>`).join('')}</tr>`);
    const tTitle = grain === 'hour' ? 'Tableau heure par heure (kWh)' : grain === 'day' ? 'Tableau jour par jour (kWh)' : 'Tableau mois par mois (kWh)';
    el.innerHTML = head + `
      <div class="chart" id="dayWrap" tabindex="0" aria-label="Courbe de puissance. Flèches : se déplacer, + et − : zoomer, 0 : toute la période.">
        <div id="dayChart"></div>
        ${soc ? `<div class="subchart-title">Batterie (%) · réserve ${this.cfg.battery.reserve_soc} %</div><div id="socChart"></div>` : ''}
        ${hasData || (future && fc.length) ? '' : `<div class="dayempty">${future ? 'Pas de prévision pour cette période' : 'Aucune donnée enregistrée pour cette période'}</div>`}
        <div class="tip" id="dayTip"></div><div class="dayhint" id="dayHint"></div>
      </div>
      <div id="dayNav" title="Vue d’ensemble : glisser la fenêtre pour se déplacer, ses bords pour zoomer"></div>
      <div class="dayinfo" id="dayInfo"></div>
      <details class="data" id="dayTable" ${this.ui.dayTable ? 'open' : ''}><summary>${tTitle}</summary><div class="tscroll"><table><thead><tr><th>${grain === 'hour' ? 'Heure' : grain === 'day' ? 'Jour' : 'Mois'}</th><th>Production</th><th>Prévision</th><th>Conso</th><th>Soutirage</th><th>Injection</th></tr></thead><tbody>${rows.join('') || '<tr><td colspan="6">Aucune donnée</td></tr>'}</tbody></table></div></details>`;
    this._drawDay();
  }

  /* Libellé d'un instant de la période (minutes depuis le début) */
  _whenLabel(m, withTime = true) {
    const d = this._day, t0 = d?.S?.t0 || startOfDay(this.period.start);
    const day = addDays(t0, Math.floor(m / 1440)), hm = fmtHM(((m % 1440) + 1440) % 1440);
    if (d?.single) return hm;
    const dl = cap1(fmtDate(day, { weekday: 'short', day: 'numeric', month: 'short' }));
    if (!withTime || d?.S?.res === 'day') return dl;
    return `${dl} ${d?.S?.res === 'hour' ? `${Math.floor((m % 1440) / 60)}h` : hm}`;
  }

  /* Redessine uniquement le graphique, la vue d'ensemble et le résumé de la plage (appelé à chaque image pendant un geste). */
  _drawDay() {
    const d = this._day; if (!d) return;
    const { a, b } = this.ui.view, T = d.total, st = d.S.step || STEP;
    const { svg, geo } = dayChartSVG({ w: d.w, S: d.S, fc: d.fc, minute: d.minute, tg: d.tg, sun: d.sun, a, b, sel: this._daySel, prev: d.prev });
    this._dayGeo = geo;
    const c = this.$('#dayChart'); if (!c) return;
    c.innerHTML = svg;
    if (d.soc) this.$('#socChart').innerHTML = socSVG({ w: d.w, soc: d.S.soc, minute: d.minute, reserve: +this.cfg.battery.reserve_soc, a, b, st });
    this.$('#dayNav').innerHTML = navSVG({ w: d.w, S: d.S, a, b, minute: d.minute, fc: d.fc });
    const full = a <= 0 && b >= T;
    const wrap = this.$('#dayWrap');
    wrap.classList.toggle('pan', !full);
    this.$$('[data-act="day-zoom"]').forEach((btn) => { btn.disabled = (btn.dataset.z === 'in' && b - a <= DAY_MIN_SPAN + 0.5) || (btn.dataset.z !== 'in' && full); });
    // Résumé de la plage visible
    const S = d.S, i0 = Math.max(0, Math.floor(a / st)), i1 = Math.min(S.len, Math.ceil(b / st));
    const e = (arr, f = (v) => v) => { let t = 0, n = 0; for (let i = i0; i < i1; i++) if (ok(arr[i])) { t += f(arr[i]); n++; } return n ? (t * st) / 60 / 1000 : null; };
    let pk = null; for (let i = i0; i < i1; i++) if (ok(S.pv[i]) && (!pk || S.pv[i] > pk.w)) pk = { w: S.pv[i], m: i * st };
    if (full && S.peak && S.peak.w > (pk?.w || 0)) pk = { w: S.peak.w, m: Math.round((startOfDay(S.peak.t) - S.t0) / P_DAY) * 1440 + minuteOfDay(S.peak.t) };
    const coarse = matchMedia?.('(pointer: coarse)').matches;
    const help = coarse ? 'Pincer pour zoomer · glisser la vue d’ensemble pour se déplacer · double-tap : toute la période'
      : full ? 'Glisser : zoomer sur une plage · Ctrl + molette ou pincer : zoom · double-clic : toute la période'
        : 'Glisser : se déplacer · Maj + glisser : nouvelle plage · double-clic : toute la période';
    const fcIn = d.fc.filter((p) => p.m >= a && p.m < b);
    let fcK = fcIn.length && (d.future || d.total <= 8 * 1440) ? fcIn.reduce((t, p) => t + p.wh, 0) / 1000 : null;
    if (full && d.single && pIsToday(this.period, this.model.now()) && ok(this._snap?.fc?.today)) fcK = this._snap.fc.today; // même chiffre que la tuile
    const fcPk = fcIn.reduce((m, p) => (!m || p.w > m.w ? p : m), null);
    const rng = `<b>${full ? cap1(periodShort(this.period, this.model.now())) : `${this._whenLabel(a)} – ${this._whenLabel(Math.min(b, T - 0.1))}`}</b>`;
    const res = S.res === 'hour' ? ' · <span title="Moyennes horaires des statistiques (détail 5 min purgé ou période longue)">moyennes horaires</span>' : S.res === 'day' ? ' · moyennes journalières' : '';
    if (d.future) {
      this.$('#dayInfo').innerHTML = `<span>${rng} · production prévue <b>${fmtKWh(fcK)}</b>${fcPk ? ` · pic prévu ${fmtW(fcPk.w)} vers ${this._whenLabel(fcPk.m - 30)}` : ''}</span><span class="muted">${help}</span>`;
      return;
    }
    // Toute la période : mêmes totaux que les tuiles et l'historique (compteurs d'énergie). Sur une plage
    // zoomée : intégration de la courbe de puissance (approchée s'il manque des mesures).
    const PT = full ? this._periodTotals(this._snap) : null;
    const E = PT && !PT.err ? { pv: PT.pv, ld: PT.load, im: PT.imp, ex: PT.exp } : { pv: e(S.pv), ld: e(S.load), im: e(S.grid, (v) => Math.max(0, v)), ex: e(S.grid, (v) => Math.max(0, -v)) };
    this.$('#dayInfo').innerHTML = `<span>${rng} · production <b>${fmtKWh(E.pv)}</b> · conso <b>${fmtKWh(E.ld)}</b> · soutirage ${fmtKWh(E.im)} · injection ${fmtKWh(E.ex)}${pk && pk.w > 0 ? ` · pic ${fmtW(pk.w)}${S.res === 'day' ? ` le ${this._whenLabel(pk.m, false)}` : ` ${d.single ? 'à' : 'le'} ${this._whenLabel(pk.m)}`}` : ''}${ok(fcK) ? ` · prévu ${fmtKWh(fcK)}` : ''}${res}</span><span class="muted">${help}</span>`;
  }

  /* -------- Navigation dans la courbe : zoom, déplacement, sélection -------- */
  _setView(a, b) {
    const T = this._dayTotal();
    let span = clamp(b - a, DAY_MIN_SPAN, T);
    const c = (a + b) / 2;
    a = c - span / 2; b = c + span / 2;
    if (a < 0) { b -= a; a = 0; }
    if (b > T) { a -= b - T; b = T; }
    this.ui.view = { a: Math.max(0, a), b: Math.min(T, b) };
    this._queueDraw();
  }
  _queueDraw() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => { this._raf = null; this._drawDay(); });
  }
  _animView(a, b) {
    cancelAnimationFrame(this._anim);
    const from = { ...this.ui.view }, t0 = performance.now(), dur = matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : 220;
    const step = (t) => {
      const k = dur ? Math.min(1, (t - t0) / dur) : 1, e = 1 - Math.pow(1 - k, 3);
      this._setView(from.a + (a - from.a) * e, from.b + (b - from.b) * e);
      if (k < 1) this._anim = requestAnimationFrame(step);
    };
    this._anim = requestAnimationFrame(step);
  }
  _zoomAt(m, f, anim = false) {
    const { a, b } = this.ui.view;
    const span = clamp((b - a) * f, DAY_MIN_SPAN, this._dayTotal()), r = (m - a) / (b - a);
    const na = m - r * span;
    if (anim) this._animView(na, na + span); else this._setView(na, na + span);
  }
  _minAt(clientX) {
    const svg = this.$('#dayChart svg'), g = this._dayGeo; if (!svg || !g) return 0;
    const r = svg.getBoundingClientRect();
    const px = ((clientX - r.left) * g.w) / r.width;
    return g.a + ((px - g.ml) / g.pw) * (g.b - g.a);
  }
  _pxPerMin() { const svg = this.$('#dayChart svg'), g = this._dayGeo; if (!svg || !g) return 1; return (svg.getBoundingClientRect().width / g.w) * (g.pw / (g.b - g.a)); }
  _navMinAt(clientX) {
    const svg = this.$('#dayNav svg'); if (!svg || !this._day) return 0;
    const r = svg.getBoundingClientRect(), w = this._day.w, ml = DAY_GEO.ml, pw = w - ml - DAY_GEO.mr;
    const T = this._dayTotal();
    return clamp(((((clientX - r.left) * w) / r.width) - ml) / pw * T, 0, T);
  }
  _hint(txt) {
    const h = this.$('#dayHint'); if (!h) return;
    h.textContent = txt; h.classList.add('show');
    clearTimeout(this._hintT); this._hintT = setTimeout(() => h.classList.remove('show'), 1400);
  }
  _dayPointerDown(e) {
    const nav = e.target.closest?.('#dayNav'), wrap = e.target.closest?.('#dayWrap');
    if (!this._day || (!nav && !wrap)) return;
    if (nav) {
      const svg = nav.querySelector('svg'); if (!svg) return;
      const r = svg.getBoundingClientRect(), sc = r.width / this._day.w, ml = DAY_GEO.ml, pw = this._day.w - ml - DAY_GEO.mr;
      const T = this._dayTotal(), { a, b } = this.ui.view, xa = r.left + (ml + (a / T) * pw) * sc, xb = r.left + (ml + (b / T) * pw) * sc;
      const tol = e.pointerType === 'touch' ? 18 : 9, x = e.clientX, full = a <= 0 && b >= T;
      let mode = Math.abs(x - xa) <= tol && !(full && x < xa + 2 && Math.abs(x - xb) < Math.abs(x - xa)) ? 'l' : Math.abs(x - xb) <= tol ? 'r' : x > xa && x < xb && !full ? 'move' : full ? 'brush' : 'move';
      const m = this._navMinAt(x);
      if (mode === 'move' && !(x > xa && x < xb)) { const span = b - a; this._setView(m - span / 2, m + span / 2); }
      this._navDrag = { mode, m0: m, a0: this.ui.view.a, b0: this.ui.view.b };
      try { nav.setPointerCapture(e.pointerId); } catch (err) { /* pointeur synthétique */ }
      e.preventDefault();
      return;
    }
    if (!this._dayGeo) return;
    this._ptrs = this._ptrs || new Map();
    this._ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (e.pointerType === 'touch') {
      if (this._ptrs.size === 2) {
        const [p1, p2] = [...this._ptrs.values()];
        this._pinch = { m1: this._minAt(p1.x), m2: this._minAt(p2.x) };
        try { wrap.setPointerCapture(e.pointerId); } catch (err) { /* pointeur synthétique */ }
        this._hoverDay(null);
      } else {
        const now = Date.now();
        if (this._tap && now - this._tap.t < 320 && Math.abs(this._tap.x - e.clientX) < 30) { this._animView(0, this._dayTotal()); this._tap = null; } else this._tap = { t: now, x: e.clientX };
        this._hoverDay(e);
      }
      return;
    }
    if (e.button !== 0) return;
    try { wrap.setPointerCapture(e.pointerId); } catch (err) { /* pointeur synthétique */ }
    const { a, b } = this.ui.view;
    const T = this._dayTotal();
    this._dayDrag = (b - a < T && !e.shiftKey) ? { kind: 'pan', x0: e.clientX, a0: a, b0: b, ppm: this._pxPerMin() } : { kind: 'brush', m0: clamp(this._minAt(e.clientX), 0, T) };
    if (this._dayDrag.kind === 'pan') wrap.classList.add('panning');
    e.preventDefault();
  }
  _dayPointerMove(e) {
    if (this._navDrag) {
      const D = this._navDrag, m = this._navMinAt(e.clientX), dm = m - D.m0;
      if (D.mode === 'move') { const span = D.b0 - D.a0; let na = clamp(D.a0 + dm, 0, this._dayTotal() - span); this.ui.view = { a: na, b: na + span }; this._queueDraw(); }
      else if (D.mode === 'l') this._setView(Math.min(D.a0 + dm, D.b0 - DAY_MIN_SPAN), D.b0);
      else if (D.mode === 'r') this._setView(D.a0, Math.max(D.b0 + dm, D.a0 + DAY_MIN_SPAN));
      else if (Math.abs(dm) > 3) this._setView(Math.min(D.m0, m), Math.max(D.m0, m));
      return true;
    }
    if (this._ptrs?.has(e.pointerId)) this._ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this._pinch && this._ptrs?.size >= 2) {
      const [p1, p2] = [...this._ptrs.values()], g = this._dayGeo, svg = this.$('#dayChart svg');
      if (!svg) return true;
      const r = svg.getBoundingClientRect(), toPx = (cx) => ((cx - r.left) * g.w) / r.width;
      const x1 = toPx(p1.x), x2 = toPx(p2.x);
      if (Math.abs(x2 - x1) < 20) return true;
      const span = clamp(((this._pinch.m2 - this._pinch.m1) * g.pw) / (x2 - x1), DAY_MIN_SPAN, this._dayTotal());
      const na = this._pinch.m1 - ((x1 - g.ml) / g.pw) * span;
      this._setView(na, na + span);
      return true;
    }
    const D = this._dayDrag;
    if (!D) return false;
    if (D.kind === 'pan') { const dm = (e.clientX - D.x0) / D.ppm; const span = D.b0 - D.a0; const na = clamp(D.a0 - dm, 0, this._dayTotal() - span); this.ui.view = { a: na, b: na + span }; this._queueDraw(); this._hoverDay(null); }
    else { this._daySel = [D.m0, clamp(this._minAt(e.clientX), 0, this._dayTotal())]; this._queueDraw(); }
    return true;
  }
  _dayPointerUp(e) {
    this._ptrs?.delete(e.pointerId);
    if (this._navDrag) { this._navDrag = null; this._sig.day = null; return; }
    if (this._pinch && (this._ptrs?.size || 0) < 2) { this._pinch = null; this._sig.day = null; }
    const D = this._dayDrag;
    if (!D) return;
    this._dayDrag = null;
    this.$('#dayWrap')?.classList.remove('panning');
    if (D.kind === 'brush') {
      const sel = this._daySel; this._daySel = null;
      if (sel && Math.abs(sel[1] - sel[0]) >= 10) this._animView(Math.min(...sel), Math.max(...sel));
      else this._queueDraw();
    }
    this._sig.day = null;
  }
  _dayWheel(e) {
    if (!e.target.closest?.('#dayWrap') || !this._dayGeo) return;
    const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    const dx = e.deltaX * k, dy = e.deltaY * k, { a, b } = this.ui.view;
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      this._zoomAt(this._minAt(e.clientX), Math.exp(clamp(dy, -60, 60) * 0.01));
    } else if (Math.abs(dx) > Math.abs(dy) && b - a < this._dayTotal()) {
      e.preventDefault();
      const span = b - a, na = clamp(a + dx / this._pxPerMin(), 0, this._dayTotal() - span);
      this.ui.view = { a: na, b: na + span }; this._queueDraw();
    } else if (Math.abs(dy) > 2) this._hint(/Mac/i.test(navigator.platform) ? '⌘ + molette ou pincer pour zoomer' : 'Ctrl + molette pour zoomer');
  }
  _dayKey(e) {
    if (!e.target.closest?.('#dayWrap')) return;
    const { a, b } = this.ui.view, span = b - a, c = (a + b) / 2;
    const k = e.key;
    if (k === 'ArrowLeft' || k === 'ArrowRight') { const d = (k === 'ArrowLeft' ? -1 : 1) * span * (e.shiftKey ? 0.5 : 0.15); this._animView(a + d, b + d); }
    else if (k === '+' || k === '=') this._zoomAt(c, 0.5, true);
    else if (k === '-' || k === '_') this._zoomAt(c, 2, true);
    else if (k === '0' || k === 'Escape' || k === 'Home') this._animView(0, this._dayTotal());
    else if (k === 'PageUp' || k === 'PageDown') this.setPeriod(shiftRange(this.period, k === 'PageDown'));
    else return;
    e.preventDefault();
  }

  _hoverDay(e) {
    const tip = this.$('#dayTip'); if (!tip) return;
    const crosses = this.$$('#dayWrap [data-cross]'), dots = this.$('#dayWrap [data-dots]');
    const hide = () => { tip.style.display = 'none'; crosses.forEach((c) => (c.style.display = 'none')); if (dots) dots.innerHTML = ''; };
    const d = this._day, g = this._dayGeo;
    if (!e || !d || !g || this._dayDrag?.kind === 'pan' || this._pinch) return hide();
    const S = d.S, st = S.step || STEP;
    const m = clamp(this._minAt(e.clientX), Math.max(0, g.a), Math.min(d.total - 0.01, g.b - 0.01));
    const i = Math.floor(m / st);
    const past = i < (S.len || 0);
    const mid = i * st + st / 2;
    const fc = d.fc.length ? d.fc.reduce((bb, p) => (Math.abs(p.m - m) < Math.abs(bb.m - m) ? p : bb), d.fc[0]) : null;
    const fcOk = fc && Math.abs(fc.m - m) <= Math.max(60, st / 2);
    if (!past && !fcOk) return hide();
    const xx = g.ml + ((mid - g.a) / (g.b - g.a)) * g.pw;
    crosses.forEach((c) => { c.setAttribute('x1', xx); c.setAttribute('x2', xx); c.style.display = 'block'; });
    const yy = (wv) => g.mt + g.ph - (wv / 1000 / g.ymax) * g.ph;
    const tg = d.tg, gr = S.grid[i];
    const pts = [];
    if (tg.forecast && fcOk) {
      // valeur de la prévision interpolée à la position du curseur
      const L = d.fc, j = L.findIndex((p) => p.m >= mid);
      const p0 = L[Math.max(0, j - 1)], p1 = L[j < 0 ? L.length - 1 : j];
      const fw = p0 && p1 && p1.m !== p0.m ? p0.w + ((p1.w - p0.w) * (mid - p0.m)) / (p1.m - p0.m) : fc.w;
      if (!past || !(tg.pv && ok(S.pv[i]))) pts.push([fw, 'var(--solar)']);
    }
    if (tg.pv && ok(S.pv[i])) pts.push([S.pv[i], 'var(--solar)']);
    if (tg.load && ok(S.load[i])) pts.push([S.load[i], 'var(--home)']);
    if (tg.import && ok(gr) && gr > 0) pts.push([gr, 'var(--gridc)']);
    if (tg.export && ok(gr) && gr < 0) pts.push([-gr, 'var(--gridc)']);
    const pv0 = d.prev && tg.pv ? d.prev[i] : null;
    if (ok(pv0)) pts.push([pv0, 'var(--text-2)']);
    if (dots) dots.innerHTML = pts.map(([v, c]) => `<circle cx="${xx}" cy="${yy(v)}" r="4.5" fill="${c}" stroke="var(--surface)" stroke-width="2"/>`).join('');
    const row = (col, l, v) => `<div class="row"><span><i style="background:${col}"></i>${l}</span><span>${v}</span></div>`;
    let html = `<b>${this._whenLabel(i * st)}${S.res === 'hour' ? ' (moy. horaire)' : S.res === 'day' ? ' (moy. du jour)' : ''}</b>`;
    if (past) html += row('var(--solar)', 'Production', fmtW(S.pv[i]));
    if (d.prev) html += row('var(--text-2)', 'Production (période préc.)', fmtW(pv0));
    if (d.fc.length) html += row('var(--solar)', past ? 'Prévision' : 'Production prévue', fcOk ? `${fmtW(fc.w)}${past ? '' : ' (moy. de l’heure)'}` : '—');
    if (past) {
      html += row('var(--home)', 'Consommation', fmtW(S.load[i]));
      html += row('var(--gridc)', ok(gr) && gr < 0 ? 'Injection' : 'Soutirage', ok(gr) ? fmtW(Math.abs(gr)) : '—');
    }
    if (past && d.soc) html += row('var(--battery)', 'Batterie', `${ok(S.soc[i]) ? fmtPct(S.soc[i]) : '—'}${ok(S.batt[i]) && Math.abs(S.batt[i]) > 20 ? ` · ${S.batt[i] > 0 ? '↓' : '↑'} ${fmtW(Math.abs(S.batt[i]))}` : ''}`);
    tip.innerHTML = html;
    tip.style.display = 'block';
    const wr = this.$('#dayWrap').getBoundingClientRect();
    let left = e.clientX - wr.left + 14;
    if (left + tip.offsetWidth > wr.width) left = e.clientX - wr.left - tip.offsetWidth - 14;
    tip.style.left = `${Math.max(0, left)}px`;
    const top = e.pointerType === 'touch' ? 0 : e.clientY - wr.top - 30;
    tip.style.top = `${clamp(top, 0, Math.max(0, wr.height - tip.offsetHeight))}px`;
  }

  /* ------------------------------ Toiture ------------------------------ */
  renderRoof(s) {
    const el = this.$('#cb-roof');
    const I = this.cfg.install;
    const w = el.clientWidth || 360;
    const P = this.period, now = this.model.now(), today = pIsToday(P, now), live = pIncludesNow(P, now);
    // Partie « période » : rendement, pic et énergie de chaque string
    let yieldP = null, peakP = null, strE = null;
    if (today) { yieldP = s.specYield; peakP = s.peak ? { w: s.peak.w, l: fmtHM(s.peak.m) } : null; }
    else {
      const t = this._periodTotals(s); yieldP = t && !t.err ? t.yield : null;
      const S = this._seriesFor(P);
      if (S && !S.err) {
        const st = S.step || STEP, single = simpleRange(P) === 'day';
        let pk = null; S.pv.forEach((v, i) => { if (ok(v) && (!pk || v > pk.w)) pk = { w: v, m: i * st }; });
        if (S.peak && (!pk || S.peak.w > pk.w)) pk = { w: S.peak.w, m: Math.round((startOfDay(S.peak.t) - S.t0) / P_DAY) * 1440 + minuteOfDay(S.peak.t) };
        if (pk) peakP = { w: pk.w, l: single ? fmtHM(pk.m) : cap1(fmtDate(addDays(S.t0, Math.floor(pk.m / 1440)), { weekday: 'short', day: 'numeric', month: 'short' })) + (S.res === 'day' ? '' : ` ${fmtHM(pk.m % 1440)}`) };
      }
    }
    const kS = this._periodKey(P);
    if (this._strE?.k === kS) strE = this._strE.d;
    else if (!this._strE?.loading || this._strE.k !== kS) {
      this._strE = { k: kS, loading: true };
      this.model.stringEnergy(P).then((d) => { if (this._strE?.k === kS) { this._strE = { k: kS, d }; this._sig.roof = null; this._render(); } }).catch(() => { this._strE = { k: kS, d: null }; });
    }
    const sig = JSON.stringify([w, kS, s.mppts.map((m) => [Math.round(m.w || 0), Math.round(m.v || 0)]), yieldP, peakP, strE]);
    if (sig === this._sig.roof) return;
    this._sig.roof = sig;
    const lbl = today ? 'auj.' : periodShort(P, now);
    const land = I.orientation !== 'portrait';
    const gap = 5;
    let cw = Math.min(land ? 70 : 46, (w - 30 - gap * (I.cols - 1)) / I.cols);
    cw = Math.max(26, cw);
    const ch = land ? cw * 0.62 : cw * 1.6;
    const mpOfStr = (k) => s.mppts.find((m) => m.strIdx.includes(k));
    const cells = I.layout.map((v) => {
      if (v < 0) return `<div class="pnl empty" style="width:${cw}px;height:${ch}px"></div>`;
      const mp = mpOfStr(v), col = I.strings[v]?.color || '#c98500';
      const per = mp && mp.panels && ok(mp.w) ? mp.w / mp.panels : null;
      const k = ok(per) ? clamp(per / I.panel_wp, 0, 1) : 0;
      const bg = `color-mix(in srgb, ${col} ${Math.round(18 + k * 82)}%, #1d2430)`;
      return `<div class="pnl" style="width:${cw}px;height:${ch}px;background-color:${bg}" title="${esc(I.strings[v]?.name)} · ${ok(per) ? fmtW(per) : '—'}">${ok(per) && cw > 40 ? `${nf0.format(per)}<small>W</small>` : ''}</div>`;
    }).join('');
    const firstStr = (m) => (m.strIdx?.length ? Math.min(...m.strIdx) : 99);
    const strs = s.mppts.filter((m) => m.panels > 0 || (m.w || 0) > 20).sort((a, b) => firstStr(a) - firstStr(b) || a.mppt - b.mppt).map((m) => {
      const pct = ok(m.w) && m.wp ? (m.w / m.wp) * 100 : null;
      const vWarn = ok(m.v) && ok(m.w) && m.w > 50 && (m.v < I.mppt_min_v || m.v > I.mppt_max_v);
      const eS = strE?.[m.mppt];
      return `<div class="str"><div class="h"><span><i class="sw" style="background:${m.color}"></i>${esc(m.name)} <span class="muted small">MPPT ${m.mppt} · ${m.panels} pan.</span></span><b>${fmtW(m.w)}</b></div>
        <div class="meter"><div style="width:${ok(pct) ? clamp(pct, 0, 100) : 0}%;background:${m.color}"></div></div>
        <div class="d">${[ok(m.v) ? `${nf0.format(m.v)} V` : '— V', ok(m.a) ? `${nf1.format(m.a)} A` : '— A', ok(pct) ? `${nf0.format(pct)} % de ${fmtW(m.wp)}` : (m.configured ? '' : 'capteurs non configurés'), vWarn ? `<span style="color:var(--serious)">hors plage MPPT (${I.mppt_min_v}–${I.mppt_max_v} V)</span>` : '', ok(eS) ? `<b class="strE">${fmtKWh(eS)}</b>${today ? ' auj.' : ''}` : ''].filter(Boolean).join(' · ')}</div></div>`;
    }).join('');
    el.innerHTML = `<div class="card-head"><h2>Champ PV</h2><span class="muted small">${I.panel_count} × ${I.panel_wp} W · ${nf1.format(s.kwc)} kWc · ${I.orientation}${I.azimuth != null ? ` · az. ${I.azimuth}°` : ''}${I.tilt != null ? ` · ${I.tilt}°` : ''}</span></div>
      <div class="roof-wrap"><div class="roof" style="grid-template-columns:repeat(${I.cols}, ${cw}px)">${cells}</div></div>
      ${live ? '' : '<div class="muted small" style="margin:8px 0 -4px"><span class="livebadge inl">● Direct</span> puissances actuelles des strings</div>'}
      <div class="strs">${strs}</div>
      <div class="stats" style="margin-top:12px">
        <div>${today ? 'Rendement auj.' : 'Rendement'} <b>${ok(yieldP) ? `${(yieldP >= 100 ? nf0 : nf2).format(yieldP)} kWh/kWc` : '—'}</b></div>
        <div>${today ? 'Pic du jour' : 'Pic'} <b>${peakP ? `${fmtW(peakP.w)} ${today ? 'à ' : ''}${esc(peakP.l)}` : '—'}</b></div>
      </div>`;
  }

  /* ------------------------------ Batterie ------------------------------ */
  renderBattery(s) {
    const el = this.$('#cb-battery');
    const c = this.cfg, cap = +c.battery.capacity_kwh || 0, b = s.battery || 0;
    const reserve = +c.battery.reserve_soc || 0;
    const shut = numOf(this.model.hass, this.model.ctlId('battery_shutdown_soc'));
    const floor = ok(shut) ? shut : reserve;
    const sig = JSON.stringify([Math.round(s.soc || 0), Math.round(b / 10), s.battTemp, s.battV, s.today.bc, s.today.bd]);
    if (sig === this._sig.batt) return;
    this._sig.batt = sig;
    let eta = '';
    if (ok(s.soc) && cap) {
      if (b > 30) { const d = fmtDur((((s.soc - floor) / 100) * cap) / (b / 1000)); if (d) eta = `≈ ${d} avant ${nf0.format(floor)} %`; }
      else if (b < -30) { const d = fmtDur((((100 - s.soc) / 100) * cap) / (-b / 1000)); if (d) eta = `Pleine dans ≈ ${d}`; }
    }
    const stored = ok(s.soc) && cap ? (s.soc / 100) * cap : null;
    const cycles = cap ? (s.today.bd || 0) / cap : null;
    const row = (l, v) => `<div>${l} <b>${v}</b></div>`;
    const bms = ['bms_soc', 'bms_voltage', 'bms_current', 'bms_charge_voltage', 'bms_charge_limit', 'bms_discharge_limit', 'bms_temperature', 'bms_cell_min', 'bms_cell_max']
      .filter((k) => this.model.has(k)).map((k) => row(SENS[k].label, fmtNum(this.model.n(k), KIND_UNIT[SENS[k].kind] || ''))).join('');
    el.innerHTML = `<div class="card-head"><h2>Batterie</h2><span class="muted small">${esc(c.battery.model || '')} ${cap ? `${nf1.format(cap)} kWh` : ''}</span></div>
      <div class="batt-top"><div class="batt-big">${ok(s.soc) ? nf0.format(s.soc) : '—'}<span style="font-size:20px;color:var(--text-2)"> %</span></div>
        <div><div>${Math.abs(b) < 20 ? 'Au repos' : b > 0 ? `Décharge · ${fmtW(b)}` : `Charge · ${fmtW(-b)}`}</div><div class="muted small">${eta}</div>
        ${s.battState ? `<div class="muted small">BMS : ${esc(s.battState)}</div>` : ''}</div></div>
      <div class="batt-bar"><div style="width:${ok(s.soc) ? s.soc : 0}%"></div><span class="mk" style="left:${floor}%" title="Arrêt de décharge"></span></div>
      <div class="stats">
        ${row('Stockée', ok(stored) ? `${nf1.format(stored)} / ${nf1.format(cap)} kWh` : '—')}
        ${row('Tension', fmtNum(s.battV, 'V', 1))}
        ${row('Courant', fmtNum(s.battA, 'A', 1))}
        ${row('Température', fmtNum(s.battTemp, '°C', 1))}
        ${row('Chargé auj.', fmtKWh(s.today.bc))}
        ${row('Déchargé auj.', fmtKWh(s.today.bd))}
        ${row('Cycles auj.', ok(cycles) ? nf2.format(cycles) : '—')}
        ${row('Rendement auj.', s.today.bc > 0.2 ? fmtPct((s.today.bd / s.today.bc) * 100) : '—')}
        ${ok(s.battSoh) ? row('Santé (SoH)', fmtPct(s.battSoh)) : ''}${ok(s.battCycles) ? row('Cycles total', nf0.format(s.battCycles)) : ''}
        ${bms}
      </div>`;
  }

  /* ------------------------------ Alertes ------------------------------ */
  renderAlerts(s) {
    const el = this.$('#cb-alerts');
    const bp = `${s.hasBattery ? 'Détectée' : 'Absente'}`;
    const sig = JSON.stringify([s.alerts, s.state, s.hasBattery, s.batteryReason, s.gridConnected, Math.round(s.invTempAC || 0), Math.round(s.invTempDC || 0)]);
    if (sig === this._sig.alerts) return;
    this._sig.alerts = sig;
    const ic = { crit: '!', warn: '!', info: 'i', ok: '✓' };
    const list = s.alerts.length ? s.alerts : [{ level: 'ok', title: 'Tout fonctionne normalement', detail: 'Aucune alarme ni anomalie détectée.' }];
    el.innerHTML = `<h2>État & alertes</h2>
      <div class="statusrow">
        <div>Onduleur<b>${esc(s.state || '—')}</b></div>
        <div>Réseau<b>${s.gridConnected === false ? 'Absent' : s.gridConnected ? 'Présent' : '—'}</b></div>
        <div title="${esc(s.batteryReason)}">Batterie<b>${bp}</b></div>
        <div>Temp. radiateur<b>${fmtNum(s.invTempAC, '°C', 0)}</b></div>
        <div>Temp. DC<b>${fmtNum(s.invTempDC, '°C', 0)}</b></div>
        <div>Pertes<b>${fmtW(s.losses)}</b></div>
      </div>
      ${list.map((a) => `<div class="alert ${a.level}"><span class="ic">${ic[a.level]}</span><div><div>${esc(a.title)}</div>${a.detail ? `<div class="d">${esc(a.detail)}</div>` : ''}</div></div>`).join('')}
      <div class="muted small" style="margin-top:6px">Batterie : ${esc(s.batteryReason)}${this.cfg.battery.mode === 'auto' ? ' (détection auto)' : ''}</div>`;
  }

  /* ------------------------------ Bilan ------------------------------ */
  renderBalance(s) {
    const P = this.period, now = this.model.now();
    const t = this._periodTotals(s);
    const title = pIsToday(P, now) ? 'Bilan du jour' : `Bilan · ${periodShort(P, now)}`;
    const sig = JSON.stringify([this._periodKey(), t, s.hasBattery]);
    if (sig === this._sig.bal) return;
    this._sig.bal = sig;
    const el = this.$('#cb-balance');
    if (!t || t.err) { el.innerHTML = `<h2>${esc(title)}</h2>${t?.err ? `<div class="hint">${esc(t.err)}</div>` : '<div class="empty">Chargement…</div>'}`; return; }
    const hasB = t.live ? s.hasBattery : t.hasBattery;
    const direct = Math.max(0, t.pv - t.bc - t.exp);
    const row = (ttl, total, parts) => {
      parts = parts.filter(Boolean);
      const tot = parts.reduce((x, p) => x + Math.max(0, p.v), 0) || 1;
      return `<div class="bal-row"><div class="t"><span>${ttl}</span><b>${fmtKWh(total)}</b></div>
        <div class="stack">${parts.map((p) => `<div style="flex-grow:${Math.max(0, p.v)};background:${p.c}" title="${p.l} : ${fmtKWh(p.v)}"></div>`).join('')}</div>
        <div class="bal-leg" style="grid-template-columns:repeat(${parts.length},minmax(0,1fr))">${parts.map((p) => `<span><i style="background:${p.c}"></i>${p.l}<b>${nf0.format((Math.max(0, p.v) / tot) * 100)} %</b>${fmtKWh(p.v)}</span>`).join('')}</div></div>`;
    };
    el.innerHTML = `<h2>${esc(cap1(title))}</h2>` +
      row('Où part la production', t.pv, [{ l: 'Consommée', v: direct, c: 'var(--home)' }, hasB && { l: 'Batterie', v: t.bc, c: 'var(--battery)' }, { l: 'Injectée', v: t.exp, c: 'var(--gridc)' }]) +
      row("D'où vient la conso", t.load, [{ l: 'Solaire', v: direct, c: 'var(--solar)' }, hasB && { l: 'Batterie', v: t.bd, c: 'var(--battery)' }, { l: 'Réseau', v: t.imp, c: 'var(--gridc)' }]);
  }

  /* ---------------------------- Historique ---------------------------- */
  async renderHistory(force = false) {
    const el = this.$('#cb-history');
    const P = this.period, mode = this.ui.histMode, cmp = this.compare;
    const w = Math.max(320, el.clientWidth || 700);
    const key = `${this._periodKey()}|${cmp}|${mode}|${w}|${this._root.dataset.theme}`;
    if (!force && key === this._sig.hist && Date.now() - (this._histAt || 0) < 120e3) return;
    this._sig.hist = key; this._histAt = Date.now();
    const tok = (this._histTok = (this._histTok || 0) + 1);
    const head = `<div class="card-head"><h2>Historique</h2>
        <div class="seg">${Object.entries(HIST_MODES).map(([k, v]) => `<button class="${mode === k ? 'on' : ''}" data-act="hm" data-m="${k}">${v.label}</button>`).join('')}</div></div>`;
    if (!el.querySelector('.chart') || !this._histData) el.innerHTML = head + `<div class="empty">Chargement des statistiques…</div>`;
    const grain = energyGrain(P);
    const [data, prev] = await Promise.all([this.model.stats(P, grain), cmp ? this.model.stats(compareRange(P), grain).catch(() => null) : null]);
    if (tok !== this._histTok) return;
    this._histData = data; this._histPrev = prev && !prev.error ? prev : null;
    if (data.error) { el.innerHTML = head + `<div class="hint">${esc(data.error)}</div>`; return; }
    const T = data.totals, PT = this._histPrev ? this._histPrev.totals : null;
    const hasB = data.hasBattery || this._snap?.hasBattery;
    const segs = HIST_MODES[mode].segs.filter(([k]) => hasB || (k !== 'bc' && k !== 'bd'));
    const delta = (a, b, inv = false) => {
      if (!PT || !ok(a) || !ok(b) || b < 0.05) return '';
      const d = ((a - b) / b) * 100;
      if (Math.abs(d) < 0.5) return '';
      const good = inv ? d < 0 : d > 0;
      return `<span class="delta ${good ? 'up' : 'down'}" title="par rapport à la période précédente">${d > 0 ? '+' : ''}${nf0.format(d)} %</span>`;
    };
    const pr = this.model.prices();
    const tot = (l, v, d = '') => `<div>${l}<b>${v}${d}</b></div>`;
    el.innerHTML = head + `
      <div class="hleg">${mode === 'both'
        ? [['▲ Production', HIST_UP], ['▼ Consommation', HIST_DOWN]].map(([t, st]) => `<span class="grp"><b>${t}</b>${st.filter(([k]) => hasB || (k !== 'bc' && k !== 'bd')).map(([, l, c, op]) => `<span><i style="background:${c}${op < 1 ? `;opacity:${op}` : ''}"></i>${l}</span>`).join('')}</span>`).join('')
        : `<span class="grp">${segs.map(([, l, c]) => `<span><i style="background:${c}"></i>${l}</span>`).join('')}</span>`}${PT ? '<span class="grp"><span><i style="background:var(--text-2);opacity:.35"></i>Période précédente</span></span>' : ''}</div>
      <div class="chart" id="histWrap">${histSVG({ w, buckets: data.buckets, mode, hasBattery: hasB, prev: this._histPrev?.buckets })}<div class="tip" id="histTip"></div></div>
      <div class="totals">
        ${tot('Production', fmtKWh(T.pv), delta(T.pv, PT?.pv))}
        ${tot('Consommation', fmtKWh(T.load), delta(T.load, PT?.load, true))}
        ${tot('Soutirage', fmtKWh(T.imp), delta(T.imp, PT?.imp, true))}
        ${tot('Injection', fmtKWh(T.exp), delta(T.exp, PT?.exp))}
        ${tot('Autoconsommation', fmtPct(T.selfCons))}
        ${tot('Autoproduction', fmtPct(T.selfSuff))}
        ${tot('Rendement', ok(T.yield) ? `${nf1.format(T.yield)} kWh/kWc` : '—')}
        ${tot('Gain estimé', fmtMoney(T.avoided + T.revenue, pr.cur))}
      </div>
      <div class="muted small" style="margin-top:8px">Source : ${esc(data.src)} · regroupement ${({ hour: 'par heure', day: 'par jour', month: 'par mois' })[data.R.stat]}${PT ? ' · % comparés à la période précédente' : ''} · coût réseau ${fmtMoney(T.cost, pr.cur)}</div>`;
  }
  _hoverHist(e) {
    const tip = this.$('#histTip'); if (!tip) return;
    const t = e?.target?.closest?.('.bar-hit');
    if (!t || !this._histData?.buckets) { tip.style.display = 'none'; return; }
    const i = +t.dataset.i, b = this._histData.buckets[i];
    if (!b) return;
    const pb = this._histPrev?.buckets?.[i];
    const row = (c, l, v) => `<div class="row"><span><i style="background:${c}"></i>${l}</span><span>${fmtKWh(v)}</span></div>`;
    const hasB = this._histData.hasBattery;
    tip.innerHTML = `<b>${esc(this._histData.R.when(i))}</b>${row('var(--solar)', 'Production', b.pv)}${row('var(--home)', 'Consommation', b.load)}${row('var(--gridc)', 'Soutirage', b.imp)}${row('var(--gridc)', 'Injection', b.exp)}${hasB ? row('var(--battery)', 'Batterie ↑', b.bc) + row('var(--battery)', 'Batterie ↓', b.bd) : ''}
      <div class="row"><span>Autoproduction</span><span>${b.load > 0 ? fmtPct(clamp(((b.load - b.imp) / b.load) * 100, 0, 100)) : '—'}</span></div>
      ${pb ? `<div class="row muted"><span>${esc(this._histPrev.R.when(i))}</span><span></span></div>${row('var(--text-2)', 'Production', pb.pv)}${row('var(--text-2)', 'Consommation', pb.load)}` : ''}`;
    tip.style.display = 'block';
    const wr = this.$('#histWrap').getBoundingClientRect();
    let left = e.clientX - wr.left + 14;
    if (left + tip.offsetWidth > wr.width) left = e.clientX - wr.left - tip.offsetWidth - 14;
    tip.style.left = `${Math.max(0, left)}px`; tip.style.top = '0px';
  }

  /* ------------------------------ Prévision ------------------------------ */
  renderForecast(s) {
    const el = this.$('#cb-forecast');
    const f = s.fc, w = Math.max(260, el.clientWidth || 360);
    const sig = JSON.stringify([w, f.days.map((d) => Math.round(d.kwh * 10)), f.winToday, f.winTomorrow, Math.round(f.remaining * 10 || 0), Math.round(f.now || 0)]);
    if (sig === this._sig.fc) return;
    this._sig.fc = sig;
    if (!f.available) {
      el.innerHTML = `<h2>Prévision</h2><div class="hint">Aucune prévision. Installe <b>Helios Forecast</b> (HACS), puis ajoute-le comme prévision dans <b>Paramètres → Tableaux de bord → Énergie</b> (production solaire → prévision). Tu peux aussi indiquer des capteurs de prévision dans la configuration ⚙.</div>`;
      return;
    }
    const winRow = (label, wn) => wn ? `<div class="win"><span>${label}<br><b>${wn.start}h – ${wn.end}h</b> <span class="muted">≈ ${fmtKWh(wn.kwh)}</span></span><div class="tl"><span style="left:${(wn.start / 24) * 100}%;width:${((wn.end - wn.start) / 24) * 100}%"></span></div></div>` : '';
    el.innerHTML = `<h2>Prévision</h2>
      <div class="fc-top">
        <div>Aujourd'hui<b>${fmtKWh(f.today)}</b>${ok(f.remaining) ? `reste ${fmtKWh(f.remaining)}` : ''}</div>
        <div>Demain<b>${fmtKWh(f.tomorrow)}</b>${ok(f.today) && ok(f.tomorrow) && f.today > 0 ? `${f.tomorrow >= f.today ? '+' : ''}${nf0.format(((f.tomorrow - f.today) / f.today) * 100)} % vs auj.` : ''}</div>
      </div>
      ${f.days.length > 1 ? `<div class="chart" id="fcWrap">${forecastBarsSVG({ w, days: f.days })}<div class="tip" id="fcTip"></div></div>` : ''}
      ${winRow(`Meilleure fenêtre de ${f.hours} h aujourd'hui`, f.winToday)}
      ${winRow(`Meilleure fenêtre de ${f.hours} h demain`, f.winTomorrow)}
      <div class="muted small" style="margin-top:6px">Utile pour caler la programmation des chauffe-eau et des gros appareils.</div>`;
    this._fcDays = f.days;
  }
  _hoverFc(e) {
    const tip = this.$('#fcTip'); if (!tip) return;
    const t = e?.target?.closest?.('.bar-hit');
    if (!t || !this._fcDays) { tip.style.display = 'none'; return; }
    const d = this._fcDays[+t.dataset.i];
    tip.innerHTML = `<b>${cap1(fmtDate(d.date, { weekday: 'long', day: 'numeric', month: 'long' }))}</b><div class="row"><span><i style="background:var(--solar)"></i>Production prévue</span><span>${fmtKWh(d.kwh)}</span></div><div class="row"><span>Rendement</span><span>${this._snap.kwc ? `${nf1.format(d.kwh / this._snap.kwc)} kWh/kWc` : '—'}</span></div>`;
    tip.style.display = 'block';
    const wr = this.$('#fcWrap').getBoundingClientRect();
    let left = e.clientX - wr.left + 12;
    if (left + tip.offsetWidth > wr.width) left = e.clientX - wr.left - tip.offsetWidth - 12;
    tip.style.left = `${Math.max(0, left)}px`; tip.style.top = '0px';
  }

  /* --------------------------- Consommateurs --------------------------- */
  renderLoads(s) {
    const el = this.$('#cb-loads');
    const sig = JSON.stringify([s.loads.map((l) => [l.name, l.on, Math.round(l.w || 0), l.kwh]), Math.round(s.load / 50), Math.round((s.grid || 0) / 50)]);
    if (sig === this._sig.loads) return;
    this._sig.loads = sig;
    const share = ok(s.load) && s.load > 0 ? clamp(((s.load - Math.max(0, s.grid || 0)) / s.load) * 100, 0, 100) : null;
    el.innerHTML = `<div class="card-head"><h2>Consommateurs suivis</h2><span class="muted small">lecture seule</span></div>
      ${s.loads.map((l) => `<div class="load" data-act="more" data-id="${esc(l.power_entity || l.state_entity || '')}" style="cursor:pointer">
        <span class="ic">${icon(l.icon || 'plug', 18)}</span>
        <div class="nm">${esc(l.name)}${l.on != null ? `<span class="pill ${l.on ? 'on' : ''}" style="display:inline">${l.on ? 'En marche' : 'Arrêt'}</span>` : ''}<span>${[l.note, ok(l.kwh) ? `${fmtKWh(l.kwh)} auj.` : null].filter(Boolean).map(esc).join(' · ')}</span></div>
        <div class="w">${fmtW(l.w)}${(l.w || 0) > 20 && ok(share) ? `<div class="muted small">${nf0.format(share)} % solaire</div>` : ''}</div></div>`).join('')}
      <div class="hint">Ces appareils restent pilotés par tes automatisations (programmation horaire) : le panneau affiche leur état, leur puissance et la part couverte par le solaire.</div>`;
  }

  /* ------------------------------ Pilotage ------------------------------ */
  _ctlDefs(s) {
    const sec = {};
    for (const d of CONTROLS) {
      const id = this.model.ctlId(d.key);
      if (!id) continue;
      // Le widget suit le domaine réel de l'entité associée (ex. meter en select sur SG06, en switch ailleurs)
      const dom = domainOf(id);
      const type = CONTROL_DOMAINS[d.type].includes(dom) ? d.type : (Object.entries(CONTROL_DOMAINS).find(([, ds]) => ds.includes(dom))?.[0] || d.type);
      (sec[d.section] = sec[d.section] || []).push({ ...d, type, id });
    }
    for (const x of this.model.cfg.custom_controls || []) {
      if (!x.entity) continue;
      const dom = domainOf(x.entity);
      const type = Object.entries(CONTROL_DOMAINS).find(([, ds]) => ds.includes(dom))?.[0] || 'switch';
      const k = CONTROL_SECTIONS[x.section] ? x.section : 'custom';
      (sec[k] = sec[k] || []).push({ key: `custom:${x.entity}`, label: x.label || entityName(this.model.hass, x.entity), type, id: x.entity, danger: !!x.danger, help: x.help || '' });
    }
    const out = [];
    for (const [k, meta] of Object.entries(CONTROL_SECTIONS)) {
      let list = sec[k] || [];
      if (meta.advanced && !this.cfg.display.show_advanced_controls) continue;
      if (meta.battery && !s.hasBattery) list = list.filter((d) => d.always);
      if (!s.hasBattery) list = list.filter((d) => !d.battery || d.always);
      if (list.length) out.push({ key: k, ...meta, list });
    }
    return out;
  }
  renderControls(s) {
    const el = this.$('#cb-controls');
    const secs = this._ctlDefs(s);
    const hs = this.model.hass.states;
    const locked = !!this.model.cfg.display.controls_locked;
    const sig = JSON.stringify([secs.map((x) => [x.key, x.list.map((d) => [d.id, hs[d.id]?.state, this._pending.has(d.id)])]), this.ui.ctlTab, el.clientWidth > 600, locked]);
    const active = this.shadowRoot.activeElement;
    if (sig === this._sig.ctl) return;
    if (active && el.contains(active) && ['SELECT', 'INPUT'].includes(active.tagName)) return;
    this._sig.ctl = sig;
    if (!secs.length) {
      el.innerHTML = `<h2>Pilotage onduleur</h2><div class="hint">Aucune commande configurée. Ouvre la configuration ⚙ → <b>Pilotage</b> et lance la détection automatique (entités ha-solarman), ou associe tes propres entités.</div>`;
      return;
    }
    if (!secs.some((x) => x.key === this.ui.ctlTab)) this.ui.ctlTab = secs[0].key;
    const cur = secs.find((x) => x.key === this.ui.ctlTab);
    let body = '';
    if (cur.key === 'tou') body = this._touHTML(cur.list);
    else body = cur.list.map((d) => this._ctlRow(d)).join('');
    el.innerHTML = `<div class="card-head"><h2>Pilotage onduleur</h2>${locked ? '<span class="badge danger">🔒 lecture seule</span>' : ''}${!s.hasBattery ? '<span class="muted small">Sections batterie masquées (pas de batterie)</span>' : ''}</div>
      ${locked ? `<div class="hint" id="ctl-locked" style="margin:0 0 10px">Le pilotage est <b>verrouillé</b> : les réglages de l'onduleur sont affichés, mais aucune commande n'est envoyée.
        Avant de le déverrouiller, vérifie que les valeurs lues correspondent à l'écran de l'onduleur (le SG06LP1 n'est pas encore confirmé par ha-solarman, une écriture dans un mauvais registre peut dérégler l'onduleur).
        <div style="margin-top:8px"><button class="btn" data-act="settings" data-tab="controls">Déverrouiller dans la configuration</button></div></div>` : ''}
      <div class="tabs" role="tablist">${secs.map((x) => `<button role="tab" class="${x.key === cur.key ? 'on' : ''}" data-act="ctab" data-t="${x.key}">${esc(x.label)}</button>`).join('')}</div>
      <div>${body}</div>`;
  }
  _ctlRow(d) {
    const st = this.model.hass.states[d.id];
    const na = !st || BAD_STATES.has(st.state);
    const pend = this._pending.has(d.id);
    const a = st?.attributes || {};
    const dis = na || pend || this.model.cfg.display.controls_locked ? 'disabled' : '';
    const data = `data-act="ctl" data-id="${esc(d.id)}" data-type="${d.type}" data-key="${esc(d.key)}"`;
    let w = '';
    if (d.type === 'select') w = `<select ${data} ${dis}>${(a.options || []).map((o) => `<option ${o === st?.state ? 'selected' : ''}>${esc(o)}</option>`).join('')}${st && !(a.options || []).includes(st.state) ? `<option selected>${esc(st.state)}</option>` : ''}</select>`;
    else if (d.type === 'number') {
      const min = a.min ?? 0, max = a.max ?? 100, step = a.step ?? 1, unit = a.unit_of_measurement || '';
      w = `${max - min <= 1000 && max - min > 0 ? `<input type="range" ${data} min="${min}" max="${max}" step="${step}" value="${esc(st?.state)}" ${dis} aria-label="${esc(d.label)}">` : ''}<input type="number" ${data} min="${min}" max="${max}" step="${step}" value="${esc(st?.state)}" ${dis}><span class="unit">${esc(unit)}</span>`;
    } else if (d.type === 'switch') w = `<button class="tog ${st?.state === 'on' ? 'on' : ''}" ${data} aria-pressed="${st?.state === 'on'}" aria-label="${esc(d.label)}" ${dis}></button>`;
    else if (d.type === 'time') w = `<input type="time" ${data} value="${esc((st?.state || '').slice(0, 5))}" ${dis}>`;
    else if (d.type === 'datetime') w = `<span class="muted small">${st && !na ? esc(new Date(st.state).toLocaleString('fr-FR')) : '—'}</span><button class="btn" ${data} ${dis}>Synchroniser</button>`;
    else w = `<button class="btn" ${data} ${dis}>Exécuter</button>`;
    return `<div class="ctl ${pend ? 'pending' : ''} ${na ? 'na' : ''}"><div class="lb">${esc(d.label)}${d.danger ? '<span class="badge danger">sensible</span>' : ''}${na ? '<span class="badge">indisponible</span>' : ''}${d.help ? `<span class="hp">${esc(d.help)}</span>` : ''}</div><div class="w">${w}</div></div>`;
  }
  _touHTML(list) {
    const by = Object.fromEntries(list.map((d) => [d.key, d]));
    const hs = this.model.hass.states;
    const top = list.filter((d) => !d.prog).map((d) => this._ctlRow(d)).join('');
    const progs = [1, 2, 3, 4, 5, 6].map((p) => {
      const g = (f) => by[`program_${p}_${f}`];
      const t = g('time') ? hs[g('time').id]?.state : null;
      const [hh, mm] = String(t || '').split(':').map(Number);
      return { p, g, m: ok(hh) ? hh * 60 + (mm || 0) : null, soc: g('soc') ? hs[g('soc').id]?.state : null, power: g('power') ? hs[g('power').id]?.state : null, ch: g('charging') ? hs[g('charging').id]?.state : null };
    }).filter((x) => x.g('time') || x.g('soc') || x.g('power') || x.g('charging'));
    if (!progs.length) return top;
    const sorted = progs.filter((x) => x.m != null).slice().sort((a, b) => a.m - b.m);
    const col = (ch) => (/both/i.test(ch) ? 'var(--accent)' : /grid/i.test(ch) ? 'var(--gridc)' : /gen/i.test(ch) ? 'var(--gen)' : 'var(--battery)');
    let tl = '';
    if (sorted.length) {
      const segs = [];
      if (sorted[0].m > 0) segs.push({ ...sorted[sorted.length - 1], from: 0, to: sorted[0].m });
      sorted.forEach((x, k) => segs.push({ ...x, from: x.m, to: k + 1 < sorted.length ? sorted[k + 1].m : 1440 }));
      tl = `<div class="tou-tl">${segs.filter((x) => x.to > x.from).map((x) => `<div style="flex:${x.to - x.from};background:${col(x.ch)}" title="Plage ${x.p} : ${fmtHM(x.from)}–${fmtHM(x.to)} · SoC ${x.soc ?? '—'} % · ${x.ch || ''}"><b>P${x.p} · ${x.soc ?? '—'} %</b>${x.to - x.from >= 150 ? `<span>${x.ch && !/disabled/i.test(x.ch) ? `charge ${esc(x.ch)}` : 'pas de charge'}</span>` : ''}</div>`).join('')}</div>
        <div class="tou-axis"><span>0h</span><span>6h</span><span>12h</span><span>18h</span><span>24h</span></div>`;
    }
    const cell = (d, kind) => {
      if (!d) return '<td class="muted">—</td>';
      const st = hs[d.id], a = st?.attributes || {}, dis = !st || this._pending.has(d.id) || this.model.cfg.display.controls_locked ? 'disabled' : '';
      const data = `data-act="ctl" data-id="${esc(d.id)}" data-type="${d.type}" data-key="${esc(d.key)}"`;
      if (kind === 'time') return `<td><input type="time" ${data} value="${esc((st?.state || '').slice(0, 5))}" ${dis}></td>`;
      if (kind === 'select') return `<td><select ${data} ${dis}>${(a.options || []).map((o) => `<option ${o === st?.state ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></td>`;
      return `<td><input type="number" ${data} min="${a.min ?? 0}" max="${a.max ?? 100}" step="${a.step ?? 1}" value="${esc(st?.state)}" ${dis}></td>`;
    };
    const lead = /lead/i.test(this.model.ctlSt('battery_control_mode')?.state || '');
    return `${top}
      <div class="hint">Pendant chaque plage, la batterie ne descend pas sous le <b>SoC</b> indiqué ; si la charge est sur <b>Grid</b> (ou <b>Generator</b>), elle est rechargée jusqu'à ce SoC, dans la limite de la <b>puissance</b> indiquée. Une plage dure jusqu'au début de la suivante.</div>
      ${tl}
      <table class="tou-table"><thead><tr><th>Plage</th><th>Début</th><th>Puissance (W)</th><th>SoC (%)</th><th>Charge</th>${lead ? '<th>Tension (V)</th>' : ''}</tr></thead>
      <tbody>${progs.map((x) => `<tr><td><b>P${x.p}</b></td>${cell(x.g('time'), 'time')}${cell(x.g('power'), 'number')}${cell(x.g('soc'), 'number')}${cell(x.g('charging'), 'select')}${lead ? cell(x.g('voltage'), 'number') : ''}</tr>`).join('')}</tbody></table>`;
  }
  async _applyCtl(elm) {
    if (this.model.cfg.display.controls_locked) { this.toast('Pilotage verrouillé : déverrouille-le dans ⚙ → Pilotage.', true); return; }
    const id = elm.dataset.id, type = elm.dataset.type, key = elm.dataset.key;
    const def = CTL[key] || { label: entityName(this.model.hass, id), danger: (this.model.cfg.custom_controls || []).find((x) => x.entity === id)?.danger };
    let value;
    if (type === 'switch') value = !elm.classList.contains('on');
    else if (type === 'number') value = Number(elm.value);
    else value = elm.value;
    const st = this.model.hass.states[id];
    if (type === 'number' && st?.attributes) {
      const { min, max } = st.attributes;
      if ((ok(min) && value < min) || (ok(max) && value > max)) { this.toast(`Valeur hors limites (${min} – ${max})`, true); this._sig.ctl = null; this._render(); return; }
    }
    const shown = type === 'switch' ? (value ? 'activer' : 'désactiver') : type === 'datetime' ? 'synchroniser avec l’heure de HA' : type === 'button' ? 'exécuter' : `régler sur « ${value}${st?.attributes?.unit_of_measurement ? ` ${st.attributes.unit_of_measurement}` : ''} »`;
    if (def.danger && this.cfg.display.confirm_controls) {
      const okk = await this._confirm(`${def.label}`, `Tu vas ${shown} ce réglage sensible de l’onduleur (${id}). Une erreur peut couper la production ou l’alimentation de secours.`);
      if (!okk) { this._sig.ctl = null; this._render(); return; }
    }
    const dom = domainOf(id);
    const H = this._hass();
    this._pending.set(id, Date.now());
    this._sig.ctl = null; this._render();
    try {
      if (type === 'select') await H.callService(dom, 'select_option', { entity_id: id, option: value });
      else if (type === 'number') await H.callService(dom, 'set_value', { entity_id: id, value });
      else if (type === 'switch') await H.callService('homeassistant', value ? 'turn_on' : 'turn_off', { entity_id: id });
      else if (type === 'time') {
        const t = value.length === 5 ? `${value}:00` : value;
        if (dom === 'input_datetime') await H.callService('input_datetime', 'set_datetime', { entity_id: id, time: t });
        else await H.callService('time', 'set_value', { entity_id: id, time: t });
      } else if (type === 'datetime') {
        if (dom === 'input_datetime') {
          const d = new Date(), p2 = (n) => String(n).padStart(2, '0');
          const localDT = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
          await H.callService('input_datetime', 'set_datetime', { entity_id: id, datetime: localDT });
        } else await H.callService('datetime', 'set_value', { entity_id: id, datetime: new Date().toISOString() });
      } else if (dom === 'script') await H.callService('script', 'turn_on', { entity_id: id });
      else await H.callService(dom, 'press', { entity_id: id });
      this.toast(`${def.label} : commande envoyée`);
    } catch (e) {
      this.toast(`Échec : ${e?.message || e?.code || e}`, true);
    } finally {
      setTimeout(() => { this._pending.delete(id); this._sig.ctl = null; this._render(); }, 1200);
    }
  }
  _confirm(title, text) {
    return new Promise((res) => {
      const o = document.createElement('div');
      o.className = 'overlay';
      o.innerHTML = `<div class="dialog small" role="alertdialog" aria-modal="true"><div class="dlg-head"><h3>${esc(title)}</h3></div>
        <div style="padding:16px 18px;font-size:13.5px;line-height:1.5;color:var(--text-2)">${esc(text)}</div>
        <div class="dlg-foot"><button class="btn" data-r="0">Annuler</button><button class="btn danger" data-r="1">Confirmer</button></div></div>`;
      o.addEventListener('click', (e) => { const b = e.target.closest('[data-r]'); if (b || e.target === o) { o.remove(); res(b?.dataset.r === '1'); } });
      this._root.appendChild(o);
      o.querySelector('[data-r="0"]').focus();
    });
  }

  /* ------------------------------ Capteurs ------------------------------ */
  renderSensors() {
    const el = this.$('#cb-sensors');
    const H = this.model.hass;
    const groups = {};
    const fmtVal = (ref, kind, unitOverride) => {
      const r = readRef(H, ref);
      if (!r || r.missing) return { v: 'introuvable', na: true };
      if (BAD_STATES.has(r.state)) return { v: 'indisponible', na: true };
      if (kind === 'binary') return { v: ['on', 'true'].includes(r.state) ? 'Oui' : 'Non' };
      const n = parseFloat(r.state);
      if (kind === 'text' || Number.isNaN(n)) return { v: r.state };
      const unit = unitOverride || r.unit || KIND_UNIT[kind] || '';
      return { v: fmtNum(n, unit, Math.abs(n) >= 100 ? 0 : Math.abs(n) >= 10 ? 1 : 2) };
    };
    let total = 0, missing = 0;
    const noBatt = !this._snap?.hasBattery;
    for (const s of SENSORS) {
      if (s.mppt > this.cfg.install.mppt_count) continue;
      if (noBatt && ['battery', 'bms'].includes(s.group)) continue;
      const ref = this.model.cfg.entities[s.key];
      if (!ref) { missing++; continue; }
      const g = (groups[s.group] = groups[s.group] || []);
      g.push({ label: s.label, ref, ...fmtVal(ref, s.kind, s.unit) });
      total++;
    }
    for (const x of this.model.cfg.extra_sensors || []) {
      if (!x.entity) continue;
      const k = SENSOR_GROUPS[x.group] ? x.group : 'extra';
      (groups[k] = groups[k] || []).push({ label: x.label || entityName(H, x.entity), ref: x.entity, ...fmtVal(x.entity, 'auto', x.unit) });
      total++;
    }
    const sig = JSON.stringify(groups);
    if (sig === this._sig.sens) return;
    this._sig.sens = sig;
    const names = { ...SENSOR_GROUPS, extra: 'Autres capteurs' };
    el.innerHTML = `<div class="card-head"><h2>Tous les capteurs</h2><span class="muted small">${total} capteurs · ${missing} non configurés${!this._demo ? ' · clic = détail HA' : ''}</span></div>
      ${total ? `<div class="sgroups">${Object.keys(names).filter((k) => groups[k]).map((k) => `<div class="sgroup"><h3><span>${names[k]}</span><span>${groups[k].length}</span></h3>
        ${groups[k].map((r) => `<div class="srow" data-act="more" data-id="${esc(r.ref.split('|')[0])}" title="${esc(r.ref)}" style="cursor:pointer"><span>${esc(r.label)}</span><b class="${r.na ? 'na' : ''}">${esc(r.v)}</b></div>`).join('')}</div>`).join('')}</div>`
        : '<div class="hint">Aucun capteur configuré : ouvre la configuration ⚙ → <b>Capteurs</b> → <b>Détecter automatiquement</b>.</div>'}`;
  }

  /* ------------------------------ Évènements ------------------------------ */
  _bindEvents() {
    const R = this.shadowRoot;
    R.addEventListener('click', (e) => {
      const t = e.target.closest('[data-act]');
      if (!t || t.disabled) return;
      const act = t.dataset.act;
      if (act === 'menu') this.dispatchEvent(new Event('hass-toggle-menu', { bubbles: true, composed: true }));
      else if (act === 'settings') this.openSettings(t.dataset.tab);
      else if (act === 'reload-update') this._reloadForUpdate();
      else if (act === 'goto-alerts') this.$('#card-alerts')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      else if (act === 'tg') { const k = t.dataset.k; this.ui.series[k] = !this.ui.series[k]; this._sig.day = null; this._render(); }
      else if (act.startsWith('pb-')) this._pbClick(t);
      else if (act === 'day-zoom') { const T = this._dayTotal(), { a, b } = this.ui.view, c = b - a < T || !ok(this._day?.minute) ? (a + b) / 2 : clamp(this._day.minute, 0, T); if (t.dataset.z === 'reset') this._animView(0, T); else this._zoomAt(c, t.dataset.z === 'in' ? 0.5 : 2, true); }
      else if (act === 'hm') { this.ui.histMode = t.dataset.m; this.renderHistory(true); }
      else if (act === 'ctab') { this.ui.ctlTab = t.dataset.t; this._sig.ctl = null; this._render(); }
      else if (act === 'ctl' && t.tagName === 'BUTTON') this._applyCtl(t);
      else if (act === 'more' && t.dataset.id && !this._demo) this.dispatchEvent(new CustomEvent('hass-more-info', { detail: { entityId: t.dataset.id }, bubbles: true, composed: true }));
      else if (this._onSettingsClick) this._onSettingsClick(e, t);
    });
    R.addEventListener('change', (e) => {
      const t = e.target;
      if (t.dataset?.act === 'ctl' && t.tagName !== 'BUTTON') this._applyCtl(t);
      else if (t.dataset?.act === 'demo-batt') { this.cfg.general.demo_battery = t.checked; this._demoHass.setBattery(t.checked); this.model.statsCache.clear(); this.model.tick(true); this._sig = {}; this._render(); }
    });
    R.addEventListener('input', (e) => {
      const t = e.target;
      if (t.dataset?.act === 'demo-min') {
        this.ui.demoMinute = Number(t.value);
        this.$('#dmo').textContent = fmtHM(this.ui.demoMinute);
        this._demoHass.minute = this.ui.demoMinute;
      this._demoHass.setStrings(this.cfg.install);
        this._demoHass.compute(); this.model.setHass(this._demoHass.hass);
        clearTimeout(this._dmT); this._dmT = setTimeout(() => { this.model.statsCache.clear(); this.model.tick(true); }, 250);
        this._sig.day = null;
        this._render();
      } else if (t.dataset?.act === 'ctl' && t.type === 'range') {
        const n = t.parentElement.querySelector('input[type=number]'); if (n) n.value = t.value;
      }
    });
    R.addEventListener('toggle', (e) => { if (e.target.id === 'dayTable') this.ui.dayTable = e.target.open; }, true);
    R.addEventListener('pointerdown', (e) => this._dayPointerDown(e));
    R.addEventListener('pointerup', (e) => this._dayPointerUp(e));
    R.addEventListener('pointercancel', (e) => { this._ptrs?.delete(e.pointerId); this._pinch = null; this._navDrag = null; if (this._dayDrag) this._dayPointerUp(e); this._hoverDay(null); });
    R.addEventListener('wheel', (e) => this._dayWheel(e), { passive: false });
    R.addEventListener('dblclick', (e) => { if (e.target.closest?.('#dayWrap, #dayNav')) this._animView(0, this._dayTotal()); });
    R.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && (this._pick || this._pbMenu)) { this._pick = null; this._pbMenu = false; this._renderBar(); this.$('#pbar .pb-date')?.focus(); e.preventDefault(); return; }
      this._dayKey(e);
    });
    R.addEventListener('pointermove', (e) => {
      if (this._dayPointerMove(e)) return;
      if (e.target.closest?.('#dayWrap')) this._hoverDay(e); else this._hoverDay(null);
      if (e.target.closest?.('#histWrap')) this._hoverHist(e); else this._hoverHist(null);
      if (e.target.closest?.('#fcWrap')) this._hoverFc(e); else this._hoverFc(null);
    });
    this.addEventListener('pointerleave', () => { this._hoverDay(null); this._hoverHist(null); this._hoverFc(null); });
  }
}
/* ======================================================================
 * Bandeau de période en bas de page, identique à celui du tableau Énergie de HA :
 * [calendrier + libellé] … [Maintenant] [‹] [›] [⋮]
 * Le sélecteur propose les mêmes raccourcis que HA et un calendrier de plage
 * (Annuler / Sélectionner). Le menu ⋮ contient « Comparer les données » et
 * « Télécharger les données ».
 * ==================================================================== */
const PERIOD_STORE_KEYS = ['energy-default-period-_energy_energy', 'solar-panel-default-period'];
const LIVE_CARDS = ['flow', 'battery', 'alerts', 'controls', 'loads', 'sensors', 'forecast'];
/* Période commune à toutes les instances de la page : dans un dashboard fait de plusieurs cartes
   « section », un seul bandeau (section « period ») pilote toutes les cartes, comme le tableau Énergie. */
const PERIOD_SHARED = (window.__solarPanelPeriod = window.__solarPanelPeriod || { period: null, compare: false, bus: new EventTarget() });
const PB_ICON = {
  cal: '<rect x="-10" y="-9" width="20" height="19" rx="3"/><path d="M-10,-3 H10 M-5,-12 V-6 M5,-12 V-6"/><rect x="2" y="2" width="4" height="4" rx="1" fill="currentColor" stroke="none"/>',
  dots: '<circle cx="0" cy="-7" r="1.6" fill="currentColor"/><circle r="1.6" fill="currentColor"/><circle cx="0" cy="7" r="1.6" fill="currentColor"/>',
  prev: '<path d="M4,-8 L-4,0 L4,8"/>',
  next: '<path d="M-4,-8 L4,0 L-4,8"/>',
  now: '<path d="M-11,1 L0,-9 L11,1"/><path d="M-7,-2 V10 H-1"/><circle cx="5" cy="6" r="5"/><path d="M5,3.5 V6 L7,7.5"/>',
  chkOn: '<rect x="-9" y="-9" width="18" height="18" rx="3"/><path d="M-5,0 L-1.5,4 L5.5,-4"/>',
  chkOff: '<rect x="-9" y="-9" width="18" height="18" rx="3"/>',
  dl: '<path d="M0,-10 V5 M-6,-1 L0,5 L6,-1 M-10,10 H10"/>',
};
const pbIcon = (n, size = 20) => `<svg width="${size}" height="${size}" viewBox="-14 -14 28 28" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PB_ICON[n]}</svg>`;

Object.assign(SolarPanel.prototype, {
  /* Période au démarrage : le dernier raccourci mémorisé (partagé avec le tableau Énergie de HA). */
  _initPeriod() {
    let key = null;
    try { for (const k of PERIOD_STORE_KEYS) { const v = localStorage.getItem(k); if (v && PERIOD_PRESETS.some(([p]) => p === v)) { key = v; break; } } } catch (e) { /* stockage indisponible */ }
    if (!key) key = 'today'; // comme HA : « Aujourd'hui » tant qu'aucun raccourci n'a été choisi
    if (!PERIOD_SHARED.period) { PERIOD_SHARED.period = presetRange(key, this.model.now()); PERIOD_SHARED.follow = pIsToday(PERIOD_SHARED.period, this.model.now()); }
    this.period = { ...PERIOD_SHARED.period };
    this.compare = PERIOD_SHARED.compare;
    this.ui.view = { a: 0, b: pDays(this.period) * 1440 };
    if (!this._periodSub) {
      this._periodSub = () => {
        const P = PERIOD_SHARED.period;
        if (this._periodKey(P) !== this._periodKey()) this._applyPeriod(P);
        if (this.compare !== PERIOD_SHARED.compare) { this.compare = PERIOD_SHARED.compare; for (const k of ['day', 'hist', 'kpis']) this._sig[k] = null; this._render(); this._renderBar(); }
      };
      PERIOD_SHARED.bus.addEventListener('change', this._periodSub);
    }
  },
  /* Carte de dashboard (élément créé par une carte Lovelace qui hérite du panneau) */
  _isCard() { return !!this._cardConfig; },
  /* Le bandeau s'affiche dans le panneau, ou dans la seule carte « section: period » d'un dashboard. */
  _barOwner() { return !this._isCard() || this._cardConfig.section === 'period' || this._cardConfig.period_bar === true; },
  _storePreset(k) {
    try { for (const s of PERIOD_STORE_KEYS) localStorage.setItem(s, k); } catch (e) { /* stockage indisponible */ }
  },
  _periodKey(P = this.period) { return `${P.start.getTime()}|${P.end.getTime()}`; },

  setPeriod(P) {
    if (!P || this._periodKey(P) === this._periodKey()) { this._renderBar(); return; }
    PERIOD_SHARED.period = { start: new Date(P.start), end: new Date(P.end) };
    PERIOD_SHARED.follow = pIsToday(P, this.model.now());
    this._applyPeriod(PERIOD_SHARED.period);
    PERIOD_SHARED.bus.dispatchEvent(new Event('change'));
  },
  /* Comme le tableau Énergie de HA : si « Aujourd'hui » est affiché, on passe au nouveau jour une heure après minuit
     (les statistiques de la dernière heure sont alors compilées). Une autre période choisie ne bouge pas. */
  _followToday() {
    const now = this.model.now(), P = PERIOD_SHARED.period;
    if (this._demo || !PERIOD_SHARED.follow || !P || +now < +pEndEx(P) + 3600e3) return;
    this.setPeriod(presetRange('today', now));
  },
  _applyPeriod(P) {
    this.period = { start: new Date(P.start), end: new Date(P.end) };
    this.ui.view = { a: 0, b: pDays(this.period) * 1440 };
    this._dayData = null; this._daySel = null; this._hoverDay?.(null);
    for (const k of ['day', 'hist', 'kpis', 'bal', 'roof']) this._sig[k] = null;
    this._root?.classList.toggle('past', !pIncludesNow(this.period, this.model.now()));
    this._renderBar();
    this._render();
  },

  /* ------------------------------ Bandeau ------------------------------ */
  _renderBar() {
    const el = this.$('#pbar'); if (!el || !this.period) return;
    if (!this._barOwner()) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    el.classList.toggle('incard', this._isCard());
    const L = periodLabel(this.period, this.model.now());
    const narrow = this._narrowBar();
    const menu = this._pbMenu ? `<div class="pb-menu" role="menu">
        ${narrow ? `<button role="menuitem" data-act="pb-now">${pbIcon('now', 20)}Maintenant</button>` : ''}
        <button role="menuitemcheckbox" aria-checked="${this.compare}" data-act="pb-compare">${pbIcon(this.compare ? 'chkOn' : 'chkOff', 20)}Comparer les données</button>
        <button role="menuitem" data-act="pb-csv">${pbIcon('dl', 20)}Télécharger les données</button>
      </div>` : '';
    el.innerHTML = `${this._pbMenu || this._pick ? `<div class="pb-backdrop ${this._pick ? 'dim' : ''}" data-act="pb-close"></div>` : ''}
      <div class="pb-in">
        <button class="pb-date" data-act="pb-open" aria-haspopup="dialog" aria-label="Choisir la période : ${esc(L.title)} ${esc(L.sub)}">
          <span class="pb-cal">${pbIcon('cal', 22)}</span>
          <span class="pb-t"><b>${esc(L.title)}</b>${L.sub ? `<small>${esc(L.sub)}</small>` : ''}</span>
          ${this._pbLoading ? '<span class="pb-spin" aria-label="Chargement"></span>' : ''}
        </button>
        <div class="pb-acts">
          ${narrow ? '' : '<button class="pb-now" data-act="pb-now">Maintenant</button>'}
          <button class="pb-ib" data-act="pb-prev" aria-label="Précédent" title="Précédent">${pbIcon('prev', 20)}</button>
          <button class="pb-ib" data-act="pb-next" aria-label="Suivant" title="Suivant">${pbIcon('next', 20)}</button>
          <button class="pb-ib" data-act="pb-menu" aria-label="Plus d’options" aria-haspopup="menu" aria-expanded="${!!this._pbMenu}">${pbIcon('dots', 20)}</button>
        </div>
        ${menu}
        ${this._pick ? this._pickerHTML(narrow) : ''}
      </div>`;
    if (this._isCard()) requestAnimationFrame(() => this._avoidOverlay());
  },
  _narrowBar() { return (this.clientWidth || 1000) < 600 || this._narrow; },

  /* Dans un dashboard, une barre fixe (navigation maison, etc.) peut recouvrir le pied de vue :
     le bandeau remonte alors juste au-dessus. On sonde la position « au repos » du bandeau. */
  _avoidOverlay() {
    if (!this._isCard() || !this._barOwner() || !this.isConnected) return;
    const inn = this.$('#pbar .pb-in'); if (!inn) return;
    const cur = parseFloat(this.style.marginBottom) || 0;
    const r = inn.getBoundingClientRect();
    if (!r.width) return;
    const restBottom = r.bottom + cur, y = restBottom - 6, x = r.left + r.width / 2;
    const deepAt = () => {
      let root = document, el = null;
      for (let i = 0; i < 25; i++) {
        const e = root.elementFromPoint?.(x, y);
        if (!e || e === el) break;
        el = e;
        if (e.shadowRoot && e.shadowRoot !== root) root = e.shadowRoot; else break;
      }
      return el;
    };
    const up = (n) => n.parentNode || n.host || null;
    const anc = new Set(); for (let n = up(this); n; n = up(n)) anc.add(n); // conteneurs de la carte (pied de vue…)
    let el = deepAt(), mine = !el || anc.has(el), fixed = null;
    if (!mine)
    for (let n = el; n; n = up(n)) {
      if (n === this) { mine = true; break; }
      if (anc.has(n)) break;
      if (!fixed && n.nodeType === 1 && getComputedStyle(n).position === 'fixed') fixed = n;
    }
    let m = 0;
    if (!mine && fixed) {
      const fr = fixed.getBoundingClientRect();
      if (fr.top < restBottom && fr.bottom > restBottom - r.height) m = Math.ceil(restBottom - fr.top + 8);
    } else if (mine) m = 0;
    else m = cur; // élément non fixe au-dessus (défilement en cours) : on ne bouge pas
    if (Math.abs(m - cur) > 1) this.style.marginBottom = m ? `${m}px` : '';
  },

  /* --------------------------- Sélecteur de dates --------------------------- */
  _pickerHTML(narrow) {
    const p = this._pick, m = p.month, now = this.model.now();
    const first = new Date(m.getFullYear(), m.getMonth(), 1), off = (first.getDay() + 6) % 7;
    const s = p.start && startOfDay(p.start), e = p.end && startOfDay(p.end), today = dayKey(now);
    const cells = [];
    for (let i = 0; i < 42; i++) {
      const d = addDays(first, i - off);
      if (i >= 35 && d.getMonth() !== m.getMonth()) break;
      const k = dayKey(d);
      const cls = ['pb-d'];
      if (d.getMonth() !== m.getMonth()) cls.push('out');
      if (k === today) cls.push('today');
      const inR = s && e && d >= s && d <= e;
      if (inR) cls.push('in');
      if (s && k === dayKey(s)) cls.push('s');
      if ((e && k === dayKey(e)) || (s && !e && k === dayKey(s))) cls.push('e');
      cells.push(`<button class="${cls.join(' ')}" data-act="pb-day" data-d="${k}" aria-pressed="${!!(inR || (s && k === dayKey(s)))}" aria-label="${esc(fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}"><span>${d.getDate()}</span></button>`);
    }
    const presets = PERIOD_PRESETS.map(([k, l]) => `<button class="pb-pre" data-act="pb-preset" data-k="${k}">${l}</button>`).join('');
    return `<div class="pb-pop ${narrow ? 'narrow' : ''}" role="dialog" aria-label="Choisir une période">
      <div class="pb-body">
        <div class="pb-presets">${presets}</div>
        <div class="pb-calbox">
          <div class="pb-calh">
            <button class="pb-ib" data-act="pb-m" data-d="-1" aria-label="Mois précédent">${pbIcon('prev', 18)}</button>
            <b>${esc(fmtDate(m, { month: 'long', year: 'numeric' }))}</b>
            <button class="pb-ib" data-act="pb-mtoday" aria-label="Revenir au mois en cours" title="Mois en cours">${pbIcon('cal', 18)}</button>
            <button class="pb-ib" data-act="pb-m" data-d="1" aria-label="Mois suivant">${pbIcon('next', 18)}</button>
          </div>
          <div class="pb-grid">${['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((x) => `<span class="pb-wd">${x}</span>`).join('')}${cells.join('')}</div>
        </div>
      </div>
      <div class="pb-foot"><button class="pb-txt" data-act="pb-close">Annuler</button><button class="pb-ok" data-act="pb-apply" ${p.start ? '' : 'disabled'}>Sélectionner</button></div>
    </div>`;
  },

  _pbClick(t) {
    const a = t.dataset.act;
    if (a === 'pb-open') { this._pbMenu = false; this._pick = { start: this.period.start, end: this.period.end, month: pStartOfMonth(this.period.end) }; }
    else if (a === 'pb-close') { this._pick = null; this._pbMenu = false; }
    else if (a === 'pb-menu') { this._pick = null; this._pbMenu = !this._pbMenu; }
    else if (a === 'pb-prev' || a === 'pb-next') { this._pbMenu = false; return this.setPeriod(shiftRange(this.period, a === 'pb-next')); }
    else if (a === 'pb-now') {
      this._pbMenu = false;
      try { if (localStorage.getItem(PERIOD_STORE_KEYS[0]) === 'yesterday') this._storePreset('today'); } catch (e) { /* rien */ }
      return this.setPeriod(nowRange(this.period, this.model.now()));
    }
    else if (a === 'pb-compare') { this.compare = !this.compare; PERIOD_SHARED.compare = this.compare; this._pbMenu = false; for (const k of ['day', 'hist', 'kpis']) this._sig[k] = null; this._render(); PERIOD_SHARED.bus.dispatchEvent(new Event('change')); }
    else if (a === 'pb-csv') { this._pbMenu = false; this._downloadCSV(); }
    else if (a === 'pb-preset') { const k = t.dataset.k; this._storePreset(k); this._pick = null; return this.setPeriod(presetRange(k, this.model.now())); }
    else if (a === 'pb-m') { const m = this._pick.month; this._pick.month = new Date(m.getFullYear(), m.getMonth() + Number(t.dataset.d), 1); }
    else if (a === 'pb-mtoday') { this._pick.month = pStartOfMonth(this.model.now()); }
    else if (a === 'pb-day') {
      const [y, mo, d] = t.dataset.d.split('-').map(Number), day = new Date(y, mo - 1, d), p = this._pick;
      if (!p.start || p.end) { p.start = day; p.end = null; }
      else if (day < startOfDay(p.start)) { p.end = startOfDay(p.start); p.start = day; }
      else p.end = day;
      if (day.getMonth() !== p.month.getMonth()) p.month = pStartOfMonth(day);
    }
    else if (a === 'pb-apply') {
      const p = this._pick; if (!p?.start) return;
      this._pick = null;
      return this.setPeriod({ start: startOfDay(p.start), end: pEndOfDay(p.end || p.start) });
    }
    this._renderBar();
    if (a === 'pb-open' || a === 'pb-menu') this.$('#pbar .pb-pop .pb-pre, #pbar .pb-menu button')?.focus();
  },

  /* ------------------- Téléchargement des données (CSV) ------------------- */
  async _downloadCSV() {
    const data = await this.model.stats(this.period);
    if (data.error) { this.toast(data.error, true); return; }
    const f = (v) => (ok(v) ? (Math.round(v * 1000) / 1000).toString() : '');
    const head = ['periode', 'production_kwh', 'consommation_kwh', 'autoconsommee_kwh', 'soutirage_kwh', 'injection_kwh', 'batterie_charge_kwh', 'batterie_decharge_kwh'];
    const rows = data.buckets.map((b, i) => {
      const t = data.R.starts[i];
      const when = data.R.stat === 'hour' ? `${isoDate(t)} ${String(t.getHours()).padStart(2, '0')}:00` : data.R.stat === 'day' ? isoDate(t) : `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`;
      return [when, f(b.pv), f(b.load), f(b.direct), f(b.imp), f(b.exp), f(b.bc), f(b.bd)].join(',');
    });
    const csv = [head.join(','), ...rows].join('\n');
    const name = `solar-panel_${isoDate(this.period.start)}_${isoDate(this.period.end)}.csv`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = name;
    this.shadowRoot.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    this._lastCSV = { name, csv };
  },
});
/* ======================================================================
 * Popup de configuration (100 % des réglages)
 * ==================================================================== */
const SETTINGS_TABS = [
  ['general', 'Général', 'gear'], ['install', 'Installation', 'sun'], ['battery', 'Batterie', 'battery'],
  ['sensors', 'Capteurs', 'bolt'], ['energy', 'Énergie & tarifs', 'grid'], ['forecast', 'Prévision', 'clock'],
  ['controls', 'Pilotage', 'mode'], ['loads', 'Consommateurs', 'heater'], ['display', 'Affichage & alertes', 'custom'],
  ['backup', 'Sauvegarde', 'inverter'],
];
const DEYE_INSTALL = {
  inverter_model: 'Deye SUN-8K-SG06LP1-EU-BM3', inverter_ac_w: 8000, inverter_pv_max_w: 12800, inverter_pv_access_w: 16000,
  mppt_count: 3, mppt_min_v: 150, mppt_max_v: 425, max_dc_v: 500, startup_v: 125, mppt_max_a: 36,
  mppt_currents: [36, 18, 18], mppt_strings_max: [2, 1, 1], battery_v_min: 40, battery_v_max: 60, battery_max_a: 185,
};

Object.assign(SolarPanel.prototype, {
  openSettings(tab) {
    this._draft = clone(this.cfg);
    this._stab = tab || this._stab || 'general';
    const o = document.createElement('div');
    o.className = 'overlay';
    o.innerHTML = `<div class="dialog" role="dialog" aria-modal="true" aria-label="Configuration">
      <div class="dlg-head">${icon('gear', 20)}<h3>Configuration du tableau de bord solaire</h3><button class="btn icon" data-sa="close" aria-label="Fermer">✕</button></div>
      <div class="dlg-body"><nav class="dlg-nav"></nav><div class="dlg-main"></div></div>
      <div class="dlg-foot"><span class="msg" id="sMsg"></span><button class="btn" data-sa="close">Annuler</button><button class="btn primary" data-sa="save">Enregistrer</button></div>
      ${this._datalists()}
    </div>`;
    this._sov = o;
    this._root.appendChild(o);
    o.addEventListener('click', (e) => this._sClick(e));
    o.addEventListener('input', (e) => this._sInput(e, false));
    o.addEventListener('change', (e) => this._sInput(e, true));
    o.addEventListener('keydown', (e) => { if (e.key === 'Escape') this._sClose(); });
    this._sRender();
  },
  _sHass() { return this._realHass || this._demoHass?.hass; },
  _datalists() {
    const H = this._sHass();
    const ids = Object.keys(H?.states || {}).sort();
    const groups = {
      sensor: ['sensor', 'binary_sensor', 'input_number', 'number'], select: CONTROL_DOMAINS.select, number: CONTROL_DOMAINS.number,
      switch: [...CONTROL_DOMAINS.switch, 'water_heater', 'climate', 'light', 'fan'], time: CONTROL_DOMAINS.time, datetime: CONTROL_DOMAINS.datetime,
      button: CONTROL_DOMAINS.button, any: null,
    };
    return Object.entries(groups).map(([k, doms]) => `<datalist id="dl-${k}">${ids.filter((id) => !doms || doms.includes(domainOf(id))).map((id) => `<option value="${esc(id)}">${esc(((n) => (n === id ? '' : n))(entityName(H, id)))}</option>`).join('')}</datalist>`).join('');
  },
  _sClose() { this._sov?.remove(); this._sov = null; this._draft = null; },
  _sRender() {
    const o = this._sov; if (!o) return;
    o.querySelector('.dlg-nav').innerHTML = SETTINGS_TABS.map(([k, l, ic]) => `<button class="${k === this._stab ? 'on' : ''}" data-sa="tab" data-t="${k}">${icon(ic, 16)}${l}</button>`).join('');
    const main = o.querySelector('.dlg-main');
    const st = main.scrollTop;
    main.innerHTML = this[`_s_${this._stab}`]();
    main.scrollTop = st;
  },

  /* ---------------------------- Champs ---------------------------- */
  _f(label, path, type = 'text', o = {}) {
    const v = getPath(this._draft, path);
    const attrs = `data-path="${path}" data-type="${type}" ${o.rr ? 'data-rr="1"' : ''}`;
    let input;
    if (type === 'bool') return `<label class="chk"><input type="checkbox" ${attrs} ${v ? 'checked' : ''}>${label}</label>${o.hp ? `<div class="fld"><span class="hp">${o.hp}</span></div>` : ''}`;
    if (type === 'select') input = `<select ${attrs}>${o.opts.map(([k, l]) => `<option value="${esc(k)}" ${String(v) === String(k) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    else if (type === 'color') input = `<input type="color" ${attrs} value="${esc(v || '#c98500')}" style="height:34px;padding:2px">`;
    else if (type === 'num') input = `<input type="number" ${attrs} value="${esc(v ?? '')}" ${o.step ? `step="${o.step}"` : 'step="any"'} ${o.min != null ? `min="${o.min}"` : ''} ${o.max != null ? `max="${o.max}"` : ''}>`;
    else if (type === 'ent') input = `<input type="text" ${attrs} list="dl-${o.dl || 'any'}" value="${esc(v || '')}" placeholder="${esc(o.ph || 'entity_id')}" spellcheck="false" autocomplete="off">`;
    else input = `<input type="text" ${attrs} value="${esc(v ?? '')}" placeholder="${esc(o.ph || '')}">`;
    return `<label class="fld">${label}${input}${o.hp ? `<span class="hp">${o.hp}</span>` : ''}</label>`;
  },
  _entStatus(ref, kind) {
    if (!ref) return '<span class="st none">—</span>';
    const H = this._sHass();
    const r = readRef(H, ref);
    if (!r || r.missing) return '<span class="st bad">⚠ introuvable</span>';
    if (BAD_STATES.has(r.state)) return '<span class="st bad">indisponible</span>';
    const n = parseFloat(r.state);
    const sc = UNIT_SCALE[kind]?.[r.unit];
    const v = Number.isNaN(n) || kind === 'text' ? r.state : kind === 'power' && sc ? fmtW(n * sc) : kind === 'energy' && sc ? fmtKWh(n * sc) : fmtNum(n, r.unit || KIND_UNIT[kind] || '');
    return `<span class="st okv" title="${esc(r.state)}">${esc(String(v).slice(0, 28))}</span>`;
  },
  _eRow(label, path, dl, kind, sub = '') {
    const v = getPath(this._draft, path) || '';
    return `<div class="erow"><div class="lb">${esc(label)}${sub ? `<small>${esc(sub)}</small>` : ''}</div>
      <input type="text" data-path="${path}" data-type="ent" data-kind="${kind || ''}" list="dl-${dl}" value="${esc(v)}" placeholder="non utilisé" spellcheck="false" autocomplete="off">
      <span data-st="${path}">${this._entStatus(v, kind)}</span></div>`;
  },
  _fs(title, body, desc = '', extra = '') { return `<div class="fs"><h4><span>${title}</span>${extra}</h4>${desc ? `<p>${desc}</p>` : ''}${body}</div>`; },

  /* ---------------------------- Onglets ---------------------------- */
  _s_general() {
    const scope = this.store.scope === 'system' ? 'partagée entre tous les utilisateurs HA' : this.store.scope === 'user' ? 'propre à ton utilisateur HA' : 'pas encore enregistrée (valeurs par défaut / YAML)';
    return this._fs('Général', `<div class="grid2">
        ${this._f('Titre du panneau', 'general.title')}
        ${this._f('Thème', 'general.theme', 'select', { opts: [['auto', 'Automatique (thème HA)'], ['dark', 'Sombre'], ['light', 'Clair']] })}
        ${this._f('Rafraîchissement historique (s)', 'general.history_refresh_s', 'num', { min: 30 })}
        ${this._f('Rafraîchissement prévision (s)', 'general.forecast_refresh_s', 'num', { min: 60 })}
      </div>`) +
      this._fs('Mode démo', `<div class="grid2">${this._f('Activer le mode démo (données simulées)', 'general.demo', 'bool')}${this._f('Simuler une batterie', 'general.demo_battery', 'bool')}</div>`,
        'La démo imite un Deye remonté par ha-solarman (entités <code>inverter_*</code>) avec tes réglages d’installation. Tes associations d’entités réelles sont conservées et réutilisées dès que tu désactives la démo.') +
      this._fs('Stockage', `<div class="hint">Configuration ${scope}. Elle est enregistrée dans Home Assistant (stockage du frontend) : rien à éditer en YAML.</div>`);
  },
  _s_install() {
    const I = this._draft.install;
    const mppts = Array.from({ length: +I.mppt_count || 1 }, (_, i) => [i + 1, `MPPT ${i + 1}`]);
    const strings = I.strings.map((s, k) => `<div class="listrow" style="grid-template-columns: 1fr 130px 70px auto">
        ${this._f('Nom', `install.strings.${k}.name`)}
        ${this._f('Entrée', `install.strings.${k}.mppt`, 'select', { opts: mppts, rr: true })}
        ${this._f('Couleur', `install.strings.${k}.color`, 'color', { rr: true })}
        <button class="btn" data-sa="list-del" data-list="install.strings" data-i="${k}" ${I.strings.length <= 1 ? 'disabled' : ''}>Supprimer</button></div>`).join('');
    const cells = I.layout.map((v, i) => {
      const s = I.strings[v];
      return `<button data-sa="cell" data-i="${i}" class="${v < 0 ? 'empty' : ''}" style="${s ? `background:${s.color}` : ''}" title="Cliquer pour changer de string">${v < 0 ? 'vide' : `S${v + 1}`}</button>`;
    }).join('');
    return this._fs('Onduleur', `<div class="grid3">
        ${this._f('Modèle', 'install.inverter_model')}
        ${this._f('Puissance AC nominale (W)', 'install.inverter_ac_w', 'num')}
        ${this._f('Puissance PV max en entrée (W)', 'install.inverter_pv_max_w', 'num')}
        ${this._f('Puissance PV raccordable (W)', 'install.inverter_pv_access_w', 'num')}
        ${this._f('Nombre de MPPT', 'install.mppt_count', 'select', { opts: [[1, '1'], [2, '2'], [3, '3'], [4, '4']], rr: true })}
        ${this._f('Plage MPPT min (V)', 'install.mppt_min_v', 'num')}
        ${this._f('Plage MPPT max (V)', 'install.mppt_max_v', 'num')}
        ${this._f('Tension DC max (V)', 'install.max_dc_v', 'num')}
        ${this._f('Tension de démarrage (V)', 'install.startup_v', 'num')}
        ${this._f('Batterie : tension min (V)', 'install.battery_v_min', 'num')}
        ${this._f('Batterie : tension max (V)', 'install.battery_v_max', 'num')}
      </div>
      <div class="grid3" style="margin-top:12px">${Array.from({ length: +I.mppt_count || 1 }, (_, k) => `<div class="listrow" style="grid-template-columns:1fr 1fr;margin:0">
        ${this._f(`MPPT ${k + 1} : courant max (A)`, `install.mppt_currents.${k}`, 'num', { rr: true })}
        ${this._f(`MPPT ${k + 1} : strings max`, `install.mppt_strings_max.${k}`, 'num', { rr: true, min: 1, max: 4 })}</div>`).join('')}</div>`,
      'Valeurs de la fiche technique Deye SUN-8K-SG06LP1-EU-BM3 : 3 MPPT (2 + 1 + 1 strings, 36 / 18 / 18 A), 12,8 kW PV max en entrée (16 kW raccordables), 500 V max, plage MPPT 150–425 V, démarrage 125 V, batterie 40–60 V / 185 A.',
      `<button class="btn" data-sa="reset-deye">Valeurs Deye 8K SG06 BM3</button>`) +
      this._fs('Panneaux', `<div class="grid3">
        ${this._f('Modèle', 'install.panel_model', 'text', { ph: 'ex. 500 W bifacial' })}
        ${this._f('Puissance crête (Wc)', 'install.panel_wp', 'num', { rr: true })}
        ${this._f('Vmp (V)', 'install.panel_vmp', 'num', { rr: true, hp: 'fiche du panneau, pour les contrôles' })}
        ${this._f('Voc (V)', 'install.panel_voc', 'num', { rr: true })}
        ${this._f('Imp (A)', 'install.panel_imp', 'num', { rr: true })}
        ${this._f('Coef. temp. Voc (%/°C)', 'install.panel_temp_coef_voc', 'num', { rr: true, step: 0.01 })}
      </div>`) +
      this._fs('Disposition sur le toit', `<div class="grid3">
        ${this._f('Rangées', 'install.rows', 'num', { rr: true, min: 1, max: 12 })}
        ${this._f('Colonnes', 'install.cols', 'num', { rr: true, min: 1, max: 16 })}
        ${this._f('Pose', 'install.orientation', 'select', { opts: [['paysage', 'Paysage'], ['portrait', 'Portrait']], rr: true })}
        ${this._f('Azimut (°, 180 = sud)', 'install.azimuth', 'num')}
        ${this._f('Inclinaison (°)', 'install.tilt', 'num')}
      </div>
      <div style="display:flex;gap:18px;flex-wrap:wrap;align-items:flex-start;margin-top:12px">
        <div class="roof-edit" style="grid-template-columns:repeat(${I.cols}, 56px)">${cells}</div>
        <div style="display:flex;flex-direction:column;gap:8px">
          <button class="btn" data-sa="roof-split">Répartir par rangées</button>
          <button class="btn" data-sa="roof-all">Tout sur le string 1</button>
          <span class="muted small">Clic sur un panneau : change de string<br>(puis « vide »). ${I.layout.filter((v) => v >= 0).length} panneaux · ${nf1.format((I.layout.filter((v) => v >= 0).length * I.panel_wp) / 1000)} kWc</span>
        </div>
      </div>`) +
      this._fs('Strings', strings + `<button class="btn" data-sa="list-add" data-list="install.strings">+ Ajouter un string</button>`,
        'Les panneaux d’un string sont en série. Sur le Deye 8K SG06, le MPPT 1 accepte 2 strings en parallèle (36 A), les MPPT 2 et 3 un string chacun (18 A). Avec 2 strings identiques, les mettre sur les MPPT 2 et 3 garde un suivi séparé de chaque string et laisse le MPPT 1 libre pour une extension.') +
      this._fs('Contrôles de compatibilité', this._installChecks());
  },
  _installChecks() {
    const I = this._draft.install;
    const out = [];
    const c = (state, txt) => out.push(`<div class="check ${state}">${txt}</div>`);
    const n = I.layout.filter((v) => v >= 0).length, wc = n * I.panel_wp;
    c(wc <= I.inverter_pv_max_w ? 'ok' : 'bad', `Puissance crête ${fmtW(wc)} pour ${fmtW(I.inverter_pv_max_w)} max en entrée PV (ratio DC/AC ${nf2.format(wc / (I.inverter_ac_w || 1))}).`);
    for (let m = 1; m <= I.mppt_count; m++) {
      const strs = I.strings.map((s, k) => ({ ...s, k })).filter((s) => Number(s.mppt) === m);
      if (!strs.length) { c('na', `MPPT ${m} : aucun string.`); continue; }
      const maxS = I.mppt_strings_max?.[m - 1] ?? 2, maxA = I.mppt_currents?.[m - 1] ?? I.mppt_max_a;
      if (strs.length > maxS) c('bad', `MPPT ${m} : ${strs.length} strings, cette entrée en accepte ${maxS}.`);
      const counts = strs.map((s) => I.layout.filter((v) => v === s.k).length);
      if (new Set(counts).size > 1) c('bad', `MPPT ${m} : strings de longueurs différentes (${counts.join(' / ')} panneaux) en parallèle.`);
      const np = counts[0];
      if (I.panel_vmp > 0) {
        const vmp = np * I.panel_vmp;
        c(vmp >= I.mppt_min_v && vmp <= I.mppt_max_v ? 'ok' : 'bad', `MPPT ${m} : Vmp ≈ ${nf0.format(vmp)} V (plage MPPT ${I.mppt_min_v}–${I.mppt_max_v} V).`);
      }
      if (I.panel_voc > 0) {
        const vocCold = np * I.panel_voc * (1 + ((I.panel_temp_coef_voc || -0.27) * (-10 - 25)) / 100);
        c(vocCold <= I.max_dc_v ? 'ok' : 'bad', `MPPT ${m} : Voc à −10 °C ≈ ${nf0.format(vocCold)} V (max ${I.max_dc_v} V).`);
      }
      if (I.panel_imp > 0) {
        const a = strs.length * I.panel_imp;
        c(a <= maxA ? 'ok' : 'bad', `MPPT ${m} : courant ≈ ${nf1.format(a)} A (max ${maxA} A).`);
      }
    }
    if (!(I.panel_vmp > 0 && I.panel_voc > 0)) c('na', 'Renseigne Vmp et Voc du panneau pour vérifier les tensions de string.');
    return out.join('');
  },
  _s_battery() {
    const s = this._snap;
    return this._fs('Présence de la batterie', `<div class="grid2">
        ${this._f('Batterie', 'battery.mode', 'select', { opts: [['auto', 'Détection automatique'], ['on', 'Toujours présente'], ['off', 'Pas de batterie']] })}
        <div class="fld">État actuel<div class="hint" style="margin:0">${s?.hasBattery ? '✓ Détectée' : '✗ Non détectée'} — ${esc(s?.batteryReason || '')}</div></div>
      </div>`, 'En automatique, la batterie est considérée présente si sa tension dépasse 30 V (plage Deye 40–60 V), si une puissance batterie est mesurée, et absente si l’onduleur est en mode « No Battery ». Sans batterie, toutes les cartes, nœuds et commandes batterie disparaissent.') +
      this._fs('Caractéristiques', `<div class="grid2">
        ${this._f('Modèle', 'battery.model', 'text', { ph: 'ex. Pylontech US5000' })}
        ${this._f('Capacité utile (kWh)', 'battery.capacity_kwh', 'num', { step: 0.1 })}
        ${this._f('Tension nominale (V)', 'battery.nominal_v', 'num', { step: 0.1 })}
        ${this._f('Réserve affichée (SoC %)', 'battery.reserve_soc', 'num', { hp: 'Repère sur la courbe ; le seuil réel vient de « Arrêt de la décharge » s’il est configuré.' })}
      </div>`) +
      this._fs('Capteurs batterie', ['battery_soc', 'battery_power', 'battery_voltage', 'battery_current', 'battery_temperature', 'battery_state', 'battery_soh', 'battery_cycles']
        .map((k) => this._eRow(SENS[k].label, `entities.${k}`, 'sensor', SENS[k].kind)).join(''), 'Les autres capteurs (BMS, compteurs) sont dans l’onglet Capteurs.');
  },
  _detectBar() {
    const p = this._draft.detect.prefix;
    return `<div class="grid3" style="align-items:end">
      ${this._f('Préfixe des entités ha-solarman', 'detect.prefix', 'text', { ph: 'ex. inverter_', hp: 'Partie entre le domaine et le nom : sensor.<b>inverter_</b>pv1_power' })}
      <button class="btn" data-sa="detect-prefix">Trouver le préfixe</button>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn primary" data-sa="detect">Détecter automatiquement</button><button class="btn" data-sa="detect-all" title="Remplace aussi les champs déjà remplis">Tout re-détecter</button></div>
    </div>${p == null || p === '' ? '<div class="muted small" style="margin-top:6px">Astuce : clique « Trouver le préfixe », puis « Détecter automatiquement ».</div>' : ''}`;
  },
  _s_sensors() {
    const D = this._draft;
    const groups = Object.entries(SENSOR_GROUPS).map(([g, label]) => {
      const rows = SENSORS.filter((s) => s.group === g && !(s.mppt > D.install.mppt_count))
        .map((s) => this._eRow(s.label, `entities.${s.key}`, 'sensor', s.kind, s.sfx[0] ? `…${s.sfx[0]}` : ''));
      return this._fs(label, rows.join(''), g === 'bms' ? 'Avec ha-solarman, les données BMS sont des attributs de l’entité batterie : saisis par ex. <code>sensor.inverter_battery|Battery BMS SOC</code>.' : g === 'total' ? 'Compteurs cumulés (total_increasing) : utilisés pour l’historique si tu ne passes pas par le tableau Énergie.' : '');
    }).join('');
    const extras = D.extra_sensors.map((x, k) => `<div class="listrow" style="grid-template-columns: 2fr 1.4fr 1.2fr 0.6fr auto">
      ${this._f('Entité', `extra_sensors.${k}.entity`, 'ent', { dl: 'sensor' })}${this._f('Libellé', `extra_sensors.${k}.label`)}
      ${this._f('Groupe', `extra_sensors.${k}.group`, 'select', { opts: [['extra', 'Autres'], ...Object.entries(SENSOR_GROUPS)] })}${this._f('Unité', `extra_sensors.${k}.unit`)}
      <button class="btn" data-sa="list-del" data-list="extra_sensors" data-i="${k}">✕</button></div>`).join('');
    return this._fs('Détection automatique', this._detectBar(), 'Remplit tous les capteurs et commandes à partir des noms d’entités de l’intégration ha-solarman (profil deye_hybrid). Tout reste modifiable ensuite, et n’importe quelle entité HA peut être utilisée (syntaxe <code>entity_id|attribut</code> pour un attribut).') +
      this._fs('Conventions de signe', `<div class="grid3">
        ${this._f('Mesure réseau utilisée', 'sign.grid_source', 'select', { opts: [['grid', 'Mesure onduleur (Grid Power)'], ['ct', 'CT externe (External Power)']] })}
        ${this._f('Capteur réseau positif quand…', 'sign.grid_positive', 'select', { opts: [['import', 'on soutire (import)'], ['export', 'on injecte (export)']] })}
        ${this._f('Capteur batterie positif quand…', 'sign.battery_positive', 'select', { opts: [['discharge', 'elle se décharge'], ['charge', 'elle se charge']] })}
      </div>`, 'Vérifie sur la carte Flux : de jour avec du surplus, le réseau doit afficher « Injection ».') +
      groups + this._fs('Capteurs supplémentaires', extras + `<button class="btn" data-sa="list-add" data-list="extra_sensors">+ Ajouter un capteur</button>`, 'Affichés dans la carte « Tous les capteurs ».');
  },
  _s_energy() {
    const ep = this.model.ep;
    const sum = ep ? `<div class="check ${ep.hasSolar ? 'ok' : 'na'}">Production solaire : ${ep.pv.map(esc).join(', ') || 'non configurée'}</div>
      <div class="check ${ep.hasGrid ? 'ok' : 'na'}">Réseau : ${[...ep.imp, ...ep.exp].map(esc).join(', ') || 'non configuré'}</div>
      <div class="check ${ep.hasBattery ? 'ok' : 'na'}">Batterie : ${[...ep.bc, ...ep.bd].map(esc).join(', ') || 'non configurée'}</div>
      <div class="check ${ep.fcEntries.length ? 'ok' : 'na'}">Prévision liée à la production : ${ep.fcEntries.length ? `${ep.fcEntries.length} source(s)` : 'aucune'}</div>
      <div class="check ${ok(ep.priceImport) || ep.priceImportEntity ? 'ok' : 'na'}">Prix d’achat : ${ep.priceImportEntity ? esc(ep.priceImportEntity) : ok(ep.priceImport) ? `${nf3.format(ep.priceImport)} /kWh` : 'non défini'}</div>`
      : '<div class="check bad">Préférences du tableau Énergie illisibles (droits ou version de HA).</div>';
    return this._fs('Tableau Énergie de Home Assistant', `${sum}
        <div class="grid2" style="margin-top:12px">
          ${this._f('Source de l’historique', 'energy.source', 'select', { opts: [['energy', 'Tableau Énergie (recommandé)'], ['entities', 'Compteurs cumulés de l’onglet Capteurs']] })}
          <div>${this._f('Utiliser la puissance solaire déclarée dans le tableau Énergie si aucun capteur PV n’est défini', 'energy.pv_power_from_energy', 'bool')}</div>
        </div>
        <div style="margin-top:12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><button class="btn" data-sa="push-energy">Ajouter mes compteurs Deye au tableau Énergie</button><span class="muted small">Ajoute production, soutirage, injection${this._snap?.hasBattery ? ' et batterie' : ''} (compteurs « total_* ») s’ils n’y sont pas. Enregistre d’abord la configuration.</span></div>`,
      'L’historique (jour, semaine, mois, année), les coûts et la prévision s’appuient sur le tableau Énergie : même source de vérité que le reste de HA.') +
      this._fs('Tarifs', `<div class="grid3">
        ${this._f('Source des prix', 'tariffs.mode', 'select', { opts: [['energy', 'Tableau Énergie (sinon prix fixes)'], ['fixed', 'Prix fixes'], ['entity', 'Entités (ex. tarif Tempo / HP-HC)']] })}
        ${this._f('Devise', 'tariffs.currency', 'text')}
        <span></span>
        ${this._f('Prix d’achat (/kWh)', 'tariffs.import_price', 'num', { step: 0.0001 })}
        ${this._f('Prix de revente (/kWh)', 'tariffs.export_price', 'num', { step: 0.0001 })}
        <span></span>
        ${this._f('Entité prix d’achat', 'tariffs.import_entity', 'ent', { dl: 'sensor' })}
        ${this._f('Entité prix de revente', 'tariffs.export_entity', 'ent', { dl: 'sensor' })}
      </div>`, 'Utilisés pour le gain du jour et les totaux de l’historique (le prix courant est appliqué à toute la période).');
  },
  _s_forecast() {
    const f = this._snap?.fc;
    return this._fs('Source de prévision', `<div class="grid2">
        ${this._f('Source', 'forecast.source', 'select', { opts: [['energy', 'Prévision du tableau Énergie (Helios Forecast, Forecast.Solar…)'], ['entities', 'Capteurs uniquement'], ['none', 'Aucune']] })}
        ${this._f('Durée de la fenêtre optimale (h)', 'forecast.window_h', 'num', { min: 1, max: 12, hp: 'ex. durée de chauffe d’un chauffe-eau' })}
      </div><div class="hint">${f?.available ? `✓ Prévision disponible : ${fmtKWh(f.today)} aujourd’hui, ${fmtKWh(f.tomorrow)} demain.` : 'Aucune prévision reçue pour l’instant.'}</div>`,
      'Helios Forecast est un fournisseur natif de prévision pour le tableau Énergie : ajoute-le à ta production solaire dans Paramètres → Tableaux de bord → Énergie, il sera lu ici automatiquement (courbe horaire et 7 jours).') +
      this._fs('Capteurs de prévision (optionnels, prioritaires)', `<div class="grid2">
        ${this._f('Puissance prévue maintenant', 'forecast.now_entity', 'ent', { dl: 'sensor' })}
        ${this._f('Énergie restante aujourd’hui', 'forecast.remaining_entity', 'ent', { dl: 'sensor' })}
        ${this._f('Énergie prévue aujourd’hui', 'forecast.today_entity', 'ent', { dl: 'sensor' })}
        ${this._f('Énergie prévue demain', 'forecast.tomorrow_entity', 'ent', { dl: 'sensor' })}
      </div>`, 'Par ex. les capteurs créés par Helios Forecast (puissance maintenant, énergie restante, énergie par jour).');
  },
  _s_controls() {
    const D = this._draft;
    const secs = Object.entries(CONTROL_SECTIONS).filter(([k]) => k !== 'custom').map(([k, meta]) => {
      const rows = CONTROLS.filter((c) => c.section === k).map((c) => this._eRow(c.label, `controls.${c.key}`, c.type, 'text', `${CONTROL_DOMAINS[c.type][0]} · …${c.sfx[0] || '(appareil)'}`));
      return this._fs(meta.label, rows.join(''), k === 'grid' ? 'Paramètres de protection réseau : à ne modifier qu’en connaissance de cause (installateur). Affichés seulement si « commandes installateur » est coché.' : k === 'tou' ? 'Les 6 plages horaires du Deye (début, puissance, SoC, mode de charge). Le panneau affiche une frise et un tableau éditable.' : meta.battery ? 'Masqué automatiquement s’il n’y a pas de batterie.' : '');
    }).join('');
    const custom = D.custom_controls.map((x, k) => `<div class="listrow" style="grid-template-columns: 2fr 1.5fr 1.2fr auto auto">
      ${this._f('Entité', `custom_controls.${k}.entity`, 'ent', { dl: 'any' })}${this._f('Libellé', `custom_controls.${k}.label`)}
      ${this._f('Section', `custom_controls.${k}.section`, 'select', { opts: Object.entries(CONTROL_SECTIONS).map(([s, m]) => [s, m.label]) })}
      ${this._f('Sensible', `custom_controls.${k}.danger`, 'bool')}
      <button class="btn" data-sa="list-del" data-list="custom_controls" data-i="${k}">✕</button></div>`).join('');
    return this._fs('Détection automatique', this._detectBar()) +
      this._fs('Verrouillage', this._f('Pilotage verrouillé (lecture seule : aucune commande envoyée à l’onduleur)', 'display.controls_locked', 'bool'),
        'Activé par défaut. Ne déverrouille qu’après avoir vérifié, onduleur en service, que les valeurs lues par le panneau correspondent à l’écran de l’onduleur : le SG06LP1 n’est pas encore confirmé par ha-solarman, et une écriture dans un mauvais registre peut dérégler l’onduleur.') +
      this._fs('Comportement', `<div class="grid2">${this._f('Demander confirmation pour les réglages sensibles', 'display.confirm_controls', 'bool')}${this._f('Afficher les commandes installateur (protections réseau)', 'display.show_advanced_controls', 'bool')}</div>`) +
      secs + this._fs('Commandes personnalisées', custom + `<button class="btn" data-sa="list-add" data-list="custom_controls">+ Ajouter une commande</button>`, 'N’importe quelle entité select / number / switch / input_* / time / button / script. Le type de widget est déduit du domaine.');
  },
  _s_loads() {
    const D = this._draft;
    const rows = D.loads.map((l, k) => `<div class="listrow" style="grid-template-columns: repeat(3, minmax(0,1fr))">
      ${this._f('Nom', `loads.${k}.name`)}${this._f('Icône', `loads.${k}.icon`, 'select', { opts: Object.entries(LOAD_ICONS) })}${this._f('Note (ex. horaires)', `loads.${k}.note`, 'text', { ph: 'Programmé 11:00 – 13:00' })}
      ${this._f('Capteur de puissance', `loads.${k}.power_entity`, 'ent', { dl: 'sensor' })}${this._f('État (switch, water_heater…)', `loads.${k}.state_entity`, 'ent', { dl: 'switch' })}${this._f('Énergie du jour', `loads.${k}.energy_entity`, 'ent', { dl: 'sensor' })}
      ${this._f('Puissance si pas de capteur (W)', `loads.${k}.power_w`, 'num')}<span></span>
      <div style="display:flex;justify-content:flex-end;align-items:end"><button class="btn" data-sa="list-del" data-list="loads" data-i="${k}">Supprimer</button></div></div>`).join('');
    return this._fs('Consommateurs suivis', rows + `<button class="btn" data-sa="list-add" data-list="loads">+ Ajouter un consommateur</button>`,
      'Affichage seul : le panneau ne pilote pas ces appareils. Tes chauffe-eau restent commandés par ton automatisation horaire (confort Airbnb), le panneau montre leur état, leur puissance et la part couverte par le solaire. La carte « Prévision » indique la meilleure fenêtre solaire pour caler cette programmation.');
  },
  _s_display() {
    const D = this._draft;
    const cards = D.display.order.map((k, i) => `<div class="cardrow">
      <input type="checkbox" data-path="display.cards.${k}.show" data-type="bool" ${D.display.cards[k].show ? 'checked' : ''} aria-label="Afficher ${esc(CARDS[k])}">
      <span>${esc(CARDS[k])}</span>
      <select data-path="display.cards.${k}.size" data-type="text">${[['s', 'Petite (1/3)'], ['m', 'Moyenne (1/2)'], ['l', 'Grande (2/3)'], ['xl', 'Pleine largeur']].map(([v, l]) => `<option value="${v}" ${D.display.cards[k].size === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <span style="display:flex;gap:4px"><button class="btn icon" data-sa="card-up" data-i="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Monter">↑</button><button class="btn icon" data-sa="card-down" data-i="${i}" ${i === D.display.order.length - 1 ? 'disabled' : ''} aria-label="Descendre">↓</button></span></div>`).join('');
    return this._fs('Cartes', cards, 'Ordre, visibilité et largeur de chaque carte (grille de 12 colonnes ; sur mobile tout passe en une colonne).') +
      this._fs('Courbe du jour — séries affichées par défaut', `<div class="grid3">${[['pv', 'Production'], ['forecast', 'Prévision'], ['load', 'Consommation'], ['import', 'Soutirage'], ['export', 'Injection']].map(([k, l]) => this._f(l, `display.series.${k}`, 'bool')).join('')}</div>`) +
      this._fs('Historique', `<div class="grid2">${this._f('Période par défaut', 'display.history_period', 'select', { opts: [['day', 'Jour'], ['week', 'Semaine'], ['month', 'Mois'], ['year', 'Année']] })}</div>`) +
      this._fs('Schéma de flux temps réel', `<div class="tpl-grid" role="radiogroup" aria-label="Style du flux en temps réel">${FLOW_TEMPLATES.map((t) => {
        const cur = getFlowTemplate(D.display.flow_template).id === t.id;
        return `<button type="button" class="tpl-card${cur ? ' on' : ''}" data-sa="pick-flow-tpl" data-tpl="${esc(t.id)}" role="radio" aria-checked="${cur}">
          <div class="tpl-prev">${t.preview()}</div>
          <div class="tpl-head"><b>${esc(t.name)}</b><span class="tpl-tag">${esc(t.tag)}</span></div>
          <div class="tpl-desc">${esc(t.desc)}</div>
        </button>`;
      }).join('')}</div>`, 'Choisis le design du schéma de flux temps réel. Chaque style s’adapte automatiquement à ta configuration (batterie, MPPT, consommateurs suivis, bridage zéro-export) et à tes couleurs.') +
      this._fs('Flux et couleurs', `<div class="grid2">${this._f('Animation du flux', 'display.flow_animation', 'select', { opts: [['auto', 'Automatique (suit « réduire les animations » du système)'], ['always', 'Toujours animée'], ['off', 'Points fixes']] })}</div>
        <div class="grid3" style="margin-top:10px">${[['solar', 'Solaire', '#c98500'], ['grid', 'Réseau', '#3a86e0'], ['home', 'Maison', '#2fa35e'], ['battery', 'Batterie', '#d6508a']].map(([k, l, d]) => {
          const v = getPath(this._draft, `display.colors.${k}`);
          return `<label class="fld">${l}<input type="color" data-path="display.colors.${k}" data-type="text" value="${esc(v || d)}" style="height:34px;padding:2px"><span class="hp">${v ? 'personnalisée' : 'couleur du thème'}</span></label>`;
        }).join('')}</div>
        <button class="btn" data-sa="reset-colors" style="margin-top:8px">Couleurs par défaut</button>`,
        'Les points du flux grossissent et accélèrent avec la puissance. Les couleurs s’appliquent au flux, aux courbes et à l’historique.') +
      this._fs('Seuils d’alerte', `<div class="grid3">
        ${this._f('Onduleur chaud au-dessus de (°C)', 'thresholds.inverter_temp_warn', 'num')}
        ${this._f('Batterie froide en dessous de (°C)', 'thresholds.battery_temp_low', 'num')}
        ${this._f('Batterie chaude au-dessus de (°C)', 'thresholds.battery_temp_high', 'num')}
        ${this._f('Batterie basse sous (SoC %)', 'thresholds.soc_low', 'num')}
        ${this._f('Écart entre MPPT (%)', 'thresholds.mismatch_pct', 'num', { hp: 'par panneau, quand les deux MPPT produisent' })}
        ${this._f('Pleine puissance au-delà de (% de l’AC)', 'thresholds.full_power_pct', 'num')}
      </div>`);
  },
  _s_backup() {
    return this._fs('Exporter', `<textarea class="json" readonly id="jsonOut">${esc(JSON.stringify(this._draft, null, 2))}</textarea><div style="margin-top:8px"><button class="btn" data-sa="copy-json">Copier</button></div>`) +
      this._fs('Importer', `<textarea class="json" id="jsonIn" placeholder="Colle ici une configuration exportée"></textarea><div style="margin-top:8px;display:flex;gap:8px"><button class="btn" data-sa="import-json">Importer dans le brouillon</button><button class="btn danger" data-sa="reset-all">Tout réinitialiser</button></div>`,
        'L’import remplace le brouillon ; clique ensuite « Enregistrer ».');
  },

  /* --------------------------- Interactions --------------------------- */
  _sInput(e, committed) {
    const t = e.target;
    const path = t.dataset?.path;
    if (!path) return;
    const type = t.dataset.type;
    let v;
    if (type === 'bool') v = t.checked;
    else if (type === 'num') v = t.value === '' ? null : Number(t.value);
    else if (type === 'select') v = /^-?\d+(\.\d+)?$/.test(t.value) && /mppt_count|\.mppt$/.test(path) ? Number(t.value) : t.value;
    else v = t.value.trim();
    setPath(this._draft, path, v);
    if (type === 'ent') {
      const st = this._sov.querySelector(`[data-st="${window.CSS.escape(path)}"]`);
      if (st) st.innerHTML = this._entStatus(v, t.dataset.kind);
    }
    if (committed && t.dataset.rr) {
      if (/install\.(rows|cols)/.test(path) || /strings/.test(path)) this._draft = normalizeConfig(this._draft);
      this._sRender();
    }
  },
  async _sClick(e) {
    const t = e.target.closest('[data-sa]');
    if (e.target === this._sov) return this._sClose();
    if (!t || t.disabled) return;
    const a = t.dataset.sa, D = this._draft, H = this._sHass();
    const msg = (m) => { const el = this._sov.querySelector('#sMsg'); if (el) el.textContent = m; };
    if (a === 'close') return this._sClose();
    if (a === 'tab') { this._stab = t.dataset.t; return this._sRender(); }
    if (a === 'save') {
      t.disabled = true; msg('Enregistrement…');
      try {
        const cfg = normalizeConfig(D);
        const where = await this.store.save(this._storeHass(), cfg);
        this._sClose();
        this._applyConfig(cfg);
        this.toast(`Configuration enregistrée (${where === 'system' ? 'partagée' : 'utilisateur'})`);
      } catch (err) { t.disabled = false; msg(`Erreur : ${err?.message || err}`); }
      return;
    }
    if (a === 'detect-prefix') {
      const p = detectPrefix(H);
      if (p == null) msg('Aucune entité ha-solarman reconnue (pv1_voltage, device_state, today_production…).');
      else { D.detect.prefix = p; msg(`Préfixe trouvé : « ${p} »`); }
      return this._sRender();
    }
    if (a === 'detect' || a === 'detect-all') {
      let p = D.detect.prefix;
      if (!p) { p = detectPrefix(H); if (p != null) D.detect.prefix = p; }
      if (p == null) { msg('Préfixe introuvable : renseigne-le à la main.'); return; }
      const f = autodetect(H, p, D, a === 'detect-all');
      msg(`${f.sensors} capteurs et ${f.controls} commandes associés.`);
      return this._sRender();
    }
    if (a === 'list-add') {
      const list = getPath(D, t.dataset.list);
      const tpl = {
        'install.strings': { name: `String ${list.length + 1}`, mppt: Math.min(D.install.mppt_count, list.length + 1), color: ['#c98500', '#9085e9', '#d55181', '#199e70'][list.length % 4] },
        extra_sensors: { entity: '', label: '', group: 'extra', unit: '' },
        custom_controls: { entity: '', label: '', section: 'custom', danger: false },
        loads: { name: 'Chauffe-eau', icon: 'heater', power_entity: '', state_entity: '', energy_entity: '', power_w: 1200, note: '' },
      }[t.dataset.list];
      list.push(tpl);
      return this._sRender();
    }
    if (a === 'list-del') {
      const list = getPath(D, t.dataset.list), i = +t.dataset.i;
      list.splice(i, 1);
      if (t.dataset.list === 'install.strings') D.install.layout = D.install.layout.map((v) => (v === i ? -1 : v > i ? v - 1 : v));
      this._draft = normalizeConfig(D);
      return this._sRender();
    }
    if (a === 'cell') {
      const i = +t.dataset.i, n = D.install.strings.length;
      const v = D.install.layout[i];
      D.install.layout[i] = v + 1 >= n ? -1 : v + 1;
      D.install.panel_count = D.install.layout.filter((x) => x >= 0).length;
      return this._sRender();
    }
    if (a === 'roof-all') { D.install.layout = D.install.layout.map(() => 0); return this._sRender(); }
    if (a === 'roof-split') {
      const n = D.install.strings.length, R = D.install.rows, C = D.install.cols;
      D.install.layout = Array.from({ length: R * C }, (_, k) => Math.min(n - 1, Math.floor((Math.floor(k / C) * n) / R)));
      return this._sRender();
    }
    if (a === 'pick-flow-tpl') { D.display.flow_template = getFlowTemplate(t.dataset.tpl).id; return this._sRender(); }
    if (a === 'reset-colors') { D.display.colors = { solar: '', grid: '', home: '', battery: '' }; return this._sRender(); }
    if (a === 'reset-deye') { Object.assign(D.install, DEYE_INSTALL); return this._sRender(); }
    if (a === 'card-up' || a === 'card-down') {
      const i = +t.dataset.i, j = a === 'card-up' ? i - 1 : i + 1, o = D.display.order;
      [o[i], o[j]] = [o[j], o[i]];
      return this._sRender();
    }
    if (a === 'push-energy') {
      try {
        const ch = await this.model.pushToEnergy(!!this._snap?.hasBattery);
        msg(ch.length ? `Ajouté au tableau Énergie : ${ch.join(' · ')}` : 'Rien à ajouter : compteurs absents de la config enregistrée ou déjà présents.');
        this._sig = {}; this._render();
      } catch (err) { msg(`Échec : ${err?.message || err?.code || err}`); }
      return this._sRender();
    }
    if (a === 'copy-json') {
      try { await navigator.clipboard.writeText(JSON.stringify(D, null, 2)); msg('Copié dans le presse-papiers.'); }
      catch { const ta = this._sov.querySelector('#jsonOut'); ta.select(); msg('Sélectionné : copie avec Ctrl/Cmd + C.'); }
      return;
    }
    if (a === 'import-json') {
      try { this._draft = normalizeConfig(JSON.parse(this._sov.querySelector('#jsonIn').value)); msg('Configuration importée dans le brouillon.'); this._sRender(); }
      catch (err) { msg(`JSON invalide : ${err.message}`); }
      return;
    }
    if (a === 'reset-all') {
      if (await this._confirm('Tout réinitialiser ?', 'Le brouillon revient aux valeurs par défaut (rien n’est perdu tant que tu n’as pas enregistré).')) { this._draft = normalizeConfig({}); this._sRender(); }
    }
  },
});
/* ============================ Enregistrement ============================ */
if (!customElements.get('solar-panel')) customElements.define('solar-panel', SolarPanel);
console.info(`%c SOLAR-PANEL %c v${VERSION} `, 'background:#c98500;color:#fff;font-weight:700;border-radius:3px 0 0 3px', 'background:#232321;color:#fff;border-radius:0 3px 3px 0');
export { SolarPanel, DemoHass, Model, SENSORS, CONTROLS, DEFAULT_CONFIG, FLOW_TEMPLATES, getFlowTemplate, entityName, presetRange, shiftRange, nowRange, simpleRange, periodLabel, compareRange, energyGrain, powerGrain };
