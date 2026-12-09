"""Ficha financiera de una orden: lo que se le factura al cliente, la comisión de AHA HOME y lo que se le paga al profesional.

Reglas del negocio (definidas por el CEO el 30/11/2026):
- AHA HOME factura TODO el servicio al cliente, desglosando el monto del servicio y su comisión.
- Los precios al cliente INCLUYEN el IVA (16 %): base = total / 1,16.
- La comisión de AHA HOME es el 20 % de la base de cada servicio (traslado, instalación, mano de obra…), por el uso de la app.
- La inspección es del profesional: no paga comisión.
- Los materiales son un reembolso al profesional: no pagan comisión.
- Los profesionales no facturan IVA ni se les aplican retenciones: el IVA lo cobra AHA HOME al cliente.
- Los descuentos y códigos promocionales los asume AHA HOME: salen de su comisión, no de la parte del profesional.
- La propina es del profesional: no se factura ni paga comisión.
- Los ayudantes los paga el profesional de su parte.
- El número de factura fiscal todavía no está definido (Odoo o máquina fiscal): se guarda cuando exista.
- Conductor y técnico por separado (traslado e instalación): cada uno cobra lo suyo. El traslado y la penalidad son del
  conductor; la instalación, la inspección, el presupuesto y la propina, del técnico. Un artículo cobrado como «traslado +
  instalación» se reparte en la proporción de su tabulación (traslado : instalación); sin tabulación, mitad y mitad.

Todo se guarda en centavos de USD; los bolívares salen de la tasa guardada en cada cobro.
"""
import datetime as dt
import os

from sqlalchemy import select
from sqlalchemy.orm import Session

from . import codigos
from .models import (ESTADO_TEXTO, METODO_PAGO_TEXTO, TIPO_EQUIPO_TEXTO, TIPO_SERVICIO_TEXTO, Conciliacion, CuentaFinanciera, MedioPago, Orden, PrecioItem,
                     Presupuesto, User, dia_caracas, moneda_de)

IVA = float(os.environ.get("AHAHOME_IVA", "16")) / 100
COMISION = float(os.environ.get("AHAHOME_COMISION", "20")) / 100
SERVICIO_TEXTO = {"traslado": "Traslado", "instalacion": "Instalación", "combo": "Traslado e instalación"}
# Referencia de producto para Odoo (product.product, campo default_code)
ODOO_PRODUCTO = {"traslado": "AHA-TRASLADO", "instalacion": "AHA-INSTALACION", "combo": "AHA-TRASLADO-INSTALACION", "inspeccion": "AHA-INSPECCION",
                 "mano_obra": "AHA-MANO-OBRA", "materiales": "AHA-MATERIALES", "penalidad": "AHA-PENALIDAD", "descuento": "AHA-DESCUENTO"}


def base_de(total: int) -> int:
    """Base imponible de un monto con IVA incluido (centavos)."""
    return round(total / (1 + IVA))


def _linea(tipo: str, concepto: str, total: int, comisionable: bool, origen: str, tasa: float, metodo: str | None, referencia: str,
           fecha: str, estado: str, clave: str) -> dict:
    base = base_de(total)
    comision = round(base * COMISION) if comisionable else 0
    return {"tipo": tipo, "concepto": concepto, "total": total, "base": base, "iva": total - base, "comisionable": comisionable,
            "comision": comision, "profesional": base - comision, "origen": origen, "tasa": tasa or 0.0, "metodo": metodo or "",
            "metodo_texto": METODO_PAGO_TEXTO.get(metodo or "", "—"), "referencia": referencia or "", "fecha": fecha, "estado": estado,
            "clave": clave, "odoo_producto": ODOO_PRODUCTO.get(tipo, "AHA-SERVICIO")}


