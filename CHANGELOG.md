# Journal des modifications

Format : une section par version (`## x.y.z — AAAA-MM-JJ`), la plus récente en haut.

## 3.3.1 — 2026-12-24

- **Finitions visuelles des templates de flux** : correction du dimensionnement des icônes dans *Cartes & Bus* (`.flow > svg`), branchement vertical *Maison → Suivis* dans *Flux Sankey*, ajustement des marges internes sur *Distribution HA* et *Néon Orbital*, et libellés compacts dans la galerie des réglages.

## 3.3.0 — 2026-12-24

- **5 templates modulaires pour le flux en temps réel** (`display.flow_template`, socle extensible pour les futurs thèmes globaux) :
  - **Distribution HA** (nouveau défaut) : inspiré de la carte Énergie native de Home Assistant avec anneaux circulaires, courbes organiques animées, jauge Maison multi-source (solaire / batterie / réseau), valeurs W + kWh du jour, détail live par MPPT et badge bridage zéro-export.
  - **Classique Deye** : schéma historique en étoile centré sur l'onduleur.
  - **Flux Sankey** : rubans proportionnels des sources vers les usages, incluant un ruban hachuré de surplus bridé.
  - **Néon Orbital** : cadran central d'autonomie et 4 cartes d'angle reliées par bus orthogonaux, pensé pour tablette murale.
  - **Cartes & Bus** : barre de mix en direct, bus SVG horizontal et tuiles modernes mobile-first.
- **Sélecteur visuel dans Réglages → Affichage** : galerie cliquable des 5 styles avec miniatures vectorielles, mise à jour sans reconstruction DOM inutile (animations stables) et compatibilité complète avec les thèmes clair/sombre, couleurs personnalisées et « réduire les animations ».

## 3.2.3 — 2026-12-22

- **Passage de minuit** : une journée consultée avant sa fin est relue une fois terminée. « Hier » ne garde plus des totaux incomplets quand la page reste ouverte (tablette murale).
- **Nouveau jour** : si « Aujourd'hui » est affiché, le panneau passe au jour suivant à 1 h du matin, comme le tableau Énergie de HA. Une autre période choisie ne bouge pas.
- **Courbe d'une période en cours** (semaine, mois) : elle se rafraîchit toutes les 2 minutes au lieu de rester figée.
- **Mémoire et réseau** : l'historique brut n'est plus gardé en mémoire (seule la courbe à 5 minutes l'est), et chaque rafraîchissement ne relit que les dernières minutes au lieu de toute la journée. Rien n'est rafraîchi quand l'onglet est masqué.
- **Auto-détection** : les capteurs « Solaire - Bridage actif » et « Solaire - Surplus estimé » sont associés automatiquement.

## 3.2.2 — 2026-12-22

- **Chargement asynchrone (`loader.js`)** : corrige un blocage en mode démo lorsque Home Assistant crée `<solar-panel>` et affecte `hass` / `panel` / `narrow` avant la fin de l'import dynamique (`_upgradeProps()` réapplique ces propriétés à la connexion, et le panneau sort automatiquement de la démo de repli dès que `hass` arrive).

## 3.2.1 — 2026-12-22

- **Commandes SG06 V120** : ajout dans le catalogue `CONTROLS` de l'auto-détection du sens de la pince CT externe (registre 281, sensible), et des réglages borne VE (registre 489 bit 0 « Solaire seul », registre 490 « Puissance max »). Le verrouillage du pilotage reste actif par défaut.
- **Stockage de config (`ConfigStore`)** : déduplication des lectures simultanées (`frontend/get_system_data`) entre cartes « section » d'une même page (invalidé automatiquement à l'enregistrement).
- **Horloge (`input_datetime`)** : envoi de l'heure locale au lieu de l'UTC lors de la synchronisation d'un `input_datetime`.

## 3.2.0 — 2026-12-22

