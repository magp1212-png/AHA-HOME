"""Convierte la dirección que da el cliente en un pin del mapa (latitud y longitud).

Orden de intento:
1. Google Maps (Geocoding API), si el servidor tiene la clave AHAHOME_GOOGLE_MAPS_KEY.
2. OpenStreetMap (Nominatim), gratuito.
3. Si ninguno responde: el centro de la parroquia o del sector que se nombra en la dirección (pin aproximado).

El pin automático siempre se puede corregir: el cliente lo mueve en su app o la caja lo ajusta.
"""
import json
import logging
import os
import unicodedata
import urllib.parse
import urllib.request

from .municipios import MUNICIPIOS

log = logging.getLogger("ahahome.geocodificar")
DISTRITO = ("Libertador", "Chacao", "Baruta", "Sucre", "El Hatillo")  # Distrito Metropolitano
CARACAS = (10.15, -67.45, 10.66, -66.30)  # Gran Caracas (sur, oeste, norte, este): un pin fuera de aquí no se acepta

# Sectores conocidos que no son parroquias, con su punto aproximado
SECTORES = {
    "los palos grandes": (10.500, -66.845), "altamira": (10.496, -66.850), "la castellana": (10.498, -66.855),
    "las mercedes": (10.481, -66.857), "el rosal": (10.490, -66.862), "sabana grande": (10.494, -66.873),
    "bello monte": (10.486, -66.874), "los ruices": (10.490, -66.820), "la california": (10.485, -66.815),
    "el marques": (10.492, -66.812), "prados del este": (10.455, -66.875), "santa fe": (10.465, -66.865),
    "la trinidad": (10.432, -66.862), "los naranjos": (10.440, -66.835), "montalban": (10.478, -66.955),
    "la candelaria": (10.506, -66.903), "catia": (10.515, -66.950), "propatria": (10.512, -66.960),
    "chacaito": (10.492, -66.869), "los dos caminos": (10.495, -66.833), "boleita": (10.490, -66.828),
    "terrazas del avila": (10.497, -66.795), "macaracuay": (10.465, -66.810), "la urbina": (10.494, -66.808),
    "santa monica": (10.475, -66.885), "los chaguaramos": (10.487, -66.885), "colinas de bello monte": (10.478, -66.870),
    "cumbres de curumo": (10.465, -66.880), "la florida": (10.502, -66.863), "san bernardino": (10.515, -66.896),
}


def _sin_acentos(t: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", t.lower()) if unicodedata.category(c) != "Mn")


def dentro(lat, lng) -> bool:
    s, o, n, e = CARACAS
    return lat is not None and lng is not None and s <= lat <= n and o <= lng <= e


def _pedir(url: str, cabeceras: dict | None = None) -> object:
    req = urllib.request.Request(url, headers={"User-Agent": "AHA-HOME/1.0 (servidor de AHA HOME)", **(cabeceras or {})})
    with urllib.request.urlopen(req, timeout=float(os.environ.get("AHAHOME_GEOCODIFICAR_ESPERA", "4"))) as r:
        return json.loads(r.read().decode())


def _google(direccion: str) -> tuple[float, float] | None:
    clave = os.environ.get("AHAHOME_GOOGLE_MAPS_KEY", "")
    if not clave:
        return None
    q = urllib.parse.urlencode({"address": direccion, "components": "country:VE", "region": "ve", "key": clave})
    d = _pedir("https://maps.googleapis.com/maps/api/geocode/json?" + q)
    r = (d.get("results") or [None])[0] if isinstance(d, dict) else None
    if not r:
        return None
    loc = r["geometry"]["location"]
    return loc["lat"], loc["lng"]


def _osm(direccion: str) -> tuple[float, float] | None:
    s, o, n, e = CARACAS
    q = urllib.parse.urlencode({"q": direccion, "format": "json", "limit": 1, "countrycodes": "ve",
                                "viewbox": f"{o},{n},{e},{s}", "bounded": 1})
    d = _pedir("https://nominatim.openstreetmap.org/search?" + q, {"Accept-Language": "es"})
    if not d:
        return None
    return float(d[0]["lat"]), float(d[0]["lon"])


def por_nombre(texto: str) -> tuple[float, float, str] | None:
    """Busca en la dirección el nombre de un sector o de una parroquia de Caracas (el más largo gana)."""
    t = _sin_acentos(texto)
    # Primero las ciudades de los alrededores (Guatire, Guarenas, Los Teques, La Guaira…): muchas urbanizaciones se llaman
    # igual que sectores de Caracas («Las Mercedes, Guatire»), así que si la dirección nombra la ciudad, la ciudad manda.
    afuera = [(_sin_acentos(n.split(" (")[0]), la, ln) for m, ps in MUNICIPIOS.items() if m not in DISTRITO for n, (_, la, ln) in ps.items()]
    hallados = [c for c in afuera if c[0] in t]
    if hallados:
        nombre, lat, lng = max(hallados, key=lambda c: len(c[0]))
        return lat, lng, nombre
    candidatos = [(k, v[0], v[1]) for k, v in SECTORES.items()]
    for m, ps in MUNICIPIOS.items():
        if m in DISTRITO:
            for nombre, (_, lat, lng) in ps.items():
                candidatos.append((_sin_acentos(nombre.split(" (")[0]), lat, lng))
    hallados = [c for c in candidatos if c[0] in t]
    if not hallados:
        return None
    nombre, lat, lng = max(hallados, key=lambda c: len(c[0]))
    return lat, lng, nombre


def ubicar(direccion: str, referencia: str = "") -> dict | None:
    """{lat, lng, fuente, exacta}: fuente es google, osm o sector. Devuelve None si no se encontró nada."""
    completa = ", ".join(x for x in (direccion.strip(), referencia.strip(), "Caracas, Venezuela") if x)
    if os.environ.get("AHAHOME_GEOCODIFICAR", "1") == "1":
        for fuente, fn in (("google", _google), ("osm", _osm)):
            try:
                r = fn(completa)
            except Exception as e:  # sin internet o servicio caído: se sigue con el siguiente
                log.info("no se pudo ubicar con %s: %s", fuente, e)
                r = None
            if r and dentro(*r):
                return {"lat": round(r[0], 6), "lng": round(r[1], 6), "fuente": fuente, "exacta": True}
    r = por_nombre(direccion + " " + referencia)
    if r:
        return {"lat": r[0], "lng": r[1], "fuente": "sector", "exacta": False, "sector": r[2]}
    return None
