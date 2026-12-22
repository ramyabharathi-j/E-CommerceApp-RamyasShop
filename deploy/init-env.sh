#!/usr/bin/env bash
# Creates the production .env with random secrets.
#
#   bash deploy/init-env.sh ramyasshop.de you@example.com
#
# Refuses to overwrite an existing .env. Prints the generated admin password once: write it down.
#
# It also asks for the Claude API key of the AI shopping assistant (optional: press Enter to skip).
# The key is typed hidden, so it ends up neither on the screen nor in the shell history.
set -euo pipefail
cd "$(dirname "$0")/.."

DOMAIN=${1:-}
EMAIL=${2:-}
if [[ -z "$DOMAIN" || -z "$EMAIL" ]]; then
  echo "Usage: bash deploy/init-env.sh <domain> <email-for-lets-encrypt>" >&2
  exit 1
fi
DOMAIN=${DOMAIN#http://}; DOMAIN=${DOMAIN#https://}; DOMAIN=${DOMAIN#www.}; DOMAIN=${DOMAIN%/}

if [[ -e .env ]]; then
  echo ".env already exists. Edit it directly, or move it away first." >&2
  exit 1
fi

secret() { openssl rand -base64 48 | tr -d '/+=\n' | cut -c1-"$1"; }
ADMIN_PASSWORD=$(secret 20)

# Claude API key for the AI shopping assistant. Without one the shop runs normally and the chat is hidden.
ANTHROPIC_API_KEY=${ANTHROPIC_API_KEY:-}
if [[ -z "$ANTHROPIC_API_KEY" && -t 0 ]]; then
  echo "Claude API key for the AI shopping assistant (starts with sk-ant-)."
  read -rsp "Paste it and press Enter, or press Enter to skip: " ANTHROPIC_API_KEY
  echo
fi
ANTHROPIC_API_KEY=$(printf '%s' "$ANTHROPIC_API_KEY" | tr -d '[:space:]')
if [[ -n "$ANTHROPIC_API_KEY" && ! "$ANTHROPIC_API_KEY" =~ ^sk-ant-[A-Za-z0-9_-]+$ ]]; then
  echo "That doesn't look like a Claude API key (sk-ant-...). Skipped: add it to .env later." >&2
  ANTHROPIC_API_KEY=
fi

umask 077
cat > .env <<EOF
# Production settings for docker-compose.prod.yml, created by deploy/init-env.sh on $(date -u +%F).
DOMAIN=$DOMAIN
ACME_EMAIL=$EMAIL

DB_PASSWORD=$(secret 32)
JWT_SECRET=$(secret 48)

SEED_ADMIN_PASSWORD=$ADMIN_PASSWORD
SEED_DEMO_PASSWORD=demo123
SEED_REVIEWER_PASSWORD=$(secret 24)
SEED_DATA=true

# AI shopping assistant: off while the key is empty. Keep the key secret; never commit it.
ANTHROPIC_API_KEY=$ANTHROPIC_API_KEY
# AI_ENABLED=false            # switch the assistant off while keeping the key
# AI_CHAT_LIMIT_PER_10_MIN=30 # chat messages per visitor (IP address) in 10 minutes
EOF

echo "Created .env for https://$DOMAIN"
echo
echo "  Admin login: admin@ramyasshop.de"
echo "  Password:    $ADMIN_PASSWORD"
echo
echo "Save this password now. It is also stored in .env (readable only by you)."
if [[ -n "$ANTHROPIC_API_KEY" ]]; then
  echo "AI shopping assistant: key saved, the assistant starts with the shop."
else
  echo "AI shopping assistant: no key, so it stays off. To switch it on later, see docs/DEPLOY_GUIDE.md (9.1)."
fi
