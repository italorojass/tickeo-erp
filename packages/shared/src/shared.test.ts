import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { checkDigit, isValidEan, normalizeBarcode, buildInternalBarcode, isInternalBarcode } from './barcode.ts';
import { isValidRut, formatRut, normalizeRut } from './rut.ts';
import { toCostUnits, costToClp, netFromGross, ivaFromGross } from './money.ts';
import { can, MOVEMENT_SIGN } from './types.ts';

describe('códigos de barras', () => {
  test('acepta EAN-13 reales', () => {
    // Códigos con dígito verificador correcto.
    assert.equal(isValidEan('7801234567894'), true);
    assert.equal(isValidEan('4006381333931'), true);
  });

  test('rechaza un dígito mal leído', () => {
    assert.equal(isValidEan('7801234567890'), false);
    assert.equal(isValidEan('400638133393'), false);
    assert.equal(isValidEan('78012A4567890'), false);
  });

  test('calcula el dígito verificador', () => {
    assert.equal(checkDigit('400638133393'), 1);
    assert.equal(checkDigit('780123456789'), 4);
  });

  test('normaliza UPC-A de 12 dígitos a EAN-13', () => {
    assert.equal(normalizeBarcode('036000291452'), '0036000291452');
  });

  test('descarta basura y espacios', () => {
    assert.equal(normalizeBarcode('  7801234567894 '), '7801234567894');
    assert.equal(normalizeBarcode('no-es-codigo'), null);
    assert.equal(normalizeBarcode(''), null);
  });

  test('genera códigos internos válidos y reconocibles', () => {
    for (const seq of [0, 1, 42, 999, 1234567]) {
      const code = buildInternalBarcode(seq);
      assert.equal(code.length, 13, `largo de ${code}`);
      assert.equal(isValidEan(code), true, `dígito verificador de ${code}`);
      assert.equal(isInternalBarcode(code), true);
    }
  });

  test('los códigos internos no chocan entre sí', () => {
    const codes = new Set(Array.from({ length: 500 }, (_, i) => buildInternalBarcode(i)));
    assert.equal(codes.size, 500);
  });
});

describe('RUT', () => {
  test('valida dígito verificador', () => {
    assert.equal(isValidRut('15.234.567-4'), true);
    assert.equal(isValidRut('12.345.678-5'), true);
    assert.equal(isValidRut('15.234.567-3'), false);
  });
  test('acepta K mayúscula y minúscula', () => {
    assert.equal(normalizeRut('7.654.321-k'), '7654321K');
  });
  test('formatea con puntos y guion', () => {
    assert.equal(formatRut('152345674'), '15.234.567-4');
  });
});

describe('dinero', () => {
  test('el costo promedio no pierde precisión al escalar', () => {
    // 3 unidades a 1000 + 1 a 1100 => promedio exacto 1025
    const total = toCostUnits(1000) * 3 + toCostUnits(1100);
    assert.equal(costToClp(Math.round(total / 4)), 1025);
  });

  test('descompone IVA desde el precio con IVA incluido', () => {
    assert.equal(netFromGross(11900), 10000);
    assert.equal(ivaFromGross(11900), 1900);
    // neto + iva siempre reconstruye el bruto
    for (const gross of [990, 1500, 12345, 99990, 429990]) {
      assert.equal(netFromGross(gross) + ivaFromGross(gross), gross, `bruto ${gross}`);
    }
  });
});

describe('roles y movimientos', () => {
  test('el cajero no ajusta stock, el jefe sí', () => {
    assert.equal(can('CAJERO', 'stock:adjust'), false);
    assert.equal(can('BODEGUERO', 'stock:adjust'), false);
    assert.equal(can('ADMIN', 'stock:adjust'), true);
    assert.equal(can('OWNER', 'stock:adjust'), true);
  });
  test('el lector no escribe catálogo', () => {
    assert.equal(can('LECTOR', 'catalog:write'), false);
    assert.equal(can('LECTOR', 'catalog:read'), true);
  });
  test('cada tipo de movimiento tiene signo definido', () => {
    assert.equal(MOVEMENT_SIGN.SALE, -1);
    assert.equal(MOVEMENT_SIGN.RECEIPT, 1);
    assert.equal(MOVEMENT_SIGN.SHRINKAGE, -1);
  });
});