def lineas(db: Session, o: Orden) -> list[dict]:
    """Cada concepto cobrado al cliente, con su base, IVA, comisión y parte del profesional."""
    out = []
    pagado = dia_caracas(o.pagado_en) if o.pagado_en else ""
    estado_caja = "cobrado" if o.pagado_en else "por cobrar"
    for a in o.articulos:
        if not a.precio_instalacion_centavos:
            continue
        nombre = a.descripcion or TIPO_EQUIPO_TEXTO.get(a.tipo, a.tipo)
        detalle = " ".join(x for x in (a.marca, a.modelo) if x)
        tipo = a.servicio or ("combo" if a.instalar else "traslado")
        texto = f"{nombre}{' · ' + detalle if detalle else ''}"
        if o.dividida and tipo == "combo":  # cada parte del combo para quien la hace
            tras = _parte_traslado(db, a)
            for t, c in (("traslado", tras), ("instalacion", a.precio_instalacion_centavos - tras)):
                if c:
                    out.append(_linea(t, f"{SERVICIO_TEXTO[t]} · {texto}", c, True, "caja", o.pago_tasa, o.pago_metodo, o.pago_referencia, pagado, estado_caja, f"c{o.id}"))
            continue
        out.append(_linea(tipo, f"{SERVICIO_TEXTO.get(tipo, 'Servicio')} · {texto}", a.precio_instalacion_centavos,
                          True, "caja", o.pago_tasa, o.pago_metodo, o.pago_referencia, pagado, estado_caja, f"c{o.id}"))
    # Órdenes viejas sin precio por artículo: el monto cobrado en caja va como una sola línea
    sin_detalle = o.monto_instalacion_centavos - sum(x["total"] for x in out)
    if sin_detalle > 0 and o.dividida and o.tipo_servicio == "traslado_instalacion":  # también se reparte entre conductor y técnico
        tras = _proporcion_traslado(db, o, sin_detalle)
        for t, c in (("traslado", tras), ("instalacion", sin_detalle - tras)):
            if c:
                out.append(_linea(t, SERVICIO_TEXTO[t], c, True, "caja", o.pago_tasa, o.pago_metodo, o.pago_referencia, pagado, estado_caja, f"c{o.id}"))
    elif sin_detalle > 0:
        out.append(_linea("combo" if o.tipo_servicio == "traslado_instalacion" else o.tipo_servicio, TIPO_SERVICIO_TEXTO.get(o.tipo_servicio, "Servicio"),
                          sin_detalle, True, "caja", o.pago_tasa, o.pago_metodo, o.pago_referencia, pagado, estado_caja, f"c{o.id}"))
    if o.inspeccion_centavos:
        out.append(_linea("inspeccion", "Inspección (es del profesional)", o.inspeccion_centavos, False, "caja", o.pago_tasa, o.pago_metodo,
                          o.pago_referencia, pagado, estado_caja, f"c{o.id}"))
    for p in db.scalars(select(Presupuesto).where(Presupuesto.orden_id == o.id, Presupuesto.pago_registrado_en.is_not(None))):
        f = dia_caracas(p.pago_registrado_en)
        est = "cobrado" if p.pago_confirmado_en else "por confirmar"
        if p.mano_obra_centavos:
            out.append(_linea("mano_obra", "Mano de obra del presupuesto", p.mano_obra_centavos, True, "presupuesto", p.pago_tasa, p.pago_metodo,
                              p.pago_referencia, f, est, f"p{p.id}"))
        if p.inspeccion_centavos:
            out.append(_linea("inspeccion", "Inspección del presupuesto (es del profesional)", p.inspeccion_centavos, False, "presupuesto",
                              p.pago_tasa, p.pago_metodo, p.pago_referencia, f, est, f"p{p.id}"))
        if p.materiales_centavos and not p.compra_cliente:
            out.append(_linea("materiales", "Materiales (reembolso al profesional)", p.materiales_centavos, False, "presupuesto", p.pago_tasa,
                              p.pago_metodo, p.pago_referencia, f, est, f"p{p.id}"))
    if o.penalidad_centavos and o.penalidad_pagada_en:
        out.append(_linea("penalidad", "Penalidad por entrega fallida", o.penalidad_centavos, True, "penalidad", o.pago_tasa, o.penalidad_metodo,
                          o.penalidad_referencia, dia_caracas(o.penalidad_pagada_en), "cobrado", f"n{o.id}"))
    for x in out:
        x["para"] = (PARA.get(x["tipo"], "instalador") if o.dividida else "")
    return out


# Con conductor y técnico por separado: de quién es cada concepto
PARA = {"traslado": "conductor", "penalidad": "conductor", "instalacion": "instalador", "combo": "instalador", "inspeccion": "instalador",
        "mano_obra": "instalador", "materiales": "instalador"}
PARA_TEXTO = {"conductor": "Conductor (traslado)", "instalador": "Técnico (instalación)"}


def _parte_traslado(db: Session, a) -> int:
    """Cuánto del precio «traslado + instalación» de un artículo es del traslado, según su tabulación."""
    item = db.get(PrecioItem, a.precio_item_id) if a.precio_item_id else None
    tr, ins = (item.traslado_centavos, item.instalacion_centavos) if item else (0, 0)
    if tr + ins <= 0:
        return round(a.precio_instalacion_centavos / 2)
    return round(a.precio_instalacion_centavos * tr / (tr + ins))


