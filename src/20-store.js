/* ======================================================================
 * Stockage de la configuration dans Home Assistant
 *  1. frontend/*_system_data (partagé entre utilisateurs, admin) si dispo
 *  2. sinon frontend/*_user_data (propre à l'utilisateur)
 * La config YAML du panel_custom sert de valeurs par défaut.
 * ==================================================================== */
class ConfigStore {
  constructor() { this.scope = null; this.hasSaved = false; }
  async load(hass, yaml) {
    let saved = null;
    if (hass?.callWS) {
      try {
        const r = await hass.callWS({ type: 'frontend/get_system_data', key: STORAGE_KEY });
        if (r?.value) { saved = r.value; this.scope = 'system'; }
      } catch (e) { /* commande absente selon la version de HA */ }
      if (!saved) {
        try {
          const r = await hass.callWS({ type: 'frontend/get_user_data', key: STORAGE_KEY });
          if (r?.value) { saved = r.value; this.scope = 'user'; }
        } catch (e) { console.warn('[solar-panel] lecture config impossible', e); }
      }
    }
    this.hasSaved = !!saved;
    return normalizeConfig(deepMerge(deepMerge(clone(DEFAULT_CONFIG), yaml || {}), saved || {}));
  }
  async save(hass, cfg) {
    const value = clone(cfg);
    if (hass?.user?.is_admin) {
      try {
        await hass.callWS({ type: 'frontend/set_system_data', key: STORAGE_KEY, value });
        this.scope = 'system'; this.hasSaved = true;
        return 'system';
      } catch (e) { /* repli sur les données utilisateur */ }
    }
    await hass.callWS({ type: 'frontend/set_user_data', key: STORAGE_KEY, value });
    this.scope = 'user'; this.hasSaved = true;
    return 'user';
  }
}
