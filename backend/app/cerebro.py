"""Cerebro de asignación: revisa la orden, puntúa a los profesionales, trabaja en tres modos y mide cuánto acierta.

Modos (los fija solo el CEO):
- sugerir:    GOMO IA propone y una persona del centro de control aprueba o corrige cada orden.
- revision:   GOMO IA asigna solo, y el centro de control revisa y puede corregir después.
- automatico: GOMO IA asigna solo.

Los pesos de la puntuación (tiempo, equidad, calidad, ruta, experiencia) solo cambian si una simulación con las
órdenes de los últimos días muestra que el cambio no empeora el resultado.
"""
import datetime as dt
import json
import os
import statistics

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import config
from .models import ConfigSistema, DecisionCerebro, Orden, Tecnico, ahora

CADA_SEGUNDOS = int(os.environ.get("AHAHOME_CEREBRO_SEGUNDOS", "5"))  # GOMO IA verifica todo cada 5 segundos
MODOS = {"sugerir": "Sugerir (una persona aprueba cada orden)",
         "revision": "Automático con revisión (el centro de control revisa después)",
         "automatico": "Automático"}
PESOS_INICIALES = {"tiempo": 30, "equidad": 25, "calidad": 20, "ruta": 15, "experiencia": 10, "vehiculo": 10}
PESO_TEXTO = {"tiempo": "Tiempo de llegada", "equidad": "Reparto justo del trabajo", "calidad": "Calificación de los clientes",
              "ruta": "Cercanía a su zona", "experiencia": "Experiencia (servicios hechos)",
              "vehiculo": "Vehículo adecuado para la carga"}
META_ACIERTO = 95          # % de aciertos para recomendar el siguiente modo
MINIMO_DECISIONES = 50     # decisiones mínimas antes de recomendar un cambio de modo
OFERTA_MINUTOS = 3         # minutos para aceptar una orden del mismo día
OFERTA_HORA_LIMITE = 18    # una orden de otro día se acepta hasta las 6 de la tarde del día anterior
GRANDES = ("nevera", "lavadora", "secadora", "cocina")
PALABRAS_GRANDES = ("comedor", "colch", "ropero", "escaparate", "sof", "mueble", "cama", "nevera", "cocina", "lavadora", "freezer", "congelador")


# ---------- Ajustes ----------
def _leer(db: Session, clave: str) -> str | None:
    c = db.get(ConfigSistema, clave)
    return c.valor if c else None


def _guardar(db: Session, clave: str, valor: str) -> None:
    c = db.get(ConfigSistema, clave)
    if c:
        c.valor = valor
    else:
        db.add(ConfigSistema(clave=clave, valor=valor))


def modo(db: Session) -> str:
    v = _leer(db, "cerebro_modo") or os.environ.get("AHAHOME_CEREBRO_MODO", "revision")
    return v if v in MODOS else "revision"


def poner_modo(db: Session, nuevo: str) -> None:
    _guardar(db, "cerebro_modo", nuevo)


def activo(db: Session) -> bool:
    """Botón de apagado: con GOMO IA apagado la app reparte con las reglas clásicas, sin puntuación ni IA."""
    return (_leer(db, "cerebro_activo") or "1") == "1"


def poner_activo(db: Session, si: bool) -> None:
    _guardar(db, "cerebro_activo", "1" if si else "0")


def pesos(db: Session) -> dict:
    try:
        p = json.loads(_leer(db, "cerebro_pesos") or "{}")
    except ValueError:
        p = {}
    return {k: int(p.get(k, v)) for k, v in PESOS_INICIALES.items()}


def poner_pesos(db: Session, p: dict) -> None:
    _guardar(db, "cerebro_pesos", json.dumps({k: int(p[k]) for k in PESOS_INICIALES}))


# ---------- 1. Revisar la orden antes de repartirla ----------
def es_grande(orden: Orden) -> bool:
    for a in orden.articulos:
        if a.tipo in GRANDES:
            return True
        if a.tipo == "otro" and any(w in (a.descripcion or "").lower() for w in PALABRAS_GRANDES):
            return True
    return False