def _proporcion_traslado(db: Session, o: Orden, monto: int) -> int:
    """Lo del traslado en un cobro sin detalle por artículo: la proporción de la tabulación de sus artículos (o mitad y mitad)."""
    tr = ins = 0
    for a in o.articulos:
        item = db.get(PrecioItem, a.precio_item_id) if a.precio_item_id else None
        if item:
            tr, ins = tr + item.traslado_centavos, ins + item.instalacion_centavos
    return round(monto * tr / (tr + ins)) if tr + ins > 0 else round(monto / 2)


def parte(o: Orden, ls: list[dict], para: str) -> int:
    """Lo que le toca al conductor o al técnico, en centavos (la propina va a quien cierra: el técnico)."""
    return sum(x["profesional"] for x in ls if x.get("para") == para) + ((o.propina_centavos or 0) if para == "instalador" else 0)


def totales(o: Orden, ls: list[dict]) -> dict:
    """Totales de la factura y del reparto. El descuento sale de la comisión de AHA HOME."""
    total = sum(x["total"] for x in ls)
    desc = min(o.descuento_centavos or 0, total)
    desc_base = base_de(desc)
    base, iva = sum(x["base"] for x in ls), sum(x["iva"] for x in ls)
    com = sum(x["comision"] for x in ls)
    prof = sum(x["profesional"] for x in ls)
    return {"total_bruto": total, "descuento": desc, "descuento_base": desc_base, "descuento_iva": desc - desc_base,
            "total_cliente": total - desc, "base": base - desc_base, "iva": iva - (desc - desc_base),
            "comision_bruta": com, "comision_neta": com - desc_base, "profesional": prof,
            "comisionable": sum(x["base"] for x in ls if x["comisionable"]),
            "inspecciones": sum(x["base"] for x in ls if x["tipo"] == "inspeccion"),
            "materiales": sum(x["base"] for x in ls if x["tipo"] == "materiales"),
            "propina": o.propina_centavos or 0, "profesional_con_propina": prof + (o.propina_centavos or 0)}


def _d(c: int | None) -> str:
    return f"{(c or 0) / 100:.2f}"


def _bs(c: int, tasa: float) -> str | None:
    return f"{c * tasa / 100:.2f}" if tasa else None


def ficha(db: Session, o: Orden, puede_editar: bool = False) -> dict:
    from .routers.tasa import tasa_vigente
    ls = lineas(db, o)
    t = totales(o, ls)
    tasa_cobro = o.pago_tasa or next((x["tasa"] for x in ls if x["tasa"]), 0.0)
    tv = tasa_vigente(db)
    tasa_hoy = float(tv.bs_por_usd) if tv else 0.0
    u = db.get(User, o.cliente_id) if o.cliente_id else None
    tec = o.tecnico
    conc = {c.clave: c.conciliado for c in db.scalars(select(Conciliacion))}
    cobrado = bool(ls) and all(x["estado"] == "cobrado" for x in ls)
    return {
        "id": o.id, "codigo": o.codigo, "estado": o.estado, "estado_texto": ESTADO_TEXTO.get(o.estado, o.estado), "es_prueba": bool(o.es_prueba), "tipo_servicio": TIPO_SERVICIO_TEXTO.get(o.tipo_servicio, o.tipo_servicio),
        "fecha_cita": f"{o.fecha} {o.franja}", "creado": dia_caracas(o.creado), "completado": dia_caracas(o.completado_en) if o.completado_en else "",
        "tienda": o.tienda.nombre if o.tienda else "", "zona": o.zona, "municipio": getattr(o, "municipio", "") or "",
        "factura_tienda": o.numero_factura,
        "cliente": {"nombre": o.cliente_nombre, "documento": o.cliente_documento or (u.cedula if u and u.cedula else ""), "telefono": o.cliente_telefono,
                    "correo": u.email if u else "", "direccion": o.direccion, "codigo": codigos.cliente(u) if u else "", "id": u.id if u else None},
        "profesional": _perfil(tec),
        "ayudantes": [a.user.nombre if a.user else "" for a in o.ayudantes],
        "lineas": [x | {k: _d(x[k]) for k in ("total", "base", "iva", "comision", "profesional")}
                   | {"total_bs": _bs(x["total"], x["tasa"]), "conciliado": conc.get(x["clave"], False)} for x in ls],
        "totales": {k: _d(v) for k, v in t.items()},
        "totales_bs": {k: _bs(v, tasa_cobro) for k, v in t.items()},
        "tasa_cobro": tasa_cobro, "tasa_hoy": tasa_hoy,
        "descuento": {"codigo": o.descuento_codigo, "porcentaje": o.descuento_porcentaje, "monto": _d(o.descuento_centavos)},
        "factura": {"numero": o.factura_numero, "control": o.factura_control, "interno": f"AHA-{o.id:06d}",
                    "nota": "Documento interno, no fiscal: el número de factura fiscal todavía no está definido (Odoo o máquina fiscal)."},
        "liquidacion": _liq(db, o, "conductor" if o.dividida else "", ls, t, cobrado, tasa_hoy),
        "liquidaciones": ([_liq(db, o, "conductor", ls, t, cobrado, tasa_hoy), _liq(db, o, "instalador", ls, t, cobrado, tasa_hoy)] if o.dividida
                          else [_liq(db, o, "", ls, t, cobrado, tasa_hoy)]),
        "instalador": _perfil(o.instalador) if o.dividida else None,
        "odoo": {"cliente_ref": codigos.cliente(u) if u else f"CLI-ORDEN-{o.id}", "cliente_vat": o.cliente_documento or (u.cedula if u and u.cedula else ""),
                 "factura_ref": o.codigo, "profesional_ref": codigos.profesional(tec) if tec else "", "moneda": "USD", "impuesto": f"IVA {round(IVA * 100)}% (incluido)"},
        "reglas": {"iva": round(IVA * 100), "comision": round(COMISION * 100),
                   "texto": [f"Los precios al cliente incluyen IVA del {round(IVA * 100)} %.",
                             f"AHA HOME cobra el {round(COMISION * 100)} % de comisión sobre la base de cada servicio.",
                             "La inspección es del profesional: no paga comisión.",
                             "Los materiales son un reembolso al profesional: no pagan comisión.",
                             "Los descuentos los asume AHA HOME: salen de su comisión.",
                             "La propina es del profesional y no se factura.",
                             "Los ayudantes los paga el profesional de su parte."]},
        "puede_editar": puede_editar,
    }


