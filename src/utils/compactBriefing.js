import { briefing } from './control.js';
import { todayISO } from './plywoodMath.js';

// Home renders the first alert in a spare KPI tile and two more below.
// Preserve the original total to keep the Review all action accurate.
export function summarizeCompactBriefing(data,today=todayISO()) {
  const { alerts, metrics } = briefing(data,today);
  const shown = metrics.length % 4 === 3 ? 3 : 2;
  return { today, metrics, alerts:alerts.slice(0,shown), totalAlerts:alerts.length };
}
