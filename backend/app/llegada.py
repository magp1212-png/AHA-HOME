"""Tiempos de llegada y vigilancia del profesional en camino (puntos 3 y 4 de GOMO IA).

Tiempo de llegada, en este orden:
1. Google Maps con el tráfico del momento, si el servidor tiene la clave AHAHOME_GOOGLE_MAPS_KEY.
2. La velocidad aprendida de los viajes propios en esa zona y a esa hora (con 5 viajes o más).
3. La velocidad base de Caracas: 14 km/h en hora pico y 23 km/h el resto del día.

Vigilancia (cada minuto):
- No ha salido: falta poco para la cita y todavía no sale.
- Sin señal: va en camino y su ubicación lleva más de 10 minutos sin llegar.
- No avanza: lleva 10 minutos en camino y no se ha acercado al cliente.
- Se aleja: está más lejos del cliente que cuando salió.
- Llega tarde: la hora de llegada recalculada pasa 10 minutos o más de la prometida: se le avisa al cliente la hora nueva.
Cada alarma trae un plan B: el siguiente profesional que elegiría el cerebro.
"""
import datetime as dt
import json
import logging
import os
import statistics
import urllib.parse
import urllib.request

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from . import config
from .asignacion import distancia_km, hoy
from .models import Orden, TiempoServicio, Viaje, ahora

log = logging.getLogger("ahahome.llegada")
FACTOR_CALLES = 1.35        # la distancia por calle es más larga que la línea recta
MINIMO_VIAJES = 5           # viajes por zona y hora para usar la velocidad aprendida
MINUTOS_SIN_SENAL = 10
MINUTOS_SIN_AVANZAR = 10
MINUTOS_RETRASO = 10
# Google Maps con tráfico cuesta: solo 2 consultas por viaje, a los 10 y a los 20 minutos de salir.
# Al salir y entre consultas, la velocidad aprendida. Tope mensual para quedar dentro del cupo gratis (5.000 al mes).
GOOGLE_MINUTOS = (10, 20)
GOOGLE_CADA_MIN = GOOGLE_MINUTOS[0]
GOOGLE_TOPE_MES = int(os.environ.get("AHAHOME_GOOGLE_TOPE_MES", "4500"))
# Llegada automática: si el profesional está a 100 m o menos del pin confirmado del cliente, ya llegó
METROS_LLEGADA = 100
# Duración del servicio en la casa del cliente (minutos). Son los valores de arranque: con 5 servicios o más
# de un tipo, GOMO IA usa lo que aprendió (la mediana real). 30 minutos más de lo normal y avisa.
DURACION = {"traslado": 60, "instalacion": 120, "traslado_instalacion": 150}
MARGEN_SERVICIO = 30
MINIMO_SERVICIOS = 5
TIPO_TEXTO = {"traslado": "Traslado", "instalacion": "Instalación", "traslado_instalacion": "Traslado e instalación"}
_cache: dict[tuple, tuple[float, float]] = {}  # (origen, destino redondeados) → (minutos, cuándo)


def local(t: dt.datetime) -> dt.datetime:
    return t + dt.timedelta(hours=config.UTC_OFFSET_HOURS)


def hora_pico(hora: int) -> bool:
    return 7 <= hora < 10 or 17 <= hora < 20


def velocidad_base(hora: int) -> float:
    return 14.0 if hora_pico(hora) else 23.0


def velocidad_aprendida(db: Session, zona: str, hora: int) -> float | None:
    """Mediana de km/h de los últimos viajes en esa zona y en ese tramo del día (pico o normal)."""
    viajes = db.scalars(select(Viaje).where(Viaje.zona == zona, Viaje.minutos_real > 2).order_by(Viaje.id.desc()).limit(200)).all()
    vs = [v.km * FACTOR_CALLES / (v.minutos_real / 60) for v in viajes if hora_pico(v.hora) == hora_pico(hora)][:60]
    vs = [x for x in vs if 3 <= x <= 70]  # descarta lo imposible (GPS malo, viaje no cerrado a tiempo)
    return statistics.median(vs) if len(vs) >= MINIMO_VIAJES else None


