"""Asignación automática del técnico (spec, sección 4).

Orden de preferencia:
1. Técnicos del grupo de guardia de ese día, de una tienda de la misma zona del cliente.
2. Asignación inter-zonal: técnicos de guardia de la zona vecina que ya no tienen órdenes ese día.
3. Guardia Retén o técnicos de respaldo del día, activados por el centro de control (primero los de la misma zona).
Dentro de cada nivel gana quien tiene menos órdenes ese día y, a igualdad, quien vive más cerca.
"""
import datetime as dt
import math

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import config
from .models import Orden, Tecnico, Tienda, User, con_retiro

VECINAS = {"Oeste": ("Central",), "Central": ("Oeste", "Este"), "Este": ("Central",)}
# Precaución al crecer: nadie recibe más de estas órdenes en un día (la Guardia Retén queda como reserva)
import os as _os
MAX_ORDENES_DIA = int(_os.environ.get("AHAHOME_MAX_ORDENES_DIA", "6"))
CERRADAS = ("completado", "cancelado")


def hoy() -> dt.date:
    return (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=config.UTC_OFFSET_HOURS)).date()


def grupo_de_guardia(fecha: dt.date) -> str:
    """A el lunes, B el martes, C el miércoles y se repite (jueves A, viernes B, sábado C, domingo A)."""
    return "ABC"[fecha.weekday() % 3]


def distancia_km(lat1, lng1, lat2, lng2) -> float:
    if None in (lat1, lng1, lat2, lng2):
        return 9999.0
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def carga(db: Session, tecnico_id: int, fecha: str) -> int:
    """Órdenes abiertas del día, contando también las que GOMO IA le sugirió y esperan aprobación."""
    from sqlalchemy import or_
    return db.scalar(select(func.count(Orden.id)).where(
        or_(Orden.tecnico_id == tecnico_id, Orden.sugerido_id == tecnico_id), Orden.fecha == fecha, Orden.estado.not_in(CERRADAS))) or 0


def _candidatos(db: Session):
    return db.scalars(select(Tecnico).join(User, User.id == Tecnico.user_id).join(Tienda, Tienda.id == Tecnico.tienda_id)
                      .where(Tecnico.verificado.is_(True), Tecnico.disponible.is_(True), Tecnico.es_ayudante.is_(False),
                             User.activo.is_(True))).all()


# Orden de hoy: solo recibe la solicitud quien tiene la ubicación encendida en la app (las pruebas lo apagan)
EXIGIR_UBICACION = _os.environ.get("AHAHOME_EXIGIR_UBICACION", "1") == "1"

def clase_vehiculo(tipo: str) -> str:
    """Agrupa el vehículo, también si se escribió a mano (p. ej. «Camión 350»): camion, pickup, furgoneta, camioneta, otro o vacío."""
    v = (tipo or "").lower()
    if not v.strip():
        return ""
    if "pick" in v or "batea" in v:
        return "pickup"
    if "camioneta" in v and not any(w in v for w in ("350", "3/4", "cava")):
        return "camioneta"
    if any(w in v for w in ("npr", "camión", "camion", "350", "3/4", "cava")):
        return "camion"
    if "furgon" in v or "van" in v:
        return "furgoneta"
    return "otro"


def vehiculo_apto(t: Tecnico, orden: Orden) -> bool:
    """Un artículo grande (nevera, lavadora, cocina, juego de comedor…) no va en una camioneta. Sin dato del vehículo no se descarta."""
    from .cerebro import es_grande
    if orden.tipo_servicio == "instalacion" or not es_grande(orden):
        return True
    return clase_vehiculo(t.vehiculo_tipo) != "camioneta"


def puntaje_vehiculo(t: Tecnico, orden: Orden) -> float:
    """Qué tan bien va su vehículo con la carga: varios artículos grandes van mejor en el camión 3/4."""
    from .cerebro import es_grande
    if orden.tipo_servicio == "instalacion":
        return 100.0
    c = clase_vehiculo(t.vehiculo_tipo)
    if not c:
        return 60.0
    grandes = sum(1 for a in orden.articulos if es_grande_articulo(a))
    if grandes >= 2:
        return {"camion": 100.0, "pickup": 80.0, "furgoneta": 70.0, "otro": 50.0}.get(c, 20.0)
    if es_grande(orden):
        return {"camion": 90.0, "pickup": 100.0, "furgoneta": 90.0, "otro": 50.0}.get(c, 20.0)
    return {"camioneta": 100.0, "furgoneta": 100.0, "pickup": 90.0, "camion": 75.0}.get(c, 80.0)


