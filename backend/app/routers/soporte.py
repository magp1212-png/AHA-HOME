"""Comunicación directa con AHA HOME (fusión con AHA HOGAR: «Soporte AHA HOGAR» del cliente y la línea directa
del técnico). Cada cliente, técnico o caja tiene su conversación con el centro de control, aparte de las órdenes."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import config
from ..db import get_db
from ..deps import current_user, permisos_de, require
from ..models import SoporteLectura, SoporteMensaje, Tecnico, Tienda, User
from ..notificar import notificar

router = APIRouter(tags=["soporte"])
PROPIOS = ("cliente", "tecnico", "ayudante", "agente")
CONTROL = ("tecnico_supervisor", "supervisor", "superadmin")
TEMAS = {"pedido": "Mi pedido", "fecha": "Cambio de fecha", "reclamo": "Reclamo", "pagos": "Pagos", "documentos": "Documentos",
         "app": "La app", "guardia": "Mi guardia", "emergencia": "Emergencia", "": ""}
ROL_TEXTO = {"cliente": "cliente", "tecnico": "técnico", "ayudante": "ayudante", "agente": "caja"}



def equipo_soporte(user: User = Depends(current_user)) -> User:
    """Centro de control, o alguien del panel (ventas, sistemas) con el permiso «Mensajería, reportes y reseñas»."""
    if user.rol in CONTROL or (user.rol in ("ventas", "sistemas") and "ver_soporte" in permisos_de(user)):
        return user
    raise HTTPException(403, "No tienes permiso para: Mensajería. Pídeselo al CEO.")


def equipo_resenas(user: User = Depends(current_user)) -> User:
    """Reseñas: el equipo de soporte, o Marketing (u otro del panel) con el permiso «Reseñas»."""
    if user.rol in CONTROL or (user.rol in ("ventas", "sistemas") and "ver_soporte" in permisos_de(user)):
        return user
    if (user.rol in ("marketing", "ventas", "sistemas", "finanzas", "contabilidad") or user.rol in CONTROL) and "ver_resenas" in permisos_de(user):
        return user
    raise HTTPException(403, "No tienes permiso para: Reseñas. Pídeselo al CEO.")


def _quien(db: Session, hilo: User) -> dict:
    """Con quién es la conversación y a qué perfil del panel lleva (cliente, profesional o la tienda de la caja)."""
    perfil, detalle = "", ""
    if hilo.rol == "cliente":
        perfil = f"cliente-{hilo.id}"
    elif hilo.rol in ("tecnico", "ayudante"):
        t = db.scalar(select(Tecnico).where(Tecnico.user_id == hilo.id))
        if t:
            perfil = f"profesional-{t.id}"
    elif hilo.rol == "agente" and hilo.tienda_id:
        t = db.get(Tienda, hilo.tienda_id)
        detalle = t.nombre if t else ""
        if t:
            perfil = f"empresa-{t.id}"  # la tienda es la empresa aliada en el panel
    return {"id": hilo.id, "rol_clave": hilo.rol, "perfil": perfil, "detalle": detalle}


def telefono_control(db: Session) -> str:
    if config.TELEFONO_CONTROL:
        return config.TELEFONO_CONTROL
    u = db.scalar(select(User).where(User.rol == "supervisor", User.activo.is_(True)).order_by(User.id))
    return u.telefono if u and u.telefono else ""


def mensaje_sistema(db: Session, hilo_id: int, texto: str, tema: str = "") -> None:
    db.add(SoporteMensaje(hilo_id=hilo_id, autor_id=None, texto=texto, tema=tema))


def _no_leidos(db: Session, hilo_id: int, user_id: int, de_otros: bool = True) -> int:
    lect = db.get(SoporteLectura, (hilo_id, user_id))
    q = select(func.count(SoporteMensaje.id)).where(SoporteMensaje.hilo_id == hilo_id, SoporteMensaje.id > (lect.ultimo_id if lect else 0))
    if de_otros:
        q = q.where((SoporteMensaje.autor_id != user_id) | SoporteMensaje.autor_id.is_(None))
    return db.scalar(q) or 0


def _marcar_leido(db: Session, hilo_id: int, user_id: int, ultimo: int) -> None:
    r = db.get(SoporteLectura, (hilo_id, user_id)) or SoporteLectura(hilo_id=hilo_id, user_id=user_id)
    r.ultimo_id = ultimo
    db.add(r)


def _vista_msg(db: Session, m: SoporteMensaje, yo: User) -> dict:
    autor = db.get(User, m.autor_id) if m.autor_id else None
    return {"id": m.id, "texto": m.texto, "foto": m.foto or None, "tema": m.tema, "tema_texto": TEMAS.get(m.tema, ""),
            "creado": m.creado.isoformat() + "Z", "mio": m.autor_id == yo.id, "sistema": m.autor_id is None,
            "autor": autor.nombre.split()[0] if autor else None, "control": bool(autor and autor.rol in CONTROL)}


def _hilo(db: Session, hilo: User, yo: User) -> dict:
    ms = db.scalars(select(SoporteMensaje).where(SoporteMensaje.hilo_id == hilo.id).order_by(SoporteMensaje.id)).all()
    if ms:
        _marcar_leido(db, hilo.id, yo.id, ms[-1].id)
        db.commit()
    equipo = yo.rol not in PROPIOS  # quien atiende desde el centro de control o el panel
    return {"hilo_id": hilo.id, "con": {"nombre": hilo.nombre, "rol": ROL_TEXTO.get(hilo.rol, hilo.rol), "telefono": hilo.telefono if equipo else None,
                                        **(_quien(db, hilo) if equipo else {})},
            "temas": {k: v for k, v in TEMAS.items() if k and (k not in ("guardia", "documentos") or hilo.rol != "cliente") and (k not in ("pedido", "fecha", "reclamo") or hilo.rol == "cliente")},
            "llamar": hilo.telefono if equipo else telefono_control(db),
            "mensajes": [_vista_msg(db, m, yo) for m in ms]}


class Nuevo(BaseModel):
    texto: str = Field(default="", max_length=1000)
    foto: str = Field(default="", max_length=200)
    tema: str = Field(default="", max_length=20)


def _crear(db: Session, hilo: User, autor: User, body: Nuevo) -> None:
    if not body.texto.strip() and not body.foto:
        raise HTTPException(422, "Escribe un mensaje o envía una foto")
    if body.tema not in TEMAS:
        raise HTTPException(422, "Tema no válido")
    m = SoporteMensaje(hilo_id=hilo.id, autor_id=autor.id, texto=body.texto.strip(), foto=body.foto, tema=body.tema)
    db.add(m)
    db.flush()
    _marcar_leido(db, hilo.id, autor.id, m.id)
    if autor.id == hilo.id:  # escribe el cliente o el técnico: avisa al centro de control
        titulo = ("🚨 EMERGENCIA de " if body.tema == "emergencia" else "Mensaje de soporte · ") + f"{ROL_TEXTO.get(hilo.rol, hilo.rol)} {hilo.nombre}"
        from ..avisos_soporte import avisar_soporte
        avisar_soporte(db, titulo, (body.texto.strip() or "📷 foto")[:200], tienda_id=hilo.tienda_id)
    else:
        notificar(db, hilo.id, "AHA HOME te respondió", (body.texto.strip() or "📷 foto")[:200])


@router.get("/soporte")
def mi_soporte(solo_resumen: bool = False, user: User = Depends(require(*PROPIOS)), db: Session = Depends(get_db)):
    if solo_resumen:
        return {"no_leidos": _no_leidos(db, user.id, user.id)}
    return _hilo(db, user, user)


@router.post("/soporte")
def escribir(body: Nuevo, user: User = Depends(require(*PROPIOS)), db: Session = Depends(get_db)):
    _crear(db, user, user, body)
    db.commit()
    return _hilo(db, user, user)


@router.get("/supervisor/soporte")
def bandeja(user: User = Depends(equipo_soporte), db: Session = Depends(get_db)):
    """Conversaciones de soporte: las emergencias sin leer primero, luego las más recientes."""
    ultimos = db.execute(select(SoporteMensaje.hilo_id, func.max(SoporteMensaje.id)).group_by(SoporteMensaje.hilo_id)).all()
    total = dict(db.execute(select(SoporteMensaje.hilo_id, func.count(SoporteMensaje.id)).group_by(SoporteMensaje.hilo_id)).all())
    filas = []
    for hilo_id, ult in ultimos:
        hilo = db.get(User, hilo_id)
        if not hilo or (user.rol == "tecnico_supervisor" and hilo.tienda_id and hilo.tienda_id != user.tienda_id):
            continue
        m = db.get(SoporteMensaje, ult)
        tema_ult = db.scalar(select(SoporteMensaje.tema).where(SoporteMensaje.hilo_id == hilo_id, SoporteMensaje.tema != "").order_by(SoporteMensaje.id.desc()).limit(1)) or ""
        nl = _no_leidos(db, hilo_id, user.id)
        filas.append({"hilo_id": hilo_id, "nombre": hilo.nombre, "rol": ROL_TEXTO.get(hilo.rol, hilo.rol), "tema": tema_ult, "tema_texto": TEMAS.get(tema_ult, ""),
                      "ultimo": m.texto or "📷 foto", "creado": m.creado.isoformat() + "Z", "no_leidos": nl,
                      "emergencia": tema_ult == "emergencia" and nl > 0, "telefono": hilo.telefono, "mensajes": total.get(hilo_id, 0),
                      "ultimo_mio": m.autor_id == user.id, "ultimo_de_equipo": bool(m.autor_id and m.autor_id != hilo_id), **_quien(db, hilo)})
    filas.sort(key=lambda f: (not f["emergencia"], f["no_leidos"] == 0, f["creado"]), reverse=False)
    filas.sort(key=lambda f: f["creado"], reverse=True)
    filas.sort(key=lambda f: (not f["emergencia"], f["no_leidos"] == 0))
    return filas


@router.get("/supervisor/soporte/{hilo_id}")
def ver_hilo(hilo_id: int, user: User = Depends(equipo_soporte), db: Session = Depends(get_db)):
    hilo = db.get(User, hilo_id)
    if not hilo or hilo.rol not in PROPIOS:
        raise HTTPException(404, "Conversación no encontrada")
    return _hilo(db, hilo, user)


@router.post("/supervisor/soporte/{hilo_id}")
def responder(hilo_id: int, body: Nuevo, user: User = Depends(equipo_soporte), db: Session = Depends(get_db)):
    hilo = db.get(User, hilo_id)
    if not hilo or hilo.rol not in PROPIOS:
        raise HTTPException(404, "Conversación no encontrada")
    _crear(db, hilo, user, body)
    db.commit()
    return _hilo(db, hilo, user)