def _cupo(db: Session) -> tuple[str, int]:
    from .models import ConfigSistema
    clave = "google_rutas_" + local(ahora()).strftime("%Y-%m")
    c = db.get(ConfigSistema, clave)
    return clave, int(c.valor) if c and c.valor.isdigit() else 0


def consultas_google(db: Session) -> dict:
    _, n = _cupo(db)
    return {"usadas": n, "tope": GOOGLE_TOPE_MES, "activa": bool(os.environ.get("AHAHOME_GOOGLE_MAPS_KEY")), "minutos": list(GOOGLE_MINUTOS)}


def _google(db: Session, o: tuple[float, float], d: tuple[float, float]) -> float | None:
    clave = os.environ.get("AHAHOME_GOOGLE_MAPS_KEY", "")
    if not clave:
        return None
    k = (round(o[0], 3), round(o[1], 3), round(d[0], 3), round(d[1], 3))
    c = _cache.get(k)
    if c and ahora().timestamp() - c[1] < 300:
        return c[0]
    nombre, usadas = _cupo(db)
    if usadas >= GOOGLE_TOPE_MES:  # se llegó al tope del mes: sigue con la velocidad aprendida
        return None
    q = urllib.parse.urlencode({"origins": f"{o[0]},{o[1]}", "destinations": f"{d[0]},{d[1]}", "departure_time": "now",
                                "traffic_model": "best_guess", "key": clave})
    try:
        with urllib.request.urlopen("https://maps.googleapis.com/maps/api/distancematrix/json?" + q, timeout=4) as r:
            j = json.loads(r.read().decode())
        el = j["rows"][0]["elements"][0]
        seg = (el.get("duration_in_traffic") or el["duration"])["value"]
    except Exception as e:  # sin internet o sin cupo: se usa lo aprendido
        log.info("Google Maps no respondió: %s", e)
        return None
    _cache[k] = (seg / 60, ahora().timestamp())
    from .models import ConfigSistema
    fila = db.get(ConfigSistema, nombre)
    if fila:
        fila.valor = str(usadas + 1)
    else:
        db.add(ConfigSistema(clave=nombre, valor="1"))
    db.flush()
    return seg / 60


def eta_minutos(db: Session, origen: tuple[float, float], destino: tuple[float, float], zona: str,
                cuando: dt.datetime | None = None, usar_google: bool = True) -> tuple[float, str]:
    hora = local(cuando or ahora()).hour
    if usar_google:
        g = _google(db, origen, destino)
        if g is not None:
            return g, "google"
    km = distancia_km(origen[0], origen[1], destino[0], destino[1]) * FACTOR_CALLES
    v = velocidad_aprendida(db, zona, hora)
    return (km / (v or velocidad_base(hora)) * 60, "aprendida" if v else "base")


def _punto_cliente(o: Orden) -> tuple[float, float]:
    return (o.lat, o.lng) if o.lat is not None else (o.tienda.lat, o.tienda.lng)


def _punto_tecnico(o: Orden) -> tuple[float, float] | None:
    t = o.en_turno  # con conductor y técnico por separado, el que va en camino ahora
    if not t:
        return None
    if t.lat_actual is not None and t.ubicacion_en and (ahora() - t.ubicacion_en).total_seconds() <= MINUTOS_SIN_SENAL * 60:
        return (t.lat_actual, t.lng_actual)
    return None


def hhmm(t: dt.datetime | None) -> str:
    return local(t).strftime("%I:%M %p").lstrip("0").replace("AM", "a. m.").replace("PM", "p. m.") if t else ""


