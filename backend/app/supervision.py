"""GOMO IA supervisa todos los departamentos del superadministrador y le rinde cuentas al CEO.

Para cada departamento revisa sus datos de un período (por defecto, del 1 del mes hasta hoy) y dice qué se ha hecho
bien y qué se ha hecho mal, con números. Muy importante: Finanzas.

Departamentos: finanzas, ventas y operación, profesionales (técnicos y conductores), centro de control y soporte,
caja de las tiendas, sistemas.
"""
import datetime as dt
import statistics

from sqlalchemy import select
from sqlalchemy.orm import Session

from . import asignacion, cerebro, llegada
from .models import (CierreCaja, Documento, ErrorSistema, Incidencia, Orden, ReclamoFinanciero, Tecnico, Tienda, User, ahora,
                     dia_caracas)

NOMBRES = {"finanzas": "Finanzas", "ventas": "Ventas y operación", "profesionales": "Profesionales", "control": "Centro de control y soporte",
           "caja": "Caja de las tiendas", "sistemas": "Sistemas"}


def periodo(texto: str = "") -> tuple[str, str, str]:
    """«hoy», «semana», «mes» (por defecto: del 1 del mes hasta hoy) o «año»."""
    hoy = asignacion.hoy()
    t = texto or ""
    if "hoy" in t and "hasta hoy" not in t:
        return hoy.isoformat(), hoy.isoformat(), "hoy"
    if "semana" in t:
        return (hoy - dt.timedelta(days=6)).isoformat(), hoy.isoformat(), "los últimos 7 días"
    if "ano" in t or "año" in t:
        return hoy.replace(month=1, day=1).isoformat(), hoy.isoformat(), "en lo que va de año"
    return hoy.replace(day=1).isoformat(), hoy.isoformat(), "en lo que va de mes"


def _nivel(mal: list, atencion: list) -> str:
    return "mal" if mal else "atencion" if atencion else "bien"


def _usd(x) -> str:
    return f"$ {float(x):,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


# ---------- Finanzas ----------
def finanzas(db: Session, desde: str, hasta: str) -> dict:
    from .routers.finanzas_libro import tablero
    t = tablero(desde=desde, hasta=hasta, user=None, db=db)
    bien, atencion, mal = [], [], []
    ing, gas, res = float(t["ingresos_usd"]), float(t["gastos_usd"]), float(t["resultado_usd"])
    if ing:
        bien.append(f"Ingresaron {_usd(ing)} y se gastaron {_usd(gas)}: resultado {_usd(res)}" + (f", margen de {t['margen']} %" if t["margen"] is not None else "") + ".")
    else:
        atencion.append("Todavía no hay ingresos registrados en este período.")
    if t["var_ingresos"] is not None:
        (bien if t["var_ingresos"] >= 0 else atencion).append(f"Ingresos {'+' if t['var_ingresos'] >= 0 else ''}{t['var_ingresos']} % frente al período anterior.")
    if res < 0:
        mal.append(f"Se gastó más de lo que entró: pérdida de {_usd(-res)}.")
    if t["sin_conciliar"]:
        (mal if t["sin_conciliar"] > 10 else atencion).append(f"{t['sin_conciliar']} cobro(s) confirmados sin conciliar con el banco o la caja.")
    else:
        bien.append("Todos los cobros confirmados están conciliados.")
    if t["por_confirmar_n"]:
        atencion.append(f"{t['por_confirmar_n']} pago(s) por confirmar ({_usd(t['por_confirmar_usd'])}).")
    if t["por_cobrar_n"]:
        atencion.append(f"{t['por_cobrar_n']} cobro(s) pendientes ({_usd(t['por_cobrar_usd'])}).")
    if t["por_pagar_n"]:
        (mal if float(t["propinas_por_pagar_usd"]) > 0 else atencion).append(
            f"{t['por_pagar_n']} pago(s) por hacer ({_usd(t['por_pagar_usd'])})" +
            (f", de ellos {_usd(t['propinas_por_pagar_usd'])} en propinas que aún no llegan a los técnicos" if float(t["propinas_por_pagar_usd"]) > 0 else "") + ".")
    viejos = [r for r in db.scalars(select(ReclamoFinanciero)) if r.estado in ("abierto", "en_revision") and (ahora() - r.creado).days > 7]
    if t["reclamos_abiertos"]:
        (mal if viejos else atencion).append(f"{t['reclamos_abiertos']} reclamo(s) de dinero abiertos ({_usd(t['reclamos_monto_usd'])})" +
                                             (f"; {len(viejos)} con más de 7 días sin resolver" if viejos else "") + ".")
    else:
        bien.append("No hay reclamos de dinero abiertos.")
    if not t["tasa"]:
        mal.append("No está cargada la tasa BCV del día: la caja solo puede cobrar en dólares.")
    # Cierres de caja: días con cobros sin cierre, y cierres que no cuadran
    dias_cobro = {(o.tienda_id, dia_caracas(o.pagado_en)) for o in db.scalars(select(Orden).where(Orden.es_prueba.is_(False), Orden.pagado_en.is_not(None)))
                  if desde <= dia_caracas(o.pagado_en) <= hasta}
    cierres = {(c.tienda_id, c.dia): c for c in db.scalars(select(CierreCaja).where(CierreCaja.dia >= desde, CierreCaja.dia <= hasta))}
    sin_cierre = [d for d in dias_cobro if d not in cierres and d[1] < asignacion.hoy().isoformat()]
    descuadres = [c for c in cierres.values() if not c.cuadra]
    if sin_cierre:
        mal.append(f"{len(sin_cierre)} día(s) con cobros en caja sin cierre de caja.")
    elif dias_cobro:
        bien.append("Todos los días con cobros tienen su cierre de caja.")
    if descuadres:
        mal.append(f"{len(descuadres)} cierre(s) de caja que no cuadran: " + ", ".join(f"{c.dia}" for c in descuadres[:5]) + ".")
    metodos = ", ".join(f"{m['metodo']} {_usd(m['usd'])}" for m in t["por_metodo"][:4])
    return {"clave": "finanzas", "nombre": NOMBRES["finanzas"], "nivel": _nivel(mal, atencion), "bien": bien, "atencion": atencion, "mal": mal,
            "numeros": {"ingresos": t["ingresos_usd"], "gastos": t["gastos_usd"], "resultado": t["resultado_usd"], "margen": t["margen"],
                        "sin_conciliar": t["sin_conciliar"], "reclamos": t["reclamos_abiertos"], "cierres_faltantes": len(sin_cierre),
                        "descuadres": len(descuadres)},
            "detalle": f"Cobros por método: {metodos}." if metodos else ""}


