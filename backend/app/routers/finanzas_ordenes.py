"""Finanzas por orden: ficha financiera, descuento, datos de factura, liquidación al profesional e informes
(liquidaciones, lista de órdenes con descuentos y exportación para Odoo)."""
import datetime as dt

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import finanzas_orden as fo
from ..db import get_db
from ..deps import permisos_de
from ..models import CuentaFinanciera, MedioPago, MovimientoFinanciero, Orden, User, ahora, dia_caracas
from .finanzas import _tasa, _validar_pago, editar, editar_conta, sembrar_medios, ver, ver_alguno, ver_conta

router = APIRouter(prefix="/finanzas", tags=["finanzas"])


def _orden(db: Session, oid: int) -> Orden:
    o = db.get(Orden, oid)
    if not o:
        raise HTTPException(404, "Orden no encontrada")
    return o


def _puede(user: User) -> bool:
    return bool(user.es_ceo) or "finanzas" in permisos_de(user)


@router.get("/ordenes/{oid}/ficha")
def ver_ficha(oid: int, user: User = Depends(ver), db: Session = Depends(get_db)):
    sembrar_medios(db)
    return fo.ficha(db, _orden(db, oid), _puede(user))


class DatosFactura(BaseModel):
    documento: str = Field(default="", max_length=20)   # cédula o RIF del cliente
    numero: str = Field(default="", max_length=40)      # número de factura fiscal
    control: str = Field(default="", max_length=40)     # número de control fiscal


@router.put("/ordenes/{oid}/factura")
def guardar_factura(oid: int, body: DatosFactura, user: User = Depends(editar), db: Session = Depends(get_db)):
    o = _orden(db, oid)
    doc = body.documento.strip().upper().replace(" ", "")
    if doc and not (doc[0] in "VEJGP" and doc[1:].replace("-", "").replace(".", "").isdigit()):
        raise HTTPException(422, "Escribe la cédula o el RIF así: V-12345678 o J-123456789")
    o.cliente_documento, o.factura_numero, o.factura_control = doc, body.numero.strip(), body.control.strip()
    db.commit()
    return fo.ficha(db, o, True)


class Descuento(BaseModel):
    codigo: str = Field(default="", max_length=30)
    porcentaje: float = Field(default=0, ge=0, le=100)
    monto: float | None = Field(default=None, ge=0, le=100000)   # USD con IVA; si no se da, sale del porcentaje


@router.put("/ordenes/{oid}/descuento")
def guardar_descuento(oid: int, body: Descuento, user: User = Depends(editar), db: Session = Depends(get_db)):
    """El descuento lo asume AHA HOME: baja lo que paga el cliente y sale de la comisión, no de la parte del profesional."""
    o = _orden(db, oid)
    if o.liq_estado == "pagada" or (o.liq_instalador or {}).get("estado") == "pagada":
        raise HTTPException(409, "La liquidación de esta orden ya se pagó: el descuento no se puede cambiar")
    t = fo.totales(o, fo.lineas(db, o))
    monto = round(body.monto * 100) if body.monto is not None else round(t["total_bruto"] * body.porcentaje / 100)
    if fo.base_de(monto) > t["comision_bruta"]:
        raise HTTPException(422, f"El descuento no puede superar la comisión de AHA HOME en esta orden (base USD {t['comision_bruta'] / 100:.2f})")
    o.descuento_codigo, o.descuento_porcentaje, o.descuento_centavos = body.codigo.strip().upper(), body.porcentaje, monto
    db.commit()
    return fo.ficha(db, o, True)


class PagoLiquidacion(BaseModel):
    medio_id: int
    cuenta_id: int | None = None
    referencia: str = Field(min_length=1, max_length=60)
    banco: str = Field(min_length=2, max_length=80)   # banco desde el que AHA HOME pagó
    moneda: str = "USD"
    tasa: float | None = Field(default=None, gt=0)
    fecha: dt.date | None = None
    para: str = ""   # conductor | instalador, cuando la orden lleva conductor y técnico por separado