def iniciar_viaje(db: Session, o: Orden) -> None:
    """Al salir hacia el cliente: hora estimada de llegada, que se le dice al cliente."""
    from .notificar import notificar
    origen = _punto_tecnico(o) or (o.tienda.lat, o.tienda.lng)
    destino = _punto_cliente(o)
    minutos, fuente = eta_minutos(db, origen, destino, o.zona, usar_google=False)  # Google, a los 10 y 20 minutos
    o.salida_en = ahora()
    o.eta_llegada = o.eta_prometida = o.salida_en + dt.timedelta(minutes=minutos)
    o.eta_fuente = fuente
    o.distancia_salida = round(distancia_km(origen[0], origen[1], destino[0], destino[1]), 2)
    o.vigilancia = {"nivel": "ok", "texto": "En camino", "avisos": [], "puntos": [], "google": 0}
    notificar(db, o.cliente_id, "Hora estimada de llegada", f"{o.codigo}: llega aproximadamente a las {hhmm(o.eta_llegada)}.", o.id)


def en_la_puerta(o: Orden, lat: float, lng: float) -> bool:
    """¿Está en la casa del cliente? Solo con el pin confirmado por el cliente o la caja (un pin aproximado no sirve)."""
    return bool(o.ubicacion_confirmada and o.lat is not None and distancia_km(lat, lng, o.lat, o.lng) * 1000 <= METROS_LLEGADA)


def llegada_automatica(db: Session, t, lat: float, lng: float) -> list[Orden]:
    """Cada vez que llega la ubicación del profesional: si está en la puerta del cliente, la llegada se marca sola."""
    from . import ordenes as svc
    hechas = []
    for o in db.scalars(select(Orden).where(or_(Orden.tecnico_id == t.id, Orden.instalador_id == t.id), Orden.estado == "en_ruta")).all():
        if o.en_turno_id == t.id and en_la_puerta(o, lat, lng):
            svc.marcar_llegada(db, o, None, "Llegada confirmada por ubicación (está en la casa del cliente)", auto=True)
            hechas.append(o)
    return hechas


def cerrar_viaje(db: Session, o: Orden, auto: bool = False) -> None:
    """Al llegar (detectado por la ubicación o marcado a mano): el viaje real queda guardado y GOMO IA aprende de él."""
    v = dict(o.vigilancia or {})
    v.update({"nivel": "ok", "texto": "En el servicio", "llego_en": ahora().isoformat(), "llegada_auto": auto})
    o.vigilancia = v
    if not o.salida_en:
        return
    real = (ahora() - o.salida_en).total_seconds() / 60
    est = ((o.eta_prometida or o.salida_en) - o.salida_en).total_seconds() / 60
    db.add(Viaje(orden_id=o.id, tecnico_id=o.en_turno_id, zona=o.zona, hora=local(o.salida_en).hour, km=o.distancia_salida or 0.0,
                 minutos_real=round(real, 1), minutos_estimados=round(est, 1), fuente=o.eta_fuente, llegada_auto=auto))


def terminar_servicio(db: Session, o: Orden) -> None:
    """Al cerrar: cuánto duró el servicio en la casa del cliente queda guardado para aprender los tiempos."""
    from .cerebro import es_grande
    v = dict(o.vigilancia or {})
    if v.get("llego_en"):
        minutos = round((ahora() - dt.datetime.fromisoformat(v["llego_en"].rstrip("Z"))).total_seconds() / 60, 1)
        v["minutos_servicio"] = minutos
        db.add(TiempoServicio(orden_id=o.id, tecnico_id=o.en_turno_id, tipo_servicio=("instalacion" if o.en_instalacion else "traslado") if o.dividida else o.tipo_servicio, articulos=len(o.articulos),
                              grande=es_grande(o), tipo_inmueble=o.tipo_inmueble, piso=o.piso, ascensor=o.ascensor,
                              minutos=minutos, llegada_auto=bool(v.get("llegada_auto"))))
    v.update({"nivel": "ok", "texto": "Servicio culminado"})
    o.vigilancia = v


def _validos(ms: list[float]) -> list[float]:
    return [m for m in ms if 5 <= m <= 600]  # descarta cierres olvidados o marcados por error


def duracion_normal(db: Session, tipo: str) -> tuple[float, str]:
    """Duración normal de un tipo de servicio: la aprendida (mediana de los últimos 100) o la de arranque."""
    ms = _validos(list(db.scalars(select(TiempoServicio.minutos).where(TiempoServicio.tipo_servicio == tipo)
                                  .order_by(TiempoServicio.id.desc()).limit(100))))
    if len(ms) >= MINIMO_SERVICIOS:
        return statistics.median(ms), "aprendida"
    return float(DURACION.get(tipo, 120)), "arranque"