def revisar_orden(orden: Orden) -> list[dict]:
    """Avisos de la orden: «falta» es un dato que hay que conseguir; «atencion» es algo que el profesional debe saber."""
    av = []
    traslado = orden.tipo_servicio != "instalacion"
    grande = es_grande(orden)
    if orden.lat is None or orden.lng is None:
        av.append({"nivel": "falta", "clave": "pin", "texto": "No se pudo ubicar la dirección en el mapa: el cliente o la caja deben marcar el pin."})
    elif not orden.ubicacion_confirmada and orden.ubicacion_fuente == "sector":
        av.append({"nivel": "falta", "clave": "pin", "texto": "El pin es aproximado (centro del sector): el cliente o la caja deben confirmarlo."})
    elif not orden.ubicacion_confirmada and orden.ubicacion_fuente in ("google", "osm"):
        av.append({"nivel": "atencion", "clave": "pin_auto", "texto": "El pin salió de la dirección escrita: falta que el cliente lo confirme."})
    if not orden.tipo_inmueble:
        av.append({"nivel": "falta", "clave": "inmueble", "texto": "Falta saber si es casa, edificio u oficina."})
    if orden.tipo_inmueble in ("edificio", "oficina"):
        if orden.piso is None:
            av.append({"nivel": "falta", "clave": "piso", "texto": "Falta el piso."})
        if orden.ascensor is None:
            av.append({"nivel": "falta", "clave": "ascensor", "texto": "Falta confirmar si hay ascensor."})
    if traslado and not orden.acceso_camion:
        av.append({"nivel": "falta", "clave": "acceso", "texto": "Falta saber si el camión puede llegar a la puerta."})
    if not orden.foto_articulo:
        av.append({"nivel": "atencion", "clave": "foto", "texto": "No hay foto del artículo."})
    dos = bool(grande and traslado and (orden.piso or 0) >= 3 and orden.ascensor is False)
    if dos:
        av.append({"nivel": "atencion", "clave": "dos", "texto": f"Artículo grande en piso {orden.piso} sin ascensor: van 2 personas."})
    if traslado and grande and orden.acceso_camion == "no":
        av.append({"nivel": "atencion", "clave": "acceso_no", "texto": "El camión no llega a la puerta: llevar carrucha y prever el tramo a pie."})
    elif traslado and orden.acceso_camion == "limitado":
        av.append({"nivel": "atencion", "clave": "acceso_limitado", "texto": "Acceso limitado para el camión: confirmar con el cliente al salir."})
    orden.requiere_dos = dos
    orden.revision = av
    return av


def faltan_datos(orden: Orden) -> bool:
    return any(a["nivel"] == "falta" for a in (orden.revision or []))


# ---------- Puntuación ----------
def factores(t: Tecnico, lat: float, lng: float, carga: int, carga_min: int, calif: float | None, hechos: int, en_vivo: bool,
             salida: tuple | None = None, vehiculo: float = 70.0) -> dict:
    """salida: el punto adonde va primero (la tienda, si retira ahí). «tiempo» mide desde donde está ahora hasta ese punto."""
    from .asignacion import distancia_km
    base_lat = t.lat if t.lat is not None else t.tienda.lat
    base_lng = t.lng if t.lng is not None else t.tienda.lng
    ahora_lat, ahora_lng = (t.lat_actual, t.lng_actual) if en_vivo and t.lat_actual is not None else (base_lat, base_lng)
    km_ahora = distancia_km(ahora_lat, ahora_lng, *(salida or (lat, lng)))
    km_base = distancia_km(base_lat, base_lng, lat, lng)
    return {
        "tiempo": max(0.0, 100 - km_ahora / 18 * 100),
        "equidad": max(0.0, 100 - (carga - carga_min) * 30),
        "calidad": 70.0 if calif is None else max(0.0, min(100.0, (calif - 4) * 100)),
        "ruta": max(0.0, 100 - km_base / 18 * 100),
        "experiencia": min(100.0, 40 + hechos * 2),
        "vehiculo": vehiculo,
    }


def total(f: dict, p: dict) -> float:
    suma = sum(p.values()) or 1
    return sum(f[k] * p[k] for k in p) / suma


def calificaciones(db: Session) -> dict[int, tuple[float | None, int]]:
    filas = db.execute(select(Orden.tecnico_id, func.avg(Orden.calificacion), func.count(Orden.id))
                       .where(Orden.tecnico_id.is_not(None), Orden.estado == "completado").group_by(Orden.tecnico_id)).all()
    return {tid: (float(prom) if prom is not None else None, n) for tid, prom, n in filas}


