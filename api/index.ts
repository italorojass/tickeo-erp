/**
 * Punto de entrada para Vercel.
 *
 * Vercel ejecuta funciones, no procesos: no hay un servidor escuchando entre
 * una petición y otra. NestJS se arranca una vez y se guarda en memoria, de
 * modo que las invocaciones "calientes" reutilizan la misma instancia; solo el
 * arranque en frío paga el costo de levantar el contenedor de dependencias.
 *
 * El `main.ts` de apps/api sigue siendo el que manda en local y en Docker.
 * Este archivo existe únicamente para el entorno serverless.
 */
import 'reflect-metadata';
import type { IncomingMessage, ServerResponse } from 'node:http';
import express, { type Express } from 'express';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter } from '@nestjs/platform-express';
import helmet from 'helmet';
import { AppModule } from '../apps/api/dist/app.module';

let cached: Express | null = null;
let booting: Promise<Express> | null = null;

async function bootstrap(): Promise<Express> {
  const server = express();
  const app = await NestFactory.create(AppModule, new ExpressAdapter(server), {
    logger: ['error', 'warn'],
  });

  app.use(helmet());
  app.enableCors({
    origin: process.env.CORS_ORIGIN?.split(',') ?? true,
    credentials: true,
  });
  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );

  await app.init();
  return server;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (!cached) {
    // Dos peticiones simultáneas en frío no deben arrancar Nest dos veces.
    booting ??= bootstrap();
    cached = await booting;
  }
  cached(req as never, res as never);
}
