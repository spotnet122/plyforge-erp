const text = (value, max = 200) => String(value ?? '').trim().slice(0, max);
const day = value => {
  const s = text(value, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s)) || new Date(s).toISOString().slice(0, 10) !== s) throw new Error('Choose a valid date.');
  return s;
};
const num = (value, label, max) => {
  if (value === '' || value == null || !Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > max) throw new Error('Enter a valid ' + label + '.');
  return Number(value);
};
const round = v => Math.round(v * 100) / 100;
const shiftKey = value => {
  const s = text(value, 16);
  if (!['DAY','NIGHT','OTHER'].includes(s)) throw new Error('Choose a shift.');
  return s;
};
export function normalizeCEOAction(input, date, newId) {
  const title = text(input.title);
  const owner = text(input.owner, 80);
  if (!title || !owner) throw new Error('Enter the action and responsible person.');
  const status = input.status || 'OPEN';
  if (!['OPEN', 'DONE'].includes(status)) throw new Error('Choose a valid action status.');
  return { id: text(input.id, 180) || newId, title, owner, dueDate: day(input.dueDate), status, note: text(input.note, 500), sourceRef: text(input.sourceRef, 180), updatedOn: day(date) };
}
export function normalizeCEOOperations(type, input, data) {
  const date = day(input.date), shift = shiftKey(input.shift);
  if (type === 'shift') {
    const workerCount = num(input.workerCount, 'headcount', 10000);
    const shiftHours = num(input.shiftHours, 'shift hours', 24);
    const pressHours = num(input.pressHours, 'available press hours', 24);
    if (!Number.isSafeInteger(workerCount) || shiftHours <= 0 || pressHours > shiftHours) throw new Error('Enter whole workers and keep press hours within the shift.');
    const skuId = text(input.skuId, 100);
    if (!data.finishedProducts?.some(x => x.id === skuId)) throw new Error('Choose a finished SKU.');
    return { collection: 'ceoShiftPlans', row: { id: date+':'+shift, date, shift, skuId, workerCount, shiftHours, pressHours, notes: text(input.notes, 500) } };
  }
  if (type === 'fuel') {
    const generator = text(input.generator, 80);
    if (!generator) throw new Error('Enter the generator name or ID.');
    const meterStart = num(input.meterStart, 'opening meter hours', 1000000), meterEnd = num(input.meterEnd, 'closing meter hours', 1000000);
    if (meterEnd < meterStart || meterEnd - meterStart > 24) throw new Error('Closing hours must follow opening hours, within 24 hours.');
    const litres = num(input.litres, 'litres used', 100000);
    const cost = num(input.cost, 'fuel cost', 100000000);
    return { collection: 'ceoFuelLogs', row: { id: date+':'+shift+':'+generator.toLowerCase(), date, shift, generator, meterStart, meterEnd, hours: round(meterEnd-meterStart), litres, cost, notes: text(input.notes, 500) } };
  }
  throw new Error('Unknown factory control record.');
}
