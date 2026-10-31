#!/bin/sh
# Concatène src/*.js en un seul module ES pour Home Assistant (dist/solar-panel.js)
set -e
cd "$(dirname "$0")"
mkdir -p dist
cat src/*.js > dist/solar-panel.js
node --check dist/solar-panel.js
V=$(sed -n "s/^const VERSION = '\(.*\)';/\1/p" src/00-utils.js)
P=$(node -p "require('./package.json').version")
if [ "$V" != "$P" ]; then echo "Version incohérente : src=$V package.json=$P" >&2; exit 1; fi
echo "dist/solar-panel.js v$V : $(wc -l < dist/solar-panel.js) lignes"
