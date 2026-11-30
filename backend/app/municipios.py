"""Municipios y parroquias de Caracas (Distrito Metropolitano), con su zona y un punto central aproximado.

El profesional elige su municipio y su parroquia al registrarse. El punto central sirve de ubicación base
para el cerebro de asignación cuando todavía no hay ubicación en vivo. Las coordenadas son aproximadas.
"""

# municipio → (zona por defecto, {parroquia: (zona, lat, lng)})
MUNICIPIOS: dict[str, dict[str, tuple[str, float, float]]] = {
    "Libertador": {
        "23 de Enero": ("Oeste", 10.508, -66.935), "Altagracia": ("Centro", 10.512, -66.912), "Antímano": ("Oeste", 10.465, -66.977),
        "Caricuao": ("Oeste", 10.433, -66.985), "Catedral": ("Centro", 10.506, -66.914), "Coche": ("Centro", 10.455, -66.920),
        "El Junquito": ("Oeste", 10.462, -67.075), "El Paraíso": ("Oeste", 10.488, -66.935), "El Recreo": ("Centro", 10.498, -66.880),
        "El Valle": ("Centro", 10.463, -66.910), "La Candelaria": ("Centro", 10.506, -66.903), "La Pastora": ("Centro", 10.517, -66.920),
        "La Vega": ("Oeste", 10.474, -66.948), "Macarao": ("Oeste", 10.440, -67.010), "San Agustín": ("Centro", 10.495, -66.900),
        "San Bernardino": ("Centro", 10.515, -66.896), "San José": ("Centro", 10.518, -66.906), "San Juan": ("Centro", 10.500, -66.922),
        "San Pedro": ("Centro", 10.488, -66.887), "Santa Rosalía": ("Centro", 10.490, -66.910), "Santa Teresa": ("Centro", 10.503, -66.917),
        "Sucre (Catia)": ("Oeste", 10.515, -66.950),
    },
    "Chacao": {"Chacao": ("Este", 10.497, -66.853)},
    "Baruta": {"Baruta": ("Este", 10.432, -66.875), "El Cafetal": ("Este", 10.462, -66.832), "Las Minas de Baruta": ("Este", 10.418, -66.882)},
    "Sucre": {"Petare": ("Este", 10.478, -66.808), "Leoncio Martínez": ("Este", 10.490, -66.835), "Caucagüita": ("Este", 10.483, -66.735),
              "Filas de Mariche": ("Este", 10.460, -66.745), "La Dolorita": ("Este", 10.470, -66.770)},
    "El Hatillo": {"El Hatillo": ("Este", 10.424, -66.825)},
}


def catalogo() -> list[dict]:
    return [{"municipio": m, "parroquias": [{"nombre": p, "zona": z} for p, (z, _, _) in ps.items()]} for m, ps in MUNICIPIOS.items()]


def valido(municipio: str, parroquia: str) -> bool:
    return parroquia in MUNICIPIOS.get(municipio, {})


def punto(municipio: str, parroquia: str) -> tuple[float, float] | None:
    d = MUNICIPIOS.get(municipio, {}).get(parroquia)
    return (d[1], d[2]) if d else None


def zona(municipio: str, parroquia: str) -> str:
    d = MUNICIPIOS.get(municipio, {}).get(parroquia)
    return d[0] if d else ""
