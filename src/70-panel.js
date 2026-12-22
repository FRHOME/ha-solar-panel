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
      // Comme la topologie UniFi : plus la puissance est forte, plus les points sont gros et rapides.
      const r = Math.sqrt(clamp(a, 0, FLOW_REF_W) / FLOW_REF_W);
      const sw = (3.5 + 7 * r).toFixed(1);
      if (e.style.strokeWidth !== sw) e.style.strokeWidth = sw;
      const dur = 20 / (14 + 186 * r);                 // 20 unités par période, de 14 à 200 unités/s
      const cur = parseFloat(e.style.animationDuration) || 0;
      if (!cur || Math.abs(cur - dur) / dur > 0.08) e.style.animationDuration = `${dur.toFixed(3)}s`;
    };
    const I = this.cfg.install;
    set('v-pv', fmtW(s.pv));
    const curtTxt = s.curtailed ? `Bridé${ok(s.surplusEst) && s.surplusEst > 30 ? ` (+${fmtW(s.surplusEst)} dispo)` : ''} · ` : '';
    set('s-pv', ok(s.pv) ? `${curtTxt}${nf0.format((s.pv / (s.kwc * 1000 || 1)) * 100)} % de ${nf1.format(s.kwc)} kWc${ok(s.fc.now) && !this._root.classList.contains('compact') ? ` · prévu ${fmtW(s.fc.now)}` : ''}` : this.model.ref('pv_power') ? 'indisponible' : 'non configuré');
    flow('pv', s.pv);
    const gImp = (s.grid || 0) > 0;
    set('v-grid', s.gridConnected === false ? 'Coupé' : ok(s.grid) ? fmtW(Math.abs(s.grid)) : '—');
    set('s-grid', s.gridConnected === false ? 'Fonctionnement en secours' : !ok(s.grid) ? (this.model.ref(this.model.gridKey()) ? 'indisponible' : 'non configuré') : Math.abs(s.grid) < 15 ? 'Aucun échange' : gImp ? 'Soutirage' : 'Injection');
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