def _perfil(tec) -> dict | None:
    if not tec:
        return None
    return {"id": tec.id, "nombre": tec.user.nombre if tec.user else "", "codigo": codigos.profesional(tec), "tipo": codigos.actividad_texto(tec),
            "cedula": tec.user.cedula if tec.user else "",
            "pago": {"banco": tec.cuenta_banco, "tipo": tec.cuenta_tipo, "numero": tec.cuenta_numero, "titular": tec.cuenta_titular,
                     "cedula": tec.cuenta_cedula, "pago_movil_telefono": tec.pago_movil_telefono, "pago_movil_banco": tec.pago_movil_banco}}


def datos_liq(o: Orden, para: str) -> dict:
    """Lo guardado del pago: el del conductor (o el único) en liq_*, el del técnico en liq_instalador."""
    if para == "instalador":
        L = o.liq_instalador or {}
        en = L.get("en")
        return {"estado": L.get("estado", ""), "centavos": L.get("centavos", 0), "moneda": L.get("moneda", ""), "tasa": L.get("tasa", 0.0),
                "referencia": L.get("referencia", ""), "banco": L.get("banco", ""), "medio_id": L.get("medio_id"), "cuenta_id": L.get("cuenta_id"),
                "en": dt.datetime.fromisoformat(en) if en else None, "tec": o.instalador}
    return {"estado": o.liq_estado, "centavos": o.liq_centavos, "moneda": o.liq_moneda, "tasa": o.liq_tasa, "referencia": o.liq_referencia,
            "banco": o.liq_banco, "medio_id": o.liq_medio_id, "cuenta_id": o.liq_cuenta_id, "en": o.liq_en, "tec": o.tecnico}


def monto_liq(o: Orden, ls: list[dict], t: dict, para: str) -> int:
    return parte(o, ls, para) if para else t["profesional"]


