#!/usr/bin/env bash
# Builds and (re)starts the production stack. Run it on the server from any folder:
#
#   bash deploy/deploy.sh
#
# If the project folder is a git clone, it first pulls the latest commit.
# The database volume is kept, so data survives every deploy.
set -euo pipefail
cd "$(dirname "$0")/.."

COMPOSE=(docker compose -f docker-compose.prod.yml)

if [[ ! -f .env ]]; then
  echo "No .env found. Create it first: bash deploy/init-env.sh <domain> <email>" >&2
  exit 1
fi

if [[ -d .git ]]; then
  echo "==> Pulling latest code"
  git pull --ff-only
fi

echo "==> Checking configuration"
"${COMPOSE[@]}" config --quiet

# Build one image at a time: building both at once can run a small server out of memory.
echo "==> Building backend"
"${COMPOSE[@]}" build backend
echo "==> Building frontend"
"${COMPOSE[@]}" build frontend

echo "==> Starting containers"
"${COMPOSE[@]}" up -d --wait --wait-timeout 300

echo "==> Removing unused images"
docker image prune -f >/dev/null

"${COMPOSE[@]}" ps
DOMAIN=$(grep -E '^DOMAIN=' .env | cut -d= -f2-)
echo
echo "Deployed. Open https://${DOMAIN}"
echo "If the certificate is not ready yet, check: docker compose -f docker-compose.prod.yml logs caddy"
