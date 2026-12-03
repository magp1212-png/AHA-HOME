"""Chat con GOMO IA: ventas (y el centro de control) le pregunta en palabras sencillas y él responde con sus datos.

Mientras no esté conectada la cuenta de Claude, entiende las preguntas por palabras clave y responde con la base de datos:
guardias de hoy, órdenes de hoy, alarmas, asignaciones por aprobar, dónde está un profesional, cómo va una orden,
quién está libre cerca de un lugar, cuánta gente hace falta por zona, órdenes por zona, tiempos y equilibrio.
Cada pregunta queda anotada: así el CEO ve qué le preguntan y qué falta enseñarle.
"""
import re
import unicodedata

from sqlalchemy import select
from sqlalchemy.orm import Session

from . import asignacion, cerebro, dotacion, llegada, municipios
from .models import ConsultaCerebro, Orden, Tecnico, User, ESTADO_TEXTO

SUGERENCIAS = ["¿Quién está de guardia hoy?", "¿Cuántas órdenes hay hoy?", "¿Hay alarmas?", "¿Qué hay por aprobar?",
               "¿Cuánta gente necesito en Chacao?", "¿Quién está libre cerca de Catia?", "¿Cuánto tarda una instalación?",
               "¿Está equilibrado el reparto?"]
ZONA_PALABRA = {"oeste": "Oeste", "centro": "Central", "central": "Central", "este": "Este"}
TIPO_PALABRA = {"traslado e instalacion": "traslado_instalacion", "instalacion": "instalacion", "traslado": "traslado"}


