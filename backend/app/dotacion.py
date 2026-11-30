"""¿Cuánta gente necesito? El cerebro calcula la dotación con su propia base de datos.

Usa, de los últimos 30 días: cuántas órdenes saca la tienda por día (normal y pico), la mezcla de servicios
(traslado, instalación, traslado e instalación), cuántas necesitan 2 personas, la duración aprendida de cada servicio
y lo que tardan de verdad los viajes. Mientras no haya datos, usa los valores de arranque y lo dice.

Con eso calcula cuántas órdenes rinde un profesional en su jornada, cuántos hacen falta de guardia cada día y el equipo
total para cubrir los tres grupos de guardia (A, B y C, uno por día) más la Guardia Retén. Compara con el equipo actual.
"""
import datetime as dt
import math
import statistics

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import asignacion, llegada
from .models import Orden, Tecnico, Tienda, User, Viaje

JORNADA_MIN = 540            # 8:00 a 17:00
MARGEN = 0.20                # 20 % extra para días pico, ausencias y reprogramaciones
RETIRO_TIENDA_MIN = 20       # retirar la compra en el almacén (traslados)
VIAJE_ARRANQUE_MIN = 30      # viaje promedio mientras no haya viajes reales
GRUPOS = ("A", "B", "C")
TIPOS = ("traslado", "instalacion", "traslado_instalacion")
MEZCLA_ARRANQUE = {"traslado": 1 / 3, "instalacion": 1 / 3, "traslado_instalacion": 1 / 3}


def _demanda(db: Session, tienda_id: int | None, dias: int = 30) -> dict:
    desde = (asignacion.hoy() - dt.timedelta(days=dias)).isoformat()
    q = select(Orden).where(Orden.fecha >= desde, Orden.estado != "cancelado")
    if tienda_id:
        q = q.where(Orden.tienda_id == tienda_id)
    ords = db.scalars(q).all()
    por_dia: dict[str, int] = {}
    for o in ords:
        por_dia[o.fecha] = por_dia.get(o.fecha, 0) + 1
    cuentas = sorted(por_dia.values())
    mezcla = {t: sum(1 for o in ords if o.tipo_servicio == t) / len(ords) for t in TIPOS} if ords else dict(MEZCLA_ARRANQUE)
    return {"dias_con_ordenes": len(cuentas), "ordenes": len(ords),
            "normal": round(statistics.mean(cuentas), 1) if cuentas else None,
            "pico": cuentas[min(len(cuentas) - 1, int(round(0.9 * (len(cuentas) - 1))))] if cuentas else None,
            "mezcla": mezcla, "mezcla_fuente": "datos" if ords else "arranque",
            "dos_personas": round(sum(1 for o in ords if o.requiere_dos) / len(ords), 2) if ords else 0.25}


def _viaje(db: Session) -> tuple[float, str]:
    ms = [v for v in db.scalars(select(Viaje.minutos_real).order_by(Viaje.id.desc()).limit(200)) if 3 <= v <= 180]
    return (statistics.median(ms), "aprendido") if len(ms) >= llegada.MINIMO_VIAJES else (float(VIAJE_ARRANQUE_MIN), "arranque")


def _equipo_actual(db: Session, tienda_id: int | None) -> dict:
    q = select(Tecnico).join(User, User.id == Tecnico.user_id).where(
        Tecnico.es_ayudante.is_(False), Tecnico.retirado_en.is_(None), Tecnico.verificado.is_(True), User.activo.is_(True))
    if tienda_id:
        q = q.where(Tecnico.tienda_id == tienda_id)
    out = {g: {"mixtos": 0, "conductores": 0, "instaladores": 0, "ayudantes": 0, "total": 0} for g in GRUPOS + ("RETEN",)}
    for t in db.scalars(q):
        g = out.get(t.grupo or "")
        if g is None:
            continue
        clave = "mixtos" if t.conduce and t.instala else "conductores" if t.conduce else "instaladores"
        g[clave] += 1
        g["total"] += 1
        g["ayudantes"] += sum(1 for a in t.ayudantes if a.verificado and not a.retirado_en)
    return out


