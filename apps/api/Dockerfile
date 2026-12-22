# Build en dos etapas: la imagen final no lleva el código fuente ni el compilador.
FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
RUN pnpm install --frozen-lockfile

COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @tickeo/shared build \
 && pnpm --filter @tickeo/api prisma:generate \
 && pnpm --filter @tickeo/api build

FROM node:22-alpine AS runtime
RUN corepack enable && apk add --no-cache openssl
WORKDIR /app
ENV NODE_ENV=production

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
RUN pnpm install --frozen-lockfile --prod

COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/apps/api/dist apps/api/dist
COPY --from=build /app/apps/api/node_modules/.prisma apps/api/node_modules/.prisma
COPY apps/api/prisma apps/api/prisma

# Las migraciones se aplican al arrancar: un despliegue nuevo queda al día solo.
CMD ["sh", "-c", "pnpm --filter @tickeo/api prisma:deploy && node apps/api/dist/main.js"]
