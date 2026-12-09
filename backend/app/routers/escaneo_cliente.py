"""Compra en caja → app del cliente: el cliente escanea el QR de la caja (o escribe su código de 6 caracteres) con el botón
naranja de su app. Si hay una orden reciente de esa tienda con su teléfono o su cédula, la ve en su app y la aprueba o la
rechaza; la caja recibe el aviso. No hace falta que la caja la habilite: vale 48 horas desde que se creó, y después la caja
puede habilitarla 30 minutos más."""
import datetime as dt

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import config
from .. import ordenes as svc
from ..db import get_db
from ..deps import require
from ..models import Evento, Orden, Tienda, User, ahora
from ..notificar import notificar
from .ordenes import obtener
from .qr_tiendas import PREFIJO, buscar_token, token_de_codigo

router = APIRouter(tags=["escaneo-cliente"])
VIGENCIA = dt.timedelta(minutes=30)  # habilitación manual de la caja
VENTANA = dt.timedelta(hours=48)  # desde que se crea la orden, el cliente la puede escanear sin que la caja haga nada
CERRADAS = ("completado", "cancelado")


def _digitos(x: str | None) -> str:
    return "".join(c for c in (x or "") if c.isdigit())


def habilitada(o: Orden) -> bool:
    """La puede escanear el cliente: no está cerrada ni aprobada, y es reciente o la caja la habilitó hace poco."""
    if o.cliente_escaneo_en or o.estado in CERRADAS:
        return False
    if o.creado and ahora() - o.creado <= VENTANA:
        return True
    return bool(o.habilitada_cliente_en and ahora() - o.habilitada_cliente_en <= VIGENCIA)


def _vence(o: Orden) -> dt.datetime | None:
    opciones = [x for x in (o.creado + VENTANA if o.creado else None,
                            o.habilitada_cliente_en + VIGENCIA if o.habilitada_cliente_en else None) if x]
    return max(opciones) if opciones else None


def estado(o: Orden) -> dict:
    h = habilitada(o)
    return {"habilitada": h, "vence": _vence(o).isoformat() + "Z" if h and _vence(o) else None,
            "escaneada_en": o.cliente_escaneo_en.isoformat() + "Z" if o.cliente_escaneo_en else None,
            "rechazada_en": o.cliente_rechazo_en.isoformat() + "Z" if o.cliente_rechazo_en and not o.cliente_escaneo_en else None,
            "motivo_rechazo": o.cliente_rechazo_motivo if o.cliente_rechazo_en and not o.cliente_escaneo_en else ""}


@router.post("/ordenes/{orden_id}/habilitar-cliente")
def habilitar(orden_id: int, user: User = Depends(require("agente", "supervisor")), db: Session = Depends(get_db)):
    o = obtener(db, orden_id, user)
    if o.estado in ("completado", "cancelado"):
        raise HTTPException(409, "Esta orden ya está cerrada")
    if o.cliente_escaneo_en:
        raise HTTPException(409, "El cliente ya aprobó esta orden en su app")
    o.habilitada_cliente_en = ahora()
    db.add(Evento(orden_id=o.id, estado=o.estado, nota="Caja habilitó la orden 30 minutos más para que el cliente la escanee", actor_id=user.id))
    db.commit()
    return svc.vista(o, user.rol)


class Escaneo(BaseModel):
    qr: str = Field(min_length=3, max_length=200)


def tienda_del_qr(db: Session, qr: str, contar: bool = True) -> Tienda:
    """La tienda de un QR de caja escaneado o de su código manual (ABC-123)."""
    qr = qr.strip()
    if qr.upper().startswith("AHAHOME:"):
        raise HTTPException(422, "Ese es el QR de retiro de la orden: es para el almacén. Escanea el QR de la caja "
                                 "(está pegado en la caja o te lo muestran en la pantalla).")
    token = qr[len(PREFIJO):] if qr.startswith(PREFIJO) else token_de_codigo(db, qr)
    if not token:
        raise HTTPException(422, "Ese no es el QR ni el código de una caja AHA HOME. Escanea el QR de la caja o escribe "
                                 "el código de 6 letras y números que está debajo.")
    tienda = buscar_token(db, token) if contar else _sin_contar(db, token)
    if not tienda:
        raise HTTPException(404, "Este QR ya no está activo. Pide ayuda en la caja.")
    return tienda


def _sin_contar(db: Session, token: str) -> Tienda | None:
    from ..models import TiendaQR
    q = db.scalar(select(TiendaQR).where(TiendaQR.token == token))
    if q:
        return None if q.en_papelera else db.get(Tienda, q.tienda_id)
    return db.scalar(select(Tienda).where(Tienda.qr_token == token))


