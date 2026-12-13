export function whatsappLink(phone, message) {
  const digits = String(phone || '').replace(/\D/g, '');
  const number = digits.length === 10 ? `91${digits}` : digits;
  if (!/^\d{11,15}$/.test(number)) throw new Error('The party needs a valid mobile number before sharing.');
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}