def es_grande_articulo(a) -> bool:
    from .cerebro import GRANDES, PALABRAS_GRANDES
    return a.tipo in GRANDES or (a.tipo == "otro" and any(w in (a.descripcion or "").lower() for w in PALABRAS_GRANDES))


def ubicacion_viva(t: Tecnico) -> bool:
    return bool(t.comparte_ubicacion and t.ubicacion_en and (ahora_utc() - t.ubicacion_en).total_seconds() <= MINUTOS_UBICACION_AL_DIA * 60)


def apto(t: Tecnico, orden: Orden, simulacion: bool = False) -> bool:
    """Filtros duros: perfil que corresponde al servicio y, para las órdenes de hoy, lo que confirmó al empezar el día."""
    traslado = orden.tipo_servicio != "instalacion"
    instala = orden.tipo_servicio != "traslado"
    if traslado and not t.conduce:
        return False
    if instala and not t.instala:
        return False
    if simulacion or orden.fecha != hoy().isoformat() or t.jornada_fecha != orden.fecha:
        return True
    if traslado and not t.jornada_vehiculo_ok:
        return False
    if orden.requiere_dos and not t.jornada_con_ayudante:
        return False
    return True


def elegir_tecnico(db: Session, orden: Orden, pesos_: dict | None = None, carga_fn=None, calif: dict | None = None,
                   en_vivo: bool = True, excluir=None, simulacion: bool = False) -> Tecnico | None:
    """Los niveles (guardia de la zona, zona vecina, retén) siguen siendo filtros; dentro de cada nivel decide la puntuación."""
    from . import cerebro
    from .ordenes import ayudantes_disponibles
    fecha = dt.date.fromisoformat(orden.fecha)
    guardia = grupo_de_guardia(fecha)
    lat = orden.lat if orden.lat is not None else orden.tienda.lat
    lng = orden.lng if orden.lng is not None else orden.tienda.lng
    clasico = pesos_ is None and not cerebro.activo(db)
    # Primero va a la tienda a retirar: la cercanía de ahora se mide hasta la tienda; si no hay retiro, hasta el cliente
    salida = (orden.tienda.lat, orden.tienda.lng) if con_retiro(orden.tipo_servicio) and orden.tienda is not None and orden.tienda.lat is not None else None
    p = pesos_ or cerebro.pesos(db)
    calif = calif if calif is not None else cerebro.calificaciones(db)
    cargar = carga_fn or (lambda tid, f: carga(db, tid, f))
    fuera = set(orden.rechazados or []) if excluir is None else set(excluir)
    if excluir is None and orden.tecnico_id:
        fuera.add(orden.tecnico_id)
    de_hoy = orden.fecha == hoy().isoformat()
    # Para una orden de hoy solo recibe la solicitud quien tiene la ubicación encendida (se sabe a qué distancia está de la tienda)
    todos = [t for t in _candidatos(db) if t.id not in fuera and (simulacion or t.ausente_fecha != orden.fecha) and apto(t, orden, simulacion)
             and vehiculo_apto(t, orden) and (simulacion or not en_vivo or not de_hoy or not EXIGIR_UBICACION or ubicacion_viva(t))]
    if orden.requiere_dos and not simulacion:
        con_ayudante = [t for t in todos if ayudantes_disponibles(t)]
        todos = con_ayudante or todos  # si nadie tiene ayudante, igual se asigna y el centro de control lo ve en la revisión

    def mejor(lista):
        if not lista:
            return None
        cargas = {t.id: cargar(t.id, orden.fecha) for t in lista}
        minimo = min(cargas.values())
        if clasico:
            # Cerebro apagado: reglas clásicas, gana quien tiene menos órdenes y, a igualdad, quien vive más cerca
            return min(lista, key=lambda t: (cargas[t.id], distancia_km(t.lat if t.lat is not None else t.tienda.lat,
                                                                         t.lng if t.lng is not None else t.tienda.lng, *(salida or (lat, lng))), t.id))

        def puntos(t):
            vivo = en_vivo and bool(t.comparte_ubicacion and t.ubicacion_en and (ahora_utc() - t.ubicacion_en).total_seconds() <= MINUTOS_UBICACION_AL_DIA * 60)
            prom, hechos = calif.get(t.id, (None, 0))
            f = cerebro.factores(t, lat, lng, cargas[t.id], minimo, prom, hechos, vivo, salida=salida, vehiculo=puntaje_vehiculo(t, orden))
            return (round(cerebro.total(f, p), 3), -cargas[t.id], -t.id)
        return max(lista, key=puntos)

    for _, lista in niveles(orden, todos, cargar):
        if (t := mejor(lista)):
            return t
    return None