def _resumen(ms: list[float]) -> dict:
    ms = sorted(_validos(ms))
    if not ms:
        return {"n": 0}
    p = lambda q: ms[min(len(ms) - 1, int(round(q * (len(ms) - 1))))]
    return {"n": len(ms), "mediana": round(statistics.median(ms)), "rapido": round(p(0.2)), "lento": round(p(0.8)),
            "minimo": round(ms[0]), "maximo": round(ms[-1])}


def estadistica(db: Session, dias: int = 90) -> dict:
    """Lo que GOMO IA va aprendiendo en el camino: viajes por zona y hora, y duración de los servicios."""
    from .models import Tecnico
    desde = ahora() - dt.timedelta(days=dias)
    vs = db.scalars(select(Viaje).where(Viaje.creado >= desde)).all()
    ts = db.scalars(select(TiempoServicio).where(TiempoServicio.creado >= desde)).all()
    viajes = []
    for zona in sorted({v.zona for v in vs}):
        for pico in (True, False):
            g = [v for v in vs if v.zona == zona and hora_pico(v.hora) == pico]
            if not g:
                continue
            r = _resumen([v.minutos_real for v in g])
            vel = [v.km * FACTOR_CALLES / (v.minutos_real / 60) for v in g if v.minutos_real > 2]
            vel = [x for x in vel if 3 <= x <= 70]
            viajes.append({"zona": zona, "tramo": "Hora pico" if pico else "Resto del día", **r,
                           "velocidad": round(statistics.median(vel), 1) if vel else None,
                           "usa": "aprendida" if len(vel) >= MINIMO_VIAJES else "base",
                           "a_tiempo": round(sum(1 for v in g if abs(v.minutos_real - v.minutos_estimados) <= 15) * 100 / len(g))})
    servicios = []
    for tipo in ("traslado", "instalacion", "traslado_instalacion"):
        g = [t for t in ts if t.tipo_servicio == tipo]
        normal, fuente = duracion_normal(db, tipo)
        fila = {"tipo": tipo, "texto": TIPO_TEXTO[tipo], **_resumen([t.minutos for t in g]), "normal": round(normal), "usa": fuente,
                "arranque": DURACION[tipo]}
        dif = [t.minutos for t in g if t.grande and t.piso is not None and t.piso >= 3 and t.ascensor is False]
        if len(dif) >= 3:
            fila["piso_alto_sin_ascensor"] = round(statistics.median(dif))
        servicios.append(fila)
    por_pro = []
    for tid in {t.tecnico_id for t in ts if t.tecnico_id}:
        g = [t for t in ts if t.tecnico_id == tid]
        tec = db.get(Tecnico, tid)
        if tec and len(g) >= 3:
            norm = statistics.mean(t.minutos / max(1.0, duracion_normal(db, t.tipo_servicio)[0]) for t in g)
            por_pro.append({"id": tid, "nombre": tec.user.nombre, "servicios": len(g), "ritmo": round(norm * 100)})
    por_pro.sort(key=lambda x: x["ritmo"])
    auto = sum(1 for v in vs if v.llegada_auto)
    return {"dias": dias, "viajes": viajes, "servicios": servicios, "profesionales": por_pro[:20],
            "llegadas": {"total": len(vs), "detectadas": auto, "a_mano": len(vs) - auto},
            "precision": precision(db, dias)}


def precision(db: Session, dias: int = 30) -> dict:
    """Cuántos viajes llegaron con 15 minutos o menos de diferencia con la hora estimada (meta 80 %)."""
    desde = ahora() - dt.timedelta(days=dias)
    vs = db.scalars(select(Viaje).where(Viaje.creado >= desde)).all()
    ok = sum(1 for v in vs if abs(v.minutos_real - v.minutos_estimados) <= 15)
    return {"viajes": len(vs), "a_tiempo": ok, "porcentaje": round(ok * 100 / len(vs), 1) if vs else None, "meta": 80,
            "error_promedio": round(statistics.mean(abs(v.minutos_real - v.minutos_estimados) for v in vs), 1) if vs else None,
            "fuentes": {f: sum(1 for v in vs if v.fuente == f) for f in ("google", "aprendida", "base")}}


