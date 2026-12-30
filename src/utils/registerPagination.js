export const REGISTER_PAGE_SIZE = 50;
export function paginateRegister(rows, requested, pageSize=REGISTER_PAGE_SIZE) {
  const total = rows.length;
  const pages = Math.max(1,Math.ceil(total/pageSize));
  const page = Math.min(pages,Math.max(1,requested||1));
  const start = (page-1)*pageSize;
  return {page,pages,total,start,end:Math.min(total,start+pageSize),rows:rows.slice(start,start+pageSize)};
}