# ---------- Ventas y operación ----------
def ventas(db: Session, desde: str, hasta: str) -> dict:
    ords = db.scalars(select(Orden).where(Orden.es_prueba.is_(False), Orden.fecha >= desde, Orden.fecha <= hasta)).all()
    bien, atencion, mal = [], [], []
    n = len(ords)
    if not n:
        return {"clave": "ventas", "nombre": NOMBRES["ventas"], "nivel": "atencion", "bien": [], "atencion": ["No hay órdenes en este período."], "mal": [], "numeros": {}}
    comp = sum(1 for o in ords if o.estado == "completado")
    canc = sum(1 for o in ords if o.estado == "cancelado")
    fall = sum(1 for o in ords if o.penalidad_estado)
    califs = [o.calificacion for o in ords if o.calificacion]
    bien.append(f"{n} órdenes: {comp} completadas, {canc} canceladas.")
    pc = canc * 100 / n
    if pc > 15:
        mal.append(f"Cancelaciones altas: {pc:.0f} % de las órdenes.")
    elif pc > 8:
        atencion.append(f"Cancelaciones en {pc:.0f} %: vigílalas.")
    if califs:
        prom = statistics.mean(califs)
        (bien if prom >= 4.5 else atencion if prom >= 4 else mal).append(f"Calificación de los clientes: {prom:.1f} de 5 ({len(califs)} calificaciones).")
    if fall:
        atencion.append(f"{fall} entrega(s) fallida(s) con penalidad.")
    p = llegada.precision(db)
    if p["porcentaje"] is not None:
        (bien if p["porcentaje"] >= 80 else atencion if p["porcentaje"] >= 60 else mal).append(f"Llegan a tiempo el {p['porcentaje']:g} % de los viajes (meta 80 %).")
    e = cerebro.estadisticas(db)
    if e["porcentaje"] is not None:
        (bien if e["porcentaje"] >= 90 else atencion).append(f"GOMO IA acierta el {e['porcentaje']:g} % de las asignaciones revisadas.")
    sin = sum(1 for o in ords if o.estado == "solicitud_enviada" and not o.sugerido_id and o.fecha <= asignacion.hoy().isoformat())
    if sin:
        mal.append(f"{sin} orden(es) de hoy o anteriores siguen sin profesional.")
    return {"clave": "ventas", "nombre": NOMBRES["ventas"], "nivel": _nivel(mal, atencion), "bien": bien, "atencion": atencion, "mal": mal,
            "numeros": {"ordenes": n, "completadas": comp, "canceladas": canc, "calificacion": round(statistics.mean(califs), 1) if califs else None}}


