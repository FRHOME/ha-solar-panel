/* ============================ Enregistrement ============================ */
if (!customElements.get('solar-panel')) customElements.define('solar-panel', SolarPanel);
console.info(`%c SOLAR-PANEL %c v${VERSION} `, 'background:#c98500;color:#fff;font-weight:700;border-radius:3px 0 0 3px', 'background:#232321;color:#fff;border-radius:0 3px 3px 0');
export { SolarPanel, DemoHass, Model, SENSORS, CONTROLS, DEFAULT_CONFIG, FLOW_TEMPLATES, getFlowTemplate, entityName, presetRange, shiftRange, nowRange, simpleRange, periodLabel, compareRange, energyGrain, powerGrain };
