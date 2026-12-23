#!/usr/bin/env node
/**
 * Comprobación previa a cualquier comando que toque la base.
 *
 * Existe porque el error de Prisma cuando falta DATABASE_URL aparece sepultado
 * bajo la traza de ts-node y el envoltorio de pnpm, y quien lo recibe termina
 * pegando la última línea, que es justamente la que no dice nada. Un mensaje
 * corto y arriba del todo ahorra el viaje de ida y vuelta.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ENV_FILE = join(ROOT, 'apps', 'api', '.env');

const red = (s) => `\x1b[31m${s}\x1b[0m`;
const bold = (s) => `\x1b[1m${s}\x1b[0m`;

function stop(problema, solucion) {
  console.error(`\n${red('✗')} ${bold(problema)}\n\n${solucion}\n`);
  process.exit(1);
}

if (!existsSync(ENV_FILE) && !process.env.DATABASE_URL) {
  stop(
    'Falta apps/api/.env',
    `   Sin ese archivo no hay DATABASE_URL y Prisma no sabe a qué base conectarse.\n\n` +
    `   Créalo y deja todo listo con:  ${bold('pnpm setup')}`,
  );
}

if (existsSync(ENV_FILE)) {
  const env = readFileSync(ENV_FILE, 'utf8');
  // [ \t]* y no \s*: \s incluye el salto de línea, así que una clave vacía
  // ("DATABASE_URL=") se daría por presente al encontrar el primer carácter de
  // la línea siguiente.
  const falta = ['DATABASE_URL', 'JWT_SECRET'].filter(
    (k) => !new RegExp(`^[ \\t]*${k}[ \\t]*=[ \\t]*["']?\\S`, 'm').test(env),
  );
  if (falta.length && !falta.every((k) => process.env[k])) {
    stop(
      `apps/api/.env está incompleto: falta ${falta.join(' y ')}`,
      `   Compáralo con apps/api/.env.example, o bórralo y corre  ${bold('pnpm setup')}\n` +
      `   para que lo regenere.`,
    );
  }
}
