/* ======================================================================
 * Stockage de la configuration dans Home Assistant
 *  1. frontend/*_system_data (partagé entre utilisateurs, admin) si dispo
 *  2. sinon frontend/*_user_data (propre à l'utilisateur)
 * La config YAML du panel_custom sert de valeurs par défaut.
 * ==================================================================== */
const _CFG_CACHE = new WeakMap();
class ConfigStore {
  constructor() { this.scope = null; this.hasSaved = false; }
  async load(hass, yaml) {
    let saved = null, scope = null;
    if (hass?.callWS) {
      const fetchSaved = async () => {
        try {
          const r = await hass.callWS({ type: 'frontend/get_system_data', key: STORAGE_KEY });
          if (r?.value) return { value: r.value, scope: 'system' };
        } catch (e) { /* commande absente selon la version de HA */ }
        try {
          const r = await hass.callWS({ type: 'frontend/get_user_data', key: STORAGE_KEY });
          if (r?.value) return { value: r.value, scope: 'user' };
        } catch (e) { console.warn('[solar-panel] lecture config impossible', e); }
        return { value: null, scope: null };
      };
      let res;
      if (hass.connection && !hass.__demo) {
        const hit = _CFG_CACHE.get(hass.connection);
        if (hit && (hit.promise || Date.now() - hit.at < 5000)) {
          res = hit.promise ? await hit.promise : hit.res;
        } else {
          const promise = fetchSaved().then(
            (r) => { _CFG_CACHE.set(hass.connection, { at: Date.now(), res: r }); return r; },
            (err) => { _CFG_CACHE.delete(hass.connection); throw err; },
          );
          _CFG_CACHE.set(hass.connection, { promise });
          res = await promise;
        }
      } else res = await fetchSaved();
      saved = res.value; scope = res.scope;
    }
    this.scope = scope;
    this.hasSaved = !!saved;
    return normalizeConfig(deepMerge(deepMerge(clone(DEFAULT_CONFIG), yaml || {}), saved || {}));
  }
  async save(hass, cfg) {
    const value = clone(cfg);
    if (hass?.connection) _CFG_CACHE.delete(hass.connection);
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
