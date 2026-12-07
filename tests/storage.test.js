import assert from 'node:assert/strict';
import test from 'node:test';
import { FactoryStore, FactoryStorageError } from '../src/services/factoryStore.js';
import { SEED_FACTORY_DATA } from '../src/data/seedFactoryData.js';

function memoryStorage(raw = null) {
  return {
    raw, writes: 0,
    getItem() { return this.raw; },
    setItem(_key, value) { this.raw = value; this.writes += 1; },
  };
}

test('a new factory is initialized once and saved edits survive reopening', () => {
  const storage = memoryStorage();
  const store = new FactoryStore(() => storage);
  assert.equal(storage.writes, 1);
  store.updateSettings({ factoryName: 'Factory A' });
  const next = new FactoryStore(() => storage);
  assert.equal(next.getState().settings.factoryName, 'Factory A');
  assert.equal(storage.writes, 2);
});

test('malformed and empty records remain available for download and explicit recovery', () => {
  for (const original of ['{', '', '{}', '{"settings":{},"finishedProducts":[]}']) {
    const storage = memoryStorage(original);
    const store = new FactoryStore(() => storage);
    assert.equal(store.getState(), null);
    assert.equal(store.lastStored, original);
    assert.equal(storage.writes, 0);
    assert.throws(() => store.importBackupJSON('{}'));
    assert.equal(storage.raw, original);
    store.importBackupJSON(JSON.stringify(SEED_FACTORY_DATA));
    assert.equal(store.recovery, null);
    assert.deepEqual(store.getState(), SEED_FACTORY_DATA);
  }
});

test('blocked reads never overwrite records and allow normal opening when access returns', () => {
  const storage = memoryStorage(JSON.stringify(SEED_FACTORY_DATA));
  let blocked = true;
  const open = () => new FactoryStore(() => {
    if (blocked) throw new Error('SecurityError');
    return storage;
  });
  const store = open();
  assert.equal(store.getState(), null);
  assert.throws(() => store.resetDemoData(), FactoryStorageError);
  assert.throws(() => store.importBackupJSON(JSON.stringify(SEED_FACTORY_DATA)), FactoryStorageError);
  assert.equal(storage.writes, 0);
  blocked = false;
  assert.deepEqual(open().getState(), SEED_FACTORY_DATA);
});

test('a quota failure preserves persisted and visible state and the same operation can be retried', () => {
  const storage = memoryStorage(JSON.stringify(SEED_FACTORY_DATA));
  const store = new FactoryStore(() => storage);
  const previous = store.getState();
  let notifications = 0;
  store.subscribe(() => { notifications += 1; });
  const write = storage.setItem;
  storage.setItem = () => { throw new Error('QuotaExceededError'); };
  const save = () => store.updateSettings({ factoryName: 'Factory A' });
  assert.throws(save, FactoryStorageError);
  assert.equal(store.getState(), previous);
  assert.equal(storage.raw, JSON.stringify(SEED_FACTORY_DATA));
  assert.equal(notifications, 0);
  storage.setItem = write;
  save();
  assert.equal(notifications, 1);
  assert.equal(JSON.parse(storage.raw).settings.factoryName, 'Factory A');
});

test('saved legacy factories retain their records and empty newer collections', () => {
  const legacy = structuredClone(SEED_FACTORY_DATA);
  delete legacy.partyPayments;
  delete legacy.bomRecipes;
  const storage = memoryStorage(JSON.stringify(legacy));
  const store = new FactoryStore(() => storage);
  assert.deepEqual(store.getState().partyPayments, []);
  assert.deepEqual(store.getState().bomRecipes, {});
  assert.deepEqual(store.getState().bills, legacy.bills);
  assert.equal(storage.writes, 0);
});

test('existing valid records survive a structurally invalid restore', () => {
  const storage = memoryStorage(JSON.stringify(SEED_FACTORY_DATA));
  const store = new FactoryStore(() => storage);
  const damaged = structuredClone(SEED_FACTORY_DATA);
  damaged.bills[0].items = {};
  assert.throws(() => store.importBackupJSON(JSON.stringify(damaged)), /line items/);
  assert.equal(storage.writes, 0);
  assert.deepEqual(store.getState(), SEED_FACTORY_DATA);
});

test('a stale page cannot overwrite a more recent saved or repaired copy', () => {
  const storage = memoryStorage();
  const older = new FactoryStore(() => storage);
  const newer = new FactoryStore(() => storage);
  newer.updateSettings({ factoryName: 'More recent' });
  assert.throws(() => older.updateSettings({ factoryName: 'Stale' }), /another window/);
  assert.equal(JSON.parse(storage.raw).settings.factoryName, 'More recent');
  const corrupt = memoryStorage('{');
  const recovery = new FactoryStore(() => corrupt);
  corrupt.raw = storage.raw;
  assert.throws(() => recovery.resetDemoData(), /another window/);
  assert.equal(corrupt.raw, storage.raw);
});

test('handover removes demo records and business details while retaining usable settings', () => {
  const storage = memoryStorage(JSON.stringify(SEED_FACTORY_DATA));
  const store = new FactoryStore(() => storage);
  store.startEmptyFactory();
  const empty = store.getState();
  for (const [key, value] of Object.entries(SEED_FACTORY_DATA)) {
    if (Array.isArray(value)) assert.deepEqual(empty[key], [], key);
  }
  assert.deepEqual(empty.attendance, {});
  assert.deepEqual(empty.bomRecipes, {});
  assert.equal(empty.settings.factoryName, '');
  assert.equal(empty.settings.gstin, '');
  assert.equal(empty.settings.nextGstNum, 1);
  assert.deepEqual(new FactoryStore(() => storage).getState(), empty);
});
