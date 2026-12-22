import { factoryStore } from './factoryStore.js';
import { apiClient } from './apiClient.js';
import { applyDelta } from '../utils/stateDelta.js';
// Store only pending commands, scoped to the signed-in account. The server
// replays each against its original version, never a stale browser snapshot.
export function connect(user, notify) {
  const prefix = 'plyforge.pending.' + user.id + '.';
  let confirmed = factoryStore.getState(),
    confirmedVersion = factoryStore.remoteVersion;
  const pending = [],
    damaged = [];
  try {
    for (const key of Object.keys(localStorage).filter((k) => k.startsWith(prefix))) {
      try {
        const row = JSON.parse(localStorage.getItem(key));
        if (!row?.command?.id || key !== prefix + row.command.id || !Number.isSafeInteger(row.expectedVersion)) throw Error();
        pending.push(row);
      } catch {
        damaged.push({ key, raw: localStorage.getItem(key) });
      }
    }
  } catch {
    throw Error('Browser storage unavailable. Allow storage before entering data.');
  }
  pending.sort((a, b) => a.expectedVersion - b.expectedVersion);
  let exported = false;

  let saving = false,
    active = true;
  const status = (message, failed = false) =>
    notify({ message, failed, pending: [...pending], retry: flush, download, discard, exported });
  function download() {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ pending, damaged }, null, 2)], { type: 'application/json' }));

    const a = document.createElement('a');
    a.href = url;
    a.download = 'PlyForge-pending-' + Date.now() + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
    exported = true;
    status('Open the downloaded file and check all entries before clearing this device.', true);
  }
  function discard() {
    if (!exported || !confirm('I verified the downloaded records. Clear these local drafts and reload?')) return;
    for (const { key } of damaged) localStorage.removeItem(key);
    pending.forEach((p) => localStorage.removeItem(prefix + p.command.id));
    location.reload();
  }
  async function flush() {
    if (saving || !active) return;
    if (damaged.length) return status('Damaged drafts are isolated. Export them for review before clearing.', true);
    saving = true;
    try {
      while (pending.length) {
        status('Saving to D1…');
        const first = pending[0];
        let saved = await apiClient.saveFactoryState(first, AbortSignal.timeout?.(35000));
        if (!active) return;
        if (saved?.delta && saved.baseVersion === confirmedVersion) {
          saved.state = applyDelta(confirmed, saved.delta);
        } else if (saved?.reload || saved?.delta) {
          saved = await apiClient.getFactoryState();
        }
        if (!active) return;
        if (!saved?.state || !saved.version) throw Error('Missing database confirmation.');
        confirmed = saved.state;
        confirmedVersion = saved.version;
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
    try {
      localStorage.setItem(prefix + command.id, JSON.stringify(row));
    } catch {
      throw Error('Draft could not be saved. Keep this form open and free browser storage before retrying.');
    }
    pending.push(row);
  };
  factoryStore.setRemoteSync(flush);
  if (damaged.length) status('Unreadable local draft. Export and inspect before clearing.', true);
  else if (pending.length) status('Unsynced work from an earlier session. Retry to check its receipt.', true);
  return () => {
    active = false;
    factoryStore.setRemoteSync(null);
    factoryStore.stage = null;
  };
}
