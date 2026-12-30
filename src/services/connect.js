import { factoryStore } from './factoryStore.js';
import { apiClient } from './apiClient.js';
import { applyDelta } from '../utils/stateDelta.js';
// Store only pending commands, scoped to the signed-in account. The server
// replays each against its original version, never a stale browser snapshot.
export function connect(user, notify, initialRemote = null) {
  const prefix = 'plyforge.pending.' + user.id + '.';
  let confirmed = initialRemote?.state || factoryStore.getState(),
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
  async function readConfirmedDelta() {
    const known = { version: confirmedVersion, inquiryRevision: confirmedInquiryRevision, stateProjection };
    let remote = await apiClient.getFactoryState(known);
    const matches = r => r.version === known.version && r.inquiryRevision === known.inquiryRevision && r.stateProjection === known.stateProjection;
    if (remote.unchanged && matches(remote)) return {...remote,state:confirmed};
    if (remote.delta && remote.baseVersion === known.version && remote.baseInquiryRevision === known.inquiryRevision && remote.stateProjection === known.stateProjection) {
      try { remote.state = applyDelta(confirmed, remote.delta); }
      catch { remote = await apiClient.getFactoryState(); }
    } else if (!remote.state) remote = await apiClient.getFactoryState();
    return remote;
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
          try { saved.state = applyDelta(confirmed, saved.delta); }
          catch { saved = await apiClient.getFactoryState(); }
        } else if (saved?.reload || saved?.delta) {
          // The prior confirmed revision may still be cached, so retries or a
          // concurrent inquiry can often reconcile with a second small delta.
          saved = ['importBackupJSON','startEmptyFactory'].includes(first.command.name)
            ? await apiClient.getFactoryState()
            : await readConfirmedDelta();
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
  function rebaseIfNeeded(version = factoryStore.remoteVersion) {
    if (!pending.length && (version !== confirmedVersion || Number(factoryStore.remoteInquiryRevision || 0) !== confirmedInquiryRevision || (factoryStore.remoteStateProjection || '') !== stateProjection)) {
      confirmed = factoryStore.getState();
      confirmedVersion = version;
      confirmedInquiryRevision = Number(factoryStore.remoteInquiryRevision || 0);
      stateProjection = factoryStore.remoteStateProjection || stateProjection;
    }
  }

  async function refresh() {
    if (!active || saving || pending.length || damaged.length) throw Error('Finish saving your entries before refreshing.');
    rebaseIfNeeded();
    saving = true;
    status('Refreshing records…');
    try {
      const previousVersion = confirmedVersion;
      const remote = await readConfirmedDelta();
      if (!active) return false;
      if (remote.unchanged && remote.state === confirmed) return true;
      if (!remote.state || !Number.isSafeInteger(remote.version) || remote.version < previousVersion) throw Error('Could not confirm the latest records. Try again.');
      confirmed = remote.state;
      confirmedVersion = remote.version;
      confirmedInquiryRevision = Number(remote.inquiryRevision || 0);
      stateProjection = remote.stateProjection || stateProjection;
      factoryStore.remoteInquiryRevision = confirmedInquiryRevision;
      factoryStore.remoteStateProjection = stateProjection;
      factoryStore.applyRemoteState(confirmed, confirmedVersion);
      return true;
    } finally {
      saving = false;
      if (active) notify(null);
    }
  }

  factoryStore.stage = (command, version) => {
    if (saving && !pending.length) throw Error('Finish refreshing records before saving.');
    rebaseIfNeeded(version);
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
  const disconnect = () => {
    active = false;
    factoryStore.setRemoteSync(null);
    factoryStore.stage = null;
  };
  disconnect.refresh = refresh;
  return disconnect;
}
