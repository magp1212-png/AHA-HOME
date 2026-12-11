"""Marketing y Mercadeo (separados en la 1.3.9), solo lectura.

- Marketing (permiso ver_marketing): captación, campañas, satisfacción, CAC y ROI, y trazabilidad del cliente.
- Mercadeo (permiso ver_mercadeo, para el personal de ventas): ventas por servicio, artículo, día y hora, y franquicias y tiendas.

Todo sale de lo que ya registra el sistema: órdenes, clientes, eventos, campañas push, banners, códigos promocionales y
temas de temporada. Filtros: período (días), tienda, franquicia y zona. Las órdenes de prueba no cuentan.
"""
import datetime as dt
import math
import unicodedata
from collections import Counter, defaultdict

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import current_user, permisos_de
from ..models import (CARACAS, TIPO_SERVICIO_TEXTO, ZONAS, Banner, CampanaPush, Evento, Franquicia, MovimientoFinanciero, Orden, Tecnico, Tienda, User,
                      ahora)
from ..municipios import MUNICIPIOS
from ..periodo import rango
from ..ventas_avisos import tipo_de
from ..codigos import cliente as codigos_cli

router = APIRouter(prefix="/marketing", tags=["marketing"])

CANALES = {"instagram": "Instagram", "facebook": "Facebook", "tiktok": "TikTok", "google": "Google",
           "recomendacion": "Recomendación", "tienda": "En la tienda", "otro": "Otro", "": "Sin responder"}
ORIGEN = {"app": "Se registró en la app", "caja": "Lo registró la caja", "panel": "Lo registró el panel"}
DIAS_SEMANA = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"]
_PUNTOS = [(m, lat, lng) for m, ps in MUNICIPIOS.items() for (_z, lat, lng) in ps.values()]


SECCIONES = {"ver_marketing": ("captacion", "campanas", "satisfaccion", "rentabilidad"), "ver_mercadeo": ("ventas", "franquicias")}


def _rol_ok(user: User) -> bool:
    return user.rol in ("ventas", "marketing", "supervisor", "superadmin")


def marketing_o_mercadeo(user: User = Depends(current_user)) -> User:
    if not _rol_ok(user) or not ({"ver_marketing", "ver_mercadeo"} & set(permisos_de(user))):
        raise HTTPException(403, "No tienes permiso para: Marketing ni Mercadeo. Pídeselo al CEO.")
    return user


def marketing(user: User = Depends(current_user)) -> User:
    if not _rol_ok(user) or "ver_marketing" not in permisos_de(user):
        raise HTTPException(403, "No tienes permiso para: Marketing. Pídeselo al CEO.")
    return user


def _usd(c: float) -> str:
    return f"{c / 100:.2f}"


def _local(t: dt.datetime) -> dt.datetime:
    return t + CARACAS


def _tel(t: str | None) -> str:
    d = "".join(ch for ch in (t or "") if ch.isdigit())
    return d[-10:]  # 0414-1234567 y +58 414 1234567 son el mismo cliente


def municipio_de(lat: float | None, lng: float | None) -> str:
    """El municipio de la parroquia más cercana al punto de la orden (aproximado, sirve para el mapa de calor)."""
    if lat is None or lng is None:
        return "Sin ubicación"
    m, la, ln = min(_PUNTOS, key=lambda p: (p[1] - lat) ** 2 + ((p[2] - lng) * math.cos(math.radians(lat))) ** 2)
    return m if math.hypot(la - lat, ln - lng) < 0.25 else "Fuera de la Gran Caracas"


def _monto(o: Orden) -> int:
    return o.monto_instalacion_centavos + o.inspeccion_centavos


def _pct(a: float, b: float) -> int | None:
    return round(a * 100 / b) if b else None


def _prom(xs: list[float]) -> float | None:
    return round(sum(xs) / len(xs), 2) if xs else None


def _nps(notas: list[int]) -> dict:
    """NPS con la escala de 1 a 5 estrellas: 5 = promotor, 4 = neutro, 1 a 3 = detractor."""
    n = len(notas)
    p, d = sum(1 for x in notas if x == 5), sum(1 for x in notas if x <= 3)
    return {"nps": round((p - d) * 100 / n) if n else None, "promotores": p, "neutros": n - p - d, "detractores": d, "respuestas": n}