def niveles(orden: Orden, todos: list, cargar) -> list[tuple[str, list]]:
    """Los niveles en orden de preferencia: el primero que tenga a alguien es donde compite la puntuación.

    GOMO IA mira su base de datos: qué zonas tienen equipo propio de guardia hoy (gente de una tienda de esa zona).
    - Zona con equipo propio: la atiende su equipo; la zona vecina ayuda solo si tiene a alguien sin órdenes.
    - Zona sin equipo propio (por ejemplo, en el piloto con una sola tienda): la cubre la gente de guardia de las tiendas
      que existen, y gana el más cercano por puntaje. Al abrir una tienda en esa zona, pasa sola a tener equipo propio.
    Además, nadie recibe más de MAX_ORDENES_DIA órdenes al día (precaución para no sobrecargar al crecer)."""
    guardia = grupo_de_guardia(dt.date.fromisoformat(orden.fecha))
    # El respaldo del día y la Guardia Retén, una vez activados, trabajan como uno más de la guardia
    refuerzo = lambda t: (t.grupo == "RETEN" and t.reten_activo) or t.respaldo_activo_fecha == orden.fecha
    todos = [t for t in todos if cargar(t.id, orden.fecha) < MAX_ORDENES_DIA]
    de_guardia = [t for t in todos if t.grupo == guardia or refuerzo(t)]
    zonas_con_equipo = {t.tienda.zona for t in de_guardia}
    reten = [t for t in todos if refuerzo(t)]
    if orden.zona not in zonas_con_equipo:
        return [("De guardia de las tiendas más cercanas (la zona no tiene equipo propio)", de_guardia),
                ("Guardia Retén o respaldo", reten)]
    return [("De guardia en la zona", [t for t in todos if (t.grupo == guardia or refuerzo(t)) and t.tienda.zona == orden.zona]),
            ("De guardia en la zona vecina, sin órdenes", [t for t in todos if t.grupo == guardia and t.tienda.zona in VECINAS.get(orden.zona, ())
                                                          and cargar(t.id, orden.fecha) == 0]),
            ("Guardia Retén o respaldo de la zona", [t for t in reten if t.tienda.zona == orden.zona]),
            ("Guardia Retén o respaldo", reten)]


def ahora_utc() -> dt.datetime:
    from .models import ahora
    return ahora()


MINUTOS_UBICACION_AL_DIA = 10  # una ubicación más vieja se muestra como «sin actualizar»


def de_guardia(t: Tecnico, fecha: dt.date | None = None) -> bool:
    """¿Le toca trabajar hoy? Grupo de guardia, Guardia Retén activada o respaldo activado."""
    fecha = fecha or hoy()
    base = t.jefe if t.es_ayudante and t.jefe else t
    return (base.grupo == grupo_de_guardia(fecha) or (base.grupo == "RETEN" and base.reten_activo)
            or base.respaldo_activo_fecha == fecha.isoformat())


def estado_ubicacion(t: Tecnico) -> dict:
    """Cómo está la ubicación en vivo del profesional, para su app y para el panel."""
    from .models import ahora
    al_dia = bool(t.ubicacion_en and (ahora() - t.ubicacion_en).total_seconds() <= MINUTOS_UBICACION_AL_DIA * 60)
    obligatoria = (not t.es_ayudante) and t.verificado and de_guardia(t)
    if not t.comparte_ubicacion:
        nivel, texto = ("mal", "Apagada · obligatoria hoy (está de guardia)") if obligatoria else ("neutro", "Apagada")
    elif not al_dia:
        nivel, texto = "pend", "Encendida, sin señal reciente"
    else:
        nivel, texto = "ok", "Compartiendo en vivo"
    return {"compartiendo": t.comparte_ubicacion, "obligatoria": obligatoria, "permiso": t.ubicacion_permiso or "",
            "al_dia": al_dia, "ultima_en": t.ubicacion_en.isoformat() + "Z" if t.ubicacion_en else None,
            "desde": t.comparte_desde.isoformat() + "Z" if t.comparte_desde else None,
            "lat": t.lat_actual if t.comparte_ubicacion else None, "lng": t.lng_actual if t.comparte_ubicacion else None,
            "nivel": nivel, "texto": texto}