# ---------- Profesionales ----------
def profesionales(db: Session, desde: str, hasta: str) -> dict:
    from .models import documentos_pendientes
    bien, atencion, mal = [], [], []
    tecs = db.scalars(select(Tecnico).where(Tecnico.es_ayudante.is_(False), Tecnico.retirado_en.is_(None))).all()
    verif = [t for t in tecs if t.verificado]
    pend = [t for t in tecs if not t.verificado]
    bien.append(f"{len(verif)} profesionales activos y verificados.")
    if pend:
        atencion.append(f"{len(pend)} registro(s) esperando verificación en la oficina.")
    hoy = asignacion.hoy().isoformat()
    vencidos = [d for d in db.scalars(select(Documento)) if d.vence and d.vence < hoy]
    pronto = [d for d in db.scalars(select(Documento)) if d.vence and hoy <= d.vence <= (asignacion.hoy() + dt.timedelta(days=30)).isoformat()]
    if vencidos:
        mal.append(f"{len(vencidos)} documento(s) vencido(s) (licencias, seguros o carnet).")
    if pronto:
        atencion.append(f"{len(pronto)} documento(s) vencen en los próximos 30 días.")
    faltan = [t for t in verif if documentos_pendientes(t)]
    if faltan:
        mal.append(f"{len(faltan)} profesional(es) verificado(s) con documentos obligatorios pendientes.")
    sin_muni = [t for t in verif if not t.municipio]
    if sin_muni:
        atencion.append(f"{len(sin_muni)} sin municipio y parroquia en su perfil.")
    g = [t for t in verif if asignacion.de_guardia(t)]
    sin_ub = [t for t in g if not asignacion.estado_ubicacion(t)["al_dia"]]
    if g and sin_ub:
        atencion.append(f"Hoy hay {len(g)} de guardia y {len(sin_ub)} no tienen la ubicación al día.")
    from . import dotacion
    d = dotacion.calcular(db)
    falt = {k: v["profesionales"] for k, v in d["faltan_para_pico"].items() if v["profesionales"]}
    if falt:
        atencion.append("Para un día pico faltan: " + ", ".join(f"Grupo {k} {v}" for k, v in falt.items()) + ".")
    return {"clave": "profesionales", "nombre": NOMBRES["profesionales"], "nivel": _nivel(mal, atencion), "bien": bien, "atencion": atencion, "mal": mal,
            "numeros": {"verificados": len(verif), "por_verificar": len(pend), "docs_vencidos": len(vencidos)}}


# ---------- Centro de control y soporte ----------
def control(db: Session, desde: str, hasta: str) -> dict:
    bien, atencion, mal = [], [], []
    inc = db.scalars(select(Incidencia).where(Incidencia.abierta.is_(True))).all()
    viejas = [i for i in inc if (ahora() - i.creado).total_seconds() > 24 * 3600]
    if inc:
        (mal if viejas else atencion).append(f"{len(inc)} incidencia(s) de técnicos abiertas" + (f"; {len(viejas)} con más de 24 horas" if viejas else "") + ".")
    else:
        bien.append("No hay incidencias abiertas.")
    e = cerebro.estadisticas(db)
    if e["pendientes"]:
        atencion.append(f"{e['pendientes']} asignación(es) de GOMO IA esperando aprobación.")
    if e["revisadas"]:
        bien.append(f"Revisaron {e['revisadas']} asignaciones de GOMO IA y corrigieron {e['corregidas']}.")
    hoy = asignacion.hoy().isoformat()
    alarmas = [o for o in db.scalars(select(Orden).where(Orden.es_prueba.is_(False), Orden.fecha == hoy, Orden.estado.in_(("tecnico_asignado", "cita_confirmada", "en_ruta", "en_progreso"))))
               if (llegada.vista(o) or {}).get("nivel") == "alerta"]
    if alarmas:
        mal.append(f"{len(alarmas)} servicio(s) de hoy con alarma sin resolver: " + ", ".join(o.codigo for o in alarmas[:5]) + ".")
    elif not inc:
        bien.append("Sin alarmas en los servicios de hoy.")
    return {"clave": "control", "nombre": NOMBRES["control"], "nivel": _nivel(mal, atencion), "bien": bien, "atencion": atencion, "mal": mal,
            "numeros": {"incidencias": len(inc), "alarmas_hoy": len(alarmas)}}


