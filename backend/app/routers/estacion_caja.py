"""Estación de trabajo de la caja (computadora en www): resumen del día, clientes de la tienda y cierre de caja.

Todo queda limitado a la tienda del operador de caja. El cierre es a ciegas: la caja cuenta y escribe lo que tiene;
lo que esperaba el sistema solo se ve después de cerrar (así el conteo no se «acomoda» al número esperado).
Finanzas lo ve en su lista de cierres y es quien lo reabre si hace falta corregirlo.
"""
import datetime as dt
import re
import unicodedata

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import require
from ..models import (ESTADO_CANCELADO, ESTADO_TEXTO, TIPO_SERVICIO_TEXTO, CierreCaja, Franquicia, Orden, PrecioItem, Producto, Tienda, User,
                      VisitaRetiro, ahora, dia_caracas)
from ..franquicias import vista as vista_tienda
from .escaneo_cliente import _vence, habilitada
from .qr_tiendas import qr_de_tienda
from .finanzas_libro import _sistema, _vista_cierre

router = APIRouter(prefix="/caja", tags=["estación de caja"])
CERRADAS = ("completado", ESTADO_CANCELADO)


def _tienda(user: User, db: Session) -> Tienda:
    t = db.get(Tienda, user.tienda_id) if user.tienda_id else None
    if not t:
        raise HTTPException(409, "Elige primero en qué franquicia y tienda estás trabajando.")
    return t


def _plano(x: str | None) -> str:
    """Minúsculas y sin acentos, para buscar «jose» y encontrar «José»."""
    return "".join(c for c in unicodedata.normalize("NFD", (x or "").lower()) if unicodedata.category(c) != "Mn")


def _digitos(x: str | None) -> str:
    return re.sub(r"\D", "", x or "")


def _dinero(centavos: int) -> str:
    return f"{centavos / 100:.2f}"


def _fila(o: Orden) -> dict:
    return {"id": o.id, "codigo": o.codigo, "cliente": o.cliente_nombre, "telefono": o.cliente_telefono, "estado": o.estado,
            "estado_texto": ESTADO_TEXTO.get(o.estado, o.estado), "tipo_servicio_texto": TIPO_SERVICIO_TEXTO.get(o.tipo_servicio, o.tipo_servicio),
            "fecha": o.fecha, "franja": o.franja, "creado": o.creado.isoformat() + "Z"}


def _ordenes(db: Session, tienda_id: int, limite: int = 1000) -> list[Orden]:
    return list(db.scalars(select(Orden).where(Orden.tienda_id == tienda_id, Orden.es_prueba.is_(False))
                           .order_by(Orden.id.desc()).limit(limite)))


@router.get("/resumen")
def resumen(user: User = Depends(require("agente")), db: Session = Depends(get_db)):
    """Tablero de inicio de la caja: lo de hoy en un vistazo."""
    t = _tienda(user, db)
    hoy = dia_caracas()
    ords = _ordenes(db, t.id, 500)
    activas = [o for o in ords if o.estado not in CERRADAS]
    metodos = _sistema(db, t.id, hoy)
    cerrado = db.scalar(select(CierreCaja).where(CierreCaja.tienda_id == t.id, CierreCaja.dia == hoy, CierreCaja.abierto.is_(False)))
    esperando = [o for o in ords if habilitada(o) and not o.cliente_rechazo_en]
    rechazadas = [o for o in ords if habilitada(o) and o.cliente_rechazo_en]
    return {
        "dia": hoy, "tienda": t.nombre,
        "ordenes_hoy": sum(1 for o in ords if dia_caracas(o.creado) == hoy),
        "cobrado_hoy": {"usd": _dinero(sum(m["sistema"] for m in metodos if m["moneda"] == "USD")),
                        "bs": _dinero(sum(m["sistema"] for m in metodos if m["moneda"] == "Bs")),
                        "cobros": sum(m["cobros"] for m in metodos)},
        "citas_hoy": sum(1 for o in activas if o.fecha == hoy),
        "activas": len(activas),
        "sin_tecnico": sum(1 for o in activas if not o.tecnico_id),
        "retiros_pendientes": len(list(db.scalars(select(VisitaRetiro.id).where(VisitaRetiro.tienda_id == t.id, VisitaRetiro.estado == "pendiente")))),
        "esperando_escaneo": [_fila(o) | {"vence": _vence(o).isoformat() + "Z"} for o in esperando[:8]],
        "rechazadas_cliente": [_fila(o) | {"motivo": o.cliente_rechazo_motivo} for o in rechazadas],
        "qr_cliente": qr_de_tienda(db, t.id),
        "cierre": {"cerrado": bool(cerrado), "cuadra": cerrado.cuadra if cerrado else None},
        "ultimas": [_fila(o) for o in ords[:6]],
    }


