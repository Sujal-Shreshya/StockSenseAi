#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
command -v node >/dev/null 2>&1 || { echo "Node.js 20.19+ or 22.12+ is required."; exit 1; }
node -e 'const v=process.versions.node.split(".").map(Number);process.exit((v[0]===20&&v[1]>=19)||(v[0]===22&&v[1]>=12)||v[0]>22?0:1)' || { echo "Node.js 20.19+ or 22.12+ is required."; exit 1; }
command -v npm >/dev/null 2>&1 || { echo "npm is required."; exit 1; }
[ -f server/.env ] || cp server/.env.example server/.env

if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  docker compose up -d --wait mongo
else
  echo "Start MongoDB with 'docker compose up -d --wait mongo' or set an Atlas URI in server/.env."
fi

[ -d node_modules ] || npm install
echo "StockSense AI starts at http://localhost:5173"
npm run dev
