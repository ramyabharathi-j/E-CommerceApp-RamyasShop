# syntax=docker/dockerfile:1

# ---- 1. all dependencies, to compile TypeScript ----
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

# ---- 2. only the packages needed at run time ----
FROM node:24-alpine AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --no-audit --no-fund

# ---- 3. small run image: compiled code, production packages, migrations, shop knowledge ----
FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY drizzle ./drizzle
# Policies and help texts the AI assistant answers from (indexed at startup).
COPY knowledge ./knowledge
COPY package.json ./
# The node image ships an unprivileged "node" user: never run the app as root.
USER node
EXPOSE 8080
CMD ["node", "dist/server.js"]
