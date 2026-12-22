/** RUT chileno: normalización, formato y dígito verificador (módulo 11). */

export function normalizeRut(value: string): string {
  return String(value ?? '').replace(/[^0-9kK]/g, '').toUpperCase();
}

export function rutCheckDigit(body: string): string {
  let sum = 0;
  let mul = 2;
  for (let i = body.length - 1; i >= 0; i--) {
    sum += Number(body[i]) * mul;
    mul = mul === 7 ? 2 : mul + 1;
  }
  const rest = 11 - (sum % 11);
  return rest === 11 ? '0' : rest === 10 ? 'K' : String(rest);
}

export function isValidRut(value: string): boolean {
  const n = normalizeRut(value);
  if (!/^\d{7,8}[0-9K]$/.test(n)) return false;
  return rutCheckDigit(n.slice(0, -1)) === n.slice(-1);
}

export function formatRut(value: string): string {
  const n = normalizeRut(value);
  if (n.length < 2) return String(value ?? '');
  const body = n.slice(0, -1).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${body}-${n.slice(-1)}`;
}
