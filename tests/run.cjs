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
    // Flux : 5 templates sélectionnables (Distribution HA par défaut + Classique + Sankey + Orbital + Cartes & Bus)
    {
      // 1. Défaut : Distribution HA (anneaux, courbes, jauge Maison multi-source, puces MPPT)
      const haChk = await page.evaluate(() => {
        const p = document.querySelector('solar-panel'), R = p.shadowRoot;
        const tpl = R.querySelector('#cb-flow .flow')?.dataset.flowTpl;
        const pvArc = R.querySelector('#ring-hm-solar')?.getAttribute('stroke-dasharray') || '';
        const grArc = R.querySelector('#ring-hm-grid')?.getAttribute('stroke-dasharray') || '';
        const mppts = R.querySelectorAll('#ha-mppts .fpill').length;
        return { tpl, pvArc, grArc, mppts };
      });
      check(haChk.tpl === 'ha_energy' && haChk.mppts >= 2 && !haChk.pvArc.startsWith('0 '), `flux : Distribution HA par défaut avec anneau multi-source et ${haChk.mppts} MPPT`);

      // 2. Classique : points proportionnels à la puissance, couleurs, animation réduite
      await page.evaluate(() => { const p = document.querySelector('solar-panel'); p.cfg.display.flow_template = 'classic'; p._sig = {}; p._render(); });
      await page.waitForTimeout(150);
      const fl = await page.evaluate(() => {
        const p = document.querySelector('solar-panel'), R = p.shadowRoot;
        const g = (id) => { const e = R.querySelector('#f-' + id), c = getComputedStyle(e); return { w: parseFloat(c.strokeWidth), d: parseFloat(c.animationDuration), col: c.stroke }; };
        return { pv: g('pv'), home: g('home'), grid: g('grid') };
      });
      const big = fl.home.w > fl.grid.w ? ['home', 'grid'] : ['grid', 'home'];
      check(fl[big[0]].w > fl[big[1]].w && fl[big[0]].d < fl[big[1]].d, `flux : plus de puissance = points plus gros et plus rapides (${fl.home.w}/${fl.home.d}s vs ${fl.grid.w}/${fl.grid.d}s)`);
      check(/rgb\((47, 163, 94|33, 138, 74)\)/.test(fl.home.col) && /rgb\((58, 134, 224|42, 114, 204)\)/.test(fl.grid.col), `flux : maison verte, réseau bleu (${fl.home.col} / ${fl.grid.col})`);

      // 3. Tous les 5 templates rendus sans erreur + captures
      for (const tid of ['ha_energy', 'classic', 'sankey', 'orbital', 'compact']) {
        const res = await page.evaluate((id) => {
          const p = document.querySelector('solar-panel'), R = p.shadowRoot;
          p.cfg.display.flow_template = id; p._sig = {}; p._render();
          const box = R.querySelector('#cb-flow .flow');
          return {
            tpl: box?.dataset.flowTpl,
            pv: R.querySelector('#v-pv')?.textContent?.trim(),
            home: R.querySelector('#v-home')?.textContent?.trim(),
            grid: R.querySelector('#v-grid')?.textContent?.trim(),
            svg: R.querySelectorAll('#cb-flow svg').length,
          };
        }, tid);
        check(res.tpl === tid && res.svg >= 1 && res.pv && !/^—$/.test(res.pv) && res.home && res.grid, `flux template « ${tid} » : rendu complet (${res.pv} / ${res.home})`);
        await sp.locator('#card-flow').screenshot({ path: path.join(OUT, `flow-${tid}.png`) });
      }
      // Retour au template par défaut (ha_energy)
      await page.evaluate(() => { const p = document.querySelector('solar-panel'); p.cfg.display.flow_template = 'ha_energy'; p._sig = {}; p._render(); });

      // 4. Réduire les animations (respecté sur tous les templates)
      const rp = await browser.newPage({ viewport: { width: 1200, height: 900 }, reducedMotion: 'reduce' });
      await rp.goto(`${base}/tests/pages/demo.html`); await rp.waitForTimeout(2000);
      const rm = await rp.evaluate(() => { const p = document.querySelector('solar-panel'); p.cfg.general.theme = 'light'; p._applyTheme(); const c = getComputedStyle(p.shadowRoot.querySelector('#f-pv')); return [c.strokeDasharray, c.animationName]; });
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
      // historique : production et consommation sur le même graphique
      check(await sp.locator('#cb-history [data-act="hm"][data-m="both"].on').count() === 1, 'historique : « Les deux » par défaut');
      {
        const ht = await sp.locator('#cb-history').textContent();
        check(/▲ Production/.test(ht) && /▼ Consommation/.test(ht) && /Injectée sur le réseau/.test(ht), 'historique : production au-dessus, consommation en dessous, légende en deux groupes');
        check(await sp.locator('#cb-history .hleg .tg').count() === 0, 'historique : la légende ne ressemble plus à des boutons');
      }
      {
        const names = await sp.locator('#cb-roof .str .h span').allTextContents();
        const order = names.map((t) => (t.match(/String (\d)/) || [])[1]).filter(Boolean);
        check(order.join(',') === [...order].sort().join(','), `champ PV : strings dans l’ordre (${order.join(', ')})`);
      }
      await page.screenshot({ path: path.join(OUT, 'demo-day-zoom.png') });
    }
    // ---------------- Bandeau de période (comme le tableau Énergie de HA) ----------------
    {
      const lbl = async () => (await sp.locator('#pbar .pb-t').textContent()).replace(/\s+/g, ' ').trim();
      const P = () => page.evaluate(() => { const p = document.querySelector('solar-panel').period; return [p.start.toISOString(), p.end.toISOString()]; });
      const preset = async (k) => { await sp.locator('[data-act="pb-open"]').click(); await page.waitForTimeout(150); await sp.locator(`[data-act="pb-preset"][data-k="${k}"]`).click(); await page.waitForTimeout(1300); };
      const click = async (a) => { await sp.locator(`#pbar [data-act="${a}"]`).click(); await page.waitForTimeout(1300); };
      const fmt = (d, o) => d.toLocaleDateString('fr-FR', o);
      const now = new Date(), y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
      check(await sp.locator('#pbar .pb-in').count() === 1 && await sp.locator('#pbar [data-act="pb-now"]').count() === 1, 'bandeau : présent en bas avec « Maintenant »');
      check(await lbl() === fmt(now, { weekday: 'short', day: 'numeric', month: 'short' }), `bandeau : aujourd’hui par défaut (${await lbl()})`);
      const pos = await sp.locator('#pbar').evaluate((e) => getComputedStyle(e).position);
      check(pos === 'sticky', 'bandeau : collé en bas de l’écran');
      await sp.locator('[data-act="pb-open"]').click(); await page.waitForTimeout(150);
      const pres = await sp.locator('.pb-pre').allTextContents();
      check(pres.join('|') === "Aujourd'hui|Hier|Cette semaine|Ce mois-ci|Ce trimestre|Cette année|7 derniers jours|30 derniers jours|365 derniers jours|12 derniers mois", 'sélecteur : mêmes raccourcis que HA, dans le même ordre');
      check(await sp.locator('.pb-grid .pb-wd').count() === 7 && await sp.locator('.pb-foot [data-act="pb-apply"]').count() === 1, 'sélecteur : calendrier + Annuler / Sélectionner');
      await page.keyboard.press('Escape'); await page.waitForTimeout(150);
      check(await sp.locator('.pb-pop').count() === 0, 'sélecteur : Échap ferme');
      await preset('yesterday');
      check(await lbl() === fmt(y, { weekday: 'short', day: 'numeric', month: 'short' }), `Hier : ${await lbl()}`);
      check(await page.evaluate(() => localStorage.getItem('energy-default-period-_energy_energy')) === 'yesterday', 'raccourci mémorisé (clé partagée avec le tableau Énergie)');
      check(await sp.locator('.root.past').count() === 1 && await sp.locator('#card-flow > .livebadge').isVisible(), 'période passée : badge « Direct » sur les cartes en direct');
      check(!(await sp.locator('#card-kpis > .livebadge').count()), 'période passée : pas de badge sur les cartes de la période');
      check(/Hier/.test(await sp.locator('#cb-kpis h2').textContent()), 'tuiles : titre « Hier »');
      check(await page.evaluate(() => document.querySelector('solar-panel')._day?.S?.len) === 288, 'courbe : journée d’hier complète (288 points)');
      check(await sp.locator('#histWrap .bar-hit').count() === 24, 'historique : 24 barres horaires pour un jour');
      await click('pb-prev');
      check(await lbl() === fmt(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 2), { weekday: 'short', day: 'numeric', month: 'short' }), `‹ recule d’un jour (${await lbl()})`);
      await click('pb-next'); await click('pb-next'); await click('pb-next');
      check(/production prévue/.test(await sp.locator('#dayInfo').textContent()) && await sp.locator('#dayChart path[stroke-dasharray="5 4"]').count() === 1, 'demain : prévision seule dans la courbe');
      check(/demain/i.test(await sp.locator('#cb-kpis h2').textContent()), 'tuiles : titre « Demain »');
      await click('pb-now');
      check(await lbl() === fmt(now, { weekday: 'short', day: 'numeric', month: 'short' }) && await sp.locator('.root.past').count() === 0, 'Maintenant : retour à aujourd’hui, badges retirés');
      check(await page.evaluate(() => localStorage.getItem('energy-default-period-_energy_energy')) === 'today', 'Maintenant depuis « Hier » : le raccourci mémorisé repasse à « Aujourd’hui » (comme HA)');
      await preset('this_week');
      const ws = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7)), we = new Date(ws.getFullYear(), ws.getMonth(), ws.getDate() + 6);
      check(await lbl() === `${fmt(ws, { day: 'numeric', month: 'short' })}–${fmt(we, { day: 'numeric', month: 'short' })}`, `Cette semaine : ${await lbl()}`);
      check(await page.evaluate(() => document.querySelector('solar-panel')._day?.total) === 7 * 1440, 'courbe : 7 jours continus');
      check(await sp.locator('#histWrap .bar-hit').count() === 7, 'historique : 7 barres journalières');
      check(/Lun \d+/.test(await sp.locator('#dayChart').textContent()), 'courbe : graduations par jour');
      await click('pb-prev');
      const pw = new Date(ws.getFullYear(), ws.getMonth(), ws.getDate() - 7);
      check(await lbl() === `${fmt(pw, { day: 'numeric', month: 'short' })}–${fmt(new Date(pw.getFullYear(), pw.getMonth(), pw.getDate() + 6), { day: 'numeric', month: 'short' })}`, `‹ sur une semaine : semaine précédente (${await lbl()})`);
      await click('pb-now');
      check(await lbl() === `${fmt(ws, { day: 'numeric', month: 'short' })}–${fmt(we, { day: 'numeric', month: 'short' })}`, 'Maintenant sur une semaine : semaine en cours');
      // comparaison
      await click('pb-menu');
      check(/Comparer les données/.test(await sp.locator('.pb-menu').textContent()) && /Télécharger les données/.test(await sp.locator('.pb-menu').textContent()), 'menu ⋮ : Comparer / Télécharger');
      await sp.locator('[data-act="pb-compare"]').click(); await page.waitForTimeout(1500);
      check(/Période précédente/.test(await sp.locator('#cb-history').textContent()) && /comparés/.test(await sp.locator('#cb-history').textContent()), 'comparer : période précédente dans l’historique');
      check(await sp.locator('#dayChart path[stroke-dasharray="1 3"]').count() === 1, 'comparer : production précédente dans la courbe');
      await click('pb-menu'); await sp.locator('[data-act="pb-compare"]').click(); await page.waitForTimeout(800);
      check(!/Période précédente/.test(await sp.locator('#cb-history').textContent()), 'comparer : désactivable');
      // téléchargement
      await click('pb-menu'); await sp.locator('[data-act="pb-csv"]').click(); await page.waitForTimeout(800);
      const csv = await page.evaluate(() => document.querySelector('solar-panel')._lastCSV);
      check(csv && /^periode,production_kwh,consommation_kwh/.test(csv.csv) && csv.csv.split('\n').length === 8, `télécharger : CSV de la période (${csv?.name})`);
      // mois, année
      await preset('this_month');
      check(await lbl() === fmt(now, { month: 'long' }), `Ce mois-ci : ${await lbl()}`);
      await click('pb-next');
      const nm = new Date(now.getFullYear(), now.getMonth() + 1, 1);
      check((await lbl()).startsWith(fmt(nm, { month: 'long' })) && (nm.getFullYear() === now.getFullYear() || (await lbl()).endsWith(`${nm.getFullYear()}`)), `› sur un mois : mois suivant, année en sous-titre si besoin (${await lbl()})`);
      await click('pb-now');
      await preset('this_year');
      check(await lbl() === `${now.getFullYear()}` && await sp.locator('#histWrap .bar-hit').count() === 12, 'Cette année : 12 barres mensuelles');
      check(await page.evaluate(() => document.querySelector('solar-panel')._day?.S?.res) === 'day', 'courbe annuelle : moyennes journalières');
      await preset('now-30d');
      check(await sp.locator('#histWrap .bar-hit').count() === 31, '30 derniers jours : 31 barres (comme HA)');
      // plage libre au calendrier
      await sp.locator('[data-act="pb-open"]').click(); await page.waitForTimeout(150);
      await sp.locator('[data-act="pb-mtoday"]').click();
      const d3 = `${now.getFullYear()}-${now.getMonth() + 1}-3`, d9 = `${now.getFullYear()}-${now.getMonth() + 1}-9`;
      await sp.locator(`.pb-d[data-d="${d3}"]`).click(); await sp.locator(`.pb-d[data-d="${d9}"]`).click();
      check(await sp.locator('.pb-d.in').count() === 7, 'calendrier : plage surlignée');
      await sp.locator('[data-act="pb-apply"]').click(); await page.waitForTimeout(1300);
      const m3 = new Date(now.getFullYear(), now.getMonth(), 3);
      check(await lbl() === `${fmt(m3, { day: 'numeric', month: 'short' })}–${fmt(new Date(now.getFullYear(), now.getMonth(), 9), { day: 'numeric', month: 'short' })}`, `plage libre : ${await lbl()}`);
      await click('pb-prev');
      check(await lbl() === `${fmt(new Date(now.getFullYear(), now.getMonth(), -4), { day: 'numeric', month: 'short' })}–${fmt(new Date(now.getFullYear(), now.getMonth(), 2), { day: 'numeric', month: 'short' })}`, `‹ sur une plage libre : même durée avant (${await lbl()})`);
      await click('pb-now');
      check(await lbl() === `${fmt(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6), { day: 'numeric', month: 'short' })}–${fmt(now, { day: 'numeric', month: 'short' })}`, `Maintenant sur une plage libre : même durée jusqu’à aujourd’hui (${await lbl()})`);
      await page.screenshot({ path: path.join(OUT, 'demo-periode.png') });
      await preset('today');
    }
    // Dashboard en cartes « section » (comme la vue /lovelace/solaire) : un seul bandeau, période commune
    {
      await page.evaluate(async () => {
        const m = await import('/dist/solar-panel.js');
        class Sec extends m.SolarPanel {
          setConfig(c) { this._cardConfig = c; this._section = c.section; }
          _applyConfig(cfg) { const c = structuredClone(cfg); for (const k of Object.keys(c.display.cards)) c.display.cards[k].show = k === this._section; c.display.order = [this._section, ...c.display.order.filter((k) => k !== this._section)]; super._applyConfig(c); }
        }
        if (!customElements.get('test-sec')) customElements.define('test-sec', Sec);
        for (const sec of ['kpis', 'history', 'period']) { const e = document.createElement('test-sec'); e.setConfig({ section: sec }); e.id = `sec-${sec}`; document.body.appendChild(e); }
      });
      await page.waitForTimeout(3000);
      const bars = await page.evaluate(() => ['kpis', 'history', 'period'].map((k) => { const b = document.getElementById(`sec-${k}`).shadowRoot.querySelector('#pbar'); return b && !b.hidden && !!b.querySelector('.pb-in'); }));
      check(bars.join(',') === 'false,false,true', `cartes section : un seul bandeau, dans la carte « period » (${bars})`);
      const sec = page.locator('#sec-period');
      await sec.locator('[data-act="pb-open"]').click(); await page.waitForTimeout(150);
      await sec.locator('[data-act="pb-preset"][data-k="yesterday"]').click(); await page.waitForTimeout(2500);
      const titles = await page.evaluate(() => [document.getElementById('sec-kpis').shadowRoot.querySelector('#cb-kpis h2')?.textContent, document.querySelector('solar-panel').shadowRoot.querySelector('#cb-kpis h2')?.textContent]);
      check(titles.every((t) => /Hier/.test(t || '')), `cartes section : la période choisie s’applique à toutes les cartes (${titles.join(' / ')})`);
      check(await page.evaluate(() => document.getElementById('sec-history').shadowRoot.querySelectorAll('#histWrap .bar-hit').length) === 24, 'cartes section : historique d’hier (24 barres)');
      const secClick = (a) => page.evaluate((x) => { const R = document.getElementById('sec-period').shadowRoot; R.querySelector(`[data-act="${x}"]`).click(); }, a);
      await secClick('pb-menu'); await secClick('pb-compare'); await page.waitForTimeout(2000);
      check(await page.evaluate(() => /Période précédente/.test(document.getElementById('sec-history').shadowRoot.querySelector('#cb-history').textContent)), 'cartes section : « Comparer » partagé');
      await secClick('pb-menu'); await secClick('pb-compare'); await page.waitForTimeout(500);
      await secClick('pb-now'); await page.waitForTimeout(1500);
      // Pied de vue recouvert par une barre de navigation fixe (comme maison-nav-card) : le bandeau remonte
      const lift = await page.evaluate(async () => {
        const per = document.getElementById('sec-period');
        const foot = document.createElement('div'); foot.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:4';
        document.body.appendChild(foot); foot.appendChild(per);
        const host = document.createElement('div'); document.body.appendChild(host);
        host.attachShadow({ mode: 'open' }).innerHTML = '<nav style="position:fixed;z-index:5;left:10%;right:10%;bottom:12px;height:64px;background:#555"></nav>';
        await new Promise((r) => setTimeout(r, 2600));
        const bar = per.shadowRoot.querySelector('.pb-in').getBoundingClientRect(), nav = host.shadowRoot.querySelector('nav').getBoundingClientRect();
        const res = { barBottom: Math.round(bar.bottom), navTop: Math.round(nav.top) };
        host.remove(); await new Promise((r) => setTimeout(r, 2600));
        res.after = Math.round(per.shadowRoot.querySelector('.pb-in').getBoundingClientRect().bottom); res.vh = innerHeight;
        return res;
      });
      check(lift.barBottom <= lift.navTop, `pied de vue : le bandeau passe au-dessus d’une barre fixe (${lift.barBottom} ≤ ${lift.navTop})`);
      check(lift.after > lift.navTop, `pied de vue : il redescend quand la barre fixe disparaît (${lift.after}/${lift.vh})`);
      await page.evaluate(() => ['kpis', 'history', 'period'].forEach((k) => document.getElementById(`sec-${k}`).remove()));
    }
    // Calculs de période : comparaison directe avec la logique de HA
    {
      const r = await page.evaluate(async () => {
        const m = await import('/dist/solar-panel.js');
        const D = (y, mo, d, h = 0, mi = 0, s = 0, ms = 0) => new Date(y, mo - 1, d, h, mi, s, ms);
        const P = (a, b) => ({ start: a, end: b });
        const iso = (x) => `${x.start.getFullYear()}-${x.start.getMonth() + 1}-${x.start.getDate()}/${x.end.getFullYear()}-${x.end.getMonth() + 1}-${x.end.getDate()} ${x.end.getHours()}:${x.end.getMinutes()}`;
        const now = D(2026, 12, 17, 13);
        return {
          q: iso(m.presetRange('this_quarter', now)), y12: iso(m.presetRange('now-12m', now)), d7: iso(m.presetRange('now-7d', now)),
          shM: iso(m.shiftRange(P(D(2026, 2, 1), D(2026, 2, 28, 23, 59, 59, 999)), true)),
          shQ: iso(m.shiftRange(P(D(2026, 10, 1), D(2026, 12, 31, 23, 59, 59, 999)), false)),
          nowQ: iso(m.nowRange(P(D(2025, 4, 1), D(2025, 6, 30, 23, 59, 59, 999)), now)),
          kinds: [m.simpleRange(m.presetRange('this_quarter', now)), m.simpleRange(m.presetRange('now-12m', now)), m.simpleRange(m.presetRange('now-7d', now))].join(','),
          cmpM: iso(m.compareRange(P(D(2026, 3, 1), D(2026, 3, 31, 23, 59, 59, 999)))),
          grains: [m.energyGrain(m.presetRange('today', now)), m.energyGrain(m.presetRange('this_week', now)), m.energyGrain(m.presetRange('now-365d', now)), m.powerGrain(m.presetRange('this_month', now))].join(','),
          lbl: [m.periodLabel(m.presetRange('this_quarter', now), now).title, m.periodLabel(P(D(2025, 12, 29), D(2026, 1, 4, 23, 59, 59, 999)), now).sub].join('|'),
        };
      });
      check(r.q === '2026-10-1/2026-12-31 23:59', `Ce trimestre : ${r.q}`);
      check(r.y12 === '2026-1-1/2026-12-31 23:59', `12 derniers mois : ${r.y12}`);
      check(r.d7 === '2026-12-10/2026-12-17 23:59', `7 derniers jours (8 jours civils comme HA) : ${r.d7}`);
      check(r.shM === '2026-3-1/2026-3-31 23:59', `› sur février : mars entier (${r.shM})`);
      check(r.shQ === '2026-7-1/2026-9-30 23:59', `‹ sur un trimestre (${r.shQ})`);
      check(r.nowQ === '2026-10-1/2026-12-31 23:59', `Maintenant sur un trimestre (${r.nowQ})`);
      check(r.kinds === 'quarter,year,other', `nature des plages, « 12 derniers mois » en décembre = l’année (${r.kinds})`);
      check(r.cmpM === '2026-2-1/2026-2-28 23:59', `comparer mars → février entier (${r.cmpM})`);
      check(r.grains === 'hour,day,month,hour', `regroupements HA (${r.grains})`);
      check(r.lbl === 'oct.–déc.|2025–2026', `libellés (${r.lbl})`);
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
    for (const p of ['today', 'this_week', 'this_month', 'this_year']) {
      await sp.locator('[data-act="pb-open"]').click(); await page.waitForTimeout(150);
      await sp.locator(`[data-act="pb-preset"][data-k="${p}"]`).click();
      await page.waitForTimeout(1200);
      check(await sp.locator('#histWrap svg path, #histWrap svg rect').count() > 2, `historique « ${p} » rendu (avec batterie)`);
    }
    await sp.locator('[data-act="pb-open"]').click(); await page.waitForTimeout(150);
    await sp.locator('[data-act="pb-preset"][data-k="today"]').click(); await page.waitForTimeout(800);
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
    await sp.locator('button[data-sa="tab"][data-t="display"]').click();
    await page.waitForTimeout(150);
    check(await sp.locator('.tpl-card').count() === 5, 'config affichage : 5 templates de flux proposés');
    await sp.locator('.tpl-card[data-tpl="orbital"]').click();
    await page.waitForTimeout(120);
    check(await sp.locator('.tpl-card[data-tpl="orbital"].on').count() === 1, 'config affichage : sélection visuelle du template');
    await page.screenshot({ path: path.join(OUT, 'settings-display.png') });
    await sp.locator('.tpl-card[data-tpl="ha_energy"]').click();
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
    // Bridage zéro-export, cache WS partagé entre cartes et unavailable()
    const v32 = await page.evaluate(async () => {
      const { Model } = await import('/dist/solar-panel.js');
      const conn = {};
      let wsCalls = 0;
      const mkHass = () => ({
        connection: conn,
        states: {
          'sensor.d_pv_power': { state: '1200', attributes: { unit_of_measurement: 'W' } },
          'sensor.d_pv2_power': { state: '1000', attributes: { unit_of_measurement: 'W' } },
          'sensor.d_pv3_power': { state: '200', attributes: { unit_of_measurement: 'W' } },
          'sensor.d_grid_power': { state: '20', attributes: { unit_of_measurement: 'W' } },
          'sensor.d_load_power': { state: '1220', attributes: { unit_of_measurement: 'W' } },
          'sensor.d_dc_temperature': { state: 'unavailable', attributes: {} },
          'sensor.d_generator_energy': { state: 'unknown', attributes: {} },
          'sensor.d_total_losses': { state: 'unknown', attributes: {} },
          'binary_sensor.bridage': { state: 'on', attributes: {} },
          'sensor.surplus': { state: '1450', attributes: { unit_of_measurement: 'W' } },
        },
        callWS: async (msg) => { wsCalls++; if (msg.type === 'energy/get_prefs') return { energy_sources: [] }; return {}; },
      });
      const m1 = new Model(), m2 = new Model();
      m1.setHass(mkHass()); m2.setHass(mkHass());
      await Promise.all([m1.loadPrefs(), m2.loadPrefs()]);
      m1.cfg.battery.mode = 'off';
      Object.assign(m1.cfg.entities, {
        pv_power: 'sensor.d_pv_power', pv2_power: 'sensor.d_pv2_power', pv3_power: 'sensor.d_pv3_power',
        grid_power: 'sensor.d_grid_power', load_power: 'sensor.d_load_power',
        dc_temperature: 'sensor.d_dc_temperature', total_gen: 'sensor.d_generator_energy', total_losses: 'sensor.d_total_losses',
        curtailment: 'binary_sensor.bridage', surplus_est: 'sensor.surplus',
      });
      const snap = m1.snapshot();
      return {
        wsCalls,
        unavail: m1.unavailable().length,
        hasCurtAlert: snap.alerts.some((a) => /bridée/i.test(a.title) && /1,45 kW/.test(a.detail)),
        hasMpptWarn: snap.alerts.some((a) => /Écart/.test(a.title)),
      };
    });
    // Passage de minuit, relecture incrémentale de l'historique, mémoire
    const mid = await page.evaluate(async () => {
      const { Model } = await import('/dist/solar-panel.js');
      const RD = Date, SP = customElements.get('solar-panel');
      const d0 = new RD(2026, 11, 21), base = new RD(2026, 11, 21, 14, 2).getTime();
      let off = 0; const q = [];
      window.Date = class extends RD { constructor(...a) { if (a.length) super(...a); else super(base + off); } static now() { return base + off; } };
      try {
        const H = {
          connection: {}, states: { 'sensor.pv': { state: '1', attributes: { unit_of_measurement: 'W' } } },
          callWS: async (m) => {
            q.push(m);
            if (m.type.startsWith('history')) {
              const a = +new RD(m.start_time), rows = [{ s: '7', lu: a / 1000 }];
              for (let t = +d0; t <= Math.min(base + off, +new RD(m.end_time) - 1); t += 300e3) if (t + 60e3 > a) rows.push({ s: String((t - d0) / 300e3), lu: (t + 60e3) / 1000 });
              return { 'sensor.pv': rows };
            }
            return { 'sensor.e': [{ start: +d0, change: off > 36e5 ? 20 : 8 }] };
          },
        };
        const m = new Model(); m.setHass(H); m.cfg.entities.pv_power = 'sensor.pv';
        m.statIds = () => ({ pv: ['sensor.e'], imp: [], exp: [], bd: [], bc: [], home: [] });
        const P = { start: d0, end: new RD(2026, 11, 21, 23, 59, 59, 999) };
        const a = (await m.stats(P, 'day')).buckets[0].pv;
        await m.loadHistory(); off = 10 * 60e3; await m.loadHistory();
        const hq = q.filter((x) => x.type.startsWith('history'));
        const inc = { from: new RD(hq[1].start_time).getHours(), len: m.series.len, okVals: m.series.pv.every((v, i) => v === i) };
        off = 20 * 36e5; const b = (await m.stats(P, 'day')).buckets[0].pv;
        // « Aujourd'hui » suit le changement de jour ; une période choisie ne bouge pas
        const Sh = window.__solarPanelPeriod, keep = { ...Sh };
        const run = (hours, follow) => { let got = null; Sh.period = P; Sh.follow = follow; off = hours * 36e5; SP.prototype._followToday.call({ model: m, setPeriod: (x) => { got = x.start.getDate(); } }); return got; };
        const fol = [run(10.5, true), run(11.2, true), run(11.2, false)];
        Object.assign(Sh, keep);
        return { a, b, inc, fol };
      } finally { window.Date = RD; }
    });
    check(mid.a === 8 && mid.b === 20, `minuit : la journée terminée est relue en entier (${mid.a} → ${mid.b} kWh)`);
    check(mid.inc.from === 13 && mid.inc.len === 171 && mid.inc.okVals, `historique : seuls les derniers points sont relus, sans trou (${JSON.stringify(mid.inc)})`);
    check(mid.fol[0] === null && mid.fol[1] === 22 && mid.fol[2] === null, `minuit : « Aujourd’hui » suit le nouveau jour après 1 h, pas une autre période (${mid.fol})`);
    check(v32.wsCalls === 1, `cache WS partagé : 1 appel pour 2 cartes simultanées (${v32.wsCalls})`);
    check(v32.unavail === 0, `unavailable() : ignore Temp. DC sans batterie et totaux à unknown (${v32.unavail})`);
    check(v32.hasCurtAlert && !v32.hasMpptWarn, 'bridage zéro-export : info surplus affichée et pas de fausse alerte d’écart MPPT');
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
    // Upgrade asynchrone (ex. loader.js) : hass posé comme propriété propre avant upgrade ne doit pas bloquer en mode démo
    const upg = await page.evaluate(async () => {
      const m = await import('/dist/solar-panel.js');
      const realH = document.querySelector('solar-panel')._realHass;
      const el = document.createElement('solar-panel');
      Object.defineProperty(el, 'hass', { value: realH, writable: true, configurable: true, enumerable: true });
      document.body.appendChild(el);
      await new Promise((r) => setTimeout(r, 900));
      const res = { demo: el._demo, hasReal: !!el._realHass, ownHass: Object.prototype.hasOwnProperty.call(el, 'hass') };
      el.remove();
      return res;
    });
    check(!upg.demo && upg.hasReal && !upg.ownHass, `HA : upgrade asynchrone (loader.js) récupère hass sans passer en démo (${JSON.stringify(upg)})`);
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
    const sp = page.locator('solar-panel');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check(!overflow, 'mobile : pas de débordement horizontal');
    await page.setViewportSize({ width: 900, height: 900 }); await page.waitForTimeout(400);
    check(await sp.locator('#pbar .pb-acts [data-act="pb-now"]').count() === 1, 'bandeau large : « Maintenant » visible');
    await page.setViewportSize({ width: 420, height: 900 }); await page.waitForTimeout(400);
    check(await sp.locator('#pbar [data-act="pb-now"]').count() === 0, 'mobile : « Maintenant » passe dans le menu ⋮ (comme HA), y compris après redimensionnement');
    await sp.locator('#pbar [data-act="pb-menu"]').click(); await page.waitForTimeout(200);
    check(await sp.locator('.pb-menu [data-act="pb-now"]').count() === 1, 'mobile : « Maintenant » dans le menu');
    await sp.locator('.pb-menu [data-act="pb-now"]').click(); await page.waitForTimeout(300);
    await sp.locator('#pbar [data-act="pb-open"]').click(); await page.waitForTimeout(200);
    const pop = await sp.locator('.pb-pop').boundingBox();
    check(pop && pop.x >= 0 && pop.x + pop.width <= 421, `mobile : sélecteur dans l’écran (${pop && Math.round(pop.x)}–${pop && Math.round(pop.x + pop.width)})`);
    await page.screenshot({ path: path.join(OUT, 'demo-mobile-periode.png') });
    await page.keyboard.press('Escape');
    await page.screenshot({ path: path.join(OUT, 'demo-mobile.png'), fullPage: true });
    check(errs.length === 0, 'mobile : aucune erreur JS');
    await page.close();
  }

  await browser.close();
  server.close();
  console.log(failures ? `\n${failures} échec(s)` : '\nTous les tests passent');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