@router.get("/clientes")
def clientes(q: str = "", user: User = Depends(require("agente")), db: Session = Depends(get_db)):
    """Clientes que han comprado en esta tienda, por nombre, teléfono o cédula, con sus órdenes."""
    t = _tienda(user, db)
    texto, num = _plano(q.strip()), _digitos(q)
    grupos: dict[str, dict] = {}
    for o in _ordenes(db, t.id):
        clave = _digitos(o.cliente_telefono) or f"orden-{o.id}"
        g = grupos.get(clave)
        if not g:
            g = grupos[clave] = {"telefono": o.cliente_telefono, "nombre": o.cliente_nombre, "documento": o.cliente_documento,
                                 "tiene_app": False, "ordenes": []}
        g["tiene_app"] = g["tiene_app"] or bool(o.cliente_id)
        g["documento"] = g["documento"] or o.cliente_documento
        g["ordenes"].append(_fila(o))
    lista = list(grupos.values())
    if texto:
        lista = [g for g in lista if texto in _plano(g["nombre"])
                 or (len(num) >= 3 and (num in _digitos(g["telefono"]) or num in _digitos(g["documento"])))
                 or any(texto in _plano(o["codigo"]) for o in g["ordenes"])]
    return [g | {"total": len(g["ordenes"]), "ultima": g["ordenes"][0]["creado"], "activas": sum(1 for o in g["ordenes"] if o["estado"] not in CERRADAS)}
            for g in lista[:50]]


@router.get("/cierre")
def ver_cierre(user: User = Depends(require("agente")), db: Session = Depends(get_db)):
    """Cierre de hoy. Antes de cerrar solo se ven los métodos y cuántos cobros hubo, no los montos esperados."""
    t = _tienda(user, db)
    hoy = dia_caracas()
    cerrado = db.scalar(select(CierreCaja).where(CierreCaja.tienda_id == t.id, CierreCaja.dia == hoy, CierreCaja.abierto.is_(False)))
    metodos = [{"metodo": m["metodo"], "texto": m["texto"], "moneda": m["moneda"], "cobros": m["cobros"]} for m in _sistema(db, t.id, hoy)]
    return {"dia": hoy, "tienda": t.nombre, "metodos": metodos, "cerrado": _vista_cierre(db, cerrado) if cerrado else None}


class CierreCajaIn(BaseModel):
    contado: dict[str, float]
    nota: str = Field(default="", max_length=300)


