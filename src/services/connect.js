import { factoryStore } from './factoryStore.js';
import { apiClient } from './apiClient.js';
import { applyDelta } from '../utils/stateDelta.js';
// Store only pending commands, scoped to the signed-in account. The server
// replays each against its original version, never a stale browser snapshot.
export function connect(user, notify) {
  const prefix = 'plyforge.pending.' + user.id + '.';
  let confirmed = factoryStore.getState(),
    confirmedVersion = factoryStore.remoteVersion,
    confirmedInquiryRevision = Number(factoryStore.remoteInquiryRevision || 0),
    stateProjection = factoryStore.remoteStateProjection || '';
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
    throw Error('This device cannot keep drafts. Allow this site to save files, then reopen the app.');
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
    a.download = 'SSM-pending-' + Date.now() + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
    exported = true;
    status('Check the downloaded copy before clearing your drafts.', true);
  }
  function discard() {
    if (!exported || !confirm('I verified the downloaded records. Clear these local drafts and reload?')) return;
    for (const { key } of damaged) localStorage.removeItem(key);
    pending.forEach((p) => localStorage.removeItem(prefix + p.command.id));
    location.reload();
  }
  async function flush() {
    if (saving || !active) return;
    if (damaged.length) return status('Some drafts could not be opened. Download them before clearing them.', true);
    saving = true;
    try {
      while (pending.length) {
        status('Saving changes…');
        const first = pending[0];
        let saved = await apiClient.saveFactoryState({ ...first, inquiryRevision: confirmedInquiryRevision, stateProjection }, AbortSignal.timeout?.(35000));
        if (!active) return;
        if (saved?.delta && saved.baseVersion === confirmedVersion) {
          saved.state = applyDelta(confirmed, saved.delta);
        } else if (saved?.reload || saved?.delta) {
          saved = await apiClient.getFactoryState();
        }
        if (!active) return;
        if (!saved?.state || !saved.version) throw Error('We could not confirm the save. Try again.');
        confirmed = saved.state;
        confirmedVersion = saved.version;
        confirmedInquiryRevision = Number(saved.inquiryRevision || 0);
        stateProjection = saved.stateProjection || stateProjection;
        factoryStore.remoteInquiryRevision = confirmedInquiryRevision;
        factoryStore.remoteStateProjection = stateProjection;
        if (pending.length === 1) factoryStore.applyRemoteState(saved.state, saved.version);
        else factoryStore.remoteVersion = saved.version;

        localStorage.removeItem(prefix + first.command.id);
        pending.shift();
      }
      notify(null);
    } catch (e) {
      status(e.message || 'We could not confirm the save. Try again.', true);
    } finally {
      saving = false;
    }
  }
  factoryStore.stage = (command, version) => {
    if (!pending.length && version !== confirmedVersion) {
      confirmed = factoryStore.getState();
      confirmedVersion = version;
      confirmedInquiryRevision = Number(factoryStore.remoteInquiryRevision || 0);
      stateProjection = factoryStore.remoteStateProjection || stateProjection;
    }
    const row = { command, expectedVersion: version + pending.length };
    try {
      localStorage.setItem(prefix + command.id, JSON.stringify(row));
    } catch {
      throw Error('This device could not keep a draft. Keep the form open, free up space and try again.');
    }
    pending.push(row);
  };
  factoryStore.setRemoteSync(flush);
  if (damaged.length) status('Some drafts could not be opened. Download them before clearing them.', true);
  else if (pending.length) status('You have unfinished entries. Tap Retry to check and save them.', true);
  return () => {
    active = false;
    factoryStore.setRemoteSync(null);
    factoryStore.stage = null;
  };
}
