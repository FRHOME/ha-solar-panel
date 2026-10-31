# Journal des modifications

Format : une section par version (`## x.y.z — AAAA-MM-JJ`). Les notes de release GitHub sont extraites d'ici.

## 2.0.0 — 2026-11-01

Première version publiée.

- Panneau `panel_custom` sans dépendance : flux temps réel, KPI du jour, courbe du jour, champ PV (toiture et MPPT), batterie, alertes, historique (tableau Énergie), prévision 7 jours avec fenêtre optimale, bilan, consommateurs suivis, pilotage complet, tous les capteurs.
- Popup de configuration en 10 onglets ; détection automatique des entités ha-solarman (profil `deye_hybrid`).
- Batterie détectée automatiquement (tension, puissance, mode « No Battery »).
- Programmes horaires Deye (6 plages) : frise et tableau éditable.
- Mode démo complet (faux Home Assistant).
- Le panneau détecte qu'une nouvelle version a été installée (HACS) et propose de recharger.
