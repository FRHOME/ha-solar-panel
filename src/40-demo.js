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