def _inicio_cita(o: Orden) -> dt.datetime | None:
    try:
        h, m = (o.franja or "").replace(" ", "").split("-")[0].split(":")
        loc = dt.datetime.combine(dt.date.fromisoformat(o.fecha), dt.time(int(h), int(m)))
        return loc - dt.timedelta(hours=config.UTC_OFFSET_HOURS)
    except (ValueError, IndexError):
        return None


def _plan_b(db: Session, o: Orden) -> dict | None:
    from .asignacion import elegir_tecnico
    t = elegir_tecnico(db, o, excluir=set(o.rechazados or []) | ({o.tecnico_id} if o.tecnico_id else set()))
    return {"id": t.id, "nombre": t.user.nombre, "tienda": t.tienda.nombre} if t else None


def _alarma(db: Session, o: Orden, clave: str, nivel: str, texto: str) -> None:
    """Una alarma por tipo y por orden: avisa al centro de control y a ventas, con el plan B."""
    from . import ordenes as svc
    v = dict(o.vigilancia or {})
    avisos = list(v.get("avisos") or [])
    v.update({"nivel": nivel, "texto": texto})
    if clave not in avisos:
        avisos.append(clave)
        pb = _plan_b(db, o) if o.estado in ("tecnico_asignado", "cita_confirmada") or (o.estado == "en_ruta" and not o.retirado_en) else None
        v["plan_b"] = pb
        extra = f" Plan B: {pb['nombre']} ({pb['tienda']})." if pb else ""
        svc.avisar_seguimiento(db, o, f"⚠ {o.codigo}: {texto}", f"{svc.nombres_cuadrilla(o)}.{extra}")
        svc.avisar_ventas(db, o, f"⚠ {o.codigo}: {texto}", f"{svc.nombres_cuadrilla(o)}.{extra}")
    v["avisos"] = avisos
    o.vigilancia = v


