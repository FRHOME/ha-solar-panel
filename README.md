# ha-solar-panel

Tableau de bord solaire plein écran pour Home Assistant (`panel_custom`), conçu pour l'onduleur hybride
**Deye SUN-8K-SG06LP1-EU-BM3** (3 MPPT), utilisable avec les autres Deye monophasés basse tension (SG0xLP1 / Sunsynk), remonté par **ha-solarman**, avec l'historique et la prévision
du **tableau Énergie** (Helios Forecast, Forecast.Solar…). Tout se configure dans la popup ⚙ du panneau.

> **SG06LP1 et ha-solarman** : ce modèle ne figure pas encore parmi les appareils confirmés de ha-solarman.
> Sur une installation réelle (profil `deye_hybrid`, 3 MPPT), les **lectures** sont cohérentes : PV par MPPT,
> réseau, charge, sortie onduleur, compteurs. Les **écritures** ne sont pas vérifiées : le pilotage est verrouillé
> par défaut ; compare les réglages affichés avec l'écran de l'onduleur avant de le déverrouiller.

## Installation avec HACS (mises à jour automatiques)

1. HACS → ⋮ → **Dépôts personnalisés** → `https://github.com/FRHOME/ha-solar-panel`, catégorie **Dashboard**.
2. Installer « Solar Panel (Deye / ha-solarman) ». Le fichier arrive dans `/config/www/community/ha-solar-panel/`.
3. Dans `configuration.yaml` :

```yaml
panel_custom:
  - name: solar-panel
    sidebar_title: Solaire
    sidebar_icon: mdi:solar-power-variant
    url_path: solaire
    module_url: /hacsfiles/ha-solar-panel/solar-panel.js
```

4. Redémarrer HA, ouvrir **Solaire**, puis **Configurer les capteurs → Trouver le préfixe → Détecter automatiquement → Enregistrer**.

### Installer les mises à jour toute seules

Le dépôt n'utilise pas de releases : HACS suit directement les commits de `main`. HACS crée une entité de mise à jour pour le dépôt (vérifie son nom exact dans Paramètres → Entités, en cherchant `solar panel`).
Cette automatisation l'installe chaque nuit :

```yaml
alias: Solar Panel — mise à jour automatique
triggers:
  - trigger: time
    at: "03:30:00"
conditions:
  - condition: state
    entity_id: update.solar_panel_deye_ha_solarman_update   # à adapter
    state: "on"
actions:
  - action: update.install
    target:
      entity_id: update.solar_panel_deye_ha_solarman_update  # à adapter
mode: single
```

Le panneau vérifie toutes les 30 minutes si une version plus récente du fichier a été installée. Si c'est le cas,
une pastille « vX.Y.Z installée · recharger » apparaît dans l'en-tête : un clic recharge la page avec la nouvelle version
(pratique sur la tablette murale).

### Sans HACS

Copier `dist/solar-panel.js` dans `/config/www/solar-panel/` et utiliser `module_url: /local/solar-panel/solar-panel.js?v=2`.

## Ce que contient le panneau

| Carte | Contenu |
|---|---|
| Flux en temps réel | Solaire, réseau, maison, batterie, port GEN et consommateurs suivis. La vitesse d'animation suit la puissance, avec une alerte « réseau coupé ». |
| Aujourd'hui | Production comparée à la prévision et à ce qu'il reste, conso, autoconsommation, autoproduction, réseau, gain en € |
| Bandeau de période | En bas de page, identique au tableau Énergie de HA : raccourcis, calendrier, ‹ ›, Maintenant, comparer, télécharger. Les cartes de chiffres, la courbe, l’historique et le bilan suivent la période ; les cartes en direct portent un badge « Direct ». |
| Courbe du jour | Production, prévision, conso, soutirage, injection. Zoom et déplacement (souris, trackpad, pincement, clavier, vue d’ensemble), autres jours au calendrier, bouton Direct. Courbe SoC séparée, infobulle, tableau horaire. |
| Champ PV | Toiture dessinée (rangées × colonnes, paysage ou portrait) avec la puissance par panneau. Pour chaque MPPT : V, A, % de la crête. Rendement en kWh/kWc et pic du jour. |
| Batterie | SoC, charge et décharge, autonomie estimée, V, A, température, BMS, cycles, rendement. **Masquée s'il n'y a pas de batterie.** |
| État & alertes | État, alarme et défaut Deye, réseau, températures, BMS. Écart entre MPPT (ombrage), tension proche des 500 V, pleine puissance, entités indisponibles. |
| Historique | Statistiques du **tableau Énergie** par jour, semaine, mois ou année, avec navigation. Production et consommation côte à côte sur le même graphique (ou séparément), totaux, comparaison avec la période précédente. |
| Prévision | Aujourd'hui, demain, 7 jours, **meilleure fenêtre solaire de N heures** (utile pour programmer les chauffe-eau). |
| Bilan du jour | Où part la production, d'où vient la conso |
| Consommateurs suivis | Chauffe-eau, clim… En lecture seule : état, puissance, énergie du jour, part couverte par le solaire. |
| Pilotage onduleur | Mode de travail, priorité PV, injection, limites, peak shaving, batterie, **6 programmes horaires** (frise et tableau), port GEN / Smart load, système. Les réglages installateur sont masqués par défaut. |
| Tous les capteurs | Tous les capteurs associés, par groupe. Un clic ouvre la fiche HA de l'entité. |

