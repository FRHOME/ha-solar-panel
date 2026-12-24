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
