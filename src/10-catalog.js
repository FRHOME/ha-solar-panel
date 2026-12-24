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