@router.post("/ordenes/{oid}/liquidar")
def liquidar(oid: int, body: PagoLiquidacion, user: User = Depends(editar), db: Session = Depends(get_db)):
    """Registra el pago al profesional de su parte del servicio. Exige referencia y banco de origen."""
    o = _orden(db, oid)
    f = fo.ficha(db, o)
    para = body.para if o.dividida else ""
    if o.dividida and para not in ("conductor", "instalador"):
        raise HTTPException(422, "Esta orden lleva conductor y técnico por separado: indica a quién le pagas")
    bloque = next(x for x in f["liquidaciones"] if x["para"] == para)
    if bloque["estado"] == "pagada":
        raise HTTPException(409, "Esta liquidación ya se pagó")
    if bloque["estado"] != "por pagar":
        raise HTTPException(409, bloque["motivo"] or "Esta orden todavía no se puede liquidar")
    if body.moneda not in ("USD", "Bs"):
        raise HTTPException(422, "Moneda no válida (USD o Bs)")
    medio = db.get(MedioPago, body.medio_id)
    _validar_pago(db, medio, body.cuenta_id, body.moneda, body.referencia)
    ls = fo.lineas(db, o)
    usd = fo.monto_liq(o, ls, fo.totales(o, ls), para)
    tasa = None
    monto = usd
    if body.moneda == "Bs":
        tasa = body.tasa or _tasa(db)
        if not tasa:
            raise HTTPException(422, "Carga la tasa BCV del día para pagar en bolívares")
        monto = round(usd * tasa)
    if para == "instalador":  # el pago del técnico va aparte del del conductor
        o.liq_instalador = {"estado": "pagada", "centavos": usd, "moneda": body.moneda, "tasa": tasa or 0.0, "referencia": body.referencia.strip(),
                            "banco": body.banco.strip(), "medio_id": body.medio_id, "cuenta_id": body.cuenta_id, "en": ahora().isoformat(), "por": user.id}
        quien = o.instalador
    else:
        o.liq_estado, o.liq_centavos, o.liq_moneda, o.liq_tasa = "pagada", usd, body.moneda, tasa or 0.0
        o.liq_referencia, o.liq_banco, o.liq_medio_id, o.liq_cuenta_id = body.referencia.strip(), body.banco.strip(), body.medio_id, body.cuenta_id
        o.liq_en, o.liq_por = ahora(), user.id
        quien = o.tecnico
    nombre = quien.user.nombre if quien and quien.user else "profesional"
    if o.es_prueba:  # orden de prueba: la ficha queda pagada, pero no entra a la contabilidad
        db.commit()
        return fo.ficha(db, o, True)
    db.add(MovimientoFinanciero(fecha=(body.fecha.isoformat() if body.fecha else dia_caracas()), tipo="gasto", categoria="pago_tecnicos",
                                descripcion=f"Liquidación de {o.codigo}{' · ' + fo.PARA_TEXTO[para].lower() if para else ''} · desde {body.banco.strip()}", monto_centavos=monto, moneda=body.moneda, tasa=tasa,
                                monto_usd_centavos=usd, medio_id=body.medio_id, cuenta_id=body.cuenta_id, referencia=body.referencia.strip(),
                                orden_codigo=o.codigo, beneficiario=nombre, creado_por=user.id))
    db.commit()
    return fo.ficha(db, o, True)


def _rango(desde: str | None, hasta: str | None) -> tuple[str, str]:
    hasta = hasta or dia_caracas()
    desde = desde or (dt.date.fromisoformat(hasta) - dt.timedelta(days=29)).isoformat()
    return desde, hasta


class MarcaPrueba(BaseModel):
    es_prueba: bool


@router.put("/ordenes/{oid}/prueba")
def marcar_prueba(oid: int, body: MarcaPrueba, user: User = Depends(editar), db: Session = Depends(get_db)):
    """Marca o desmarca una orden como de prueba: las de prueba no cuentan en Finanzas, Ventas ni indicadores."""
    o = _orden(db, oid)
    o.es_prueba = body.es_prueba
    db.commit()
    return fo.ficha(db, o, True)


@router.get("/liquidaciones-servicio")
def informe_liquidaciones(desde: str | None = None, hasta: str | None = None, estado: str = "", user: User = Depends(ver), db: Session = Depends(get_db)):
    """Informe de liquidaciones con las columnas del Excel «Informe_Campos_Liquidacion»: órdenes completadas del período."""
    desde, hasta = _rango(desde, hasta)
    filas = []
    for o in db.scalars(select(Orden).where(Orden.es_prueba.is_(False), Orden.estado == "completado", Orden.tecnico_id.is_not(None)).order_by(Orden.id.desc())):
        dia = dia_caracas(o.completado_en or o.creado)
        if not desde <= dia <= hasta:
            continue
        for para in (("conductor", "instalador") if o.dividida else ("",)):
            f = fo.fila_liquidacion(db, o, para) | {"completado": dia}
            if estado and f["estado"].lower().replace(" ", "_") != estado:
                continue
            filas.append(f)
    return {"desde": desde, "hasta": hasta, "filas": filas, "comision": round(fo.COMISION * 100), "iva": round(fo.IVA * 100)}


