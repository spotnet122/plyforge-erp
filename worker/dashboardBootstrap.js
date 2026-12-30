import { normalizeRole } from './rbac.js';
import { summarizeDashboard } from '../src/utils/dashboardSummary.js';
import { summarizeCompactBriefing } from '../src/utils/compactBriefing.js';
import { todayISO } from '../src/utils/plywoodMath.js';

// The shell never receives complete register rows, tax/issuer settings, or
// Owner metrics under an Operator session. Summary output is explicit and
// role-specific; no generic state projection/spread of a source object occurs.
export function buildDashboardBootstrap(state,user,today=todayISO()) {
  const role=normalizeRole(user?.role);
  if (!role || !state) return null;
  return {
    settings: {
      factoryName: String(state.settings?.factoryName || 'SSM Infratech'),
      activeTheme: String(state.settings?.activeTheme || 'teak'),
      activeRole: role,
    },
    dashboard: summarizeDashboard(state,role,today,{ reorderLimit:50 }),
    briefing: role==='OWNER' ? summarizeCompactBriefing(state,today) : null,
  };
}
