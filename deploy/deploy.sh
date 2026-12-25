#!/bin/sh
# Copies the app to a server that already has the service installed.
# Usage: DEPLOY_HOST=user@server sh deploy/deploy.sh
set -e
: "${DEPLOY_HOST:?Set DEPLOY_HOST to an SSH host}"
cd "$(dirname "$0")/.."
tar czf - package.json package-lock.json server.js src bin lang public LICENSE | ssh "$DEPLOY_HOST" 'set -e
  mkdir -p /opt/flippdf && cd /opt/flippdf
  rm -rf src bin lang public && tar xzf - --no-same-owner
  npm ci --omit=optional --ignore-scripts --no-audit --no-fund --silent
  systemctl restart flippdf; sleep 2; curl -fsS http://127.0.0.1:5620/health; echo'
