#!/bin/bash
# =============================================================================
#  AHA HOME - copia de PRUEBA del panel en esta Mac: http://127.0.0.1:8097/panel/
#  Base aparte (backend/prueba/prueba.db): NO toca los datos reales.
#  Sin correos ni notificaciones push. Clave de todos los usuarios de prueba: aha12345
#  Uso (desde la carpeta del proyecto):   bash ops/prueba-local-mac.sh
#  Para cerrarla: Ctrl+C. Para empezar de cero: borra la carpeta backend/prueba
# =============================================================================
set -e
cd "$(dirname "$0")/../backend"

# La primera vez prepara Python (necesita Python 3.11 o más nuevo)
if [ ! -x .venv/bin/python ]; then
  PY=$(command -v python3.12 || command -v python3.11 || command -v python3)
  echo "Preparando Python ($($PY --version))…"
  "$PY" -m venv .venv
  .venv/bin/python -m pip install -q --upgrade pip
fi
.venv/bin/python -m pip install -q -r requirements.txt

export AHAHOME_DATABASE_URL="sqlite:///$PWD/prueba/prueba.db"
export AHAHOME_UPLOADS_DIR="$PWD/prueba/uploads"
export AHAHOME_EMAIL=0 AHAHOME_PUSH=0
export AHAHOME_PUBLIC_URL=http://127.0.0.1:8097 AHAHOME_PANEL_URL=http://127.0.0.1:8097
export AHAHOME_CEO_EMAILS=ceo@ahahome.test

.venv/bin/python ../ops/prueba_local.py secreto
export AHAHOME_JWT_SECRET="$(cat prueba/secreto.txt)"
.venv/bin/python ../ops/prueba_local.py

# Si quedó abierto un panel de prueba viejo en el puerto 8097, se cierra para que cargue la versión nueva
VIEJO=$(lsof -ti tcp:8097 -sTCP:LISTEN 2>/dev/null || true)
[ -n "$VIEJO" ] && kill $VIEJO 2>/dev/null && sleep 1

echo ""
echo " ==== AHA HOME - PRUEBA ===="
echo " Abre en el navegador:  http://127.0.0.1:8097/panel/"
echo " CEO:     ceo@ahahome.test       clave aha12345"
echo " Ventas:  ventas@ahahome.test    clave aha12345"
echo " Otros:   superadmin@ / supervisor@ / agente@ahahome.test  (misma clave)"
echo " Para cerrar la prueba: Ctrl+C"
echo ""
( sleep 3; open http://127.0.0.1:8097/panel/ 2>/dev/null || true ) &
exec .venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8097