def vigilar(db: Session) -> int:
    """Revisa las órdenes de hoy: quién no ha salido, quién va en camino y cómo va."""
    from .notificar import notificar
    n = 0
    ahora_ = ahora()
    hoy_ = hoy().isoformat()
    for o in db.scalars(select(Orden).where(Orden.fecha == hoy_, Orden.estado.in_(("tecnico_asignado", "cita_confirmada", "en_ruta", "en_progreso")))).all():
        if o.estado == "en_progreso":
            # Ya está en la casa: solo se supervisa la instalación y que culmine
            llego = (o.vigilancia or {}).get("llego_en")
            if llego:
                dentro = (ahora_ - dt.datetime.fromisoformat(llego.rstrip("Z"))).total_seconds() / 60
                normal = round(duracion_normal(db, o.tipo_servicio)[0])
                if dentro >= normal + MARGEN_SERVICIO:
                    _alarma(db, o, "servicio_largo", "atencion", f"El servicio lleva {round(dentro)} min (lo normal son {normal})"); n += 1
            continue
        if o.en_instalacion and o.estado != "en_ruta":
            # El conductor ya entregó: el técnico debería salir a instalar a más tardar en 45 minutos
            if o.entrega_en and ahora_ - o.entrega_en >= dt.timedelta(minutes=45):
                _alarma(db, o, "no_salio_instalar", "alerta", "El técnico no ha salido a instalar y el equipo ya se entregó"); n += 1
            continue
        if o.estado != "en_ruta":
            # ¿Ya debería haber salido? Cita menos lo que tarda en llegar, menos 15 minutos de margen
            ini = _inicio_cita(o)
            if not ini or not o.en_turno:
                continue
            t = o.en_turno
            desde = _punto_tecnico(o) or (t.lat if t.lat is not None else o.tienda.lat, t.lng if t.lng is not None else o.tienda.lng)
            minutos, _ = eta_minutos(db, desde, _punto_cliente(o), o.zona, usar_google=False)
            if ahora_ >= ini - dt.timedelta(minutes=minutos + 15):
                _alarma(db, o, "no_salio", "alerta", "No ha salido y la cita está cerca"); n += 1
            continue
        pos = _punto_tecnico(o)
        minutos_en_camino = (ahora_ - o.salida_en).total_seconds() / 60 if o.salida_en else 0
        if not pos:
            if minutos_en_camino >= MINUTOS_SIN_SENAL:
                _alarma(db, o, "sin_senal", "alerta", "Sin señal de ubicación hace más de 10 minutos"); n += 1
            continue
        destino = _punto_cliente(o)
        km = distancia_km(pos[0], pos[1], destino[0], destino[1])
        v = dict(o.vigilancia or {})
        puntos = list(v.get("puntos") or [])
        ult = v.get("punto_en")
        if not ult or (ahora_ - dt.datetime.fromisoformat(ult)).total_seconds() >= 60:  # un punto por minuto
            puntos = (puntos + [round(km, 2)])[-6:]
            v["puntos"], v["punto_en"] = puntos, ahora_.isoformat()
            o.vigilancia = v
        if o.distancia_salida is not None and km > o.distancia_salida + 0.5 and len(puntos) >= 3 and puntos[-1] > puntos[-3]:
            _alarma(db, o, "se_aleja", "alerta", "Se está alejando del cliente"); n += 1
        elif minutos_en_camino >= MINUTOS_SIN_AVANZAR and o.distancia_salida is not None and km > o.distancia_salida - 0.3 and km > 0.4:
            _alarma(db, o, "no_avanza", "alerta", "Lleva 10 minutos sin acercarse al cliente"); n += 1
        # Hora de llegada recalculada: si se atrasa 10 minutos o más, el cliente recibe la hora nueva
        hechas = int((o.vigilancia or {}).get("google") or 0)
        toca_google = hechas < len(GOOGLE_MINUTOS) and minutos_en_camino >= GOOGLE_MINUTOS[hechas]
        minutos, fuente = eta_minutos(db, pos, destino, o.zona, usar_google=toca_google)
        if toca_google:  # cuenta el turno aunque Google no responda: nunca más de 2 por viaje
            v = dict(o.vigilancia or {}); v["google"] = hechas + 1; o.vigilancia = v
        nueva = ahora_ + dt.timedelta(minutes=minutos)
        o.eta_llegada, o.eta_fuente = nueva, fuente
        if o.eta_prometida and nueva - o.eta_prometida >= dt.timedelta(minutes=MINUTOS_RETRASO):
            notificar(db, o.cliente_id, "Tu servicio llega un poco más tarde", f"{o.codigo}: la nueva hora estimada es {hhmm(nueva)}.", o.id)
            _alarma(db, o, f"tarde_{hhmm(nueva)}", "atencion", f"Llega más tarde: {hhmm(nueva)}")
            o.eta_prometida = nueva
            n += 1
    db.commit()  # guarda también las distancias del recorrido
    return n


def vista(o: Orden) -> dict | None:
    if not o.salida_en and not (o.vigilancia or {}).get("avisos"):
        return None
    v = o.vigilancia or {}
    return {"salida_en": o.salida_en.isoformat() + "Z" if o.salida_en else None,
            "eta": o.eta_llegada.isoformat() + "Z" if o.eta_llegada else None, "eta_texto": hhmm(o.eta_llegada),
            "prometida": o.eta_prometida.isoformat() + "Z" if o.eta_prometida else None, "fuente": o.eta_fuente,
            "nivel": v.get("nivel", "ok"), "texto": v.get("texto", ""), "plan_b": v.get("plan_b"),
            "llego_en": (v["llego_en"].rstrip("Z") + "Z") if v.get("llego_en") else None, "minutos_servicio": v.get("minutos_servicio"),
            "consultas_google": v.get("google", 0)}