@router.get("/resumen")
def resumen(dias: int = 30, desde: str | None = None, hasta: str | None = None, tienda_id: int | None = None, franquicia_id: int | None = None, zona: str = "",
            user: User = Depends(marketing_o_mercadeo), db: Session = Depends(get_db)):
    ini, fin, d0, d1 = rango(desde, hasta, dias)
    dias = (d1 - d0).days + 1
    antes = ini - dt.timedelta(days=dias)  # el período anterior, del mismo largo
    tiendas = {t.id: t for t in db.scalars(select(Tienda))}
    franq = {f.id: f.nombre for f in db.scalars(select(Franquicia))}

    def pasa(o: Orden) -> bool:
        t = tiendas.get(o.tienda_id)
        if tienda_id and o.tienda_id != tienda_id:
            return False
        if franquicia_id and (not t or t.franquicia_id != franquicia_id):
            return False
        return not zona or o.zona == zona
    filtrado = bool(tienda_id or franquicia_id or zona)

    todas = [o for o in db.scalars(select(Orden).where(Orden.es_prueba.is_(False)).order_by(Orden.id)) if pasa(o)]
    per = [o for o in todas if ini <= o.creado < fin]
    prev = [o for o in todas if antes <= o.creado < ini]
    validas = [o for o in per if o.estado != "cancelado"]

    # ---------- A. Captación ----------
    primera: dict[str, tuple[dt.datetime, str, str]] = {}  # teléfono → (cuándo apareció, origen, canal)
    usuarios = list(db.scalars(select(User).where(User.rol == "cliente", User.eliminado_en.is_(None))))
    canal_de = {_tel(u.telefono): u.como_nos_conocio or "" for u in usuarios}
    if not filtrado:
        for u in usuarios:
            k = _tel(u.telefono) or f"u{u.id}"
            primera[k] = (u.creado, "panel" if u.creado_por else "app", u.como_nos_conocio or "")
    for o in todas:
        k = _tel(o.cliente_telefono) or f"o{o.id}"
        if k not in primera or o.creado < primera[k][0]:
            primera[k] = (o.creado, "caja", canal_de.get(k, ""))
    nuevos = {k: v for k, v in primera.items() if ini <= v[0] < fin}
    nuevos_prev = sum(1 for v in primera.values() if antes <= v[0] < ini)
    serie_dias = [d0 + dt.timedelta(days=i) for i in range(dias)]
    por_dia = Counter(_local(v[0]).date() for v in nuevos.values())
    # El embudo de los clientes nuevos del período
    ords_de = defaultdict(list)
    for o in todas:
        ords_de[_tel(o.cliente_telefono) or f"o{o.id}"].append(o)
    con_orden = [k for k in nuevos if ords_de.get(k)]
    completo = [k for k in con_orden if any(o.estado == "completado" for o in ords_de[k])]
    califico = [k for k in completo if any(o.calificacion for o in ords_de[k])]
    # QR de la orden: el cliente la aprueba o la rechaza desde su app
    hab = [o for o in per if o.habilitada_cliente_en]
    aprob = [o for o in hab if o.cliente_escaneo_en]
    rech = [o for o in hab if o.cliente_rechazo_en and not o.cliente_escaneo_en]
    # Por tienda y municipio
    muni = Counter(municipio_de(o.lat, o.lng) for o in per)
    calor = defaultdict(lambda: [0] * 7)
    for o in per:
        calor[municipio_de(o.lat, o.lng)][_local(o.creado).weekday()] += 1
    captacion = {
        "nuevos": len(nuevos), "nuevos_prev": nuevos_prev, "variacion": _pct(len(nuevos) - nuevos_prev, nuevos_prev),
        "serie": [{"dia": d.isoformat(), "n": por_dia[d]} for d in serie_dias],
        "origen": [{"origen": ORIGEN[k], "clave": k, "n": n} for k, n in Counter(v[1] for v in nuevos.values()).most_common()],
        # solo quienes tienen cuenta en la app: la pregunta se hace al registrarse ahí
        "canales": [{"canal": CANALES.get(k, k), "clave": k, "n": n} for k, n in Counter(canal_de[k] for k in nuevos if k in canal_de).most_common()],
        "embudo": [{"paso": "Registro", "n": len(nuevos)}, {"paso": "Primera orden", "n": len(con_orden)},
                   {"paso": "Servicio completado", "n": len(completo)}, {"paso": "Calificó", "n": len(califico)}],
        "qr": {"enviadas": len(hab), "aprobadas": len(aprob), "rechazadas": len(rech), "sin_respuesta": len(hab) - len(aprob) - len(rech),
               "tasa_aprobacion": _pct(len(aprob), len(hab)),
               "motivos": [{"motivo": m or "Sin motivo", "n": n} for m, n in Counter((o.cliente_rechazo_motivo or "").strip() for o in rech).most_common(6)]},
        "por_tienda": [{"tienda": tiendas[t].nombre if t in tiendas else "—", "n": n} for t, n in Counter(o.tienda_id for o in per).most_common(10)],
        "municipios": [{"municipio": m, "n": n} for m, n in muni.most_common()],
        "calor": {"dias": DIAS_SEMANA, "filas": [{"municipio": m, "valores": calor[m]} for m, _ in muni.most_common(10)]},
    }

    # ---------- B. Ventas ----------
    serv = defaultdict(lambda: {"n": 0, "monto": 0})
    for o in validas:
        serv[o.tipo_servicio]["n"] += 1
        serv[o.tipo_servicio]["monto"] += _monto(o)
    con_traslado = [o for o in validas if o.tipo_servicio in ("traslado", "traslado_instalacion")]
    con_inst = [o for o in con_traslado if o.tipo_servicio == "traslado_instalacion" or any(a.instalar for a in o.articulos)]
    cobradas = [o for o in validas if _monto(o)]
    en_bs = [o for o in cobradas if o.pago_tasa]
    arts = [a for o in validas for a in o.articulos]
    por_dia_sem, por_hora = [0] * 7, [0] * 24
    for o in validas:
        lo = _local(o.creado)
        por_dia_sem[lo.weekday()] += 1
        por_hora[lo.hour] += 1
    clientes_per = {_tel(o.cliente_telefono) or f"o{o.id}" for o in validas}
    hist = {k: sorted((o for o in ords_de[k] if o.estado != "cancelado"), key=lambda o: o.creado) for k in clientes_per}
    repiten = [k for k, os_ in hist.items() if len(os_) >= 2]
    brechas = [(b.creado - a.creado).days for k in repiten for a, b in zip(hist[k], hist[k][1:])]
    ventas = {
        "ordenes": len(validas), "ordenes_prev": sum(1 for o in prev if o.estado != "cancelado"),
        "vendido_usd": _usd(sum(_monto(o) for o in validas)),
        "por_servicio": [{"servicio": TIPO_SERVICIO_TEXTO.get(k, k), "n": v["n"], "monto_usd": _usd(v["monto"])} for k, v in sorted(serv.items(), key=lambda x: -x[1]["n"])],
        "venta_cruzada": {"con_traslado": len(con_traslado), "con_instalacion": len(con_inst), "tasa": _pct(len(con_inst), len(con_traslado))},
        "ticket_usd": _usd(sum(_monto(o) for o in cobradas) / len(cobradas)) if cobradas else None,
        "ticket_bs": f"{sum(_monto(o) * o.pago_tasa for o in en_bs) / len(en_bs) / 100:.2f}" if en_bs else None,
        "top_articulos": [{"nombre": k, "n": n} for k, n in Counter((a.descripcion or a.tipo).strip() for a in arts).most_common(8)],
        "top_marcas": [{"nombre": k, "n": n} for k, n in Counter(a.marca.strip() for a in arts if a.marca.strip()).most_common(8)],
        "top_modelos": [{"nombre": k, "n": n} for k, n in Counter(f"{a.marca} {a.modelo}".strip() for a in arts if a.modelo.strip()).most_common(8)],
        "por_dia_semana": [{"dia": d, "n": n} for d, n in zip(DIAS_SEMANA, por_dia_sem)],
        "por_hora": [{"hora": h, "n": n} for h, n in enumerate(por_hora)],
        "recurrentes": {"clientes": len(clientes_per), "repiten": len(repiten), "tasa": _pct(len(repiten), len(clientes_per)),
                        "ordenes_por_cliente": _prom([len(v) for v in hist.values()]), "dias_entre_ordenes": _prom(brechas)},
    }

    # ---------- C. Campañas ----------
    pushes = list(db.scalars(select(CampanaPush).where(CampanaPush.estado == "enviada", CampanaPush.enviada_en >= ini, CampanaPush.enviada_en < fin).order_by(CampanaPush.enviada_en.desc())))
    personas, abiertas = sum(c.personas for c in pushes), sum(c.abiertas for c in pushes)
    codigos = defaultdict(lambda: {"usos": 0, "descuento": 0, "ventas": 0})
    for o in validas:
        if o.descuento_codigo:
            c = codigos[o.descuento_codigo.upper()]
            c["usos"] += 1
            c["descuento"] += o.descuento_centavos
            c["ventas"] += _monto(o)
    from .interfaz import publicada, tema_de_hoy
    diseno = publicada(db)
    temporada = defaultdict(lambda: {"dias": 0, "ordenes": 0, "monto": 0})
    ord_dia = defaultdict(list)
    for o in validas:
        ord_dia[_local(o.creado).date()].append(o)
    for d in serie_dias:
        t = tema_de_hoy(diseno, d)
        g = temporada[t["nombre"] if t else ""]
        g["dias"] += 1
        g["ordenes"] += len(ord_dia[d])
        g["monto"] += sum(_monto(o) for o in ord_dia[d])
    campanas = {
        "push": {"enviadas": len(pushes), "personas": personas, "abiertas": abiertas, "tasa_apertura": _pct(abiertas, personas),
                 "lista": [{"titulo": c.titulo, "tipo": c.tipo, "enviada": c.enviada_en.isoformat() + "Z", "personas": c.personas,
                            "abiertas": c.abiertas, "tasa": _pct(c.abiertas, c.personas), "codigo": c.codigo} for c in pushes[:10]]},
        "banners": [{"titulo": b.titulo, "tipo": "Aliado" if b.tipo == "aliado" else "AHA HOME", "clics": b.clics, "activo": b.activo}
                    for b in sorted(db.scalars(select(Banner)), key=lambda b: -b.clics)[:10]],
        "codigos": [{"codigo": k, "usos": v["usos"], "descuento_usd": _usd(v["descuento"]), "ventas_usd": _usd(v["ventas"])}
                    for k, v in sorted(codigos.items(), key=lambda x: -x[1]["usos"])],
        "temporada": [{"periodo": k or "Días normales", "dias": v["dias"], "ordenes": v["ordenes"],
                       "por_dia": round(v["ordenes"] / v["dias"], 1) if v["dias"] else 0,
                       "ticket_usd": _usd(v["monto"] / v["ordenes"]) if v["ordenes"] else None} for k, v in sorted(temporada.items(), key=lambda x: x[0] == "")],
    }

    # ---------- D. Satisfacción ----------
    calif = [o for o in per if o.calificacion]
    tecs = {t.id: t for t in db.scalars(select(Tecnico))}
    nombres = {u.id: u.nombre for u in db.scalars(select(User).where(User.rol == "tecnico"))}
    def agrupar(clave) -> list[dict]:
        g = defaultdict(list)
        for o in calif:
            g[clave(o)].append(o.calificacion)
        return sorted(({"nombre": k, "promedio": _prom(v), "n": len(v)} for k, v in g.items() if k), key=lambda x: (-x["promedio"], -x["n"]))
    movs = Counter()
    motivos = defaultdict(Counter)
    ids = {o.id for o in todas}
    for e in db.scalars(select(Evento).where(Evento.creado >= ini, Evento.creado < fin)):
        if e.orden_id not in ids or e.orden.es_prueba:
            continue
        t = tipo_de(e.estado, e.nota)
        if t in ("cancelado", "reprogramado", "fallido"):
            movs[t] += 1
            nota = (e.nota or "").strip()
            if t == "reprogramado":  # «Reprogramada para AAAA-MM-DD franja · motivo» (el motivo es opcional)
                nota = nota.split("·", 1)[1].strip() if "·" in nota else "Cambio de fecha"
            elif nota in ("Cancelada", "Entrega fallida"):
                nota = ""
            motivos[t][(nota[:80] or "Sin motivo")] += 1
    satisfaccion = {
        "promedio": _prom([o.calificacion for o in calif]), "calificadas": len(calif), "completadas": sum(1 for o in per if o.estado == "completado"),
        "nps": _nps([o.calificacion for o in calif]),
        "estrellas": [{"estrellas": s, "n": sum(1 for o in calif if o.calificacion == s)} for s in (5, 4, 3, 2, 1)],
        "por_tienda": agrupar(lambda o: tiendas[o.tienda_id].nombre if o.tienda_id in tiendas else ""),
        "por_profesional": agrupar(lambda o: nombres.get(tecs[o.tecnico_id].user_id, "") if o.tecnico_id in tecs else "")[:10],
        "por_servicio": agrupar(lambda o: TIPO_SERVICIO_TEXTO.get(o.tipo_servicio, o.tipo_servicio)),
        "cancelaciones": {"cancelados": movs["cancelado"], "reprogramados": movs["reprogramado"], "fallidos": movs["fallido"],
                          "tasa": _pct(movs["cancelado"], len(per)),
                          "motivos": {k: [{"motivo": m, "n": n} for m, n in motivos[k].most_common(5)] for k in ("cancelado", "reprogramado", "fallido")}},
        "resenas": [{"cliente": o.cliente_nombre.split()[0] if o.cliente_nombre else "Cliente", "estrellas": o.calificacion, "comentario": o.comentario,
                     "tienda": tiendas[o.tienda_id].nombre if o.tienda_id in tiendas else "", "orden": o.codigo,
                     "fecha": (o.completado_en or o.creado).isoformat() + "Z"}
                    for o in sorted((o for o in calif if (o.comentario or "").strip()), key=lambda o: o.completado_en or o.creado, reverse=True)[:8]],
    }

    # ---------- E. Franquicias ----------
    rk = defaultdict(lambda: {"ordenes": 0, "monto": 0, "cancel": 0, "notas": []})
    for o in per:
        r = rk[o.tienda_id]
        if o.estado == "cancelado":
            r["cancel"] += 1
            continue
        r["ordenes"] += 1
        r["monto"] += _monto(o)
        if o.calificacion:
            r["notas"].append(o.calificacion)
    total_m = sum(v["monto"] for v in rk.values()) or 1
    total_o = sum(v["ordenes"] for v in rk.values()) or 1
    por_f = defaultdict(lambda: {"ordenes": 0, "monto": 0, "tiendas": set()})
    for tid, v in rk.items():
        t = tiendas.get(tid)
        f = por_f[franq.get(t.franquicia_id, "Sin franquicia") if t else "Sin franquicia"]
        f["ordenes"] += v["ordenes"]
        f["monto"] += v["monto"]
        f["tiendas"].add(tid)
    franquicias = {
        "ranking": [{"tienda": tiendas[k].nombre if k in tiendas else "—", "franquicia": franq.get(tiendas[k].franquicia_id, "—") if k in tiendas else "—",
                     "zona": tiendas[k].zona if k in tiendas else "", "ordenes": v["ordenes"], "vendido_usd": _usd(v["monto"]),
                     "participacion": _pct(v["monto"], total_m), "calificacion": _prom(v["notas"]), "cancelaciones": v["cancel"]}
                    for k, v in sorted(rk.items(), key=lambda x: (-x[1]["monto"], -x[1]["ordenes"]))],
        "participacion": [{"franquicia": k, "tiendas": len(v["tiendas"]), "ordenes": v["ordenes"], "vendido_usd": _usd(v["monto"]),
                           "pct_ordenes": _pct(v["ordenes"], total_o), "pct_ventas": _pct(v["monto"], total_m)}
                          for k, v in sorted(por_f.items(), key=lambda x: -x[1]["monto"])],
    }

    # ---------- F. CAC y ROI ----------
    # Inversión: los gastos de Finanzas con la categoría «Publicidad y marketing» dentro del período (los anulados no cuentan)
    gastos = list(db.scalars(select(MovimientoFinanciero).where(
        MovimientoFinanciero.tipo == "gasto", MovimientoFinanciero.categoria == "marketing", MovimientoFinanciero.estado != "anulado",
        MovimientoFinanciero.fecha >= d0.isoformat(), MovimientoFinanciero.fecha <= d1.isoformat()).order_by(MovimientoFinanciero.fecha.desc())))
    inversion = sum(g.monto_usd_centavos for g in gastos)
    # Ingresos generados: lo que compraron en el período los clientes que llegaron en el período (y, aparte, todas las ventas)
    ing_nuevos = sum(_monto(o) for o in validas if (_tel(o.cliente_telefono) or f"o{o.id}") in nuevos)
    ing_total = sum(_monto(o) for o in validas)
    roi = lambda ing: round((ing - inversion) * 100 / inversion, 1) if inversion else None
    rentabilidad = {
        "inversion_usd": _usd(inversion), "clientes_nuevos": len(nuevos), "cac_usd": _usd(inversion / len(nuevos)) if nuevos and inversion else None,
        "ingresos_nuevos_usd": _usd(ing_nuevos), "ingresos_total_usd": _usd(ing_total), "roi_nuevos": roi(ing_nuevos), "roi_total": roi(ing_total),
        "ticket_nuevo_usd": _usd(ing_nuevos / len(nuevos)) if nuevos else None,
        "gastos": [{"fecha": g.fecha, "descripcion": g.descripcion or "Publicidad y marketing", "beneficiario": g.beneficiario, "monto_usd": _usd(g.monto_usd_centavos),
                    "moneda": g.moneda, "monto": _usd(g.monto_centavos)} for g in gastos[:30]] if "ver_finanzas" in permisos_de(user) else [],
        "ve_gastos": "ver_finanzas" in permisos_de(user),
        "por_canal": [{"canal": CANALES.get(k, k), "clave": k, "clientes": n} for k, n in Counter(canal_de[k] for k in nuevos if k in canal_de).most_common()],
    }

    r = {"dias": dias, "desde": d0.isoformat(), "hasta": d1.isoformat(), "rentabilidad": rentabilidad, "filtros": {"tienda_id": tienda_id, "franquicia_id": franquicia_id, "zona": zona},
         "opciones": {"tiendas": [{"id": t.id, "nombre": t.nombre, "franquicia_id": t.franquicia_id} for t in tiendas.values() if not t.eliminada_en],
                      "franquicias": [{"id": k, "nombre": v} for k, v in franq.items()], "zonas": list(ZONAS)},
         "captacion": captacion, "ventas": ventas, "campanas": campanas, "satisfaccion": satisfaccion, "franquicias": franquicias}
    # cada módulo ve solo lo suyo: Marketing sus secciones, Mercadeo las suyas
    mios = set(permisos_de(user))
    for permiso, claves in SECCIONES.items():
        if permiso not in mios:
            for k in claves:
                r[k] = None
    r["modulos"] = sorted(p for p in SECCIONES if p in mios)
    return r


