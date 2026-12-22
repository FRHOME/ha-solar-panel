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
