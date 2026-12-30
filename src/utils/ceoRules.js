// Rules are shared by both owner views and the authoritative settings command.
export const CEO_RULE_FIELDS = Object.freeze({
  targetMarginPct: { key: 'ceoTargetMarginPct', fallback: 12, max: 90, step: 'any' },
  leadDays: { key: 'ceoLeadDays', fallback: 3, max: 3650, step: 1 },
  bufferDays: { key: 'ceoBufferDays', fallback: 2, max: 3650, step: 1 },
  quoteDays: { key: 'ceoQuoteDays', fallback: 3, max: 3650, step: 1 },
  creditDays: { key: 'ceoCreditDays', fallback: 30, max: 3650, step: 1 },
  deadStockDays: { key: 'ceoDeadStockDays', fallback: 60, max: 3650, step: 1 },
  dieselSpikePct: { key: 'ceoDieselSpikePct', fallback: 10, max: 1000, step: 'any' },
});
export const DECISION_RULE_KEYS = ['leadDays', 'bufferDays', 'quoteDays', 'creditDays'];

function ruleValue(value, spec) {
  if (!(typeof value === 'number' || typeof value === 'string' && value.trim())) return null;
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 && num <= spec.max && (spec.step !== 1 || Number.isInteger(num)) ? num : null;
}
export function getCEORules(settings = {}) {
  return Object.fromEntries(Object.entries(CEO_RULE_FIELDS).map(([name, spec]) =>
    [name, ruleValue(settings?.[spec.key], spec) ?? spec.fallback]));
}
export function normalizeCEORuleSetting(key, value) {
  const spec = Object.values(CEO_RULE_FIELDS).find(field => field.key === key);
  if (!spec) return value;
  const number = ruleValue(value, spec);
  if (number === null) throw Error('Enter a valid ' + key.replace(/^ceo/, '').replace(/([A-Z])/g, ' $1').trim().toLowerCase() +
    ' (0–' + spec.max + (spec.step === 1 ? ', whole numbers only' : '') + ').');
  return number;
}
export function ceoRulesPatch(draft, keys = Object.keys(CEO_RULE_FIELDS)) {
  return Object.fromEntries(keys.map(name => {
    const {key} = CEO_RULE_FIELDS[name];
    return [key, normalizeCEORuleSetting(key, draft[name])];
  }));
}
