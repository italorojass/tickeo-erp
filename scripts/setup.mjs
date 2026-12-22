#!/usr/bin/env node
/**
 * Deja el entorno local listo de una pasada:
 *
 *   pnpm setup
 *
 * Crea el .env si falta, levanta PostgreSQL si no hay uno escuchando, aplica
 * las migraciones y siembra datos de prueba. Es idempotente: correrlo dos veces
 * no rompe nada.
 *
 * Funciona en Windows, macOS y Linux. Si prefieres aplicar el esquema a mano,
 * el SQL está en apps/api/prisma/migrations/, y se puede pegar tal cual en
 * pgAdmin o DBeaver.
 */
import { spawnSync } from 'node:child_process';
import { createConnection } from 'node:net';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ENV_FILE = join(ROOT, 'apps', 'api', '.env');
const ENV_EXAMPLE = join(ROOT, 'apps', 'api', '.env.example');

const c = {
  dim: (s) => `\x1b[2m${s}\x1b[0m`,
  bold: (s) => `\x1b[1m${s}\x1b[0m`,
  green: (s) => `\x1b[32m${s}\x1b[0m`,
  yellow: (s) => `\x1b[33m${s}\x1b[0m`,
  red: (s) => `\x1b[31m${s}\x1b[0m`,
};

const step = (n, text) => console.log(`\n${c.bold(`${n}.`)} ${text}`);
const ok = (text) => console.log(`   ${c.green('✓')} ${text}`);
const warn = (text) => console.log(`   ${c.yellow('!')} ${text}`);

function fail(text, hint) {
  console.error(`\n   ${c.red('✗')} ${text}`);
  if (hint) console.error(`\n${hint}\n`);
  process.exit(1);
}

function run(command, { quiet = false } = {}) {
  const res = spawnSync(command, {
    cwd: ROOT,
    shell: true,
    stdio: quiet ? 'pipe' : 'inherit',
    encoding: 'utf8',
  });
  return { code: res.status ?? 1, out: (res.stdout ?? '') + (res.stderr ?? '') };
}

const has = (command) => run(`${command} --version`, { quiet: true }).code === 0;

