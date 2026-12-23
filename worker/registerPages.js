// Legacy snapshots stay readable. Large registers are stored as immutable
// pages, shared by the live version and any checkpoints referencing them.
import { sha256Hex } from './auth.js';
const encoder = new TextEncoder();
const bytes = (s) => encoder.encode(s).byteLength;
const PAGE = 240000;
export async function encodeState(data) {
  if (Object.hasOwn(data, '_pfPages')) throw Error('Invalid reserved backup key.');
  const full = JSON.stringify(data);
  if (bytes(full) < 1000000) return { json: full, pages: [] };
  const root = {},
    pages = [];
  async function push(key, value) {
    const json = JSON.stringify({ [key]: value });
    if (bytes(json) > 1900000) throw Error('Single record exceeds database row limit.');
    pages.push({ id: 'page:' + (await sha256Hex(json)), json });
  }
  for (const [key, value] of Object.entries(data)) {
    if (!Array.isArray(value) && key !== 'attendance' && key !== 'bomRecipes') {
      root[key] = value;
      continue;
    }
    const isArray = Array.isArray(value);
    root[key] = isArray ? [] : {};
    // Most registers prepend. Partition from their stable end to reuse pages.
    const rows = isArray ? value : Object.entries(value);
    let end = rows.length,
      size = 0;
    for (let i = rows.length - 1; i >= 0; i--) {
      const len = bytes(JSON.stringify(rows[i])) + 1;
      if (size && size + len > PAGE) {
        const part = rows.slice(i + 1, end);
        await push(key, isArray ? part : Object.fromEntries(part));
        end = i + 1;
        size = 0;
      }
      size += len;
    }
    if (end) {
      const part = rows.slice(0, end);
      await push(key, isArray ? part : Object.fromEntries(part));
    }
  }
  const json = JSON.stringify({ ...root, _pfPages: pages.map((p) => p.id) });
  if (bytes(json) > 1900000) throw Error('Factory metadata exceeds database row limit.');
  return { json, pages };
}

export async function decodeState(db, raw) {
  const state = JSON.parse(raw);
  if (!state || typeof state !== 'object' || !Array.isArray(state._pfPages)) return state;
  const ids = state._pfPages.filter((id) => typeof id === 'string' && id.startsWith('page:'));
  const { results } = await db
    .prepare('SELECT id,data_json FROM factory_state WHERE id IN (SELECT value FROM json_each(?))')
    .bind(JSON.stringify(ids))
    .all();
  const parts = new Map(results.map((r) => [r.id, r.data_json]));
  for (const id of ids.slice().reverse()) {
    if (!parts.has(id)) throw Error('Missing factory records. Restore a verified backup.');
    for (const [key, rows] of Object.entries(JSON.parse(parts.get(id)))) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      if (Array.isArray(rows)) state[key] = (Array.isArray(state[key]) ? state[key] : []).concat(rows);
      else state[key] = { ...(state[key] && typeof state[key] === 'object' ? state[key] : {}), ...rows };
    }
  }
  delete state._pfPages;
  return state;
}