- **Performance des dashboards en cartes « section »** : les appels WebSocket (`energy/get_prefs`, `energy/solar_forecast`, historique et statistiques recorder) sont désormais mutualisés et dédupliqués entre toutes les cartes de la page via `hass.connection`. Les cartes qui n'en ont pas besoin (comme `section: period` en pied de vue) ne chargent plus l'historique, la prévision ni `_checkUpdate()`.
- **Bridage zéro-export & surplus estimé** : deux nouveaux capteurs optionnels (`curtailment` et `surplus_est`) affichent « Bridé (+X W dispo) » sur le nœud Solaire du flux, ajoutent une note informative et évitent les fausses alertes d'écart entre MPPT pendant un bridage asymétrique.
- **Capteurs SG06 V120 en lecture seule & alertes** : ajout de `sd_card_status` (avec alerte en cas de défaut), `ct_ratio`, `grid_reactive_power`, `forced_off_grid`, `ev_off_grid_soc`, `deye_battery_packs`, `deye_battery_remaining_ah` et auto-détection de `deye_battery_soh`. Sans batterie, `dc_temperature` n'est plus signalée indisponible, pas plus que `total_gen` / `total_losses` lorsqu'ils restent à `unknown` (0 kWh).
- **Horloge simulée** : `stats()`, `powerRange()` et `stringEnergy()` utilisent `this.now()` au lieu de `new Date()`.

## 3.1.0 — 2026-12-18

- **Réglages propres au SG06LP1** (protocole Deye V120), exposés par l'intégration Solarman adaptée : limite de soutirage (registre 36, onglet Fonctionnement), mode silencieux (registre 34), balayage MPPT multipoint (registre 28, bit 5) et mode basse consommation (registre 28, bit 2), dans l'onglet Système. Le verrouillage du pilotage s'applique toujours.

## 3.0.3 — 2026-12-17

- **Bandeau en pied de vue** : s'il est recouvert par une barre fixe du dashboard (barre de navigation en bas de l'écran, comme `maison-nav-card`), il remonte automatiquement juste au-dessus, et redescend quand elle disparaît.

## 3.0.2 — 2026-12-17

- **Dashboards faits de cartes « section »** (cartes Lovelace qui héritent du panneau, comme `solar-section-card`) : une seule période pour toutes les cartes de la page, et le bandeau n'apparaît plus dans chaque carte. Il s'affiche dans une carte dédiée `section: period`, à placer en pied de vue (`footer`), comme le sélecteur de dates du tableau Énergie. « Comparer les données » est aussi partagé.

## 3.0.1 — 2026-12-17

