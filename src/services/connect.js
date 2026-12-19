import { factoryStore } from './factoryStore.js';
import { apiClient } from './apiClient.js';

// Store only pending commands, scoped to the signed-in account. The server
// replays each against its original version, never a stale browser snapshot.
export function connect(user, notify) {
  const prefix = 'plyforge.pending.' + user.id + '.';
  const pending = Object.keys(localStorage)
    .filter((k) => k.startsWith(prefix))
    .map((k) => JSON.parse(localStorage.getItem(k)))
    .sort((a, b) => a.expectedVersion - b.expectedVersion);
  let saving = false,
    active = true;
  const status = (message, failed = false) => notify({ message, failed, pending: [...pending], retry: flush, discard });
  function discard() {
    if (!confirm('Download your pending entries and reload shared records? Reconcile them before re-entry.')) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(pending, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'PlyForge-pending-' + Date.now() + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
    pending.forEach((p) => localStorage.removeItem(prefix + p.command.id));
    location.reload();
  }
  async function flush() {
    if (saving || !active) return;
    saving = true;
    try {
      while (pending.length) {
        status('Saving to D1…');
        const first = pending[0];
        const saved = await apiClient.saveFactoryState(first, AbortSignal.timeout?.(35000));
        if (!active) return;
        if (!saved?.state || !saved.version) throw Error('Missing database confirmation.');
        if (pending.length === 1) factoryStore.applyRemoteState(saved.state, saved.version);
        else factoryStore.remoteVersion = saved.version;
        localStorage.removeItem(prefix + first.command.id);
        pending.shift();
      }
      notify(null);
    } catch (e) {
      status(e.message || 'Pending change', true);
    } finally {
      saving = false;
    }
  }
  factoryStore.stage = (command, version) => {
    const row = { command, expectedVersion: version + pending.length };
    localStorage.setItem(prefix + command.id, JSON.stringify(row));
    pending.push(row);
  };
  factoryStore.setRemoteSync(flush);
  if (pending.length) status('Unsynced work from an earlier session. Retry to check its receipt.', true);
  return () => {
    active = false;
    factoryStore.setRemoteSync(null);
    factoryStore.stage = null;
  };
}
