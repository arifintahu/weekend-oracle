#!/usr/bin/env bash
# Deploy Weekend Oracle to the VPS. Run via `pnpm deploy` (builds dist/ first).
# Reads from .env: VPS_HOST, CG_API_KEY, AV_API_KEY, and optionally WEB_DOMAIN and PORT.
# Secrets are piped over SSH into a mode-600 env file and never printed.
# The VPS is shared: this only touches weekend-oracle-* units, ~/weekend-oracle and
# /etc/caddy/conf.d/weekend-oracle.caddy.
set -euo pipefail
cd "$(dirname "$0")/.."

get() { sed -n "s/^$1=//p" .env | tr -d '\r\n'; }
VPS_HOST=$(get VPS_HOST)
for k in VPS_HOST CG_API_KEY AV_API_KEY; do
  [ -n "$(get "$k")" ] || { echo "$k missing in .env" >&2; exit 1; }
done
PORT=$(get PORT); PORT=${PORT:-8791}
DOMAIN=$(get WEB_DOMAIN); DOMAIN=${DOMAIN:-$(echo "${VPS_HOST#*@}" | tr . -).sslip.io}
USER_NAME=${VPS_HOST%@*}
DIR=/home/$USER_NAME/weekend-oracle

ssh "$VPS_HOST" "mkdir -p $DIR/data"
scp -q dist/tick.mjs dist/server.mjs dist/backfill.mjs "$VPS_HOST:$DIR/"

{
  echo "CG_API_KEY=$(get CG_API_KEY)"
  echo "AV_API_KEY=$(get AV_API_KEY)"
  echo "DB_PATH=$DIR/data/weekend-oracle.db"
  echo "PORT=$PORT"
} | ssh "$VPS_HOST" "umask 077 && cat > $DIR/app.env"

unit() { ssh "$VPS_HOST" "sudo tee /etc/systemd/system/$1 >/dev/null"; }

unit weekend-oracle-tick.service <<EOF
[Unit]
Description=Weekend Oracle: collect, forecast, score (one tick)
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
User=$USER_NAME
WorkingDirectory=$DIR
EnvironmentFile=$DIR/app.env
ExecStart=/usr/bin/node $DIR/tick.mjs
TimeoutStartSec=15min
EOF

unit weekend-oracle-tick.timer <<EOF
[Unit]
Description=Weekend Oracle tick every 30 minutes

[Timer]
OnCalendar=*-*-* *:00,30:00 UTC
Persistent=true

[Install]
WantedBy=timers.target
EOF

unit weekend-oracle-web.service <<EOF
[Unit]
Description=Weekend Oracle web API
After=network-online.target

[Service]
User=$USER_NAME
WorkingDirectory=$DIR
EnvironmentFile=$DIR/app.env
ExecStart=/usr/bin/node $DIR/server.mjs
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

# Caddy site: validate the full config before reloading; drop our file if it does not validate.
ssh "$VPS_HOST" "sudo tee /etc/caddy/conf.d/weekend-oracle.caddy >/dev/null" <<EOF
$DOMAIN {
  encode zstd gzip
  reverse_proxy 127.0.0.1:$PORT
}
EOF
ssh "$VPS_HOST" "sudo caddy validate --config /etc/caddy/Caddyfile >/dev/null 2>&1 \
  || { sudo rm /etc/caddy/conf.d/weekend-oracle.caddy; echo 'caddy config invalid, site not added' >&2; exit 1; }"

ssh "$VPS_HOST" "sudo systemctl daemon-reload \
  && sudo systemctl enable --now weekend-oracle-tick.timer >/dev/null \
  && sudo systemctl enable weekend-oracle-web.service >/dev/null \
  && sudo systemctl restart weekend-oracle-web.service \
  && sudo systemctl reload caddy \
  && systemctl is-active weekend-oracle-web.service \
  && systemctl list-timers weekend-oracle-tick.timer --no-pager | head -2"
echo "deployed: https://$DOMAIN/api/status"
