/** Display a stable, compact legacy inquiry reference without exposing a database ID. */
export function inquiryReference(inquiry) {
  const number = String(inquiry?.number || '').trim();
  if (/^INQ-(?:S-)?\d+$/i.test(number)) return number.toUpperCase();
  const value = number || String(inquiry?.id || '');
  if (!value) return 'Inquiry';
  // FNV-1a over the original reference keeps the alias stable across list reordering.
  let hash = 2166136261;
  for (const char of value) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return 'INQ-L-' + (hash >>> 0).toString(36).toUpperCase().padStart(7, '0');
}

const normalized = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function categories(text) {
  const value = normalized(text);
  if (/\bdoors?\b/.test(value)) return ['door'];
  const result = [];
  if (/\bmarine\b|\bbwp\b|\b710\b/.test(value)) result.push('marine');
  if (/\bbwr\b/.test(value)) result.push('bwr');
  if (/\bcommercial\b|\bmr\b/.test(value)) result.push('commercial');
  if (/\bblockboard\b/.test(value)) result.push('blockboard');
  if (/\bshuttering\b/.test(value)) result.push('shuttering');
  return result;
}

const sizePair = (text) => {
  const match = String(text || '').toLowerCase().match(/(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)/);
  if (!match) return null;
  return [Number(match[1]), Number(match[2])].sort((a, b) => a - b);
};
const thickness = (text) => {
  const match = String(text || '').toLowerCase().match(/(\d+(?:\.\d+)?)\s*mm\b/);
  return match ? Number(match[1]) : null;
};

/** Never choose an unrelated first SKU. Prefill only when the requested family/name
 * and dimensions give one exact candidate. All ambiguous requests need manual selection. */
export function findInquirySku(inquiry, products) {
  const requested = normalized(inquiry?.product);
  const requestedCategories = categories([inquiry?.product, inquiry?.grade].join(' '));
  const dimensions = sizePair(inquiry?.size);
  const requestedThickness = thickness(inquiry?.size);
  if (!requested || !dimensions) return null;
  // Generic combined offerings (e.g. 'Plywood / Flush Door') are not a SKU.
  if (/\bplywood\b.*\bdoors?\b|\bdoors?\b.*\bplywood\b/.test(requested)) return null;
  const matches = (products || []).filter((product) => {
    const dimensionsOfProduct = sizePair(product.sizeId);
    if (!dimensionsOfProduct || dimensionsOfProduct.some((d, i) => d !== dimensions[i])) return false;
    if (requestedThickness !== null && requestedThickness !== thickness(product.thickness)) return false;
    const exact = [product.name, product.skuCode].some((value) => value && normalized(value) === requested);
    if (exact) return true;
    const productCategories = categories([product.name, product.grade, product.doorType].join(' '));
    return requestedCategories.length === 1 && productCategories.includes(requestedCategories[0]);
  });
  return matches.length === 1 ? matches[0] : null;
}

export function blankDocumentDraft({ date, defaultGstRate, product } = {}) {
  return {
    date,
    taxMode: 'INTRA',
    gstRate: String(defaultGstRate ?? 18),
    vehicleNo: '',
    lrNumber: '',
    ewayBill: '',
    loadingCharges: '0',
    freightCharges: '0',
    paidAmount: '',
    paymentMode: 'Credit',
    draftSheets: '',
    draftDisc: '0',
    selectedProdId: product?.id || '',
    draftRate: product ? String(product.ratePerSqFt ?? '') : '',
    freeGoodsReason: '',
    items: [],
  };
}
