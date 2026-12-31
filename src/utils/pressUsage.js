import { todayISO } from './plywoodMath.js';

export const MAX_PRESS_ROUNDS = 200;
const validMinute = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

// Factory wall-clock times are IST regardless of browser/server timezone.
function minuteStamp(value) {
  if (typeof value !== 'string' || !validMinute.test(value)) return NaN;
  const utc = Date.parse(value + ':00Z');
  if (!Number.isFinite(utc) || new Date(utc).toISOString().slice(0, 16) !== value) return NaN;
  return utc - 19800000;
}

export function normalizePressUsage(rounds = [], issuedOn, receivedOn = todayISO()) {
  if (!Array.isArray(rounds) || rounds.length > MAX_PRESS_ROUNDS) throw Error('Enter up to 200 press rounds per job.');
  const result = [];
  for (const [index, row] of rounds.entries()) {
    if (!row || typeof row !== 'object' || Array.isArray(row) ||
        typeof (row.machine ?? '') !== 'string' || typeof (row.start ?? '') !== 'string' ||
        typeof (row.end ?? '') !== 'string') throw Error('Invalid press round.');
    const machine = (row.machine ?? '').trim();
    const start = row.start ?? '', end = row.end ?? '';
    if (!machine && !start && !end) continue; // a completely empty optional row is not a record
    const a = minuteStamp(start), b = minuteStamp(end);
    if (machine.length > 80 || !Number.isFinite(a) || !Number.isFinite(b) || b <= a ||
        start.slice(0, 10) < issuedOn || end.slice(0, 10) > receivedOn)
      throw Error('Press round ' + (index + 1) + ': enter valid start and end times (IST) within the job dates.');
    if (result.some(r => r.machine.toLowerCase() === machine.toLowerCase() && start < r.end && end > r.start))
      throw Error('Press round ' + (index + 1) + ': times overlap another round on the same press.');
    result.push({ machine, start, end, durationMinutes: (b - a) / 60000 });
  }
  return result;
}