Corrections relevées en vérifiant la 3.0.0 sur l'installation réelle :
- **Consommation** : si le compteur « maison » est nettement inférieur au bilan des autres compteurs (compteur installé en cours de période, ou interrompu), le bilan est utilisé. Corrige une année où le soutirage dépassait la consommation.
- **Résumé de la courbe** : sur toute la période, mêmes totaux que les tuiles et l'historique (compteurs d'énergie) au lieu de l'intégration de la puissance, qui sous-estime quand l'onduleur ne répond pas (la nuit sans batterie). L'intégration reste utilisée sur une plage zoomée.
- **Bandeau** : se réorganise quand la largeur change (rotation de la tablette, fenêtre redimensionnée).
- **Onduleur qui ne répond pas** : « Onduleur injoignable » (en rouge) et « indisponible » dans le flux, au lieu de « non configuré ».
- **Prévision du jour** : même chiffre dans le résumé de la courbe que dans la tuile Production.
- **Champ PV** : énergie de chaque string calculée sur des moyennes horaires quelle que soit la période (les moyennes journalières la surestimaient quand l'onduleur ne répond pas la nuit), et plus de séparateurs vides quand les mesures sont indisponibles.

## 3.0.0 — 2026-12-17

**Navigation dans le temps identique au tableau Énergie de Home Assistant.** Retour arrière possible à tout moment : la branche `v2-stable` contient la v2.7.0.

- **Bandeau de période en bas de page**, comme dans HA : calendrier + libellé (« jeu. 17 déc. », « 14 déc.–20 déc. », « décembre », « 2026 », année en sous-titre si besoin), puis **Maintenant**, **‹ ›** et **⋮**. Sur téléphone, « Maintenant » passe dans le menu ⋮, comme dans HA.
- **Sélecteur** : les mêmes raccourcis, dans le même ordre (Aujourd'hui, Hier, Cette semaine, Ce mois-ci, Ce trimestre, Cette année, 7 / 30 / 365 derniers jours, 12 derniers mois) et un calendrier de plage libre (Annuler / Sélectionner).
- **Mêmes règles que HA** (reprises de son code) : ‹ › décalent d'un mois entier pour une plage de mois, sinon du même nombre de jours ; « Maintenant » garde le type de période ; le dernier raccourci est mémorisé (préférence partagée avec le tableau Énergie), « Hier » rouvre sur « Aujourd'hui » ; regroupements par heure (≤ 2 jours), par jour (≤ 35 jours) ou par mois, et puissances par 5 min (≤ 8 jours), par heure (≤ 64 jours) ou par jour.
- **Menu ⋮** : « Comparer les données » (période précédente en barres grisées dans l'historique, en pointillés dans la courbe, écarts en % dans les totaux) et « Télécharger les données » (CSV de la période).
- **Cartes qui suivent la période** : tuiles de chiffres, courbe de puissance (un ou plusieurs jours, zoom conservé), historique, bilan, champ PV (rendement, pic, énergie de chaque string).
- **Cartes toujours en direct** (flux, état et alertes, batterie, prévision, consommateurs, pilotage, capteurs) : badge « ● Direct » quand la période affichée ne contient pas l'instant présent.
- Les navigations propres à la courbe (jour précédent / suivant, calendrier, Direct) et à l'historique (Jour / Semaine / Mois / Année, ‹ ›) sont retirées : tout passe par le bandeau.

## 2.7.0 — 2026-12-17

- **Historique « Prod. et conso » repensé** (l'ancien « Les deux » était illisible) : la production est au-dessus de l'axe, la consommation en dessous, une seule colonne par période. Au-dessus : consommée sur place (orange) et injectée (orange clair). En dessous : couverte par le solaire (orange) et par le réseau (bleu). L'orange se retrouve de part et d'autre : c'est le solaire autoconsommé. La légende est en deux groupes et ne ressemble plus à des boutons.
- **Courbe du jour : jours suivants** : « › » avance au-delà d'aujourd'hui tant que la prévision couvre le jour (Solcast : environ 7 jours). La courbe prévue, le total prévu, le pic prévu et le tableau horaire s'affichent ; le calendrier va jusqu'au dernier jour prévu. Pour aujourd'hui et les jours passés, le résumé indique aussi la production prévue sur la plage affichée.
- **Champ PV** : les strings sont listés dans l'ordre de leur numéro (String 1 puis String 2), et non plus dans l'ordre des MPPT.

## 2.6.0 — 2026-12-16

- **Flux en temps réel façon topologie UniFi** : les points grossissent (3,5 → 10,5) et accélèrent (×14) avec la puissance qui transite, et rétrécissent / ralentissent quand elle baisse.
- **Nouvelles couleurs** : solaire inchangé, **réseau en bleu**, **maison en vert**, batterie en rose (comme le tableau Énergie de HA, pour ne pas la confondre avec la maison). Elles s'appliquent aussi aux courbes et à l'historique.
- **Couleurs personnalisables** (solaire, réseau, maison, batterie) dans ⚙ → Affichage → Flux et couleurs, avec un bouton « Couleurs par défaut ».
- **Correctif des traits pleins à la place des points** : quand l'appareil demande de réduire les animations (Windows « Effets d'animation » désactivés, Android « Supprimer les animations »…), le flux affichait des traits pleins. Il garde maintenant des points, fixes, et une option « Animation du flux » permet de forcer l'animation (Automatique / Toujours animée / Points fixes).

## 2.5.0 — 2026-12-16

- **Tableau heure par heure réparé** : il se refermait tout seul à chaque rafraîchissement (l'ouvrir agrandit la carte, ce qui relançait un rendu complet). Il reste ouvert, défile horizontalement sur mobile et a une ligne de total.
- **Courbe du jour navigable** : zoom de la journée entière jusqu'à 20 minutes, avec des graduations et une échelle de puissance qui s'adaptent à la plage affichée.
  - Souris : glisser pour sélectionner une plage et zoomer, glisser pour se déplacer une fois zoomé (Maj + glisser pour une nouvelle plage), Ctrl/⌘ + molette pour zoomer sous le curseur, défilement horizontal du trackpad pour se déplacer, double-clic pour revenir à la journée entière.
  - Tactile : pincer pour zoomer et se déplacer, un doigt pour lire les valeurs, double-tap pour tout afficher. Le défilement vertical de la page reste possible.
  - Vue d'ensemble sous la courbe : glisser la fenêtre pour se déplacer, ses bords pour zoomer, ou tracer une plage.
  - Clavier : flèches, + / −, 0, Page préc./suiv. pour changer de jour. Boutons − / + / ⤢ animés.
  - Points sur les courbes au survol, et résumé de la plage affichée (production, conso, soutirage, injection, pic).
- **Autres jours** : jour précédent / suivant et choix au calendrier. Le zoom est conservé d'un jour à l'autre pour comparer la même plage. Si le recorder a purgé le détail 5 min, la courbe utilise les moyennes horaires des statistiques longue durée (signalé « résolution horaire »). Bouton **Direct** pour revenir à aujourd'hui sur la journée entière.
- **Courbe par MPPT retirée** de la courbe du jour (le détail par MPPT reste dans la carte Champ PV).
- **Historique « Les deux »** (par défaut) : production et consommation sur le même graphique, une barre de chaque par période. La base commune (solaire autoconsommé) a la même hauteur dans les deux barres.

## 2.4.0 — 2026-12-16

- **Commande « Compteur externe »** : sur le SG06 c'est une liste (Disabled / Enabled / Generator) et non un interrupteur. Elle est maintenant détectée et affichée comme une liste ; les anciens profils (interrupteur) restent reconnus. Le widget de chaque commande suit désormais le type réel de l'entité associée.
- **Nouvelle commande** : « Port GEN raccordé côté réseau » (`generator_grid_side`, sensible).
- **Ajout des compteurs au tableau Énergie** au format de Home Assistant 2026 (réseau « à plat » avec prix d'achat et de revente). Un compteur déjà déclaré, comme le Linky pour le soutirage, n'est jamais remplacé. L'ancien format n'est utilisé que s'il est déjà en place.
- Détection automatique vérifiée sur l'entité réelle « DEYE 8K SG6 » : 62 capteurs et 77 commandes associés ; seuls manquent la puissance nominale, les alarmes batterie binaires et le délai de reconnexion réseau, que ce profil n'expose pas.
## 2.3.1 — 2026-12-16

- **Alerte d'écart entre MPPT** : elle se déclenche maintenant dès que le meilleur string produit plus de 50 W par panneau, même si l'autre est presque à zéro (avant, les deux devaient dépasser 150 W, ce qui masquait justement les gros écarts). Le détail indique la puissance et le courant du string faible. Cas réel : MPPT 2 à 118 W (0,5 A) contre 1 488 W (6,5 A) sur le MPPT 3.

## 2.3.0 — 2026-12-16

Adaptations après la mise en service du **Deye SUN-8K-SG06LP1-EU-BM3** réel (ha-solarman, profil `deye_hybrid`, 3 MPPT, 165 entités).

- **Lectures vérifiées sur l'installation** : puissances PV par MPPT, réseau (mesure onduleur = CT externe, positif en soutirage), charge, sortie onduleur et compteurs du jour sont cohérents entre eux. Les écritures (pilotage) restent non vérifiées : le verrou reste recommandé.
- **Tableau Énergie, schéma Home Assistant 2026** : les prix d'achat et de revente posés directement sur la source réseau (`number_energy_price`, `number_energy_price_export`, et leurs variantes entité) sont lus. La consommation mesurée de la source « home » est utilisée pour l'historique au lieu d'être déduite du bilan.
- **Températures aberrantes ignorées** : sans batterie, le SG06 remonte une température DC d'environ −38 °C ; toute température hors de −30 à 120 °C est maintenant affichée « — » et ignorée par les alertes (la carte « Tous les capteurs » montre toujours la valeur brute).
- **Nouveaux capteurs reconnus** (détection automatique) : liaison avec l'onduleur (`connection`, avec alerte si elle est perdue), intervalle de relevé, courant au CT externe, énergie de sortie AC de l'onduleur (jour et cumul).
- Démo : tableau Énergie au format HA 2026, température DC aberrante sans batterie, nouveaux capteurs. Tests correspondants.

## 2.2.3 — 2026-12-16

- Ajout au tableau Énergie (⚙ → Énergie) : la batterie Deye n'est plus ajoutée une seconde fois si elle figure déjà dans le tableau Énergie au format par sens de Home Assistant 2026.12 (mêmes compteurs de charge ou de décharge).
- Tests : ajout au tableau Énergie avec une batterie déjà mesurée par sens.

## 2.2.2 — 2026-12-16

- Tableau Énergie : une batterie **mesurée par sens** (nouveauté de Home Assistant 2026.12 : `stat_energy_from_grid`, `stat_energy_from_solar`, `stat_energy_to_home`, `stat_energy_to_grid`, sans les totaux) est maintenant lue pour l'historique et le bilan (décharge = vers la maison + vers le réseau, charge = depuis le réseau + depuis le solaire). Les batteries mesurées en total fonctionnent comme avant.
- Tests : lecture des deux formats de batterie du tableau Énergie.
- Veille : le SG06LP1 n'est toujours pas dans la liste des appareils confirmés de ha-solarman ; le verrouillage du pilotage reste recommandé.

## 2.2.1 — 2026-12-04

- Historique : la série « Vers la batterie » (légende, barres, info-bulle) n'apparaît plus quand les compteurs batterie existent mais restent à zéro (installation sans batterie).
- Noms d'entités : si `friendly_name` est absent (dépréciation annoncée dans Home Assistant 2026.11), le panneau utilise le registre des entités et des appareils (« Appareil Entité »), dans les cartes et les sélecteurs de la configuration.
- Démo : entité `sensor.linky_puissance_apparente` sans `friendly_name`, avec registre ; tests correspondants.
- Veille : le SG06LP1 n'est toujours pas dans la liste des appareils confirmés de ha-solarman ; le verrouillage du pilotage reste recommandé.

## 2.2.0 — 2026-11-30

- **Verrouillage du pilotage** (activé par défaut) : les réglages de l'onduleur restent affichés, mais aucune commande n'est envoyée tant qu'il n'est pas déverrouillé dans ⚙ → Pilotage. Protection tant que la compatibilité ha-solarman du SG06LP1 n'est pas vérifiée. Sans effet dans la démo.

## 2.1.0 — 2026-11-30

Passage au **Deye SUN-8K-SG06LP1-EU-BM3**.

- Valeurs par défaut de la fiche SG06LP1-EU-BM3 : 3 MPPT, 12,8 kW PV en entrée (16 kW raccordables), 500 V max, plage MPPT 150–425 V, démarrage 125 V, batterie 40–60 V / 185 A.
- Limites **par MPPT** (courant max et nombre de strings : 36 / 18 / 18 A, 2 + 1 + 1 strings), réglables dans Installation et utilisées par les contrôles de compatibilité.
- Strings par défaut sur les MPPT 2 et 3 (un string chacun, suivi séparé, MPPT 1 libre pour une extension).
- Carte « Champ PV » et courbe « Par MPPT » : les MPPT sans panneau ni production sont masqués.
- Démo : la production est répartie sur les MPPT configurés.
- Documentation : avertissement sur la compatibilité ha-solarman du SG06LP1 (non confirmée à ce jour).

## 2.0.0 — 2026-11-01

Première version publiée.

- Panneau `panel_custom` sans dépendance : flux temps réel, KPI du jour, courbe du jour, champ PV (toiture et MPPT), batterie, alertes, historique (tableau Énergie), prévision 7 jours avec fenêtre optimale, bilan, consommateurs suivis, pilotage complet, tous les capteurs.
- Popup de configuration en 10 onglets ; détection automatique des entités ha-solarman (profil `deye_hybrid`).
- Batterie détectée automatiquement (tension, puissance, mode « No Battery »).
- Programmes horaires Deye (6 plages) : frise et tableau éditable.
- Mode démo complet (faux Home Assistant).
- Le panneau détecte qu'une nouvelle version a été installée (HACS) et propose de recharger.