@router.post("/cierre")
def cerrar(body: CierreCajaIn, user: User = Depends(require("agente")), db: Session = Depends(get_db)):
    t = _tienda(user, db)
    hoy = dia_caracas()
    if db.scalar(select(CierreCaja).where(CierreCaja.tienda_id == t.id, CierreCaja.dia == hoy, CierreCaja.abierto.is_(False))):
        raise HTTPException(409, "La caja de hoy ya está cerrada. Si hay que corregirla, pídele a Finanzas que la reabra.")
    if any(v is None or v < 0 for v in body.contado.values()):
        raise HTTPException(422, "Los montos contados no pueden ser negativos")
    detalle = []
    for x in _sistema(db, t.id, hoy):
        contado = round(float(body.contado.get(x["metodo"], 0) or 0) * 100)
        detalle.append(x | {"contado": contado, "diferencia": contado - x["sistema"]})
    cuadra = all(x["diferencia"] == 0 for x in detalle)
    if not cuadra and len(body.nota.strip()) < 3:
        # Se devuelve sin guardar para que la caja revise su conteo y, si sigue igual, explique la diferencia
        raise HTTPException(422, "El conteo no cuadra con lo cobrado en el sistema. Revisa lo contado; si está bien, escribe una nota que explique la diferencia.")
    for viejo in db.scalars(select(CierreCaja).where(CierreCaja.tienda_id == t.id, CierreCaja.dia == hoy)):
        db.delete(viejo)
    c = CierreCaja(tienda_id=t.id, dia=hoy, detalle=detalle, cuadra=cuadra, nota=body.nota.strip(), cerrado_por=user.id)
    db.add(c)
    db.commit()
    return _vista_cierre(db, c)


# ---------- Turno: dónde está trabajando la caja ----------

@router.get("/tiendas")
def tiendas_para_elegir(user: User = Depends(require("agente")), db: Session = Depends(get_db)):
    """Franquicias activas con sus tiendas, para la caja sin tienda fija."""
    ts = db.scalars(select(Tienda).where(Tienda.eliminada_en.is_(None)).order_by(Tienda.nombre)).all()
    fs = db.scalars(select(Franquicia).where(Franquicia.activa.is_(True)).order_by(Franquicia.nombre)).all()
    return [{"id": f.id, "nombre": f.nombre, "tiendas": [vista_tienda(db, t) for t in ts if t.franquicia_id == f.id]} for f in fs
            if any(t.franquicia_id == f.id for t in ts)]


class Turno(BaseModel):
    tienda_id: int


@router.post("/turno")
def elegir_tienda(body: Turno, user: User = Depends(require("agente")), db: Session = Depends(get_db)):
    if user.tienda_id and not user.turno_en:
        raise HTTPException(409, "Tu tienda la asignó el panel. Si cambiaste de tienda, pídeselo al superadministrador.")
    t = db.get(Tienda, body.tienda_id)
    if not t or t.eliminada_en:
        raise HTTPException(404, "Tienda no encontrada")
    f = db.get(Franquicia, t.franquicia_id) if t.franquicia_id else None
    if f and not f.activa:
        raise HTTPException(422, "Esa franquicia no está activa")
    user.tienda_id, user.turno_en = t.id, ahora()
    db.commit()
    return vista_tienda(db, t)


# ---------- Catálogo de productos ----------

@router.get("/productos")
def productos(q: str = "", categoria: str = "", limite: int = 60, user: User = Depends(require("agente")), db: Session = Depends(get_db)):
    """Busca en el catálogo por marca, modelo o descripción (sin acentos; todas las palabras deben estar)."""
    from .catalogo import sembrar, vista
    sembrar(db)
    palabras = _plano(q).split()
    precios = {i.id: i for i in db.scalars(select(PrecioItem))}
    out = []
    for p in db.scalars(select(Producto).where(Producto.activo.is_(True)).order_by(Producto.categoria, Producto.marca, Producto.modelo)):
        if categoria and p.categoria != categoria:
            continue
        if all(w in _plano(f"{p.categoria} {p.marca} {p.modelo} {p.nombre}") for w in palabras):
            out.append(vista(p, precios))
            if len(out) >= min(max(limite, 1), 500):
                break
    return out


@router.get("/productos/categorias")
def categorias(user: User = Depends(require("agente")), db: Session = Depends(get_db)):
    from collections import Counter
    from .catalogo import sembrar
    sembrar(db)
    c = Counter(db.scalars(select(Producto.categoria).where(Producto.activo.is_(True))))
    return [{"categoria": k, "productos": n} for k, n in sorted(c.items())]