# ---------- Trazabilidad: el recorrido de cada cliente hasta AHA HOME ----------
# Para cada cliente que llegó en el período: por dónde llegó (canal de «¿Cómo nos conociste?», si se registró solo en
# la app, si lo registró la caja o el panel, en qué tienda y con qué código promocional), y hasta dónde avanzó:
# primera orden, servicio completado, calificación y recompra. Un cliente es su teléfono (igual que en Captación).
# Las órdenes de prueba no cuentan. Marketing no ve el teléfono completo ni la cédula.
ETAPAS = ["Primer contacto", "Primera orden", "Servicio completado", "Calificó", "Volvió a comprar"]
SIN_CUENTA = "sin_cuenta"


def _tel_oculto(t: str | None) -> str:
    d = "".join(ch for ch in (t or "") if ch.isdigit())
    return f"…{d[-4:]}" if len(d) >= 4 else ""


def _personas(db: Session) -> tuple[dict, dict, dict]:
    """Agrupa clientes y órdenes por persona. Devuelve (personas, órdenes por persona, tiendas)."""
    tiendas = {t.id: t for t in db.scalars(select(Tienda))}
    personas: dict[str, dict] = {}
    for u in db.scalars(select(User).where(User.rol == "cliente", User.eliminado_en.is_(None))):
        k = _tel(u.telefono) or f"u{u.id}"
        personas[k] = {"clave": f"u{u.id}", "user": u, "primero": u.creado, "origen": "panel" if u.creado_por else "app"}
    ords_de: dict[str, list[Orden]] = defaultdict(list)
    for o in db.scalars(select(Orden).where(Orden.es_prueba.is_(False)).order_by(Orden.creado)):
        k = _tel(o.cliente_telefono) or f"o{o.id}"
        ords_de[k].append(o)
        p = personas.get(k)
        if p is None:
            personas[k] = {"clave": f"o{o.id}", "user": None, "primero": o.creado, "origen": "caja"}
        elif o.creado < p["primero"]:
            p["primero"], p["origen"] = o.creado, "caja"
    return personas, ords_de, tiendas