## Points importants

- **Batterie absente ou présente** : en mode auto, la batterie est détectée par sa tension (> 30 V ; plage Deye 40–60 V),
  par une puissance mesurée, ou par le mode « No Battery » de l'onduleur. Sans batterie, le nœud, la carte, la courbe SoC
  et les commandes batterie disparaissent. Le mode « Gestion batterie » reste accessible pour la déclarer le jour où tu l'installes.
- **Tableau Énergie** : l'historique, les prix (sinon prix fixes ou entités, par ex. Tempo) et la prévision (`energy/solar_forecast`)
  viennent du tableau Énergie de HA. Ajoute **Helios Forecast** comme prévision de ta production solaire, et il apparaîtra ici.
  Le bouton « Ajouter mes compteurs Deye au tableau Énergie » (onglet Énergie & tarifs) déclare production, soutirage,
  injection et batterie s'ils n'y sont pas encore.
- **Signes** : par défaut, le réseau est positif en soutirage et la batterie positive en décharge (convention ha-solarman).
  À vérifier en plein jour avec du surplus : le réseau doit afficher « Injection ». Sinon, inverse le signe dans l'onglet Capteurs.
- **Attributs** : syntaxe `entity_id|attribut`. Par exemple, les données BMS de ha-solarman sont des attributs : `sensor.inverter_battery|Battery BMS SOC`.
- **Chauffe-eau** : le panneau ne les pilote pas, il se contente de les afficher. Ton automatisation horaire garde la main (confort des Airbnb).
- **Réglages sensibles** (mode batterie, BMS, port GEN, marche/arrêt, protections réseau) : une confirmation est demandée avant de les appliquer.
- **Stockage** : la configuration est enregistrée dans HA, partagée entre tous les utilisateurs si ta version de HA le permet,
  sinon propre à ton utilisateur. L'onglet **Sauvegarde** permet d'exporter et d'importer la configuration en JSON.

## Ton installation (valeurs par défaut)

12 panneaux de 500 Wc posés en paysage (4 rangées × 3 colonnes), soit 6 kWc, en 2 strings de 6 panneaux (un par MPPT).
Renseigne Vmp et Voc du panneau dans l'onglet Installation : le panneau vérifie la plage MPPT (150–425 V),
la tension à froid (max 500 V) et le courant (max 32 A par MPPT).


## Évolution du projet

Le projet est amélioré régulièrement par un agent (Claude), selon une règle mixte :

- **Affichage, calculs, alertes** : poussés directement sur `main`. HACS suit les commits de `main` et propose la mise à jour.
- **Tout ce qui agit sur l'onduleur ou sur la configuration HA** : proposé en *pull request* (libellé `pilotage`) et publié seulement après validation.

**Une idée ou un bug ?** Ouvre une [issue](https://github.com/FRHOME/ha-solar-panel/issues/new/choose) : l'agent traite en priorité celles du propriétaire du dépôt au passage suivant (le lundi), puis répond dans l'issue.

Chaque version est décrite dans [CHANGELOG.md](CHANGELOG.md). Les consignes de l'agent sont dans [CLAUDE.md](CLAUDE.md).

## Développement

```sh
npm install && npx playwright install chromium
sh build.sh        # src/*.js → dist/solar-panel.js
npm test           # tests de bout en bout (démo, faux HA, mobile) → captures dans tests/out/
npm run bump -- 2.1.0
```

Pour la démo locale : servir le dépôt (`python3 -m http.server`) et ouvrir `tests/pages/demo.html`.

### Dashboard en cartes « section »

Si tu affiches les cartes du panneau une par une dans un dashboard (carte personnalisée qui hérite de `SolarPanel`
et définit `_cardConfig.section`), toutes les cartes partagent la même période. Le bandeau de période ne s'affiche
que dans la carte `section: period`, à mettre en pied de vue, comme le tableau Énergie de HA :

```yaml
footer:
  card:
    type: custom:solar-section-card
    section: period
```
