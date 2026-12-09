#!/usr/bin/env bash
# Legt den Worker an, der die Direkteinträge auf der Website annimmt.
# Voraussetzung: einmal `npx wrangler login` (kostenloses Cloudflare-Konto).
set -euo pipefail

cd "$(dirname "$0")"

GH_TOKEN="${GH_TOKEN:-$(gh auth token)}"
OWNER_TOKEN="${OWNER_TOKEN:-$(openssl rand -hex 16)}"

echo "→ KV-Namespace für das Tageslimit"
KV_OUT=$(npx wrangler@latest kv namespace create RATE 2>&1 | tee /dev/stderr)
KV_ID=$(printf '%s' "$KV_OUT" | grep -oE 'id = "[a-f0-9]{32}"' | head -1 | grep -oE '[a-f0-9]{32}')

if [ -z "$KV_ID" ]; then
  echo "Konnte die KV-ID nicht lesen. Steht in der Ausgabe oben, bitte von Hand in wrangler.toml eintragen."
  exit 1
fi

sed -i.bak "s/^id = .*/id = \"$KV_ID\"/" wrangler.toml && rm -f wrangler.toml.bak
echo "→ KV-ID: $KV_ID"

echo "→ Secrets setzen"
printf '%s' "$GH_TOKEN" | npx wrangler@latest secret put GITHUB_TOKEN
printf '%s' "$OWNER_TOKEN" | npx wrangler@latest secret put OWNER_TOKEN

echo "→ Deployen"
npx wrangler@latest deploy

echo
echo "Fertig. Owner-Schlüssel (nur du, im Owner-Bereich der Seite eintragen):"
echo "  $OWNER_TOKEN"