# ---------- 5. Modos y medición de aciertos ----------
def anotar(db: Session, orden: Orden, modo_: str, sugerido: Tecnico | None) -> DecisionCerebro:
    d = DecisionCerebro(orden_id=orden.id, modo=modo_, sugerido_id=sugerido.id if sugerido else None,
                        final_id=sugerido.id if sugerido and modo_ != "sugerir" else None,
                        resultado="sin_candidato" if not sugerido else ("acierto" if modo_ == "automatico" else "pendiente"))
    if d.resultado != "pendiente":
        d.resuelto_en = ahora()
    db.add(d)
    return d


def ultima_decision(db: Session, orden_id: int) -> DecisionCerebro | None:
    return db.scalar(select(DecisionCerebro).where(DecisionCerebro.orden_id == orden_id).order_by(DecisionCerebro.id.desc()))


def resolver(db: Session, orden: Orden, final_id: int | None, user_id: int | None, motivo: str = "") -> None:
    """Una persona aprobó o cambió lo que hizo GOMO IA: queda como acierto o como corrección."""
    d = ultima_decision(db, orden.id)
    if not d or d.resultado not in ("pendiente",):
        return
    d.final_id, d.user_id, d.resuelto_en = final_id, user_id, ahora()
    d.resultado = "acierto" if final_id == d.sugerido_id else "corregida"
    d.motivo = motivo.strip()[:300]


def estadisticas(db: Session, dias: int = 30) -> dict:
    desde = ahora() - dt.timedelta(days=dias)
    ds = db.scalars(select(DecisionCerebro).where(DecisionCerebro.creado >= desde, DecisionCerebro.modo != "automatico")).all()
    resueltas = [d for d in ds if d.resultado in ("acierto", "corregida")]
    aciertos = sum(1 for d in resueltas if d.resultado == "acierto")
    pct = round(aciertos * 100 / len(resueltas), 1) if resueltas else None
    m = modo(db)
    siguiente = {"sugerir": "revision", "revision": "automatico"}.get(m)
    listo = bool(siguiente and pct is not None and len(resueltas) >= MINIMO_DECISIONES and pct >= META_ACIERTO)
    if not siguiente:
        rec = "GOMO IA ya trabaja en modo automático."
    elif listo:
        rec = f"Acierta el {pct} % de las veces en {len(resueltas)} órdenes: ya puede pasar a «{MODOS[siguiente]}»."
    else:
        faltan = max(0, MINIMO_DECISIONES - len(resueltas))
        rec = (f"Faltan {faltan} órdenes revisadas para poder evaluar." if faltan else
               f"Acierta el {pct} %: necesita {META_ACIERTO} % para pasar al siguiente modo.")
    motivos: dict[str, int] = {}
    for d in resueltas:
        if d.resultado == "corregida":
            k = d.motivo or "Sin motivo"
            motivos[k] = motivos.get(k, 0) + 1
    return {"dias": dias, "revisadas": len(resueltas), "aciertos": aciertos, "corregidas": len(resueltas) - aciertos,
            "pendientes": sum(1 for d in ds if d.resultado == "pendiente"), "sin_candidato": sum(1 for d in ds if d.resultado == "sin_candidato"),
            "porcentaje": pct, "meta": META_ACIERTO, "minimo": MINIMO_DECISIONES, "siguiente_modo": siguiente,
            "listo_para_subir": listo, "recomendacion": rec,
            "motivos_correccion": sorted(({"motivo": k, "veces": v} for k, v in motivos.items()), key=lambda x: -x["veces"])[:8]}


# ---------- 2. Plazo para aceptar la orden ----------
def plazo_oferta(orden: Orden) -> dt.datetime:
    """Orden de hoy: 3 minutos. Orden de otro día: hasta las 6 de la tarde del día anterior (o 3 minutos si ya pasó)."""
    from .asignacion import hoy
    minimo = ahora() + dt.timedelta(minutes=OFERTA_MINUTOS)
    fecha = dt.date.fromisoformat(orden.fecha)
    if fecha <= hoy():
        return minimo
    limite_local = dt.datetime.combine(fecha - dt.timedelta(days=1), dt.time(OFERTA_HORA_LIMITE))
    limite_utc = limite_local - dt.timedelta(hours=config.UTC_OFFSET_HOURS)
    return max(minimo, limite_utc)


