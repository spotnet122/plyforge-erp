// A delta is valid only on the exact acknowledged version. Retries request a fresh read.
const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
export function stateDelta(before, after) {
  const set = [],
    splice = [],
    remove = [];
  for (const key of Object.keys(before)) if (!Object.hasOwn(after, key)) remove.push(key);
  for (const [key, next] of Object.entries(after)) {
    const prev = before[key];
    if (Array.isArray(next) && Array.isArray(prev)) {
      let start = 0,
        suffix = 0;
      const length = Math.min(next.length, prev.length);
      while (start < length && same(prev[start], next[start])) start++;
      if (start === next.length && start === prev.length) continue;
      while (start + suffix < length && same(prev[prev.length - 1 - suffix], next[next.length - 1 - suffix])) suffix++;
      splice.push([key, start, prev.length - start - suffix, next.slice(start, next.length - suffix)]);
    } else if (!same(prev, next)) set.push([key, next]);
  }
  return { set, splice, remove };
}
export function applyDelta(base, delta) {
  const next = { ...base, ...Object.fromEntries(delta.set) };
  for (const key of delta.remove) delete next[key];
  for (const [key, start, drop, items] of delta.splice) {
    if (!Array.isArray(base[key]) || base[key].length < start + drop) throw Error('Reopen the app and check the latest entries.');
    next[key] = [...base[key].slice(0, start), ...items, ...base[key].slice(start + drop)];
  }
  return next;
}
