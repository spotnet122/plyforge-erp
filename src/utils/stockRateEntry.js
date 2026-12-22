export function confirmedStockRate(value, originalRate, currentRate) {
  if (currentRate !== undefined && Number(originalRate) !== Number(currentRate)) {
    throw Error('This rate has changed. Cancel and review the latest saved rate before updating.');
  }
  const text = String(value ?? '').trim();
  const rate = Number(text);
  if (!text || !Number.isFinite(rate) || rate <= 0 || Math.abs(rate * 100 - Math.round(rate * 100)) > 1e-7 || !Number.isSafeInteger(Math.round(rate * 100))) {
    throw Error('Enter a positive sale rate with up to two decimal places. Record a free issue separately with its reason.');
  }
  return rate;
}

export function receiptDateException(receiptDate, orderDate, reason) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(receiptDate || '')) throw Error('Choose a valid receipt date.');
  if (orderDate && receiptDate < orderDate) {
    const explanation = String(reason || '').trim();
    if (!explanation) throw Error('Confirm the reason why the receipt predates the purchase order.');
    return explanation;
  }
  return '';
}
