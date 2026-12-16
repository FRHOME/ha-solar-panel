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
    this.ui = { ctlTab: null, histPeriod: null, histOffset: 0, histMode: 'prod', series: null, demoMinute: 13 * 60 };
    this._sig = {};
    this._pending = new Map();
    this._narrow = false;
  }

  /* ------------------------ Propriétés HA ------------------------ */
  set hass(h) {
    this._realHass = h;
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
    if (!this._root) this.shadowRoot.innerHTML = `<style>${CSS}</style><div class="root" data-theme="dark"><main><section class="card" data-size="xl"><div class="empty">Chargement du tableau de bord solaire…</div></section></main></div>`;
    this._root = this._root || this.shadowRoot.querySelector('.root');
    this._timer = setInterval(() => this._tick(), 2000);
    this._ro = new ResizeObserver(() => { this._compact(); this._sig = {}; this._render(); });
    this._ro.observe(this);
    // Vérifie si une version plus récente du fichier a été installée (HACS)
    this._updT = setTimeout(() => this._checkUpdate(), 15e3);
    this._updI = setInterval(() => this._checkUpdate(), 30 * 60e3);
    // Hors de Home Assistant (aperçu), on démarre la démo seule.
    setTimeout(() => { if (!this._loaded && !this._realHass) this._init(); }, 400);
  }
  disconnectedCallback() { clearInterval(this._timer); clearInterval(this._updI); clearTimeout(this._updT); this._ro?.disconnect(); }

  /* ------------------- Nouvelle version installée ? ------------------- */
  async _checkUpdate() {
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
    if (this._realHass) cfg = await this.store.load(this._realHass, this._yaml);
    else {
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
    this.ui.histPeriod = this.ui.histPeriod || this.cfg.display.history_period;
    this.model.configure(this._demo ? this._demoConfig(this.cfg) : this.cfg);
    this.model.setHass(this._hass());
    this.model.nowFn = this._demo ? () => { const d = startOfDay(new Date()); d.setMinutes(this.ui.demoMinute); return d; } : null;
    this.model.onChange = () => { this._sig = {}; this._render(); };
    this._buildShell();
    this.model.tick(true).then(() => { this._sig = {}; this._render(); });
    this._render();
  }
  _demoConfig(cfg) {
    const c = clone(cfg);
    c.entities = {}; c.controls = {};
    autodetect(this._demoHass.hass, 'inverter_', c, true);
    Object.assign(c.entities, {
      outdoor_temperature: 'sensor.temperature_exterieure',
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
    if (!this._loaded) return;
    if (this._demo) { this._demoHass.compute(); this.model.setHass(this._demoHass.hass); }
    this.model.tick();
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
      `<section class="card" data-card="${k}" data-size="${c.display.cards[k].size}" id="card-${k}"><div class="cb" id="cb-${k}"></div></section>`).join('');
    this.shadowRoot.innerHTML = `<style>${CSS}</style>
      <div class="root ${this._narrow ? 'narrow' : ''}" data-theme="dark">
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
        <footer><a href="https://github.com/FRHOME/ha-solar-panel" target="_blank" rel="noopener" style="color:inherit">solar-panel</a> v${VERSION}${this._demo ? ' · mode démo (données simulées)' : ''} · ${esc(c.install.inverter_model)}</footer>
      </div>`;
    this._root = this.shadowRoot.querySelector('.root');
    this._applyTheme();
    this._compact();
    this._sig = {};
    if (!this._bound) { this._bindEvents(); this._bound = true; }
    this._showUpdate();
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
      st.lastElementChild.textContent = `${this._demo ? 'Démo · ' : ''}Onduleur ${state ? state.toLowerCase() : 'non configuré'}`;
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
    const hasLoads = s.loads.length > 0;
    const hasGen = this.model.has('gen_power') && (Math.abs(s.gen || 0) > 5 || this.model.b('gen_connected'));
    const cp = this._root.classList.contains('compact');
    const lay = `${s.hasBattery}|${hasLoads}|${hasGen}|${cp}`;
    if (this._sig.flowLayout !== lay) {
      this._sig.flowLayout = lay;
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
      const H = s.hasBattery || hasLoads || hasGen ? (cp ? 490 : 470) : 330;
      el.innerHTML = `<h2>Flux en temps réel</h2><div class="flow"><svg viewBox="0 0 640 ${H}" role="img" aria-label="Flux d'énergie">
        ${wire('pv', 'M320,98 L320,183', 'var(--solar)')}
        ${wire('grid', 'M136,215 L288,215', 'var(--gridc)')}
        ${wire('home', 'M352,215 L504,215', 'var(--home)')}
        ${s.hasBattery ? wire('batt', 'M320,247 L320,323', 'var(--battery)') : ''}
        ${hasLoads ? wire('loads', 'M540,251 L540,334', 'var(--loads)') : ''}
        ${hasGen ? wire('gen', 'M128,348 L292,236', 'var(--gen)') : ''}
        ${node('pv', 320, 60, 'sun', 'var(--solar)', 'Solaire', 'right')}
        ${node('grid', 100, 215, 'grid', 'var(--gridc)', 'Réseau', 'below')}
        ${node('home', 540, 215, 'home', 'var(--home)', 'Maison', 'above')}
        ${s.hasBattery ? node('batt', 320, 366, 'battery', 'var(--battery)', 'Batterie', 'right') : ''}
        ${hasLoads ? node('loads', 540, 370, 'heater', 'var(--loads)', cp ? 'Suivis' : 'Consommateurs suivis', 'below') : ''}
        ${hasGen ? node('gen', 100, 370, 'gen', 'var(--gen)', 'Port GEN', 'below') : ''}
        <g class="node" transform="translate(320,215)">
          <circle class="bg" r="30" style="stroke:var(--text-2)"/>
          <g class="ico" style="stroke:var(--text-2)" transform="scale(1.1)">${ICON.inverter}</g>
          <text class="sub" x="-42" y="-30" text-anchor="end">Onduleur</text>
          <text class="sub" id="s-inv" x="-42" y="-14" text-anchor="end"></text>
        </g>
      </svg></div>`;
    }
    const set = (id, txt) => { const e = this.$('#' + id); if (e && e.textContent !== txt) e.textContent = txt; };
    const flow = (id, w, rev = false) => {
      const e = this.$('#f-' + id); if (!e) return;
      const a = Math.abs(w || 0);
      e.classList.toggle('on', a > 15);
      e.classList.toggle('rev', rev);
      const d = `${clamp(5700 / Math.sqrt(Math.max(a, 1)), 0.35, 4).toFixed(2)}s`;
      if (e.style.animationDuration !== d) e.style.animationDuration = d;
    };
    const I = this.cfg.install;
    set('v-pv', fmtW(s.pv));
    set('s-pv', ok(s.pv) ? `${nf0.format((s.pv / (s.kwc * 1000 || 1)) * 100)} % de ${nf1.format(s.kwc)} kWc${ok(s.fc.now) && !this._root.classList.contains('compact') ? ` · prévu ${fmtW(s.fc.now)}` : ''}` : 'non configuré');
    flow('pv', s.pv);
    const gImp = (s.grid || 0) > 0;
    set('v-grid', s.gridConnected === false ? 'Coupé' : ok(s.grid) ? fmtW(Math.abs(s.grid)) : '—');
    set('s-grid', s.gridConnected === false ? 'Fonctionnement en secours' : !ok(s.grid) ? 'non configuré' : Math.abs(s.grid) < 15 ? 'Aucun échange' : gImp ? 'Soutirage' : 'Injection');
    this.$('#n-grid')?.classList.toggle('alert', s.gridConnected === false);
    flow('grid', s.grid, !gImp);
    set('v-home', fmtW(s.load));
    const share = ok(s.load) && s.load > 0 ? clamp(((s.load - Math.max(0, s.grid || 0)) / s.load) * 100, 0, 100) : null;
    set('s-home', ok(share) ? `${nf0.format(share)} % sans réseau${s.derived.load ? ' (calculé)' : ''}` : '');
    flow('home', s.load);
    if (s.hasBattery) {
      set('v-batt', ok(s.soc) ? `${nf0.format(s.soc)} %` : '—');
      const b = s.battery || 0;
      set('s-batt', Math.abs(b) < 20 ? 'Au repos' : b > 0 ? `Décharge ${fmtW(b)}` : `Charge ${fmtW(-b)}`);
      flow('batt', b, b > 0);
      const ring = this.$('#socRing');
      if (ring && ok(s.soc)) ring.setAttribute('stroke-dasharray', `${((s.soc / 100) * 270.2).toFixed(1)} 999`);
    }
    if (hasLoads) {
      const lw = sum(s.loads.map((l) => l.w));
      const on = s.loads.filter((l) => l.on || (l.w || 0) > 20);
      set('v-loads', fmtW(lw));
      set('s-loads', on.length ? on.map((l) => l.name.replace(/^Chauffe-eau\s*/i, 'CE ')).slice(0, 2).join(' · ') : 'À l’arrêt');
      flow('loads', lw);
    }
    if (hasGen) { set('v-gen', fmtW(s.gen)); set('s-gen', this.model.ctlSt('io_mode')?.state || ''); flow('gen', s.gen); }
    const tmax = Math.max(s.invTempAC ?? -99, s.invTempDC ?? -99);
    set('s-inv', [s.state, tmax > -99 ? `${nf0.format(tmax)} °C` : null].filter(Boolean).join(' · '));
  }

  /* ------------------------------ KPI -------------------------------- */
  renderKpis(s) {
    const t = s.today, pr = s.prices, fc = s.fc;
    const sig = JSON.stringify([t, s.selfCons, s.selfSuff, fc.today, fc.remaining, pr]).slice(0, 2000);
    if (sig === this._sig.kpis) return;
    this._sig.kpis = sig;
    const tile = (k, color, v, unit, sub, meter) => `<div class="kpi"><div class="k">${color ? `<i style="background:${color}"></i>` : ''}${k}</div>
      <div class="v">${v}${unit ? `<small>${unit}</small>` : ''}</div>${sub ? `<div class="s">${sub}</div>` : ''}
      ${meter != null ? `<div class="meter"><div style="width:${clamp(meter, 0, 100)}%;background:${color || 'var(--text-2)'}"></div></div>` : ''}</div>`;
    const fcPct = ok(fc.today) && fc.today > 0 ? (t.pv / fc.today) * 100 : null;
    const gain = s.avoided + s.revenue;
    this.$('#cb-kpis').innerHTML = `<h2>Aujourd'hui</h2><div class="kpis">${[
      tile('Production', 'var(--solar)', fmtKWhShort(t.pv), 'kWh', ok(fc.today) ? `Prévu ${fmtKWh(fc.today)}${ok(fc.remaining) ? ` · reste ${fmtKWh(fc.remaining)}` : ''}` : 'Pas de prévision', fcPct),
      tile('Consommation', 'var(--home)', fmtKWhShort(t.load), 'kWh', `Réseau ${fmtKWh(t.import)}${s.hasBattery ? ` · batterie ${fmtKWh(t.bd)}` : ''}`, null),
      tile('Autoconsommation', 'var(--solar)', ok(s.selfCons) ? nf0.format(s.selfCons) : '—', '%', 'Production utilisée sur place', s.selfCons),
      tile('Autoproduction', 'var(--battery)', ok(s.selfSuff) ? nf0.format(s.selfSuff) : '—', '%', 'Besoins couverts sans le réseau', s.selfSuff),
      tile('Réseau', 'var(--gridc)', fmtKWhShort(t.import), 'kWh', `Soutiré · injecté ${fmtKWh(t.export)}`, null),
      tile('Gain du jour', null, fmtMoney(gain, pr.cur), '', `Évité ${fmtMoney(s.avoided, pr.cur)} · vendu ${fmtMoney(s.revenue, pr.cur)}<br><span class="muted">Tarifs : ${nf3.format(pr.imp)} / ${nf3.format(pr.exp)} ${pr.cur === 'EUR' ? '€' : pr.cur}/kWh (${pr.src})</span>`, null),
    ].join('')}</div>`;
  }

  /* ---------------------------- Courbe du jour ---------------------------- */
  renderDay(s) {
    const el = this.$('#cb-day');
    const S0 = this.model.series;
    const minute = this._demo ? this.ui.demoMinute : minuteOfDay(new Date());
    const w = Math.max(320, (el.clientWidth || 700));
    const tg = this.ui.series;
    const sig = `${w}|${S0 ? S0.pv.length : 0}|${Math.floor(minute / 5)}|${JSON.stringify(tg)}|${s.fc.curve.length}|${s.hasBattery}|${this._root.dataset.theme}`;
    if (sig === this._sig.day) return;
    this._sig.day = sig;
    if (!S0) { el.innerHTML = `<h2>Courbe du jour</h2><div class="empty">Chargement de l'historique…</div>`; return; }
    const sun = this._demo ? this._demoHass.sim(new Date(), true).sun : null;
    const strOk = (S0.strings || []).some((a) => a.some(ok));
    const T = [['pv', 'Production', 'var(--solar)'], ['forecast', 'Prévision', 'dash'], ['load', 'Consommation', 'var(--home)'], ['import', 'Soutirage', 'var(--gridc)'], ['export', 'Injection', 'var(--gridc)']];
    if (strOk) T.push(['strings', 'Par MPPT', 'var(--gen)']);
    const { svg, geo } = dayChartSVG({ w, S: S0, fc: s.fc.curve, minute, tg, mppts: s.mppts, sun });
    this._dayGeo = geo;
    const rows = [];
    for (let h = 0; h < 24; h++) {
      const i0 = (h * 60) / STEP, i1 = i0 + 60 / STEP;
      const kwh = (a, f = (v) => v) => { const x = (a || []).slice(i0, i1).filter(ok); return x.length ? (x.reduce((p, q) => p + f(q), 0) * STEP) / 60 / 1000 : null; };
      const fcp = s.fc.curve.filter((p) => p.m >= h * 60 && p.m < h * 60 + 60);
      const fck = fcp.length ? fcp.reduce((p, q) => p + q.w, 0) / fcp.length / 1000 : null;
      const pv = kwh(S0.pv), ld = kwh(S0.load), im = kwh(S0.grid, (v) => Math.max(0, v)), ex = kwh(S0.grid, (v) => Math.max(0, -v));
      if (![pv, ld, fck].some(ok)) continue;
      rows.push(`<tr><td>${h}h–${h + 1}h</td><td>${ok(pv) ? nf2.format(pv) : '—'}</td><td>${ok(fck) ? nf2.format(fck) : '—'}</td><td>${ok(ld) ? nf2.format(ld) : '—'}</td><td>${ok(im) ? nf2.format(im) : '—'}</td><td>${ok(ex) ? nf2.format(ex) : '—'}</td></tr>`);
    }
    el.innerHTML = `<div class="card-head"><h2>Courbe du jour</h2>
        <div class="toggles">${T.map(([k, l, c]) => `<button class="tg ${tg[k] ? 'on' : ''}" data-act="tg" data-k="${k}" aria-pressed="${!!tg[k]}"><i class="${c === 'dash' ? 'dash' : ''}" style="background:${c === 'dash' ? '' : c}${k === 'export' ? ';background:repeating-linear-gradient(90deg,var(--gridc) 0 2px,transparent 2px 4px)' : ''}"></i>${l}</button>`).join('')}</div></div>
      <div class="chart" id="dayWrap">
        <div id="dayChart">${svg}</div>
        ${s.hasBattery && S0.soc.some(ok) ? `<div class="subchart-title">Batterie (%) · réserve ${this.cfg.battery.reserve_soc} %</div><div id="socChart">${socSVG({ w, soc: S0.soc, minute, reserve: +this.cfg.battery.reserve_soc })}</div>` : ''}
        <div class="tip" id="dayTip"></div>
      </div>
      <details class="data"><summary>Tableau heure par heure (kWh)</summary><table><thead><tr><th>Heure</th><th>Production</th><th>Prévision</th><th>Conso</th><th>Soutirage</th><th>Injection</th></tr></thead><tbody>${rows.join('')}</tbody></table></details>`;
  }
  _hoverDay(e) {
    const tip = this.$('#dayTip'); if (!tip) return;
    const crosses = this.$$('#dayWrap [data-cross]');
    if (!e || !this._dayGeo || !this.model.series) { tip.style.display = 'none'; crosses.forEach((c) => (c.style.display = 'none')); return; }
    const svg = this.$('#dayChart svg'); if (!svg) return;
    const r = svg.getBoundingClientRect();
    const px = ((e.clientX - r.left) * this._dayGeo.w) / r.width;
    const m = clamp(((px - this._dayGeo.ml) / this._dayGeo.pw) * 1440, 0, 1439);
    const i = Math.floor(m / STEP);
    const S = this.model.series, fcv = this._snap.fc.curve;
    const fc = fcv.length ? fcv.reduce((b, p) => (Math.abs(p.m - m) < Math.abs(b.m - m) ? p : b), fcv[0]) : null;
    const xx = this._dayGeo.ml + (m / 1440) * this._dayGeo.pw;
    crosses.forEach((c) => { c.setAttribute('x1', xx); c.setAttribute('x2', xx); c.style.display = 'block'; });
    const row = (col, l, v) => `<div class="row"><span><i style="background:${col}"></i>${l}</span><span>${v}</span></div>`;
    const g = S.grid[i];
    let html = `<b>${fmtHM(i * STEP)}</b>${row('var(--solar)', 'Production', fmtW(S.pv[i]))}`;
    if (this.ui.series.strings) this._snap.mppts.forEach((mp, k) => { if (mp.panels > 0) html += row(mp.color, mp.name, fmtW(S.strings?.[k]?.[i])); });
    html += row('var(--solar)', 'Prévision', fc && Math.abs(fc.m - m) <= 60 ? fmtW(fc.w) : '—');
    html += row('var(--home)', 'Consommation', fmtW(S.load[i]));
    html += row('var(--gridc)', ok(g) && g < 0 ? 'Injection' : 'Soutirage', ok(g) ? fmtW(Math.abs(g)) : '—');
    if (this._snap.hasBattery) html += row('var(--battery)', 'Batterie', `${ok(S.soc[i]) ? fmtPct(S.soc[i]) : '—'}${ok(S.batt[i]) && Math.abs(S.batt[i]) > 20 ? ` · ${S.batt[i] > 0 ? '↓' : '↑'} ${fmtW(Math.abs(S.batt[i]))}` : ''}`);
    tip.innerHTML = html;
    tip.style.display = 'block';
    const wr = this.$('#dayWrap').getBoundingClientRect();
    let left = e.clientX - wr.left + 14;
    if (left + tip.offsetWidth > wr.width) left = e.clientX - wr.left - tip.offsetWidth - 14;
    tip.style.left = `${Math.max(0, left)}px`;
    tip.style.top = `${clamp(e.clientY - wr.top - 30, 0, Math.max(0, wr.height - tip.offsetHeight))}px`;
  }

  /* ------------------------------ Toiture ------------------------------ */
  renderRoof(s) {
    const el = this.$('#cb-roof');
    const I = this.cfg.install;
    const w = el.clientWidth || 360;
    const sig = JSON.stringify([w, s.mppts.map((m) => [Math.round(m.w || 0), Math.round(m.v || 0)]), s.peak?.w, s.today.pv]);
    if (sig === this._sig.roof) return;
    this._sig.roof = sig;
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
    const strs = s.mppts.filter((m) => m.panels > 0 || (m.w || 0) > 20).map((m) => {
      const pct = ok(m.w) && m.wp ? (m.w / m.wp) * 100 : null;
      const vWarn = ok(m.v) && ok(m.w) && m.w > 50 && (m.v < I.mppt_min_v || m.v > I.mppt_max_v);
      return `<div class="str"><div class="h"><span><i class="sw" style="background:${m.color}"></i>${esc(m.name)} <span class="muted small">MPPT ${m.mppt} · ${m.panels} pan.</span></span><b>${fmtW(m.w)}</b></div>
        <div class="meter"><div style="width:${ok(pct) ? clamp(pct, 0, 100) : 0}%;background:${m.color}"></div></div>
        <div class="d">${ok(m.v) ? `${nf0.format(m.v)} V` : '— V'} · ${ok(m.a) ? `${nf1.format(m.a)} A` : '— A'} · ${ok(pct) ? `${nf0.format(pct)} % de ${fmtW(m.wp)}` : (m.configured ? '' : 'capteurs non configurés')}${vWarn ? ` · <span style="color:var(--serious)">hors plage MPPT (${I.mppt_min_v}–${I.mppt_max_v} V)</span>` : ''}</div></div>`;
    }).join('');
    el.innerHTML = `<div class="card-head"><h2>Champ PV</h2><span class="muted small">${I.panel_count} × ${I.panel_wp} W · ${nf1.format(s.kwc)} kWc · ${I.orientation}${I.azimuth != null ? ` · az. ${I.azimuth}°` : ''}${I.tilt != null ? ` · ${I.tilt}°` : ''}</span></div>
      <div class="roof-wrap"><div class="roof" style="grid-template-columns:repeat(${I.cols}, ${cw}px)">${cells}</div></div>
      <div class="strs">${strs}</div>
      <div class="stats" style="margin-top:12px">
        <div>Rendement auj. <b>${ok(s.specYield) ? `${nf2.format(s.specYield)} kWh/kWc` : '—'}</b></div>
        <div>Pic du jour <b>${s.peak ? `${fmtW(s.peak.w)} à ${fmtHM(s.peak.m)}` : '—'}</b></div>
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
    const t = s.today;
    const sig = JSON.stringify([t, s.hasBattery]);
    if (sig === this._sig.bal) return;
    this._sig.bal = sig;
    const direct = Math.max(0, t.pv - t.bc - t.export);
    const row = (title, total, parts) => {
      parts = parts.filter(Boolean);
      const tot = parts.reduce((a, p) => a + Math.max(0, p.v), 0) || 1;
      return `<div class="bal-row"><div class="t"><span>${title}</span><b>${fmtKWh(total)}</b></div>
        <div class="stack">${parts.map((p) => `<div style="flex-grow:${Math.max(0, p.v)};background:${p.c}" title="${p.l} : ${fmtKWh(p.v)}"></div>`).join('')}</div>
        <div class="bal-leg" style="grid-template-columns:repeat(${parts.length},minmax(0,1fr))">${parts.map((p) => `<span><i style="background:${p.c}"></i>${p.l}<b>${nf0.format((Math.max(0, p.v) / tot) * 100)} %</b>${fmtKWh(p.v)}</span>`).join('')}</div></div>`;
    };
    this.$('#cb-balance').innerHTML = '<h2>Bilan du jour</h2>' +
      row('Où part la production', t.pv, [{ l: 'Consommée', v: direct, c: 'var(--home)' }, s.hasBattery && { l: 'Batterie', v: t.bc, c: 'var(--battery)' }, { l: 'Injectée', v: t.export, c: 'var(--gridc)' }]) +
      row("D'où vient la conso", t.load, [{ l: 'Solaire', v: direct, c: 'var(--solar)' }, s.hasBattery && { l: 'Batterie', v: t.bd, c: 'var(--battery)' }, { l: 'Réseau', v: t.import, c: 'var(--gridc)' }]);
  }

  /* ---------------------------- Historique ---------------------------- */
  async renderHistory(force = false) {
    const el = this.$('#cb-history');
    const P = this.ui.histPeriod, off = this.ui.histOffset, mode = this.ui.histMode;
    const w = Math.max(320, el.clientWidth || 700);
    const key = `${P}|${off}|${mode}|${w}|${this._root.dataset.theme}`;
    if (!force && key === this._sig.hist && Date.now() - (this._histAt || 0) < 120e3) return;
    this._sig.hist = key; this._histAt = Date.now();
    const tok = (this._histTok = (this._histTok || 0) + 1);
    const R = this.model.periodRange(P, off);
    const head = `<div class="card-head"><h2>Historique</h2>
        <div class="seg">${[['day', 'Jour'], ['week', 'Semaine'], ['month', 'Mois'], ['year', 'Année']].map(([k, l]) => `<button class="${P === k ? 'on' : ''}" data-act="hp" data-p="${k}">${l}</button>`).join('')}</div></div>
      <div class="card-head"><div class="hist-nav"><button class="btn icon" data-act="hn" data-d="-1" aria-label="Précédent">‹</button><span class="hist-title">${esc(R.title)}</span><button class="btn icon" data-act="hn" data-d="1" ${off >= 0 ? 'disabled' : ''} aria-label="Suivant">›</button></div>
        <div class="seg">${Object.entries(HIST_MODES).map(([k, v]) => `<button class="${mode === k ? 'on' : ''}" data-act="hm" data-m="${k}">${v.label}</button>`).join('')}</div></div>`;
    if (!el.querySelector('.chart') || !this._histData) el.innerHTML = head + `<div class="empty">Chargement des statistiques…</div>`;
    const [data, prev] = await Promise.all([this.model.stats(P, off), this.model.stats(P, off - 1).catch(() => null)]);
    if (tok !== this._histTok) return;
    this._histData = data;
    if (data.error) { el.innerHTML = head + `<div class="hint">${esc(data.error)}</div>`; return; }
    const T = data.totals, PT = prev && !prev.error ? prev.totals : null;
    const hasB = data.hasBattery || this._snap?.hasBattery;
    const segs = HIST_MODES[mode].segs.filter(([k]) => hasB || (k !== 'bc' && k !== 'bd'));
    const delta = (a, b, inv = false) => {
      if (!PT || off >= 0 || !ok(a) || !ok(b) || b < 0.05) return '';
      const d = ((a - b) / b) * 100;
      if (Math.abs(d) < 0.5) return '';
      const good = inv ? d < 0 : d > 0;
      return `<span class="delta ${good ? 'up' : 'down'}" title="vs période précédente">${d > 0 ? '+' : ''}${nf0.format(d)} %</span>`;
    };
    const pr = this.model.prices();
    const tot = (l, v, d = '') => `<div>${l}<b>${v}${d}</b></div>`;
    el.innerHTML = head + `
      <div class="legend toggles" style="margin:4px 0 6px">${segs.map(([, l, c]) => `<span class="tg on" style="cursor:default"><i style="background:${c}"></i>${l}</span>`).join('')}</div>
      <div class="chart" id="histWrap">${histSVG({ w, buckets: data.buckets, mode, hasBattery: hasB })}<div class="tip" id="histTip"></div></div>
      <div class="totals">
        ${tot('Production', fmtKWh(T.pv), delta(T.pv, PT?.pv))}
        ${tot('Consommation', fmtKWh(T.load), delta(T.load, PT?.load, true))}
        ${tot('Soutirage', fmtKWh(T.imp), delta(T.imp, PT?.imp, true))}
        ${tot('Injection', fmtKWh(T.exp))}
        ${tot('Autoconsommation', fmtPct(T.selfCons))}
        ${tot('Autoproduction', fmtPct(T.selfSuff))}
        ${tot('Rendement', ok(T.yield) ? `${nf1.format(T.yield)} kWh/kWc` : '—')}
        ${tot('Gain estimé', fmtMoney(T.avoided + T.revenue, pr.cur))}
      </div>
      <div class="muted small" style="margin-top:8px">Source : ${esc(data.src)}${hasB && this._snap && !this._snap.hasBattery ? '' : ''} ${off < 0 ? '· % comparés à la période précédente ' : ''}· coût réseau ${fmtMoney(T.cost, pr.cur)}</div>`;
  }
  _hoverHist(e) {
    const tip = this.$('#histTip'); if (!tip) return;
    const t = e?.target?.closest?.('.bar-hit');
    if (!t || !this._histData?.buckets) { tip.style.display = 'none'; return; }
    const b = this._histData.buckets[+t.dataset.i];
    if (!b) return;
    const R = this._histData.R;
    const when = R.stat === 'hour' ? `${b.i}h – ${b.i + 1}h` : R.stat === 'day' ? cap1(fmtDate(addDays(R.start, b.i), { weekday: 'long', day: 'numeric', month: 'long' })) : cap1(fmtDate(new Date(R.start.getFullYear(), b.i, 1), { month: 'long', year: 'numeric' }));
    const row = (c, l, v) => `<div class="row"><span><i style="background:${c}"></i>${l}</span><span>${fmtKWh(v)}</span></div>`;
    const hasB = this._histData.hasBattery;
    tip.innerHTML = `<b>${when}</b>${row('var(--solar)', 'Production', b.pv)}${row('var(--home)', 'Consommation', b.load)}${row('var(--gridc)', 'Soutirage', b.imp)}${row('var(--gridc)', 'Injection', b.exp)}${hasB ? row('var(--battery)', 'Batterie ↑', b.bc) + row('var(--battery)', 'Batterie ↓', b.bd) : ''}
      <div class="row"><span>Autoproduction</span><span>${b.load > 0 ? fmtPct(clamp(((b.load - b.imp) / b.load) * 100, 0, 100)) : '—'}</span></div>`;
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
        if (dom === 'input_datetime') await H.callService('input_datetime', 'set_datetime', { entity_id: id, datetime: new Date().toISOString().slice(0, 19).replace('T', ' ') });
        else await H.callService('datetime', 'set_value', { entity_id: id, datetime: new Date().toISOString() });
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
      else if (act === 'tg') { const k = t.dataset.k; this.ui.series[k] = !this.ui.series[k]; if (k === 'strings' && this.ui.series.strings) this.ui.series.pv = true; this._sig.day = null; this._render(); }
      else if (act === 'hp') { this.ui.histPeriod = t.dataset.p; this.ui.histOffset = 0; this.renderHistory(true); }
      else if (act === 'hn') { this.ui.histOffset = Math.min(0, this.ui.histOffset + Number(t.dataset.d)); this.renderHistory(true); }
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
    R.addEventListener('pointermove', (e) => {
      if (e.target.closest?.('#dayWrap')) this._hoverDay(e); else this._hoverDay(null);
      if (e.target.closest?.('#histWrap')) this._hoverHist(e); else this._hoverHist(null);
      if (e.target.closest?.('#fcWrap')) this._hoverFc(e); else this._hoverFc(null);
    });
    this.addEventListener('pointerleave', () => { this._hoverDay(null); this._hoverHist(null); this._hoverFc(null); });
  }
}