/** ¿Hay algo escuchando en ese host y puerto? */
function portOpen(host, port, timeout = 1500) {
  return new Promise((resolve) => {
    const socket = createConnection({ host, port });
    const done = (value) => { socket.destroy(); resolve(value); };
    socket.setTimeout(timeout);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

function parseDbUrl(url) {
  try {
    const u = new URL(url);
    return { host: u.hostname, port: Number(u.port || 5432) };
  } catch {
    return null;
  }
}

function readEnv() {
  if (!existsSync(ENV_FILE)) return {};
  return Object.fromEntries(
    readFileSync(ENV_FILE, 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#') && line.includes('='))
      .map((line) => {
        const i = line.indexOf('=');
        return [line.slice(0, i).trim(), line.slice(i + 1).trim().replace(/^["']|["']$/g, '')];
      }),
  );
}

// ---------------------------------------------------------------- 1. requisitos
console.log(c.bold('\nTICKEO ERP · preparación del entorno local'));

step(1, 'Comprobando herramientas');

const [major] = process.versions.node.split('.').map(Number);
if (major < 20) fail(`Node ${process.versions.node} es muy antiguo. Hace falta Node 20 o superior.`);
ok(`Node ${process.versions.node}`);

if (!has('pnpm')) {
  fail('No encuentro pnpm.', '   Instálalo con:  corepack enable && corepack prepare pnpm@latest --activate');
}
ok('pnpm disponible');

// ---------------------------------------------------------------- 2. .env
step(2, 'Variables de entorno');

if (existsSync(ENV_FILE)) {
  ok('apps/api/.env ya existe, lo dejo como está');
} else {
  if (!existsSync(ENV_EXAMPLE)) fail('Falta apps/api/.env.example');
  const secret = randomBytes(32).toString('hex');
  const content = readFileSync(ENV_EXAMPLE, 'utf8')
    .replace(/JWT_SECRET=.*/, `JWT_SECRET="${secret}"`);
  writeFileSync(ENV_FILE, content);
  ok('apps/api/.env creado con un JWT_SECRET aleatorio');
}

const env = readEnv();
const dbUrl = process.env.DATABASE_URL ?? env.DATABASE_URL;
if (!dbUrl) fail('No hay DATABASE_URL en apps/api/.env');

const target = parseDbUrl(dbUrl);
if (!target) fail(`DATABASE_URL no parece una URL válida: ${dbUrl}`);
ok(`Base configurada en ${target.host}:${target.port}`);

// ---------------------------------------------------------------- 3. PostgreSQL
step(3, 'PostgreSQL');

if (await portOpen(target.host, target.port)) {
  ok('Ya hay un PostgreSQL escuchando, lo uso');
} else {
  warn(`Nadie responde en ${target.host}:${target.port}`);

  const dockerUp = has('docker') && run('docker info', { quiet: true }).code === 0;
  if (!dockerUp) {
    fail(
      'No hay base de datos corriendo y Docker no está disponible.',
      `   Tienes dos caminos:\n\n` +
      `   a) Instalar Docker Desktop y volver a correr  pnpm setup\n` +
      `   b) Instalar PostgreSQL 16 y crear la base a mano:\n\n` +
      `        createdb tickeo\n` +
      `        psql -d tickeo -f apps/api/prisma/migrations/20261222120000_init/migration.sql\n\n` +
      `      Luego ajusta DATABASE_URL y DIRECT_URL en apps/api/.env\n` +
      `      y corre:  pnpm db:seed`,
    );
  }

  console.log(c.dim('   Levantando el contenedor de PostgreSQL...'));
  if (run('docker compose up -d db').code !== 0) fail('No pude levantar el contenedor');

  process.stdout.write('   Esperando a que acepte conexiones');
  let listo = false;
  for (let i = 0; i < 60; i++) {
    if (await portOpen(target.host, target.port)) { listo = true; break; }
    process.stdout.write('.');
    await new Promise((r) => setTimeout(r, 1000));
  }
  console.log('');
  if (!listo) fail('El contenedor no respondió en 60 segundos. Revisa:  docker compose logs db');
  ok('PostgreSQL arriba');
}

// ---------------------------------------------------------------- 4. dependencias
step(4, 'Dependencias');
if (!existsSync(join(ROOT, 'node_modules'))) {
  if (run('pnpm install').code !== 0) fail('Falló la instalación de dependencias');
} else {
  ok('node_modules ya existe');
}

if (run('pnpm --filter @tickeo/shared build').code !== 0) fail('No compiló el paquete compartido');
ok('Paquete compartido compilado');

// ---------------------------------------------------------------- 5. esquema
step(5, 'Esquema y datos');

if (run('pnpm --filter @tickeo/api exec prisma generate').code !== 0) {
  fail(
    'Prisma no pudo generar su cliente.',
    '   Suele ser falta de salida a internet: descarga sus motores de binaries.prisma.sh',
  );
}
ok('Cliente de Prisma generado');

if (run('pnpm --filter @tickeo/api exec prisma migrate deploy').code !== 0) {
  fail('Falló la migración. Comprueba que DATABASE_URL apunte a una base existente.');
}
ok('Migraciones aplicadas');

const seed = run('pnpm db:seed');
if (seed.code !== 0) fail('Falló la carga de datos de prueba');

// ---------------------------------------------------------------- listo
console.log(`
${c.green(c.bold('Listo.'))}

  Arranca la API con:   ${c.bold('pnpm dev')}

  API              http://localhost:3000/api
  Documentación    http://localhost:3000/api/docs

  Entra con  dueno@vestir.cl  y la contraseña  tickeo2026

  Para probar el escáner, pide un token y consulta un código:

    curl -s -X POST http://localhost:3000/api/auth/login \\
      -H "Content-Type: application/json" \\
      -d '{"email":"dueno@vestir.cl","password":"tickeo2026"}'
`);