def _por_dia(ordenes: float, rinde: float, margen: float, mezcla_min: dict, dos: float) -> dict:
    """Cuántos de guardia hacen falta un día con estas órdenes, y de qué perfil."""
    n = max(1, math.ceil(ordenes * (1 + margen) / rinde)) if ordenes > 0 else 0
    total_min = sum(mezcla_min.values()) or 1
    # Mixtos: hacen cualquier orden. Los traslados con instalación solo los hacen ellos, y además cubren la mitad del resto
    # para que el equipo sea flexible. El resto se reparte entre conductores (traslados) e instaladores (instalaciones).
    mixtos = min(n, max(1, math.ceil(n * (mezcla_min["traslado_instalacion"] + 0.5 * (mezcla_min["traslado"] + mezcla_min["instalacion"])) / total_min))) if n else 0
    resto = n - mixtos
    solo = mezcla_min["traslado"] + mezcla_min["instalacion"]
    conductores = round(resto * mezcla_min["traslado"] / solo) if solo else 0
    instaladores = resto - conductores
    return {"de_guardia": n, "mixtos": mixtos, "conductores": conductores, "instaladores": instaladores,
            "ayudantes": math.ceil(n * dos) if ordenes > 0 else 0,
            "equipo_total": n * len(GRUPOS) + max(1, math.ceil(n / 3)) if n else 0, "reten": max(1, math.ceil(n / 3)) if n else 0}


def calcular(db: Session, tienda_id: int | None = None, ordenes_normal: float | None = None, ordenes_pico: float | None = None,
             margen: float = MARGEN, jornada_min: int = JORNADA_MIN) -> dict:
    tienda = db.get(Tienda, tienda_id) if tienda_id else db.scalars(select(Tienda).order_by(Tienda.id)).first()
    tid = tienda.id if tienda else None
    dem = _demanda(db, tid)
    viaje, viaje_fuente = _viaje(db)
    dur = {t: llegada.duracion_normal(db, t) for t in TIPOS}
    # Minutos que ocupa una orden de cada tipo: servicio + viaje (+ retiro en la tienda si lleva traslado)
    por_tipo = {t: dur[t][0] + viaje + (RETIRO_TIENDA_MIN if t != "instalacion" else 0) for t in TIPOS}
    min_orden = sum(dem["mezcla"][t] * por_tipo[t] for t in TIPOS)
    rinde = min(asignacion.MAX_ORDENES_DIA, max(1.0, math.floor(jornada_min / min_orden * 10) / 10))
    mezcla_min = {t: dem["mezcla"][t] * por_tipo[t] for t in TIPOS}
    normal = ordenes_normal if ordenes_normal is not None else (dem["normal"] or 0)
    pico = ordenes_pico if ordenes_pico is not None else (dem["pico"] or normal)
    nec_normal = _por_dia(normal, rinde, margen, mezcla_min, dem["dos_personas"])
    nec_pico = _por_dia(max(pico, normal), rinde, margen, mezcla_min, dem["dos_personas"])
    actual = _equipo_actual(db, tid)
    # Lo que falta por grupo para cubrir un día pico (cada grupo trabaja un día)
    faltan = {}
    for g in GRUPOS:
        a = actual[g]
        faltan[g] = {"profesionales": max(0, nec_pico["de_guardia"] - a["total"]), "ayudantes": max(0, nec_pico["ayudantes"] - a["ayudantes"]),
                     "mixtos": max(0, nec_pico["mixtos"] - a["mixtos"])}
    hoy_cubre = min((actual[g]["total"] for g in GRUPOS), default=0)
    return {
        "tienda": tienda.nombre if tienda else "",
        "entradas": {
            "ordenes_normal": {"valor": normal, "fuente": "escrito" if ordenes_normal is not None else ("datos" if dem["normal"] else "falta")},
            "ordenes_pico": {"valor": pico, "fuente": "escrito" if ordenes_pico is not None else ("datos" if dem["pico"] else "falta")},
            "dias_con_ordenes": dem["dias_con_ordenes"], "mezcla": {t: round(v * 100) for t, v in dem["mezcla"].items()},
            "mezcla_fuente": dem["mezcla_fuente"], "dos_personas": round(dem["dos_personas"] * 100),
            "duracion": {t: {"min": round(dur[t][0]), "fuente": "aprendido" if dur[t][1] == "aprendida" else "arranque"} for t in TIPOS},
            "viaje": {"min": round(viaje), "fuente": viaje_fuente}, "retiro_tienda": RETIRO_TIENDA_MIN,
            "jornada": jornada_min, "margen": round(margen * 100), "tope_diario": asignacion.MAX_ORDENES_DIA},
        "minutos_por_orden": round(min_orden), "rinde_por_dia": rinde,
        "normal": nec_normal, "pico": nec_pico,
        "actual": actual, "faltan_para_pico": faltan,
        "hoy_alcanza_para": round(hoy_cubre * rinde / (1 + margen), 1),
    }