def candidatas(db: Session, tienda: Tienda, user: User) -> list[Orden]:
    """Las órdenes de esa tienda que el cliente puede recibir: recientes, sin aprobar y con su teléfono o su cédula."""
    desde = ahora() - VENTANA - VIGENCIA
    filtro = [Orden.tienda_id == tienda.id, Orden.cliente_escaneo_en.is_(None), Orden.estado.notin_(CERRADAS),
              (Orden.creado >= desde) | (Orden.habilitada_cliente_en >= desde)]
    # Las órdenes de una cuenta de prueba nacen marcadas «de prueba» (fuera de finanzas y estadísticas). Esa misma
    # cuenta sí debe poder recibirlas en su app; el resto de los clientes solo ve órdenes reales.
    if not config.es_cuenta_prueba(db, user.email, user.telefono):
        filtro.append(Orden.es_prueba.is_(False))
    ords = db.scalars(select(Orden).where(*filtro).order_by(Orden.id.desc())).all()
    tel, ced = _digitos(user.telefono), _digitos(user.cedula)
    return [o for o in ords if habilitada(o) and o.cliente_id in (None, user.id)
            and ((tel and _digitos(o.cliente_telefono) == tel) or (ced and _digitos(o.cliente_documento) == ced))]


def _ninguna(tienda: Tienda) -> HTTPException:
    return HTTPException(404, f"No hay una compra reciente a tu nombre en {tienda.nombre}. Pide en caja que revisen que tu "
                              "teléfono o tu cédula estén bien escritos en la orden.")


def _aprobar(db: Session, o: Orden, user: User) -> None:
    o.cliente_id, o.cliente_escaneo_en = user.id, ahora()
    o.cliente_rechazo_en, o.cliente_rechazo_motivo = None, ""
    db.add(Evento(orden_id=o.id, estado=o.estado, nota="El cliente escaneó el QR de la caja y aprobó la orden en su app", actor_id=user.id))
    notificar(db, o.agente_id, f"{o.codigo}: el cliente la aprobó", f"{o.cliente_nombre} ya tiene la orden en su app.", o.id)


@router.post("/cliente/caja/escanear")
def escanear_caja(body: Escaneo, user: User = Depends(require("cliente")), db: Session = Depends(get_db)):
    """Paso 1: el cliente escanea y ve sus órdenes de esa caja para aprobarlas o rechazarlas."""
    tienda = tienda_del_qr(db, body.qr)
    ords = candidatas(db, tienda, user)
    db.commit()  # guarda el conteo de escaneos del QR
    if not ords:
        raise _ninguna(tienda)
    return {"tienda": tienda.nombre, "ordenes": [svc.vista(o, "cliente") for o in ords]}


class Respuesta(BaseModel):
    qr: str = Field(min_length=3, max_length=200)
    orden_id: int
    acepta: bool
    motivo: str = Field(default="", max_length=300)


@router.post("/cliente/caja/responder")
def responder(body: Respuesta, user: User = Depends(require("cliente")), db: Session = Depends(get_db)):
    """Paso 2: aprueba (la orden queda en su app) o rechaza con el motivo (la caja lo ve y la corrige)."""
    tienda = tienda_del_qr(db, body.qr, contar=False)
    o = next((x for x in candidatas(db, tienda, user) if x.id == body.orden_id), None)
    if not o:
        raise _ninguna(tienda)
    if body.acepta:
        _aprobar(db, o, user)
    else:
        motivo = body.motivo.strip()
        if len(motivo) < 3:
            raise HTTPException(422, "Cuéntanos por qué la rechazas para que la caja la corrija")
        o.cliente_rechazo_en, o.cliente_rechazo_motivo = ahora(), motivo
        db.add(Evento(orden_id=o.id, estado=o.estado, nota=f"El cliente rechazó la orden en su app: {motivo}", actor_id=user.id))
        notificar(db, o.agente_id, f"{o.codigo}: el cliente la rechazó", motivo, o.id)
    db.commit()
    return {"id": o.id, "codigo": o.codigo, "tienda": tienda.nombre, "acepta": body.acepta}


@router.post("/cliente/escanear-tienda")
def escanear(body: Escaneo, user: User = Depends(require("cliente")), db: Session = Depends(get_db)):
    """Apps anteriores a 1.3.1: escanean y la compra más reciente queda aprobada de una vez."""
    tienda = tienda_del_qr(db, body.qr)
    ords = candidatas(db, tienda, user)
    if not ords:
        db.commit()
        raise _ninguna(tienda)
    _aprobar(db, ords[0], user)
    db.commit()
    return {"id": ords[0].id, "codigo": ords[0].codigo, "tienda": tienda.nombre}
