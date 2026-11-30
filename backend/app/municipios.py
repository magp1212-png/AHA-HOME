"""Municipios y parroquias de la Gran Caracas (Distrito Metropolitano y alrededores), con su zona y un punto central aproximado.

El profesional elige su municipio y su parroquia al registrarse. El punto central sirve de ubicación base
para el Genio de asignación cuando todavía no hay ubicación en vivo. Las coordenadas son aproximadas.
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
    # Alrededores de la Gran Caracas (coordenadas aproximadas del centro de cada parroquia)
    "La Guaira (Vargas)": {
        "Catia La Mar": ("Oeste", 10.600, -67.030), "Urimare": ("Oeste", 10.598, -66.990), "Carlos Soublette": ("Oeste", 10.594, -66.966),
        "Maiquetía": ("Oeste", 10.597, -66.954), "La Guaira": ("Centro", 10.601, -66.933), "Macuto": ("Centro", 10.606, -66.893),
        "Caraballeda": ("Centro", 10.613, -66.850), "Naiguatá": ("Este", 10.618, -66.737), "Caruao": ("Este", 10.601, -66.381),
        "Carayaca": ("Oeste", 10.533, -67.128), "El Junko": ("Oeste", 10.500, -67.110),
    },
    "Plaza (Guarenas)": {"Guarenas": ("Este", 10.471, -66.616)},
    "Zamora (Guatire)": {"Guatire": ("Este", 10.474, -66.541), "Araira": ("Este", 10.452, -66.443)},
    "Los Salias": {"San Antonio de los Altos": ("Oeste", 10.373, -66.958)},
    "Carrizal": {"Carrizal": ("Oeste", 10.351, -66.997)},
    "Guaicaipuro (Los Teques)": {
        "Los Teques": ("Oeste", 10.344, -67.041), "Cecilio Acosta": ("Oeste", 10.356, -67.030), "Altagracia de la Montaña": ("Oeste", 10.395, -67.105),
        "El Jarillo": ("Oeste", 10.354, -67.170), "San Pedro": ("Oeste", 10.320, -67.120), "Paracotos": ("Oeste", 10.282, -67.083),
        "Tácata": ("Oeste", 10.235, -67.130),
    },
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
