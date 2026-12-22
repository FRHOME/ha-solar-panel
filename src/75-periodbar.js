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
