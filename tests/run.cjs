/*
 * Tests de bout en bout (Playwright / Chromium) :
 *  1. démo autonome : rendu, batterie, historique, pilotage, popup de config
 *  2. faux Home Assistant (préfixe « deye_ ») : détection auto, sauvegarde, appel de service
 *  3. affichage mobile
 * Les captures sont écrites dans tests/out/.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'out');
fs.mkdirSync(OUT, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(ROOT) || !fs.existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});

let failures = 0;
const check = (cond, msg) => { console.log(`${cond ? '✓' : '✗'} ${msg}`); if (!cond) failures++; };

(async () => {
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const watch = (page) => { const errs = []; page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); return errs; };

  /* 1. Démo */
  {
    const page = await browser.newPage({ viewport: { width: 1500, height: 1100 }, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
    const errs = watch(page);
    await page.goto(`${base}/tests/pages/demo.html`);
    await page.waitForTimeout(2500);
    const sp = page.locator('solar-panel');
    check(await sp.locator('#card-flow svg').count() === 1, 'démo : carte flux rendue');
    check(!/—/.test(await sp.locator('#v-pv').textContent()), 'démo : puissance PV affichée');
    check(await sp.locator('#dayChart path').count() > 3, 'démo : courbe du jour tracée');
    // Flux : points proportionnels à la puissance, couleurs, animation réduite
    {
      const fl = await page.evaluate(() => {
        const p = document.querySelector('solar-panel'), R = p.shadowRoot;
        const g = (id) => { const e = R.querySelector('#f-' + id), c = getComputedStyle(e); return { w: parseFloat(c.strokeWidth), d: parseFloat(c.animationDuration), col: c.stroke }; };
        return { pv: g('pv'), home: g('home'), grid: g('grid') };
      });
      const big = fl.home.w > fl.grid.w ? ['home', 'grid'] : ['grid', 'home'];
      check(fl[big[0]].w > fl[big[1]].w && fl[big[0]].d < fl[big[1]].d, `flux : plus de puissance = points plus gros et plus rapides (${fl.home.w}/${fl.home.d}s vs ${fl.grid.w}/${fl.grid.d}s)`);
      check(/rgb\((47, 163, 94|33, 138, 74)\)/.test(fl.home.col) && /rgb\((58, 134, 224|42, 114, 204)\)/.test(fl.grid.col), `flux : maison verte, réseau bleu (${fl.home.col} / ${fl.grid.col})`);
      const rp = await browser.newPage({ viewport: { width: 1200, height: 900 }, reducedMotion: 'reduce' });
      await rp.goto(`${base}/tests/pages/demo.html`); await rp.waitForTimeout(2000);
      const rm = await rp.evaluate(() => { const p = document.querySelector('solar-panel'); p.cfg.general.theme = 'light'; p._applyTheme(); const c = getComputedStyle(p.shadowRoot.querySelector('#f-home')); return [c.strokeDasharray, c.animationName]; });
      check(/19\.9/.test(rm[0]) && rm[1] === 'none', `flux : « réduire les animations » garde des points (fixes) au lieu d’un trait plein (${rm.join(' / ')})`);
      await rp.close();
    }
    // Courbe du jour : tableau horaire, zoom, navigation, autres jours, direct
    {
      const det = sp.locator('#dayTable');
      await sp.locator('#dayTable summary').click();
      await page.setViewportSize({ width: 1500, height: 1200 }); await page.waitForTimeout(400);
      await page.evaluate(() => { const p = document.querySelector('solar-panel'); p._sig = {}; p._render(); });
      await page.waitForTimeout(300);
      check(await det.evaluate((e) => e.open) && await sp.locator('#dayTable tbody tr').count() > 5, 'courbe : le tableau heure par heure reste ouvert après un nouveau rendu');
      check(/Total/.test(await det.textContent()), 'courbe : ligne de total dans le tableau horaire');
      check(!/Par MPPT/.test(await sp.locator('#cb-day').textContent()), 'courbe : plus de courbe par MPPT');
      const view = () => page.evaluate(() => document.querySelector('solar-panel').ui.view);
      await sp.locator('[data-act="day-zoom"][data-z="in"]').click(); await page.waitForTimeout(400);
      let v = await view();
      check(Math.round(v.b - v.a) === 720, `courbe : bouton + zoome sur 12 h (${Math.round(v.b - v.a)} min)`);
      await sp.locator('[data-act="day-zoom"][data-z="reset"]').click(); await page.waitForTimeout(400);
      const box = await sp.locator('#dayChart svg').boundingBox();
      // sélection à la souris : de 25 % à 50 % de la largeur du tracé
      const x0 = box.x + box.width * 0.3, x1 = box.x + box.width * 0.55, ym = box.y + box.height / 2;
      await page.mouse.move(x0, ym); await page.mouse.down(); await page.mouse.move((x0 + x1) / 2, ym, { steps: 4 }); await page.mouse.move(x1, ym, { steps: 4 }); await page.mouse.up();
      await page.waitForTimeout(400);
      v = await view();
      check(v.a > 300 && v.b < 900 && v.b - v.a > 200, `courbe : glisser sélectionne une plage et zoome (${Math.round(v.a)}–${Math.round(v.b)})`);
      check(/production/.test(await sp.locator('#dayInfo').textContent()) && /–/.test(await sp.locator('#dayInfo b').first().textContent()), 'courbe : résumé de la plage affichée');
      // déplacement à la souris quand on est zoomé
      const a0 = v.a;
      await page.mouse.move(box.x + box.width * 0.5, ym); await page.mouse.down(); await page.mouse.move(box.x + box.width * 0.7, ym, { steps: 5 }); await page.mouse.up();
      await page.waitForTimeout(200);
      v = await view();
      check(v.a < a0 - 20, `courbe : glisser déplace la vue zoomée (${Math.round(a0)} → ${Math.round(v.a)})`);
      // Ctrl + molette
      const span0 = v.b - v.a;
      await page.evaluate(([x, y]) => { const sv = document.querySelector('solar-panel').shadowRoot.querySelector('#dayChart svg'); sv.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, ctrlKey: true, clientX: x, clientY: y, bubbles: true, composed: true, cancelable: true })); }, [box.x + box.width * 0.5, ym]);
      await page.waitForTimeout(200);
      v = await view();
      check(v.b - v.a > span0 * 1.2, `courbe : Ctrl + molette dézoome (${Math.round(span0)} → ${Math.round(v.b - v.a)} min)`);
      // vue d'ensemble : glisser la fenêtre
      const nb = await sp.locator('#dayNav svg').boundingBox();
      const before = await view();
      await page.mouse.move(nb.x + nb.width * (((before.a + before.b) / 2) / 1440) * 0.96 + nb.width * 0.03, nb.y + nb.height / 2);
      await page.mouse.down(); await page.mouse.move(nb.x + nb.width * 0.2, nb.y + nb.height / 2, { steps: 5 }); await page.mouse.up();
      await page.waitForTimeout(200);
      const after = await view();
      check(Math.abs((after.b - after.a) - (before.b - before.a)) < 1 && after.a < before.a, `vue d’ensemble : la fenêtre se déplace sans changer le zoom (${Math.round(before.a)} → ${Math.round(after.a)})`);
      // pincement tactile (événements pointer simulés)
      await page.evaluate(() => {
        const p = document.querySelector('solar-panel'), w = p.shadowRoot.querySelector('#dayWrap'), r = w.querySelector('svg').getBoundingClientRect();
        p.ui.view = { a: 0, b: 1440 }; p._drawDay();
        const ev = (t, id, x) => w.dispatchEvent(new PointerEvent(t, { pointerId: id, pointerType: 'touch', clientX: x, clientY: r.top + 100, bubbles: true, composed: true, isPrimary: id === 1 }));
        const c = r.left + r.width / 2;
        ev('pointerdown', 1, c - 40); ev('pointerdown', 2, c + 40);
        for (let k = 1; k <= 5; k++) { ev('pointermove', 1, c - 40 - k * 30); ev('pointermove', 2, c + 40 + k * 30); }
        ev('pointerup', 1, c - 190); ev('pointerup', 2, c + 190);
      });
      await page.waitForTimeout(200);
      v = await view();
      check(v.b - v.a < 500 && v.b - v.a > 200, `tactile : pincer zoome (${Math.round(v.b - v.a)} min visibles)`);
      // autre jour puis retour en direct
      await sp.locator('[data-act="day-nav"][data-d="-1"]').click();
      await page.waitForTimeout(800);
      const lbl = await sp.locator('[data-act="day-pick"]').textContent();
      check(!/Aujourd/.test(lbl) && await sp.locator('#dayChart path').count() > 2, `courbe : jour précédent chargé (${lbl.trim()})`);
      check(await sp.locator('[data-act="day-live"]:not(.on)').count() === 1, 'courbe : bouton Direct proposé sur un autre jour');
      const loadedFull = await page.evaluate(() => document.querySelector('solar-panel')._day.S.len);
      check(loadedFull === 288, `courbe : journée passée complète (${loadedFull} points)`);
      await page.evaluate(() => { const i = document.querySelector('solar-panel').shadowRoot.querySelector('#dayDate'); i.value = '2026-01-15'; i.dispatchEvent(new Event('change', { bubbles: true })); });
      await page.waitForTimeout(800);
      check(/15 janvier/.test(await sp.locator('[data-act="day-pick"]').textContent()), 'courbe : date choisie au calendrier');
      await sp.locator('[data-act="day-live"]').click(); await page.waitForTimeout(500);
      v = await view();
      check(/Aujourd/.test(await sp.locator('[data-act="day-pick"]').textContent()) && v.a === 0 && v.b === 1440 && await sp.locator('[data-act="day-live"].on').count() === 1, 'courbe : retour en direct sur la journée entière');
      // historique : production et consommation sur le même graphique
      check(await sp.locator('#cb-history [data-act="hm"][data-m="both"].on').count() === 1, 'historique : « Les deux » par défaut');
      {
        const ht = await sp.locator('#cb-history').textContent();
        check(/▲ Production/.test(ht) && /▼ Consommation/.test(ht) && /Injectée sur le réseau/.test(ht), 'historique : production au-dessus, consommation en dessous, légende en deux groupes');
        check(await sp.locator('#cb-history .hleg .tg').count() === 0, 'historique : la légende ne ressemble plus à des boutons');
      }
      // jours suivants : prévision seule
      await sp.locator('[data-act="day-nav"][data-d="1"]').click(); await page.waitForTimeout(500);
      check(/Demain/.test(await sp.locator('[data-act="day-pick"]').textContent()) && /production prévue/.test(await sp.locator('#dayInfo').textContent()), 'courbe : jour suivant = prévision de demain');
      check(await sp.locator('#dayChart path[stroke-dasharray="5 4"]').count() === 1, 'courbe : courbe de prévision tracée pour demain');
      for (let k = 0; k < 10; k++) { const nb = sp.locator('[data-act="day-nav"][data-d="1"]'); if (await nb.isDisabled()) break; await nb.click(); await page.waitForTimeout(150); }
      check(await sp.locator('[data-act="day-nav"][data-d="1"]').isDisabled(), 'courbe : « jour suivant » bloqué après le dernier jour de prévision');
      await sp.locator('[data-act="day-live"]').click(); await page.waitForTimeout(400);
      {
        const names = await sp.locator('#cb-roof .str .h span').allTextContents();
        const order = names.map((t) => (t.match(/String (\d)/) || [])[1]).filter(Boolean);
        check(order.join(',') === [...order].sort().join(','), `champ PV : strings dans l’ordre (${order.join(', ')})`);
      }
      await page.screenshot({ path: path.join(OUT, 'demo-day-zoom.png') });
    }
    const strRows = await sp.locator('#cb-roof .str').count();
    check(strRows === 2, `démo : champ PV avec 2 strings affichés sur 3 MPPT (${strRows})`);
    check(/MPPT 2/.test(await sp.locator('#cb-roof').textContent()) && /MPPT 3/.test(await sp.locator('#cb-roof').textContent()), 'démo : strings sur les MPPT 2 et 3');
    check(await sp.locator('#card-battery').evaluate((e) => e.style.display === 'none'), 'démo sans batterie : carte batterie masquée');
    check(!/Vers la batterie/.test(await sp.locator('#cb-history').textContent()), 'démo sans batterie : pas de série batterie dans l’historique');
    const names = await page.evaluate(async () => {
      const m = await import('/dist/solar-panel.js');
      const h = document.querySelector('solar-panel')._demoHass.hass;
      return [m.entityName(h, 'sensor.linky_puissance_apparente'), m.entityName(h, 'switch.chauffe_eau_rdc'), m.entityName(h, 'sensor.inconnu')];
    });
    check(names[0] === 'Linky Puissance apparente' && names[1] === 'Chauffe-eau Airbnb RDC' && names[2] === 'sensor.inconnu', `nom d’entité sans friendly_name (${names.join(' / ')})`);
    const ep = await page.evaluate(async () => {
      const m = await import('/dist/solar-panel.js');
      const tot = m.Model.parsePrefs({ energy_sources: [{ type: 'battery', stat_energy_from: 'sensor.d', stat_energy_to: 'sensor.c' }] });
      const dir = m.Model.parsePrefs({ energy_sources: [{ type: 'battery', stat_energy_from_grid: 'sensor.cg', stat_energy_from_solar: 'sensor.cs', stat_energy_to_home: 'sensor.dh', stat_energy_to_grid: 'sensor.dg' }] });
      return { tot: [tot.bd, tot.bc], dir: [dir.bd, dir.bc, dir.hasBattery] };
    });
    check(JSON.stringify(ep.tot) === '[["sensor.d"],["sensor.c"]]', 'tableau Énergie : batterie mesurée en total');
    check(JSON.stringify(ep.dir) === '[["sensor.dh","sensor.dg"],["sensor.cg","sensor.cs"],true]', `tableau Énergie : batterie mesurée par sens (HA 2026.12) ${JSON.stringify(ep.dir)}`);
    const pushed = await page.evaluate(async () => {
      const m = await import('/dist/solar-panel.js');
      const run = async (batt) => {
        let saved = null;
        const md = new m.Model();
        md.cfg.entities.total_batt_discharge = 'sensor.d'; md.cfg.entities.total_batt_charge = 'sensor.c';
        md.hass = { callWS: async (msg) => { if (msg.type === 'energy/get_prefs') return saved || { energy_sources: [batt], device_consumption: [] }; if (msg.type === 'energy/save_prefs') saved = msg; return {}; } };
        const ch = await md.pushToEnergy(true);
        return ch.filter((c) => /Batterie/.test(c)).length;
      };
      return [await run({ type: 'battery', stat_energy_to_home: 'sensor.d', stat_energy_from_solar: 'sensor.c' }), await run({ type: 'battery', stat_energy_from: 'sensor.autre', stat_energy_to: 'sensor.autre2' })];
    });
    check(pushed[0] === 0 && pushed[1] === 1, `tableau Énergie : pas de batterie en double si déjà mesurée par sens (${pushed})`);
    await page.screenshot({ path: path.join(OUT, 'demo-desktop.png'), fullPage: true });
    await sp.locator('input[data-act="demo-batt"]').check();
    await page.waitForTimeout(1500);
    check(await sp.locator('#card-battery').evaluate((e) => e.style.display !== 'none'), 'démo avec batterie : carte batterie visible');
    check(await sp.locator('#n-batt').count() === 1, 'démo avec batterie : nœud batterie dans le flux');
    for (const p of ['day', 'week', 'month', 'year']) {
      await sp.locator(`button[data-act="hp"][data-p="${p}"]`).click();
      await page.waitForTimeout(700);
      check(await sp.locator('#histWrap svg path, #histWrap svg rect').count() > 2, `historique « ${p} » rendu`);
    }
    await sp.locator('button[data-act="ctab"][data-t="tou"]').click();
    await page.waitForTimeout(300);
    check(await sp.locator('.tou-tl div').count() >= 6, 'pilotage : frise des 6 plages horaires');
    const soc = sp.locator('.tou-table input[type=number]').nth(1);
    await soc.fill('55'); await soc.press('Tab');
    await page.waitForTimeout(1800);
    check(await page.evaluate(() => document.querySelector('solar-panel')._demoHass.ctl['number.inverter_program_1_soc'].state) === '55', 'pilotage : SoC de la plage 1 modifié');
    await sp.locator('button[data-act="settings"]').click();
    for (const t of ['general', 'install', 'battery', 'sensors', 'energy', 'forecast', 'controls', 'loads', 'display', 'backup']) {
      await sp.locator(`button[data-sa="tab"][data-t="${t}"]`).click();
      await page.waitForTimeout(120);
      check((await sp.locator('.dlg-main').innerHTML()).length > 200, `config : onglet « ${t} »`);
    }
    await sp.locator('button[data-sa="tab"][data-t="install"]').click();
    await page.screenshot({ path: path.join(OUT, 'settings-install.png') });
    await sp.locator('button[data-sa="save"]').click();
    await page.waitForTimeout(1500);
    check(await sp.locator('.overlay').count() === 0, 'config : enregistrement et fermeture');
    // SG06 sans batterie : température DC aberrante ignorée, tarifs lus dans le tableau Énergie au format HA 2026
    await sp.locator('input[data-act="demo-batt"]').uncheck();
    await page.waitForTimeout(1500);
    const dcTxt = await sp.locator('#cb-alerts').evaluate((e) => [...e.querySelectorAll('.statusrow div')].find((d) => /Temp\. DC/.test(d.textContent))?.textContent || '');
    check(/—/.test(dcTxt) && !/-38/.test(dcTxt), `démo : température DC aberrante ignorée (${dcTxt.trim()})`);
    check(/0,202 \/ 0,040/.test(await sp.locator('#cb-kpis').textContent()), 'démo : prix achat/revente lus dans le tableau Énergie (schéma HA 2026)');
    const parsed = await page.evaluate(async () => {
      const { Model } = await import('/dist/solar-panel.js');
      const oldS = Model.parsePrefs({ energy_sources: [{ type: 'grid', flow_from: [{ stat_energy_from: 'a', number_energy_price: 0.2 }], flow_to: [{ stat_energy_to: 'b', number_energy_price: 0.05 }] }] });
      const newS = Model.parsePrefs({ energy_sources: [{ type: 'grid', stat_energy_from: 'linky:1', stat_energy_to: null, number_energy_price: 0.25, number_energy_price_export: 0.06 }, { type: 'home', stat_energy_to: 'sensor.load' }] });
      return { oldS, newS };
    });
    const push26 = await page.evaluate(async () => {
      const { Model } = await import('/dist/solar-panel.js');
      const run = async (prefs) => {
        const m = new Model();
        Object.assign(m.cfg.entities, { total_pv: 'sensor.x_total_production', total_import: 'sensor.x_total_energy_import', total_export: 'sensor.x_total_energy_export' });
        let saved = null;
        m.hass = { callWS: async (msg) => { if (msg.type === 'energy/get_prefs') return JSON.parse(JSON.stringify(prefs)); if (msg.type === 'energy/save_prefs') { saved = msg; return {}; } throw new Error(msg.type); } };
        const changes = await m.pushToEnergy(false);
        return { changes, saved };
      };
      return {
        linky: await run({ energy_sources: [{ type: 'grid', stat_energy_from: 'linky:1', stat_energy_to: null, stat_cost: 'linky:1_cost', number_energy_price: null }] }),
        empty: await run({ energy_sources: [] }),
        legacy: await run({ energy_sources: [{ type: 'grid', flow_from: [], flow_to: [] }] }),
      };
    });
    const gl = push26.linky.saved?.energy_sources.find((s) => s.type === 'grid');
    check(gl && gl.stat_energy_from === 'linky:1' && gl.stat_energy_to === 'sensor.x_total_energy_export' && !gl.flow_from, 'tableau Énergie : ajout de l’injection au format HA 2026 sans remplacer le Linky');
    const ge = push26.empty.saved?.energy_sources.find((s) => s.type === 'grid');
    check(ge && ge.stat_energy_from === 'sensor.x_total_energy_import' && 'number_energy_price_export' in ge && !('flow_from' in ge), 'tableau Énergie : nouvelle source réseau au format HA 2026');
    const gg = push26.legacy.saved?.energy_sources.find((s) => s.type === 'grid');
    check(gg && gg.flow_from[0]?.stat_energy_from === 'sensor.x_total_energy_import', 'tableau Énergie : ancien schéma conservé s’il est déjà utilisé');
    check(parsed.oldS.imp[0] === 'a' && parsed.oldS.exp[0] === 'b' && parsed.oldS.priceExport === 0.05, 'tableau Énergie : ancien schéma (flow_from / flow_to) lu');
    check(parsed.newS.imp[0] === 'linky:1' && parsed.newS.priceImport === 0.25 && parsed.newS.priceExport === 0.06 && parsed.newS.home[0] === 'sensor.load', 'tableau Énergie : schéma HA 2026 (réseau à plat, source « home ») lu');
    check(errs.length === 0, `démo : aucune erreur JS${errs.length ? ` (${errs.join(' | ')})` : ''}`);
    await page.close();
  }

  /* 2. Faux Home Assistant */
  {
    const page = await browser.newPage({ viewport: { width: 1500, height: 1000 }, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
    const errs = watch(page);
    await page.goto(`${base}/tests/pages/mock-ha.html`);
    await page.waitForTimeout(2000);
    const sp = page.locator('solar-panel');
    check(await sp.locator('#onboard').count() === 1, 'HA : écran d’accueil sans configuration');
    await sp.locator('button[data-tab="sensors"]').click();
    await sp.locator('button[data-sa="detect"]').click();
    await page.waitForTimeout(200);
    const msg = await sp.locator('#sMsg').textContent();
    check(/\d{2,} capteurs et \d{2,} commandes/.test(msg), `HA : détection auto (${msg})`);
    await sp.locator('button[data-sa="save"]').click();
    await page.waitForTimeout(3000);
    const st = await page.evaluate(() => ({ prefix: window.store.solar_panel_config?.detect?.prefix }));
    check(st.prefix === 'deye_', 'HA : config enregistrée (frontend/set_system_data)');
    check(await sp.locator('#onboard').count() === 0, 'HA : écran d’accueil masqué après config');
    check(await sp.locator('#ctl-locked').count() === 1, 'HA : pilotage verrouillé par défaut');
    check(await sp.locator('#card-controls .tog').first().isDisabled(), 'HA : commandes désactivées quand verrouillé');
    await sp.locator('#card-controls button[data-tab="controls"]').click();
    await sp.locator('input[data-path="display.controls_locked"]').uncheck();
    await sp.locator('button[data-sa="save"]').click();
    await page.waitForTimeout(2500);
    check(await sp.locator('#ctl-locked').count() === 0, 'HA : pilotage déverrouillé depuis la configuration');
    await sp.locator('#card-controls .tog').first().click();
    await page.waitForTimeout(800);
    const calls = await page.evaluate(() => window.calls.filter((c) => c.startsWith('homeassistant.')));
    check(calls.length === 1 && calls[0].includes('switch.deye_'), `HA : appel de service après déverrouillage (${calls[0] || 'aucun'})`);
    await page.screenshot({ path: path.join(OUT, 'mock-ha.png'), fullPage: true });
    check(errs.length === 0, `HA : aucune erreur JS${errs.length ? ` (${errs.join(' | ')})` : ''}`);
    await page.close();
  }

  /* 3. Mobile */
  {
    const page = await browser.newPage({ viewport: { width: 420, height: 900 }, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
    const errs = watch(page);
    await page.goto(`${base}/tests/pages/demo.html`);
    await page.waitForTimeout(2500);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check(!overflow, 'mobile : pas de débordement horizontal');
    await page.screenshot({ path: path.join(OUT, 'demo-mobile.png'), fullPage: true });
    check(errs.length === 0, 'mobile : aucune erreur JS');
    await page.close();
  }

  await browser.close();
  server.close();
  console.log(failures ? `\n${failures} échec(s)` : '\nTous les tests passent');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
