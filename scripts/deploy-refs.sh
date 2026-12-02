#!/usr/bin/env bash
# Install or update the reference-bars job on the VPS (see scripts/refs.ts).
# Reads VPS_HOST, AV_API_KEY and VPS_D1_TOKEN from .env (not named CLOUDFLARE_API_TOKEN
# there, because wrangler would pick it up locally); secrets are piped over SSH
# into a mode-600 file on the VPS and never printed.
set -euo pipefail
cd "$(dirname "$0")/.."

get() { sed -n "s/^$1=//p" .env | tr -d '\r\n'; }
VPS_HOST=$(get VPS_HOST)
[ -n "$VPS_HOST" ] || { echo "VPS_HOST missing in .env" >&2; exit 1; }
for k in AV_API_KEY VPS_D1_TOKEN; do
  [ -n "$(get "$k")" ] || { echo "$k missing in .env" >&2; exit 1; }
done
ACCOUNT_ID=bd7ea8dae7b5fd2b4943de7e074352c5
DB_ID=$(sed -n 's/.*"database_id": "\([^"]*\)".*/\1/p' wrangler.jsonc)
DIR=/home/${VPS_HOST%@*}/weekend-oracle

ssh "$VPS_HOST" "mkdir -p $DIR"
scp -q dist/refs.mjs "$VPS_HOST:$DIR/refs.mjs"

# env file: written from stdin with umask 077
{
  echo "AV_API_KEY=$(get AV_API_KEY)"
  echo "CLOUDFLARE_API_TOKEN=$(get VPS_D1_TOKEN)"
  echo "CLOUDFLARE_ACCOUNT_ID=$ACCOUNT_ID"
  echo "D1_DATABASE_ID=$DB_ID"
} | ssh "$VPS_HOST" "umask 077 && cat > $DIR/refs.env"

USER_NAME=${VPS_HOST%@*}
ssh "$VPS_HOST" "sudo tee /etc/systemd/system/weekend-oracle-refs.service >/dev/null" <<EOF
[Unit]
Description=Weekend Oracle: reference bars from Alpha Vantage into D1
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
User=$USER_NAME
ExecStart=/usr/bin/node --env-file=$DIR/refs.env $DIR/refs.mjs
EOF

# 22:30 UTC on weekdays: after the 16:00 ET close (20:00/21:00 UTC) once bars are published
ssh "$VPS_HOST" "sudo tee /etc/systemd/system/weekend-oracle-refs.timer >/dev/null" <<EOF
[Unit]
Description=Run weekend-oracle-refs on weekdays after the US close

[Timer]
OnCalendar=Mon..Fri *-*-* 22:30:00 UTC
Persistent=true

[Install]
WantedBy=timers.target
EOF

ssh "$VPS_HOST" "sudo systemctl daemon-reload && sudo systemctl enable --now weekend-oracle-refs.timer >/dev/null && systemctl list-timers weekend-oracle-refs.timer --no-pager | head -2"
echo "deployed to $VPS_HOST:$DIR"
