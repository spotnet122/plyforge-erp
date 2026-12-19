const KINDS = Object.freeze({
  lots: { path:'purchaseBills', date:"json_extract(row.value,'$.date')", status:"CASE WHEN json_extract(row.value,'$.drying.dryQty') IS NULL THEN 'RECEIVED' WHEN COALESCE(json_extract(row.value,'$.drying.remainingQty'),0)>0 THEN 'DRY_READY' ELSE 'ISSUED' END", ref:"json_extract(row.value,'$.grnNumber')", party:"json_extract(row.value,'$.supplierName')", name:"json_extract(row.value,'$.rawName')" },
  jobs: { path:'contractJobs', date:"json_extract(row.value,'$.date')", status:"json_extract(row.value,'$.status')", ref:"json_extract(row.value,'$.number')", party:"json_extract(row.value,'$.contractorName')", name:"json_extract(row.value,'$.note')" },
  actions: { path:'ceoActions', date:"json_extract(row.value,'$.dueDate')", status:"json_extract(row.value,'$.status')", ref:"json_extract(row.value,'$.sourceRef')", party:"json_extract(row.value,'$.owner')", name:"json_extract(row.value,'$.title')" },
  sales: { path:'bills', date:"json_extract(row.value,'$.date')", status:"json_extract(row.value,'$.status')", ref:"json_extract(row.value,'$.billNumber')", party:"json_extract(row.value,'$.partyName')", name:"json_extract(row.value,'$.billType')" },
});
export function recordFilters(params) {
  const kind = params.get('kind') || 'lots';
  if (!Object.hasOwn(KINDS, kind)) throw new Error('Choose a valid factory register.');
  const get = (name, limit) => {
    const value = String(params.get(name) || '').trim();
    if (value.length > limit) throw new Error('Filter is too long.');
    return value;
  };
  const from = get('from',10), to = get('to',10);
  for (const d of [from,to]) if (d && (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !Number.isFinite(Date.parse(d)) || new Date(d).toISOString().slice(0,10)!==d)) throw new Error('Choose a valid date range.');
  if (from && to && from > to) throw new Error('Start date must be on or before the end date.');
  const page = Number(params.get('page') || '1');
  if (!Number.isSafeInteger(page) || page < 1 || page > 10000) throw new Error('Choose a valid page.');
  return {kind,from,to,page,q:get('q',100).toLowerCase(),party:get('party',100).toLowerCase(),status:get('status',30).toUpperCase()};
}
export async function searchFactoryRecords(db, f) {
  const k = KINDS[f.kind];
  if (!Object.hasOwn(KINDS,f.kind)) throw new Error('Unknown factory register.');
  const {date,status,ref,party,name}=k;
  const sql = 'SELECT COALESCE('+date+",'') AS date, UPPER(COALESCE("+status+",'')) AS status, COALESCE("+ref+",'') AS reference, COALESCE("+party+",'') AS party, COALESCE("+name+",'') AS name FROM factory_state s, json_each(s.data_json, ?) row WHERE s.id IN (SELECT 'main' UNION SELECT pg.value FROM factory_state root, json_each(root.data_json,'$._pfPages') pg WHERE root.id='main') AND row.type = 'object' "
    + 'AND (? = \'\' OR '+date+' >= ?) AND (? = \'\' OR '+date+' <= ?) AND (? = \'\' OR UPPER(COALESCE('+status+",'')) = ?) "
    + 'AND (? = \'\' OR instr(lower(COALESCE('+party+",'')), ?) > 0) AND (? = '' OR instr(lower(COALESCE("+ref+",'') || ' ' || COALESCE("+party+",'') || ' ' || COALESCE("+name+",'')), ?) > 0) "
    + 'ORDER BY date DESC, row.key DESC LIMIT 51 OFFSET ?';
  const {results=[]}=await db.prepare(sql).bind('$.'+k.path,f.from,f.from,f.to,f.to,f.status,f.status,f.party,f.party,f.q,f.q,(f.page-1)*50).all();
  return {records:results.slice(0,50),page:f.page,hasMore:results.length>50};
}
