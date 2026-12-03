# ==============================================================================
# Goverdoc Admin (Control Plane) — Build context: raiz do repositório (/)
# ==============================================================================
FROM node:20-bookworm-slim AS deps
WORKDIR /app

COPY goverdoc-admin/package.json goverdoc-admin/package-lock.json* ./
RUN NODE_ENV=development npm install --include=dev

# ==============================================================================
FROM node:20-bookworm-slim AS builder
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY goverdoc-admin/ ./

ENV NEXT_TELEMETRY_DISABLED=1
RUN mkdir -p public && npm run build

# ==============================================================================
FROM node:20-bookworm-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3001
ENV HOSTNAME="0.0.0.0"

RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

RUN addgroup --system --gid 1001 nodejs \
    && adduser --system --uid 1001 nextjs

COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

# Assets oficiais copiados do repositório para geração dos Kits de Implantação (.zip)
RUN mkdir -p /app/kit-assets/SQL /app/kit-assets/docs/trust-pack
COPY --chown=nextjs:nodejs docker-compose.enterprise.yml /app/kit-assets/docker-compose.enterprise.yml
COPY --chown=nextjs:nodejs SQL/00_grants_minimos_governanca_mv.sql /app/kit-assets/SQL/00_grants_minimos_governanca_mv.sql
COPY --chown=nextjs:nodejs docs/GUIA_IMPLANTACAO_HOSPITALAR.md /app/kit-assets/docs/GUIA_IMPLANTACAO_HOSPITALAR.md
COPY --chown=nextjs:nodejs docs/trust-pack/ /app/kit-assets/docs/trust-pack/

USER nextjs
EXPOSE 3001

CMD ["node", "server.js"]
