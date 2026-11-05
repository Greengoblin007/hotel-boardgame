#!/usr/bin/env bash
# Arranca el juego en modo desarrollo: web en http://localhost:5173
# y servidor online (salas) en el puerto 3000.
set -euo pipefail
cd "$(dirname "$0")"

busy() { lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1; }

if [ ! -d node_modules ]; then
  echo "📦 Instalando dependencias..."
  npm install
fi

if busy 5173; then
  echo "⚠️  El puerto 5173 ya está en uso (¿hay otro start.sh abierto?). Ciérralo y vuelve a probar."
  exit 1
fi

# El servidor del juego (puerto 3000) sirve la web compilada: es la que ven los móviles de
# casa (QR) y quien entra por el túnel. Se compila al arrancar para que esté al día.
echo "🔨 Compilando la web..."
npm run build --silent >/dev/null

if busy 3000; then
  echo "ℹ️  El servidor online ya está en marcha en el puerto 3000; lo reutilizo."
else
  npm run server &
  SERVER=$!
  trap 'kill $SERVER 2>/dev/null' EXIT
fi

echo "🏨 Abre http://localhost:5173 (en este ordenador; los demás entran por el puerto 3000 o el túnel)"
npm run dev -- --strictPort