def _n(t: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", (t or "").lower()) if unicodedata.category(c) != "Mn")


def _lugar(t: str) -> tuple[str | None, str | None, tuple[float, float] | None, str]:
    """Busca en la pregunta un municipio, una parroquia o una zona. Devuelve (zona, municipio, punto, nombre)."""
    for m, ps in municipios.MUNICIPIOS.items():
        for p, (_, la, ln) in sorted(ps.items(), key=lambda x: -len(x[0])):
            nombre = _n(p.split(" (")[0])
            if nombre and nombre in t and nombre != _n(m):
                return None, m, (la, ln), p
    for m in sorted(municipios.MUNICIPIOS, key=len, reverse=True):
        if _n(m) in t:
            ps = municipios.MUNICIPIOS[m]
            la = sum(v[1] for v in ps.values()) / len(ps); ln = sum(v[2] for v in ps.values()) / len(ps)
            return None, m, (la, ln), m
    from .geocodificar import SECTORES
    for s, (la, ln) in SECTORES.items():
        if s in t:
            return None, dotacion.municipio_de(la, ln), (la, ln), s.title()
    for w, z in ZONA_PALABRA.items():
        if re.search(rf"\b(zona )?{w}\b", t):
            return z, None, None, f"zona {z}"
    return None, None, None, ""


def _guardia(db: Session) -> list[Tecnico]:
    hoy_d = asignacion.hoy()
    return [t for t in asignacion._candidatos(db) if asignacion.de_guardia(t, hoy_d) and t.ausente_fecha != hoy_d.isoformat()]


def con_claude(db: Session, user: User, texto: str, historial: list[dict] | None, es_ceo: bool) -> tuple[str, str] | None:
    """Si la llave de Claude está en AHASERVER, responde Claude con las herramientas de solo lectura.
    Devuelve None (y responde el modo básico) si no está conectado, si pasó el tope del día o si Claude falló."""
    from . import gomo_claude as g
    if not g.conectado():
        return None
    if g.usadas_hoy(db) >= g.TOPE_DIA:
        return None
    try:
        r, tokens = g.preguntar(db, user, texto, historial or [], es_ceo)
    except Exception:
        import logging
        logging.getLogger("ahahome.gomo").exception("Claude no respondió; GOMO IA responde en modo básico")
        db.rollback()
        return None
    db.add(ConsultaCerebro(user_id=user.id, pregunta=texto[:500], respuesta=r[:2000], entendida=True, motor="claude", tokens=tokens))
    db.commit()
    return r, "claude"


def estado_motor(db: Session) -> dict:
    from . import gomo_claude as g
    return {"claude": g.conectado(), "modelo": g.MODELO if g.conectado() else None, "usadas_hoy": g.usadas_hoy(db), "tope_dia": g.TOPE_DIA}


def responder(db: Session, user: User, texto: str, historial: list[dict] | None = None) -> dict:
    c = con_claude(db, user, texto, historial, False)
    if c:
        return {"respuesta": c[0], "motor": "claude", "sugerencias": SUGERENCIAS[:4]}
    t = _n(texto).strip()
    r = _responder(db, t)
    db.add(ConsultaCerebro(user_id=user.id, pregunta=texto[:500], respuesta=r[:2000], entendida=not r.startswith("Todavía no")))
    db.commit()
    return {"respuesta": r, "motor": "basico", "sugerencias": SUGERENCIAS[:4]}


def _responder(db: Session, t: str) -> str:
    hoy_ = asignacion.hoy().isoformat()
    if not t or re.search(r"\b(hola|ayuda|que (puedes|sabes)|como funcionas)\b", t):
        return ("Hola, soy GOMO IA. Te respondo con los datos del sistema: quién está de guardia, las órdenes de hoy y sus alarmas, "
                "lo que está por aprobar, dónde está cada profesional, quién está libre cerca de un lugar, cuánta gente hace falta por zona, "
                "cuánto tardan los servicios y si el reparto está equilibrado.")
    # Una orden por su código
    from .ordenes import PATRON_CODIGO, buscar_por_codigo
    m = re.search(PATRON_CODIGO, t)
    if m:
        o = buscar_por_codigo(db, t)
        if not o:
            return f"No encuentro la orden {m.group(0).upper()}."
        lv = llegada.vista(o) or {}
        quien = o.tecnico.user.nombre if o.tecnico else (f"sugerida a {db.get(Tecnico, o.sugerido_id).user.nombre}, por aprobar" if o.sugerido_id else "sin profesional")
        extra = f" Llega aprox. a las {lv['eta_texto']}." if lv.get("eta_texto") and o.estado == "en_ruta" else ""
        alerta = f" Alarma: {lv['texto']}." if lv.get("nivel") in ("alerta", "atencion") else ""
        return f"{o.codigo} · {ESTADO_TEXTO.get(o.estado, o.estado)} · {o.fecha} {o.franja} · {quien}.{extra}{alerta}"
    # Dónde está un profesional
    m = re.search(r"donde (esta|anda|va) (\w+)( \w+)?", t)
    if m:
        nombre = (m.group(2) + (m.group(3) or "")).strip()
        tecs = [x for x in db.scalars(select(Tecnico).where(Tecnico.es_ayudante.is_(False))) if all(p in _n(x.user.nombre) for p in nombre.split())]
        if not tecs:
            return f"No encuentro a ningún profesional que se llame «{nombre}»."
        x = tecs[0]
        ub = asignacion.estado_ubicacion(x)
        if ub["al_dia"] and x.lat_actual is not None:
            muni = dotacion.municipio_de(x.lat_actual, x.lng_actual)
            donde = f"está en {muni} (ubicación en vivo, actualizada)"
        else:
            donde = f"no tiene ubicación en vivo ahora; su base es {x.parroquia or x.tienda.nombre}"
        o = db.scalar(select(Orden).where(Orden.tecnico_id == x.id, Orden.fecha == hoy_, Orden.estado.in_(("en_ruta", "en_progreso"))))
        act = f" Ahora: {o.codigo}, {ESTADO_TEXTO.get(o.estado, o.estado).lower()}." if o else ""
        return f"{x.user.nombre} {donde}.{act} {'Está de guardia hoy.' if asignacion.de_guardia(x) else 'Hoy no está de guardia.'}"
    zona, muni, punto, nombre_lugar = _lugar(t)
    # Quién está libre cerca de un lugar
    if re.search(r"\b(libre|disponible|cerca|cercano|mas cerca)\b", t):
        if not punto:
            return "¿Cerca de dónde? Dime una parroquia, un sector o un municipio. Por ejemplo: «¿Quién está libre cerca de Catia?»."
        ocupados = {o.tecnico_id for o in db.scalars(select(Orden).where(Orden.fecha == hoy_, Orden.estado.in_(("en_ruta", "en_progreso"))))}
        lista = []
        for x in _guardia(db):
            if x.id in ocupados:
                continue
            vivo = asignacion.estado_ubicacion(x)["al_dia"] and x.lat_actual is not None
            la, ln = (x.lat_actual, x.lng_actual) if vivo else (x.lat if x.lat is not None else x.tienda.lat, x.lng if x.lng is not None else x.tienda.lng)
            lista.append((asignacion.distancia_km(la, ln, *punto), x, vivo))
        if not lista:
            return f"Ahora no hay nadie de guardia libre para {nombre_lugar}. Activa la Guardia Retén."
        lista.sort(key=lambda y: y[0])
        return f"Libres y de guardia más cerca de {nombre_lugar}: " + "; ".join(
            f"{x.user.nombre} a {km:.1f} km{'' if vivo else ' (desde su base)'}" for km, x, vivo in lista[:3]) + "."
    # Cuánta gente hace falta
    if re.search(r"cuant[ao]s? (gente|personal|tecnicos|profesionales|personas)|personal necesit|dotacion|necesito", t):
        r = dotacion.calcular(db, zona=zona, municipio=muni)
        n, p = r["normal"], r["pico"]
        if not r["entradas"]["ordenes_normal"]["valor"]:
            return f"Todavía no hay órdenes de {r['seleccion']} para calcular. Escribe las órdenes por día esperadas en «Zonas y personal»."
        return (f"Para {r['seleccion']} ({r['entradas']['ordenes_normal']['valor']} órdenes en un día normal y {r['entradas']['ordenes_pico']['valor']} en un pico): "
                f"{n['de_guardia']} de guardia cada día ({n['mixtos']} mixtos, {n['conductores']} conductores, {n['instaladores']} instaladores) "
                f"y un equipo total de {n['equipo_total']} personas con la retén. En un día pico, {p['de_guardia']} de guardia. "
                f"Cada profesional rinde unas {r['rinde_por_dia']} órdenes al día.")
    # Órdenes por zona
    if re.search(r"\b(zona|zonas|municipio|municipios)\b", t) and "orden" in t:
        z = dotacion.por_zonas(db)
        filas = sorted(z["zonas"] + z["municipios"], key=lambda x: -x["ordenes"])
        if not z["ordenes"]:
            return "Todavía no hay órdenes en los últimos 30 días."
        top = [x for x in z["municipios"] if x["ordenes"]]
        return (f"En los últimos {z['dias']} días hubo {z['ordenes']} órdenes. Por zona: " +
                ", ".join(f"{x['nombre']} {x['porcentaje']} %" for x in z["zonas"]) + ". Por municipio: " +
                ", ".join(f"{x['nombre']} {x['ordenes']}" for x in sorted(top, key=lambda x: -x["ordenes"])) + ".")
    # Guardia de hoy
    if "guardia" in t:
        g = _guardia(db)
        if not g:
            return "Hoy no hay nadie de guardia disponible. Activa la Guardia Retén."
        return (f"Hoy está de guardia el Grupo {asignacion.grupo_de_guardia(asignacion.hoy())}: {len(g)} profesionales: " +
                ", ".join(x.user.nombre for x in g) + ".")
    # Alarmas
    if re.search(r"alarma|retras|tarde|problema|alerta", t):
        ords = db.scalars(select(Orden).where(Orden.fecha == hoy_, Orden.estado.in_(("tecnico_asignado", "cita_confirmada", "en_ruta", "en_progreso")))).all()
        al = [(o, llegada.vista(o)) for o in ords]
        al = [(o, v) for o, v in al if v and v.get("nivel") in ("alerta", "atencion")]
        if not al:
            return "No hay alarmas en este momento. Todo va bien."
        return "Alarmas ahora: " + "; ".join(f"{o.codigo}: {v['texto']}" + (f" (plan B: {v['plan_b']['nombre']})" if v.get("plan_b") else "") for o, v in al) + "."
    # Por aprobar
    if re.search(r"aprobar|pendiente|sugerid", t):
        n = db.query(Orden).filter(Orden.sugerido_id.is_not(None), Orden.estado == "solicitud_enviada").count()
        return f"Hay {n} asignación(es) esperando aprobación en «Asignaciones por aprobar»." if n else "No hay nada por aprobar."
    # Tiempos
    if re.search(r"cuanto tarda|duracion|cuanto dura|tiempo", t):
        for w, tipo in TIPO_PALABRA.items():
            if w in t:
                d, fuente = llegada.duracion_normal(db, tipo)
                return f"Un servicio de {w} dura normalmente {round(d)} minutos en la casa del cliente ({'aprendido de servicios reales' if fuente == 'aprendida' else 'valor de arranque, todavía sin 5 servicios para aprender'})."
        p = llegada.precision(db)
        return (f"Duración normal: traslado {round(llegada.duracion_normal(db, 'traslado')[0])} min, instalación {round(llegada.duracion_normal(db, 'instalacion')[0])} min, "
                f"traslado e instalación {round(llegada.duracion_normal(db, 'traslado_instalacion')[0])} min." +
                (f" Llegan a tiempo el {p['porcentaje']} % de los viajes." if p["porcentaje"] is not None else ""))
    # Órdenes de hoy
    if re.search(r"orden|servicio|pedido", t):
        ords = db.scalars(select(Orden).where(Orden.fecha == hoy_, Orden.estado != "cancelado")).all()
        if not ords:
            return "Hoy no hay órdenes."
        cuenta: dict[str, int] = {}
        for o in ords:
            k = ESTADO_TEXTO.get(o.estado, o.estado)
            cuenta[k] = cuenta.get(k, 0) + 1
        return f"Hoy hay {len(ords)} órdenes: " + ", ".join(f"{v} {k.lower()}" for k, v in cuenta.items()) + "."
    # Equilibrio
    if "equilibr" in t or "parejo" in t or "reparto" in t:
        from .routers.supervisor import _prueba_equilibrio
        from .models import Tienda
        e = _prueba_equilibrio(db, db.scalars(select(Tienda).order_by(Tienda.id)).first())
        db.rollback()
        return f"Probé un día normal de {e['ordenes']} órdenes sin crear nada. {e['veredicto']}"
    if "cerebro" in t and re.search(r"apagado|encendido|on|off|modo", t):
        return f"GOMO IA está {'encendido' if cerebro.activo(db) else 'apagado (reparte con las reglas clásicas)'} y en modo «{cerebro.MODOS[cerebro.modo(db)]}»."
    return ("Todavía no sé responder eso. Pregúntame por las guardias, las órdenes de hoy, alarmas, lo que está por aprobar, "
            "dónde está un profesional, quién está libre cerca de un lugar, cuánta gente hace falta en una zona, tiempos o equilibrio. "
            "Cuando se conecte a Claude (la llave se guarda en AHASERVER) podré responder cualquier pregunta.")


# ---------- Chat del CEO (dentro de GOMO IA): además supervisa los departamentos ----------
DEP_PALABRAS = [("finanzas", r"finanz|dinero|plata|ingres|gasto|cobr|pago|caja chica|banco|concili|reclamo de dinero|margen|ganancia|perdida"),
                ("caja", r"\bcaja\b|cajer|tienda"),
                ("ventas", r"venta|operacion|orden|servicio|cliente|calificacion|cancel"),
                ("profesionales", r"profesional|tecnico|conductor|instalador|personal|document|licencia|verificac"),
                ("control", r"control|soporte|incidencia|alarma|supervis"),
                ("sistemas", r"sistema|error|servidor|caido")]


SUGERENCIAS_CEO = ["¿Cómo va finanzas hasta hoy?", "¿Cómo vamos en todos los departamentos?", "¿Cómo va ventas esta semana?",
                   "¿Cómo van los profesionales?", "¿Cómo va la caja?", "¿Cómo va sistemas?"]


def responder_ceo(db: Session, user: User, texto: str, historial: list[dict] | None = None) -> dict:
    from . import supervision
    c = con_claude(db, user, texto, historial, True)
    if c:
        return {"respuesta": c[0], "motor": "claude", "sugerencias": SUGERENCIAS_CEO}
    t = _n(texto).strip()
    general = re.search(r"como (vamos|va todo|van los departamentos|esta todo)|todos los departamentos|resumen general|informe general|como va la empresa", t)
    pide_analisis = re.search(r"como (va|van|esta|estan|anda|andan)|analisis|informe|revisa|lo (han|hicieron|estan) haciendo|bien o mal|que tal", t)
    if general:
        r = supervision.informe_texto(supervision.revisar(db, None, t))
    elif pide_analisis:
        cual = next((k for k, pat in DEP_PALABRAS if re.search(pat, t)), None)
        r = supervision.informe_texto(supervision.revisar(db, cual, t)) if cual else None
        if not r:
            r = supervision.informe_texto(supervision.revisar(db, None, t))
    else:
        r = _responder(db, t)
    db.add(ConsultaCerebro(user_id=user.id, pregunta=texto[:500], respuesta=r[:2000], entendida=not r.startswith("Todavía no")))
    db.commit()
    return {"respuesta": r, "motor": "basico", "sugerencias": SUGERENCIAS_CEO}
