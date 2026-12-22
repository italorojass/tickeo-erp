/**
 * Dinero.
 *
 * El peso chileno no tiene decimales en circulación, pero el costo promedio
 * ponderado sí los necesita: si entran 3 unidades a $1.000 y 1 a $1.100, el
 * promedio es $1.025. Guardar eso como entero redondeado va acumulando error
 * movimiento tras movimiento y al cabo de un mes el margen miente.
 *
 * Por eso los montos de venta se guardan en pesos enteros y los costos en
 * milésimas de peso (CLP * 1000), que es exacto para sumar y promediar.
 */

export const COST_SCALE = 1000;

export const toCostUnits = (clp: number): number => Math.round(clp * COST_SCALE);
export const fromCostUnits = (units: number): number => units / COST_SCALE;
export const costToClp = (units: number): number => Math.round(units / COST_SCALE);

export function formatClp(value: number): string {
  return new Intl.NumberFormat('es-CL', {
    style: 'currency',
    currency: 'CLP',
    maximumFractionDigits: 0,
  }).format(Math.round(value));
}

/** IVA chileno. Los precios de venta al público se manejan con IVA incluido. */
export const IVA_RATE = 0.19;

export function netFromGross(gross: number): number {
  return Math.round(gross / (1 + IVA_RATE));
}

export function ivaFromGross(gross: number): number {
  return Math.round(gross) - netFromGross(gross);
}