def _recorrido(p: dict, ords: list[Orden], tiendas: dict) -> dict:
    u: User | None = p["user"]
    validas = [o for o in ords if o.estado != "cancelado"]
    primera = ords[0] if ords else None
    completas = [o for o in ords if o.estado == "completado"]
    calificadas = [o for o in completas if o.calificacion]
    etapa = 0
    if primera:
        etapa = 1
    if completas:
        etapa = 2
    if calificadas:
        etapa = 3
    if len(validas) >= 2:
        etapa = 4
    canal = (u.como_nos_conocio or "") if u else SIN_CUENTA
    tienda = tiendas.get(primera.tienda_id) if primera else None
    codigo = next((o.descuento_codigo.upper() for o in ords if o.descuento_codigo), "")
    return {
        "clave": p["clave"], "nombre": (u.nombre if u else (primera.cliente_nombre if primera else "")) or "Sin nombre",
        "codigo": codigos_cli(u) if u else "", "telefono": _tel_oculto(u.telefono if u else (primera.cliente_telefono if primera else "")),
        "canal": canal, "canal_texto": "Sin cuenta en la app" if canal == SIN_CUENTA else CANALES.get(canal, canal),
        "origen": p["origen"], "origen_texto": ORIGEN.get(p["origen"], p["origen"]), "cuenta_app": bool(u and not u.creado_por),
        "primer_contacto": p["primero"].isoformat() + "Z", "tienda": tienda.nombre if tienda else "", "tienda_id": tienda.id if tienda else None,
        "franquicia_id": tienda.franquicia_id if tienda else None, "zona": primera.zona if primera else "",
        "codigo_promo": codigo,
        "primera_orden": primera.creado.isoformat() + "Z" if primera else None,
        "dias_a_primera": max(0, (primera.creado - p["primero"]).days) if primera else None,
        "completado": completas[0].completado_en.isoformat() + "Z" if completas and completas[0].completado_en else None,
        "calificacion": calificadas[0].calificacion if calificadas else None,
        "ordenes": len(validas), "vendido_usd": _usd(sum(_monto(o) for o in validas)),
        "etapa": etapa, "etapa_texto": ETAPAS[etapa],
    }


