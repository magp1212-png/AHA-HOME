"""Compra en caja → app del cliente: la caja crea la orden y la habilita; el cliente escanea el QR de la caja con el botón
naranja de su app y la compra queda en su cuenta. Solo se entrega si el teléfono o la cédula de la orden son los del cliente."""
import datetime as dt

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import ordenes as svc
from ..db import get_db
from ..deps import require
from ..models import Evento, Orden, User, ahora
from .ordenes import obtener
from .qr_tiendas import PREFIJO, buscar_token

router = APIRouter(tags=["escaneo-cliente"])
VIGENCIA = dt.timedelta(minutes=30)


def _digitos(x: str | None) -> str:
    return "".join(c for c in (x or "") if c.isdigit())


def habilitada(o: Orden) -> bool:
    return bool(o.habilitada_cliente_en and not o.cliente_escaneo_en and ahora() - o.habilitada_cliente_en <= VIGENCIA)


def estado(o: Orden) -> dict:
    vence = o.habilitada_cliente_en + VIGENCIA if o.habilitada_cliente_en else None
    return {"habilitada": habilitada(o), "vence": vence.isoformat() + "Z" if vence and habilitada(o) else None,
            "escaneada_en": o.cliente_escaneo_en.isoformat() + "Z" if o.cliente_escaneo_en else None}


@router.post("/ordenes/{orden_id}/habilitar-cliente")
def habilitar(orden_id: int, user: User = Depends(require("agente", "supervisor")), db: Session = Depends(get_db)):
    o = obtener(db, orden_id, user)
    if o.estado in ("completado", "cancelado"):
        raise HTTPException(409, "Esta orden ya está cerrada")
    if o.cliente_escaneo_en:
        raise HTTPException(409, "El cliente ya escaneó esta compra")
    o.habilitada_cliente_en = ahora()
    db.add(Evento(orden_id=o.id, estado=o.estado, nota="Caja habilitó la compra para que el cliente la escanee", actor_id=user.id))
    db.commit()
    return svc.vista(o, user.rol)


class Escaneo(BaseModel):
    qr: str = Field(min_length=3, max_length=200)


@router.post("/cliente/escanear-tienda")
def escanear(body: Escaneo, user: User = Depends(require("cliente")), db: Session = Depends(get_db)):
    qr = body.qr.strip()
    if not qr.startswith(PREFIJO):
        raise HTTPException(422, "Ese no es el QR de una caja AHA HOME. Escanea el que está pegado en la caja.")
    tienda = buscar_token(db, qr[len(PREFIJO):])
    if not tienda:
        raise HTTPException(404, "Este QR ya no está activo. Pide ayuda en la caja.")
    desde = ahora() - VIGENCIA
    candidatas = db.scalars(select(Orden).where(Orden.tienda_id == tienda.id, Orden.habilitada_cliente_en >= desde,
                                                Orden.cliente_escaneo_en.is_(None), Orden.estado.notin_(("completado", "cancelado")))
                            .order_by(Orden.habilitada_cliente_en.desc())).all()
    tel, ced = _digitos(user.telefono), _digitos(user.cedula)
    mia = next((o for o in candidatas if (o.cliente_id in (None, user.id))
                and ((tel and _digitos(o.cliente_telefono) == tel) or (ced and _digitos(o.cliente_documento) == ced))), None)
    if not mia:
        db.commit()  # guarda el conteo de escaneos del QR
        raise HTTPException(404, f"No hay una compra habilitada a tu nombre en {tienda.nombre}. Pide en caja que la habiliten "
                                 "y que revisen que tu teléfono o tu cédula estén bien escritos en la orden.")
    mia.cliente_id, mia.cliente_escaneo_en = user.id, ahora()
    db.add(Evento(orden_id=mia.id, estado=mia.estado, nota="El cliente escaneó el QR de la caja y recibió la compra en su app", actor_id=user.id))
    db.commit()
    return {"id": mia.id, "codigo": mia.codigo, "tienda": tienda.nombre}
