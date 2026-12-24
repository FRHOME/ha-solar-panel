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