@router.get("/trazabilidad")
def trazabilidad(dias: int = 30, desde: str | None = None, hasta: str | None = None, tienda_id: int | None = None, franquicia_id: int | None = None,
                 zona: str = "", canal: str = "", etapa: int | None = None, q: str = "", user: User = Depends(marketing), db: Session = Depends(get_db)):
    """Los clientes que llegaron en el período, con su recorrido, y el embudo de cada canal."""
    ini, fin, d0, d1 = rango(desde, hasta, dias)
    personas, ords_de, tiendas = _personas(db)
    filas = []
    for k, p in personas.items():
        if not ini <= p["primero"] < fin:
            continue
        r = _recorrido(p, ords_de.get(k, []), tiendas)
        # los filtros de tienda, franquicia y zona miran dónde llegó el cliente (su primera orden)
        if (tienda_id and r["tienda_id"] != tienda_id) or (franquicia_id and r["franquicia_id"] != franquicia_id) or (zona and r["zona"] != zona):
            continue
        filas.append(r)
    # Embudo por canal (antes de filtrar por canal, etapa o búsqueda)
    por_canal: dict[str, list[dict]] = defaultdict(list)
    for r in filas:
        por_canal[r["canal"]].append(r)
    def embudo(rs: list[dict]) -> dict:
        n = len(rs)
        llegaron = [r for r in rs if r["etapa"] >= 1]
        dias = _prom([r["dias_a_primera"] for r in llegaron if r["dias_a_primera"] is not None])
        return {"clientes": n, "primera_orden": len(llegaron), "completado": sum(1 for r in rs if r["etapa"] >= 2),
                "califico": sum(1 for r in rs if r["etapa"] >= 3), "recompra": sum(1 for r in rs if r["etapa"] >= 4),
                "pct_primera": _pct(len(llegaron), n), "pct_completado": _pct(sum(1 for r in rs if r["etapa"] >= 2), n),
                "pct_recompra": _pct(sum(1 for r in rs if r["etapa"] >= 4), n),
                "vendido_usd": _usd(sum(float(r["vendido_usd"]) * 100 for r in rs)),
                "dias_a_primera": None if dias is None else round(dias, 1)}
    canales = sorted(({"canal": k, "canal_texto": rs[0]["canal_texto"], **embudo(rs)} for k, rs in por_canal.items()), key=lambda x: -x["clientes"])
    total = embudo(filas)
    def sin(t: str) -> str:  # sin acentos ni mayúsculas, para el buscador
        return "".join(c for c in unicodedata.normalize("NFD", t or "").lower() if not unicodedata.combining(c))
    qq = sin(q).strip()
    canal = "" if canal == "sin_responder" else canal or None  # «Sin responder» es el canal vacío
    lista = [r for r in filas if (canal is None or r["canal"] == canal) and (etapa is None or r["etapa"] == etapa)
             and (not qq or qq in sin(f"{r['nombre']} {r['codigo']} {r['tienda']} {r['codigo_promo']}"))]
    lista.sort(key=lambda r: r["primer_contacto"], reverse=True)
    return {"desde": d0.isoformat(), "hasta": d1.isoformat(), "total": total, "canales": canales,
            "etapas": [{"etapa": i, "texto": t, "n": sum(1 for r in filas if r["etapa"] == i)} for i, t in enumerate(ETAPAS)],
            "opciones_canal": [{"clave": k, "texto": v} for k, v in CANALES.items() if k] + [{"clave": "sin_responder", "texto": "Sin responder"}, {"clave": SIN_CUENTA, "texto": "Sin cuenta en la app"}],
            "clientes": lista[:500], "mostrados": min(len(lista), 500), "encontrados": len(lista)}