def revisar_ofertas(db: Session) -> int:
    """Órdenes que el profesional no aceptó a tiempo: pasan al siguiente de la lista."""
    from . import ordenes as svc
    from .notificar import notificar
    vencidas = db.scalars(select(Orden).where(Orden.estado == "tecnico_asignado", Orden.oferta_vence.is_not(None),
                                              Orden.oferta_vence < ahora())).all()
    for o in vencidas:
        anterior = o.tecnico
        svc.soltar_oferta(db, o, anterior, "No respondió a tiempo")
        if anterior:
            notificar(db, anterior.user_id, f"{o.codigo} pasó a otro profesional", "No aceptaste la orden a tiempo.", o.id)
    if vencidas:
        db.commit()
    return len(vencidas)


# ---------- 6. Simular antes de cambiar los pesos ----------
def simular(db: Session, nuevos: dict, dias: int = 7) -> dict:
    """Vuelve a repartir las órdenes de los últimos días con los pesos actuales y con los nuevos, y compara."""
    from .asignacion import distancia_km, elegir_tecnico, hoy
    desde = (hoy() - dt.timedelta(days=dias)).isoformat()
    ords = db.scalars(select(Orden).where(Orden.fecha >= desde, Orden.fecha <= hoy().isoformat(), Orden.estado != "cancelado")
                      .order_by(Orden.fecha, Orden.id)).all()
    actuales = pesos(db)
    calif = calificaciones(db)

    def repartir(p: dict) -> tuple[dict, list[float], dict]:
        cargas: dict[tuple[int, str], int] = {}
        elegido, kms = {}, []
        for o in ords:
            t = elegir_tecnico(db, o, pesos_=p, carga_fn=lambda tid, f: cargas.get((tid, f), 0), calif=calif, en_vivo=False,
                               excluir=(), simulacion=True)
            elegido[o.id] = t.id if t else None
            if t:
                cargas[(t.id, o.fecha)] = cargas.get((t.id, o.fecha), 0) + 1
                lat = o.lat if o.lat is not None else o.tienda.lat
                lng = o.lng if o.lng is not None else o.tienda.lng
                kms.append(distancia_km(t.lat if t.lat is not None else t.tienda.lat, t.lng if t.lng is not None else t.tienda.lng, lat, lng))
        por_tec: dict[int, int] = {}
        for tid in elegido.values():
            if tid:
                por_tec[tid] = por_tec.get(tid, 0) + 1
        return elegido, kms, por_tec

    a, kms_a, rep_a = repartir(actuales)
    b, kms_b, rep_b = repartir({k: int(nuevos.get(k, 0)) for k in PESOS_INICIALES})
    km_a = round(statistics.mean(kms_a), 2) if kms_a else 0.0
    km_b = round(statistics.mean(kms_b), 2) if kms_b else 0.0
    des_a = round(statistics.pstdev(rep_a.values()), 2) if len(rep_a) > 1 else 0.0
    des_b = round(statistics.pstdev(rep_b.values()), 2) if len(rep_b) > 1 else 0.0
    cambian = sum(1 for k in a if a[k] != b[k])
    sin_a = sum(1 for v in a.values() if v is None)
    sin_b = sum(1 for v in b.values() if v is None)
    # No empeora: ni más lejos ni peor reparto (con un 5 % de tolerancia) ni más órdenes sin profesional
    peor_km = km_b > km_a * 1.05 + 0.05
    peor_rep = des_b > des_a * 1.05 + 0.05
    mejora = not peor_km and not peor_rep and sin_b <= sin_a
    if not ords:
        veredicto = "No hay órdenes en los últimos días para probar el cambio."
    elif not cambian:
        veredicto = "Con estos pesos GOMO IA habría repartido igual."
    elif mejora:
        veredicto = f"Cambian {cambian} de {len(ords)} órdenes y el resultado no empeora."
    else:
        motivos = (["los profesionales habrían quedado más lejos"] if peor_km else []) + (["el trabajo habría quedado peor repartido"] if peor_rep else []) \
            + (["más órdenes habrían quedado sin profesional"] if sin_b > sin_a else [])
        veredicto = "No conviene: " + " y ".join(motivos) + "."
    return {"dias": dias, "ordenes": len(ords), "cambian": cambian, "mejora": mejora, "veredicto": veredicto,
            "actual": {"pesos": actuales, "km_promedio": km_a, "desigualdad": des_a, "sin_profesional": sin_a},
            "nuevo": {"pesos": {k: int(nuevos.get(k, 0)) for k in PESOS_INICIALES}, "km_promedio": km_b, "desigualdad": des_b, "sin_profesional": sin_b}}