# ---------- Caja de las tiendas ----------
def caja(db: Session, desde: str, hasta: str) -> dict:
    ords = db.scalars(select(Orden).where(Orden.es_prueba.is_(False), Orden.fecha >= desde, Orden.fecha <= hasta)).all()
    bien, atencion, mal = [], [], []
    if not ords:
        return {"clave": "caja", "nombre": NOMBRES["caja"], "nivel": "atencion", "bien": [], "atencion": ["Sin órdenes de caja en este período."], "mal": [], "numeros": {}}
    falt = [o for o in ords if any(a.get("nivel") == "falta" for a in (o.revision or []))]
    fotos = sum(1 for o in ords if o.foto_articulo)
    pin = sum(1 for o in ords if o.ubicacion_confirmada)
    pct_f = len(falt) * 100 / len(ords)
    (bien if pct_f < 5 else atencion if pct_f < 15 else mal).append(f"Órdenes con datos faltantes: {pct_f:.0f} % (meta: menos de 5 %).")
    (bien if pin * 100 / len(ords) >= 70 else atencion).append(f"Pin de la casa confirmado en {pin * 100 / len(ords):.0f} % de las órdenes.")
    (bien if fotos * 100 / len(ords) >= 70 else atencion).append(f"Foto del artículo en {fotos * 100 / len(ords):.0f} % de las órdenes.")
    por_tienda = {}
    for o in ords:
        por_tienda[o.tienda_id] = por_tienda.get(o.tienda_id, 0) + 1
    tiendas = ", ".join(f"{db.get(Tienda, k).nombre} {v}" for k, v in por_tienda.items() if db.get(Tienda, k))
    return {"clave": "caja", "nombre": NOMBRES["caja"], "nivel": _nivel(mal, atencion), "bien": bien, "atencion": atencion, "mal": mal,
            "numeros": {"ordenes": len(ords), "con_faltantes": len(falt)}, "detalle": f"Órdenes por tienda: {tiendas}." if tiendas else ""}


# ---------- Sistemas ----------
def sistemas(db: Session, desde: str, hasta: str) -> dict:
    from .models import ChequeoSistema
    bien, atencion, mal = [], [], []
    errs = db.scalars(select(ErrorSistema).where(ErrorSistema.estado != "resuelto")).all()
    recientes = [e for e in errs if (ahora() - e.ultima).total_seconds() < 24 * 3600]
    if recientes:
        (mal if sum(e.veces_hora for e in recientes) > 20 else atencion).append(f"{len(recientes)} error(es) del sistema en las últimas 24 horas sin resolver.")
    elif errs:
        atencion.append(f"{len(errs)} error(es) viejos sin marcar como resueltos.")
    else:
        bien.append("Sin errores pendientes del sistema.")
    malos = [c for c in db.scalars(select(ChequeoSistema)) if c.nivel == "mal"]
    if malos:
        mal.append("Revisiones automáticas en rojo: " + ", ".join(getattr(c, "nombre", None) or getattr(c, "clave", "") for c in malos[:5]) + ".")
    else:
        bien.append("Las revisiones automáticas del sistema están en verde.")
    bien.append(f"GOMO IA está {'encendido' if cerebro.activo(db) else 'APAGADO (reglas clásicas)'} y verifica todo cada {cerebro.CADA_SEGUNDOS} segundos.")
    return {"clave": "sistemas", "nombre": NOMBRES["sistemas"], "nivel": _nivel(mal, atencion), "bien": bien, "atencion": atencion, "mal": mal,
            "numeros": {"errores": len(errs)}}


DEPARTAMENTOS = {"finanzas": finanzas, "ventas": ventas, "profesionales": profesionales, "control": control, "caja": caja, "sistemas": sistemas}


def revisar(db: Session, cual: str | None = None, texto_periodo: str = "") -> dict:
    desde, hasta, nombre = periodo(texto_periodo)
    claves = [cual] if cual else list(DEPARTAMENTOS)
    deps = []
    for k in claves:
        try:
            deps.append(DEPARTAMENTOS[k](db, desde, hasta))
        except Exception as e:  # un departamento con datos raros no debe tumbar el informe completo
            deps.append({"clave": k, "nombre": NOMBRES[k], "nivel": "atencion", "bien": [], "atencion": [f"No pude revisarlo: {e}"], "mal": [], "numeros": {}})
    return {"desde": desde, "hasta": hasta, "periodo": nombre, "departamentos": deps}


def informe_texto(r: dict) -> str:
    """El análisis en palabras, para el chat del CEO."""
    sem = {"bien": "✅ Bien", "atencion": "🟡 Atención", "mal": "🔴 Mal"}
    partes = []
    for d in r["departamentos"]:
        lineas = [f"{d['nombre']} · {sem[d['nivel']]} ({r['periodo']}, {r['desde']} a {r['hasta']})"]
        lineas += [f"  ✔ {x}" for x in d["bien"]]
        lineas += [f"  ⚠ {x}" for x in d["atencion"]]
        lineas += [f"  ✖ {x}" for x in d["mal"]]
        if d.get("detalle"):
            lineas.append(f"  · {d['detalle']}")
        partes.append("\n".join(lineas))
    if len(r["departamentos"]) > 1:
        malos = [d["nombre"] for d in r["departamentos"] if d["nivel"] == "mal"]
        partes.insert(0, "Resumen: " + (f"hay que atender {', '.join(malos)}." if malos else "ningún departamento está en rojo."))
    return "\n\n".join(partes)