@router.get("/trazabilidad/{clave}")
def recorrido_cliente(clave: str, user: User = Depends(marketing), db: Session = Depends(get_db)):
    """La línea de tiempo de un cliente: cómo llegó y cada paso con AHA HOME."""
    personas, ords_de, tiendas = _personas(db)
    k, p = next(((k, p) for k, p in personas.items() if p["clave"] == clave), (None, None))
    if p is None:
        raise HTTPException(404, "Cliente no encontrado")
    ords = ords_de.get(k, [])
    r = _recorrido(p, ords, tiendas)
    ev: list[dict] = []
    def paso(en, tipo, titulo, detalle=""):
        if en:
            ev.append({"en": en.isoformat() + "Z", "tipo": tipo, "titulo": titulo, "detalle": detalle})
    u = p["user"]
    if u:
        paso(u.creado, "registro", "Lo registró el panel" if u.creado_por else "Se registró en la app",
             f"¿Cómo nos conociste?: {r['canal_texto']}" if not u.creado_por else "")
    for o in ords:
        t = tiendas.get(o.tienda_id)
        serv = TIPO_SERVICIO_TEXTO.get(o.tipo_servicio, o.tipo_servicio)
        paso(o.creado, "orden", f"Orden {o.codigo} en la caja", " · ".join(x for x in (t.nombre if t else "", serv, f"${_usd(_monto(o))}",
                                                                                        f"código {o.descuento_codigo.upper()}" if o.descuento_codigo else "") if x))
        paso(o.cliente_escaneo_en, "qr", f"Aprobó {o.codigo} en su app", "Escaneó el QR de la caja")
        paso(o.cliente_rechazo_en if not o.cliente_escaneo_en else None, "rechazo", f"Rechazó {o.codigo} en su app", o.cliente_rechazo_motivo or "")
        paso(o.completado_en, "completado", f"Servicio {o.codigo} completado", serv)
        if o.calificacion:
            paso(o.completado_en or o.creado, "calificacion", f"Calificó {o.codigo} con {o.calificacion} ★", (o.comentario or "")[:200])
        if o.estado == "cancelado":
            fin_o = db.scalar(select(Evento.creado).where(Evento.orden_id == o.id, Evento.estado == "cancelado").order_by(Evento.id.desc()).limit(1))
            paso(fin_o or o.creado, "cancelado", f"Orden {o.codigo} cancelada")
    ev.sort(key=lambda e: e["en"])
    return {**r, "eventos": ev}
