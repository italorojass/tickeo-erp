/**
 * Códigos de barras.
 *
 * El comercio escanea con pistola o con la cámara del teléfono. En ambos casos
 * llega una cadena de dígitos que hay que validar antes de tocar el stock: un
 * dígito mal leído no debe descontar el producto equivocado.
 *
 * Soportamos EAN-13 (el estándar del retail chileno), EAN-8 y UPC-A, que se
 * normaliza a EAN-13 anteponiendo un cero.
 */

/** Calcula el dígito verificador de un código EAN/UPC sin él. */
export function checkDigit(digitsWithoutCheck: string): number {
  let sum = 0;
  // De derecha a izquierda, alternando pesos 3 y 1.
  for (let i = digitsWithoutCheck.length - 1, w = 3; i >= 0; i--, w = w === 3 ? 1 : 3) {
    sum += Number(digitsWithoutCheck[i]) * w;
  }
  return (10 - (sum % 10)) % 10;
}

export function isValidEan(code: string): boolean {
  if (!/^\d+$/.test(code)) return false;
  if (![8, 12, 13, 14].includes(code.length)) return false;
  return checkDigit(code.slice(0, -1)) === Number(code[code.length - 1]);
}

/** Lleva UPC-A (12) y EAN-8 a 13 dígitos para guardar un solo formato. */
export function normalizeBarcode(raw: string): string | null {
  const code = String(raw ?? '').trim().replace(/\s+/g, '');
  if (!/^\d+$/.test(code)) return null;
  if (code.length === 12) {
    const ean13 = '0' + code;
    return isValidEan(ean13) ? ean13 : null;
  }
  if (!isValidEan(code)) return null;
  return code.length === 8 ? code : code.padStart(13, '0').slice(-13);
}

/**
 * Prefijos 20-29 están reservados por GS1 para uso interno del comercio, así que
 * un producto sin código de fábrica (fruta, granel, fabricación propia) recibe
 * uno nuestro sin chocar con códigos reales.
 */
export const INTERNAL_PREFIX = '29';

export function buildInternalBarcode(sequence: number): string {
  if (!Number.isInteger(sequence) || sequence < 0 || sequence > 99_999_999_99) {
    throw new RangeError('Secuencia fuera de rango para un código interno');
  }
  const body = INTERNAL_PREFIX + String(sequence).padStart(10, '0');
  return body + checkDigit(body);
}

export function isInternalBarcode(code: string): boolean {
  return code.length === 13 && code.startsWith(INTERNAL_PREFIX);
}
