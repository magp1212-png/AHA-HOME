"""Dos monedas: dólares y bolívares a la tasa oficial del BCV del día (la trae sola el sistema o la carga el superadmin)."""
import datetime as dt

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import current_user, exigir_permiso, require
from ..models import METODO_PAGO_TEXTO, TasaCambio, User, moneda_de

router = APIRouter(tags=["tasa"])


def tasa_vigente(db: Session) -> TasaCambio | None:
    return db.scalar(select(TasaCambio).where(TasaCambio.estado == "vigente").order_by(TasaCambio.id.desc()).limit(1))


def vista_tasa(t: TasaCambio | None) -> dict:
    if not t:
        return {"bs_por_usd": None, "fecha": None, "fuente": "BCV"}
    return {"bs_por_usd": f"{t.bs_por_usd:.2f}", "fecha": t.fecha, "fuente": t.fuente}


def bs(usd_centavos: int, tasa: float) -> str:
    return f"{round(usd_centavos * tasa) / 100:.2f}"


def cobro(db: Session, metodo: str) -> tuple[str, float]:
    """Moneda y tasa que se guardan al registrar un pago. En bolívares hace falta la tasa del día."""
    moneda = moneda_de(metodo)
    t = tasa_vigente(db)
    if moneda == "Bs" and not t:
        raise HTTPException(422, "Falta la tasa oficial del día: el superadmin debe cargarla para cobrar en bolívares")
    return moneda, (t.bs_por_usd if t else 0.0)


def info_pago(metodo: str | None, usd_centavos: int, moneda: str, tasa: float) -> dict:
    """Cómo se pagó: método, moneda, monto en la moneda cobrada y su equivalente."""
    moneda = moneda or moneda_de(metodo)
    usd = f"{usd_centavos / 100:.2f}"
    return {"metodo": metodo, "metodo_texto": METODO_PAGO_TEXTO.get(metodo or "", ""), "moneda": moneda,
            "monto_usd": usd, "monto_bs": bs(usd_centavos, tasa) if tasa else None, "tasa": f"{tasa:.2f}" if tasa else None,
            "cobrado": (f"Bs {bs(usd_centavos, tasa)}" if moneda == "Bs" and tasa else f"USD {usd}") if metodo else None}


class TasaIn(BaseModel):
    bs_por_usd: float = Field(gt=0, lt=10_000_000)
    fecha: dt.date | None = None


@router.get("/tasa")
def ver_tasa(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return vista_tasa(tasa_vigente(db))


# Tasa BCV (1.3.9): superadmin, Finanzas y Contabilidad. Verla pide «Tasa BCV»; cargarla o cambiarla, «Cargar la tasa BCV».
def _ve_tasa(user: User = Depends(require("superadmin", "finanzas", "contabilidad"))) -> User:
    exigir_permiso(user, "ver_tasa")
    return user


def _carga_tasa(user: User = Depends(_ve_tasa)) -> User:
    exigir_permiso(user, "tasa")
    return user


@router.put("/admin/tasa")
def cargar_tasa(body: TasaIn, user: User = Depends(_carga_tasa), db: Session = Depends(get_db)):
    t = TasaCambio(bs_por_usd=round(body.bs_por_usd, 4), fecha=(body.fecha or dt.date.today()).isoformat(), creado_por=user.id)
    db.add(t)
    db.commit()
    return vista_tasa(t)


@router.get("/admin/tasas")
def historial(user: User = Depends(_ve_tasa), db: Session = Depends(get_db)):
    usuarios = {}
    def quien(t):
        if not t.creado_por:
            return "Automática"
        if t.creado_por not in usuarios:
            usuarios[t.creado_por] = db.get(User, t.creado_por)
        u = usuarios[t.creado_por]
        return u.nombre if u else "—"
    return [vista_tasa(t) | {"id": t.id, "estado": t.estado, "creado": t.creado.isoformat() + "Z", "por": quien(t)}
            for t in db.scalars(select(TasaCambio).order_by(TasaCambio.id.desc()).limit(30))]


@router.get("/admin/tasa/automatica")
def ver_automatica(user: User = Depends(_ve_tasa), db: Session = Depends(get_db)):
    from .. import bcv
    e = bcv.estado(db)
    pend = db.scalar(select(TasaCambio).where(TasaCambio.estado == "por_confirmar").order_by(TasaCambio.id.desc()).limit(1))
    return {"activa": e.get("activa", True), "horas": ["4:30 p. m.", "8:00 a. m."], "ultimo_intento": e.get("ultimo_intento"),
            "ok": e.get("ok"), "error": e.get("error", ""), "ultima_leida": e.get("ultima_leida"), "ultima_fecha": e.get("ultima_fecha"),
            "por_confirmar": (vista_tasa(pend) | {"id": pend.id}) if pend else None, "vigente": vista_tasa(tasa_vigente(db))}


class Automatica(BaseModel):
    activa: bool


@router.put("/admin/tasa/automatica")
def cambiar_automatica(body: Automatica, user: User = Depends(_carga_tasa), db: Session = Depends(get_db)):
    from .. import bcv
    bcv._guardar_estado(db, activa=body.activa)
    db.commit()
    return ver_automatica(user, db)


@router.post("/admin/tasa/traer")
def traer_ahora(user: User = Depends(_carga_tasa), db: Session = Depends(get_db)):
    """Botón «Traer del BCV ahora»."""
    exigir_permiso(user, "tasa")
    from .. import bcv
    return bcv.traer(db) | {"estado": ver_automatica(user, db)}


@router.post("/admin/tasa/{tasa_id}/confirmar")
def confirmar(tasa_id: int, user: User = Depends(_carga_tasa), db: Session = Depends(get_db)):
    t = db.get(TasaCambio, tasa_id)
    if not t or t.estado != "por_confirmar":
        raise HTTPException(404, "No hay una tasa por confirmar con ese número")
    t.estado, t.creado_por = "vigente", user.id
    db.commit()
    return vista_tasa(t)


@router.post("/admin/tasa/{tasa_id}/descartar")
def descartar(tasa_id: int, user: User = Depends(_carga_tasa), db: Session = Depends(get_db)):
    t = db.get(TasaCambio, tasa_id)
    if not t or t.estado != "por_confirmar":
        raise HTTPException(404, "No hay una tasa por confirmar con ese número")
    t.estado = "descartada"
    db.commit()
    return {"ok": True}
