#!/bin/sh
# Compila dist/win-unpacked (electron-builder, objetivo zip) y luego el instalador NSIS propio.
# Necesita makensis (apt install nsis, o MAKENSIS=/ruta y NSISDIR=/ruta/share/nsis).
set -e
cd "$(dirname "$0")/.."
VERSION=$(node -p "require('./package.json').version")
npx electron-builder --win zip --x64
"${MAKENSIS:-makensis}" -V2 -DVERSION="$VERSION" build/instalador.nsi
ls -la dist/*.exe