@router.get("/lista-ordenes")
def lista_ordenes(desde: str | None = None, hasta: str | None = None, user: User = Depends(ver), db: Session = Depends(get_db)):
    """Lista de órdenes cobradas con descuentos (columnas del Excel «Informe_Super_Administrador_Lista»)."""
    desde, hasta = _rango(desde, hasta)
    filas = []
    for o in db.scalars(select(Orden).where(Orden.es_prueba.is_(False), Orden.pagado_en.is_not(None)).order_by(Orden.id.desc())):
        dia = dia_caracas(o.pagado_en)
        if not desde <= dia <= hasta:
            continue
        ls = fo.lineas(db, o)
        t = fo.totales(o, ls)
        tasa = o.pago_tasa or 0.0
        bs = (lambda c: round(c * tasa / 100, 2)) if tasa else (lambda c: None)
        filas.append({"id": o.id, "orden": o.codigo, "servicio": ", ".join(sorted({x["concepto"].split(" · ")[0] for x in ls})), "fecha_cita": f"{o.fecha} {o.franja}",
                      "cliente": o.cliente_nombre, "moroso": "Sí" if o.penalidad_estado in ("pendiente", "pago_registrado") else "No",
                      "profesional": o.tecnico.user.nombre if o.tecnico and o.tecnico.user else "—",
                      "base": t["total_bruto"] and fo.base_de(t["total_bruto"]) / 100, "iva": (t["total_bruto"] - fo.base_de(t["total_bruto"])) / 100,
                      "total": t["total_bruto"] / 100, "codigo": o.descuento_codigo, "porcentaje": o.descuento_porcentaje, "descuento": t["descuento"] / 100,
                      "neto": t["total_cliente"] / 100, "comision": t["comision_neta"] / 100, "profesional_monto": t["profesional"] / 100, "tasa": tasa,
                      "base_bs": bs(fo.base_de(t["total_bruto"])), "iva_bs": bs(t["total_bruto"] - fo.base_de(t["total_bruto"])), "total_bs": bs(t["total_bruto"]),
                      "descuento_bs": bs(t["descuento"]), "neto_bs": bs(t["total_cliente"]), "comision_bs": bs(t["comision_neta"]),
                      "profesional_bs": bs(t["profesional"]), "metodo": fo.METODO_PAGO_TEXTO.get(o.pago_metodo or "", "—")})
    return {"desde": desde, "hasta": hasta, "filas": filas}


@router.get("/exportar-odoo")
def exportar_odoo(desde: str | None = None, hasta: str | None = None, user: User = Depends(ver_alguno), db: Session = Depends(get_db)):
    """Líneas de factura listas para importar en Odoo (Contabilidad › Facturas de cliente › Importar).
    Solo y exclusivamente las órdenes COMPLETADAS (y pagadas): las que siguen en proceso, las canceladas o con entrega
    fallida no llegan a Odoo. El periodo y la fecha de la factura son el día en que se completó el servicio.
    Una fila por concepto; el número fiscal queda vacío mientras no se defina quién lo emite."""
    desde, hasta = _rango(desde, hasta)
    filas = []
    q = select(Orden).where(Orden.es_prueba.is_(False), Orden.estado == "completado", Orden.completado_en.is_not(None),
                            Orden.pagado_en.is_not(None)).order_by(Orden.completado_en, Orden.id)
    for o in db.scalars(q):
        dia = dia_caracas(o.completado_en)
        if not desde <= dia <= hasta:
            continue
        f = fo.ficha(db, o)
        for i, x in enumerate(f["lineas"]):
            filas.append({"factura": f["factura"]["numero"] or f["factura"]["interno"], "referencia": o.codigo, "fecha": dia,
                          "cliente_ref": f["odoo"]["cliente_ref"], "cliente": f["cliente"]["nombre"], "cliente_vat": f["odoo"]["cliente_vat"],
                          "producto": x["odoo_producto"], "descripcion": x["concepto"], "cantidad": 1, "precio_con_iva": x["total"],
                          "impuesto": f["odoo"]["impuesto"], "moneda": "USD", "tasa": x["tasa"], "profesional_ref": f["odoo"]["profesional_ref"],
                          "comision_aha": x["comision"], "parte_profesional": x["profesional"], "primera": i == 0})
        if o.descuento_centavos:
            filas.append({"factura": f["factura"]["numero"] or f["factura"]["interno"], "referencia": o.codigo, "fecha": dia,
                          "cliente_ref": f["odoo"]["cliente_ref"], "cliente": f["cliente"]["nombre"], "cliente_vat": f["odoo"]["cliente_vat"],
                          "producto": fo.ODOO_PRODUCTO["descuento"], "descripcion": f"Descuento {o.descuento_codigo or ''} (lo asume AHA HOME)".strip(),
                          "cantidad": 1, "precio_con_iva": f"-{o.descuento_centavos / 100:.2f}", "impuesto": f["odoo"]["impuesto"], "moneda": "USD",
                          "tasa": o.pago_tasa, "profesional_ref": f["odoo"]["profesional_ref"], "comision_aha": f"-{fo.base_de(o.descuento_centavos) / 100:.2f}",
                          "parte_profesional": "0.00", "primera": False})
    return {"desde": desde, "hasta": hasta, "filas": filas}


@router.get("/medios-pago-liquidacion")
def medios_y_cuentas(user: User = Depends(ver), db: Session = Depends(get_db)):
    sembrar_medios(db)
    return {"medios": [{"id": m.id, "nombre": m.nombre, "moneda": m.moneda, "categoria": m.categoria} for m in db.scalars(select(MedioPago).where(MedioPago.activo.is_(True)))],
            "cuentas": [{"id": c.id, "nombre": c.nombre, "moneda": c.moneda, "banco": c.banco} for c in db.scalars(select(CuentaFinanciera).where(CuentaFinanciera.activo.is_(True)))],
            "tasa": _tasa(db)}
