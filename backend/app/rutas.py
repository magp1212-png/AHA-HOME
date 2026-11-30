"""Ruta por calles reales para el traslado en camino: por dónde va (calle, avenida o autopista) y por dónde le falta.

Usa OSRM (rutas sobre el mapa de OpenStreetMap). Por defecto, el servidor público de OSRM; se puede cambiar por uno propio
con AHAHOME_OSRM_URL. Cada ruta se guarda un minuto para no repetir consultas (el mapa se actualiza cada 5 segundos).
Si OSRM no responde, el mapa muestra solo el recorrido hecho y la línea recta hasta el cliente.
"""
import json
import logging
import os
import time
import urllib.request

log = logging.getLogger("ahahome.rutas")
_cache: dict[tuple, tuple[float, dict | None]] = {}
SEGUNDOS_CACHE = 60
METROS_PUNTO = 25        # el recorrido guarda un punto cada 25 metros
PUNTOS_MAX = 400


def activo() -> bool:
    return os.environ.get("AHAHOME_RUTAS", "1") == "1"


def ruta(origen: tuple[float, float], destino: tuple[float, float]) -> dict | None:
    """{geometria: [[lat, lng]…], pasos: [{calle, km, min}], km, min, va_por, luego}"""
    if not activo():
        return None
    k = (round(origen[0], 3), round(origen[1], 3), round(destino[0], 4), round(destino[1], 4))
    c = _cache.get(k)
    if c and time.time() - c[0] < SEGUNDOS_CACHE:
        return c[1]
    base = os.environ.get("AHAHOME_OSRM_URL", "https://router.project-osrm.org").rstrip("/")
    url = f"{base}/route/v1/driving/{origen[1]},{origen[0]};{destino[1]},{destino[0]}?overview=full&geometries=geojson&steps=true"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "AHA-HOME/1.0"})
        with urllib.request.urlopen(req, timeout=5) as r:
            j = json.loads(r.read().decode())
        rt = j["routes"][0]
        pasos = []
        for s in rt["legs"][0]["steps"]:
            nombre = (s.get("name") or s.get("ref") or "").strip()
            if not nombre:
                continue  # tramos sin nombre (rampas, retornos): se suman al anterior en la práctica
            if pasos and pasos[-1]["calle"] == nombre:
                pasos[-1]["km"] += s["distance"] / 1000
                pasos[-1]["min"] += s["duration"] / 60
            else:
                pasos.append({"calle": nombre, "km": s["distance"] / 1000, "min": s["duration"] / 60})
        for p in pasos:
            p["km"], p["min"] = round(p["km"], 1), round(p["min"])
        out = {"geometria": [[round(y, 5), round(x, 5)] for x, y in rt["geometry"]["coordinates"]], "pasos": pasos[:12],
               "km": round(rt["distance"] / 1000, 1), "min": round(rt["duration"] / 60),
               "va_por": pasos[0]["calle"] if pasos else "", "luego": [p["calle"] for p in pasos[1:4]]}
    except Exception as e:  # sin internet o servidor de rutas caído: el mapa sigue con la línea recta
        log.info("no se pudo calcular la ruta: %s", e)
        out = None
    _cache[k] = (time.time(), out)
    return out


def anotar_recorrido(vigilancia: dict, lat: float, lng: float) -> dict:
    """Agrega la posición al recorrido del viaje (un punto cada 25 m). Devuelve el diccionario nuevo."""
    from .asignacion import distancia_km
    v = dict(vigilancia or {})
    rec = list(v.get("recorrido") or [])
    if not rec or distancia_km(rec[-1][0], rec[-1][1], lat, lng) * 1000 >= METROS_PUNTO:
        rec.append([round(lat, 5), round(lng, 5)])
        v["recorrido"] = rec[-PUNTOS_MAX:]
    return v