def _liq(db: Session, o: Orden, para: str, ls: list[dict], t: dict, cobrado: bool, tasa_hoy: float) -> dict:
    """Bloque de la liquidación de un profesional (para = "" cuando una sola cuadrilla hace todo)."""
    L = datos_liq(o, para)
    pagada = L["estado"] == "pagada"
    pendiente = o.estado == "completado" and cobrado and not pagada and L["tec"] is not None
    monto = L["centavos"] if pagada else monto_liq(o, ls, t, para)
    tasa = L["tasa"] or tasa_hoy
    medio = db.get(MedioPago, L["medio_id"]) if L["medio_id"] else None
    cuenta = db.get(CuentaFinanciera, L["cuenta_id"]) if L["cuenta_id"] else None
    return {"para": para, "para_texto": PARA_TEXTO.get(para, ""), "profesional": _perfil(L["tec"]),
            "estado": "pagada" if pagada else ("por pagar" if pendiente else "no disponible"),
            "motivo": "" if pendiente or pagada else ("La orden todavía no está completada" if o.estado != "completado" else
                                                     "Falta confirmar algún cobro" if not cobrado else "La orden no tiene profesional"),
            "monto": _d(monto), "monto_bs": _bs(monto, tasa), "tasa": tasa, "moneda": L["moneda"], "referencia": L["referencia"], "banco": L["banco"],
            "medio": medio.nombre if medio else "", "cuenta": cuenta.nombre if cuenta else "", "fecha": dia_caracas(L["en"]) if L["en"] else "",
            "propina": _d((o.propina_centavos or 0) if para in ("", "instalador") else 0)}


def fila_liquidacion(db: Session, o: Orden, para: str = "") -> dict:
    """Una fila del informe de liquidaciones (columnas del Excel «Informe_Campos_Liquidacion»). Con conductor y técnico
    por separado hay una fila por cada uno, con solo sus conceptos; el descuento va en la fila del conductor."""
    ls_todo = lineas(db, o)
    ls = [x for x in ls_todo if x.get("para") == para] if para else ls_todo
    t = totales(o, ls)
    if para == "instalador":  # el descuento ya va en la fila del conductor
        t = totales(o, ls) | {"descuento": 0, "descuento_base": 0}
        t["total_cliente"], t["base"], t["comision_neta"] = t["total_bruto"], sum(x["base"] for x in ls), t["comision_bruta"]
    L = datos_liq(o, "instalador" if para == "instalador" else "")
    neto = monto_liq(o, ls_todo, totales(o, ls_todo), para) - ((o.propina_centavos or 0) if para == "instalador" else 0)  # sin la propina
    tasa = L["tasa"] or o.pago_tasa or 0.0
    tec = L["tec"]
    u = db.get(User, o.cliente_id) if o.cliente_id else None
    servicios = sorted({SERVICIO_TEXTO.get(x["tipo"], x["concepto"].split(" · ")[0]) for x in ls})
    bs = lambda c: round(c * tasa / 100, 2) if tasa else None  # noqa: E731
    return {"id": o.id, "para": para, "para_texto": PARA_TEXTO.get(para, ""), "fecha_liquidacion": dia_caracas(L["en"]) if L["en"] else "", "orden": o.codigo,
            "documento": o.cliente_documento or (u.cedula if u and u.cedula else ""), "cliente": o.cliente_nombre, "correo": u.email if u else "",
            "profesional": tec.user.nombre if tec and tec.user else "", "profesional_codigo": codigos.profesional(tec) if tec else "",
            "servicio": ", ".join(servicios), "localidad": f"{getattr(o, 'municipio', '') or o.zona}", "metodo": METODO_PAGO_TEXTO.get(o.pago_metodo or "", "—"),
            "referencia": o.pago_referencia, "tasa": tasa, "porcentaje_comision": round(COMISION * 100),
            "total_servicio": t["total_cliente"] / 100, "base_imponible": t["base"] / 100,
            "base_profesional": neto / 100, "deducciones": 0.0, "iva_profesional": 0.0, "neto_profesional": neto / 100,
            "base_profesional_bs": bs(neto), "neto_profesional_bs": bs(neto),
            "factura": o.factura_numero, "control": o.factura_control, "interno": f"AHA-{o.id:06d}",
            "comision_base": t["comision_neta"] / 100, "comision_iva": round(t["comision_neta"] * IVA) / 100,
            "comision_total": (t["comision_neta"] + round(t["comision_neta"] * IVA)) / 100,
            "comision_base_bs": bs(t["comision_neta"]), "comision_iva_bs": bs(round(t["comision_neta"] * IVA)),
            "comision_total_bs": bs(t["comision_neta"] + round(t["comision_neta"] * IVA)),
            "descuento": t["descuento"] / 100, "descuento_codigo": o.descuento_codigo if para != "instalador" else "",
            "propina": ((o.propina_centavos or 0) if para in ("", "instalador") else 0) / 100,
            "pago_referencia": L["referencia"], "pago_banco": L["banco"],
            "estado": "Pagada" if L["estado"] == "pagada" else "Por pagar"}


def moneda_pago(metodo: str | None) -> str:
    return moneda_de(metodo) or "USD"
