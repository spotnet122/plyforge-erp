// Deltas apply only to the exact acknowledged revision. Legacy clients still
// receive the original set/splice/remove format. Opt-in format 2 can encode
// nonadjacent changes without retransmitting the unchanged rows between them.
const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
const isRecord = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const bytes = x => new TextEncoder().encode(JSON.stringify(x)).byteLength;

function legacySplice(key, prev, next) {
  let start = 0, suffix = 0;
  const length = Math.min(next.length, prev.length);
  while (start < length && same(prev[start], next[start])) start++;
  if (start === next.length && start === prev.length) return null;
  while (start + suffix < length && same(prev[prev.length-1-suffix], next[next.length-1-suffix])) suffix++;
  return [key,start,prev.length-start-suffix,next.slice(start,next.length-suffix)];
}

// Use stable IDs to align surviving rows, including a head insert or a removal.
// Reordered IDs use the old contiguous splice; never guess at record identity.
function sparseSplices(prev,next) {
  const ids = rows => {
    const map = new Map();
    for (let i=0;i<rows.length;i++) {
      const id = rows[i]?.id;
      if (typeof id !== 'string' || !id || map.has(id)) return null;
      map.set(id,i);
    }
    return map;
  };
  const oldIds=ids(prev), newIds=ids(next);
  const ops=[];
  const emit=(index,count,items)=>{
    if (!count && !items.length) return;
    const last=ops.at(-1);
    if (last && last[0]+last[1]===index) {
      last[1]+=count;
      for(const item of items) last[2].push(item);
    } else ops.push([index,count,[...items]]);
  };
  if (oldIds && newIds) {
    let oldPos=0,newPos=0;
    for (let j=0;j<next.length;j++) {
      const i=oldIds.get(next[j].id);
      if (i===undefined) continue;
      if (i<oldPos) return null;
      emit(oldPos,i-oldPos,next.slice(newPos,j));
      if (!same(prev[i],next[j])) emit(i,1,[next[j]]);
      oldPos=i+1; newPos=j+1;
    }
    emit(oldPos,prev.length-oldPos,next.slice(newPos));
  } else if (prev.length===next.length) {
    for (let i=0;i<prev.length;i++) if (!same(prev[i],next[i])) emit(i,1,[next[i]]);
  } else return null;
  return ops;
}

export function stateDelta(before,after,{sparse=false}={}) {
  const set=[],splice=[],remove=[],multiSplice=[],mapPatch=[];
  for (const key of Object.keys(before)) if (!Object.hasOwn(after,key)) remove.push(key);
  for (const [key,next] of Object.entries(after)) {
    const prev=before[key];
    if (prev===next) continue;
    if (Array.isArray(next)&&Array.isArray(prev)) {
      const legacy=legacySplice(key,prev,next);
      if (!legacy) continue;
      if (sparse) {
        const ops=sparseSplices(prev,next);
        if (ops?.length) {
          const candidate=[key,ops];
          if (bytes(candidate)+15<bytes(legacy)) {multiSplice.push(candidate);continue;}
        }
      }
      splice.push(legacy);
    } else if (!same(prev,next)) {
      if(sparse&&isRecord(prev)&&isRecord(next)) {
        const changed=Object.entries(next).filter(([k,value])=>!Object.hasOwn(prev,k)||!same(prev[k],value));
        const deleted=Object.keys(prev).filter(k=>!Object.hasOwn(next,k));
        const candidate=[key,changed,deleted];
        if(bytes(candidate)+13<bytes([key,next])) { mapPatch.push(candidate);continue; }
      }
      set.push([key,next]);
    }
  }
  return {set,splice,remove,...(multiSplice.length?{multiSplice}:{}),...(mapPatch.length?{mapPatch}:{})};
}

export function applyDelta(base,delta) {
  const next={...base,...Object.fromEntries(delta.set)};
  for (const key of delta.remove) delete next[key];
  for(const [key,start,drop,items] of delta.splice) {
    if(!Array.isArray(base[key])||!Number.isSafeInteger(start)||!Number.isSafeInteger(drop)||start<0||drop<0||base[key].length<start+drop||!Array.isArray(items)) throw Error('Reopen the app and check the latest entries.');
    next[key]=[...base[key].slice(0,start),...items,...base[key].slice(start+drop)];
  }
  for(const [key,ops] of delta.multiSplice||[]) {
    const rows=base[key];
    if(!Array.isArray(rows)||!Array.isArray(ops)) throw Error('Reopen the app and check the latest entries.');
    const result=[];
    let pos=0;
    for(const [start,drop,items] of ops) {
      if(!Number.isSafeInteger(start)||!Number.isSafeInteger(drop)||start<pos||drop<0||rows.length<start+drop||!Array.isArray(items)) throw Error('Reopen the app and check the latest entries.');
      for(let i=pos;i<start;i++) result.push(rows[i]);
      for(const item of items) result.push(item);
      pos=start+drop;
    }
    for(let i=pos;i<rows.length;i++) result.push(rows[i]);
    next[key]=result;
  }
  for(const [key,changed,deleted] of delta.mapPatch||[]) {
    if(!isRecord(base[key])||!Array.isArray(changed)||!Array.isArray(deleted)) throw Error('Reopen the app and check the latest entries.');
    const value={...base[key],...Object.fromEntries(changed)};
    for(const k of deleted) delete value[k];
    next[key]=value;
  }
  return next;
}
