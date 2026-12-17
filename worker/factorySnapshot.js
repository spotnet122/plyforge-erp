export async function compareAndSaveFactorySnapshot(db, {dataJson, expectedVersion, actorId, timestamp}) {
  const result = await db.prepare(
    'UPDATE factory_state SET data_json = ?, version = ?, updated_by = ?, updated_at = ? WHERE id = ? AND version = ?'
  ).bind(dataJson, expectedVersion + 1, actorId, timestamp, 'main', expectedVersion).run();
  return Number(result?.meta?.changes) === 1;
}
