"""Notificaciones push desde el panel (Diseño de la app › Notificaciones push): enviar ahora, programar y probar.

Cada campaña llega al teléfono de quienes tienen los avisos activados y queda en la bandeja (Avisos) de todos los
del perfil elegido. Las campañas respetan el horario silencioso del diseño publicado: lo que caería de noche se mueve
a la hora en que termina el silencio. Los avisos automáticos de las órdenes no se detienen de noche."""
import datetime as dt
import logging
import threading

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import config
from ..db import get_db
from ..deps import current_user
from ..models import CARACAS, Banner, CampanaPush, Notificacion, User, ahora
from ..notificar import EXPO_URL
from .interfaz import disenador, publicada

router = APIRouter(tags=["notificaciones push"])
log = logging.getLogger("ahahome.push")
ROLES = {"cliente": ("cliente",), "tecnico": ("tecnico", "ayudante"), "todos": ("cliente", "tecnico", "ayudante")}
DESTINOS = ("avisos", "inicio", "enlace")
TIPOS = ("aha", "aliado", "promo", "otro")  # mensaje de AHA HOME, publicidad de un aliado, código promocional, otro uso


def cuerpo(c: CampanaPush) -> str:
    """El texto que llega: con el código promocional y su vigencia al final, si los hay."""
    t = c.texto
    if c.codigo:
        t += f" Código: {c.codigo}"
        if c.vence:
            a, m, d = c.vence.split("-")
            t += f" (válido hasta el {d}/{m}/{a})"
        t += "."
    return t


def _min(h: str) -> int:
    return int(h[:2]) * 60 + int(h[3:])


def en_silencio(local: dt.datetime, s: dict) -> bool:
    if not s.get("activo"):
        return False
    m, a, b = local.hour * 60 + local.minute, _min(s["desde"]), _min(s["hasta"])
    return (a <= m < b) if a <= b else (m >= a or m < b)  # p. ej. 21:00 a 08:00 cruza la medianoche


def fuera_de_silencio(utc: dt.datetime, s: dict) -> dt.datetime:
    """Si el momento cae en el horario silencioso, lo mueve a cuando termina (hora de Caracas)."""
    local = utc + CARACAS
    if not en_silencio(local, s):
        return utc
    fin = local.replace(hour=_min(s["hasta"]) // 60, minute=_min(s["hasta"]) % 60, second=0, microsecond=0)
    if fin <= local:
        fin += dt.timedelta(days=1)
    return fin - CARACAS


def _destinatarios(db: Session, para: str) -> list[User]:
    return list(db.scalars(select(User).where(User.activo.is_(True), User.eliminado_en.is_(None), User.rol.in_(ROLES[para]))))


def _enviar_expo(mensajes: list[dict], cid: int | None) -> None:
    """Envía de a 100 (el límite de Expo) y anota cuántos teléfonos rechazaron el aviso."""
    malos = 0
    for i in range(0, len(mensajes), 100):
        try:
            r = httpx.post(EXPO_URL, json=mensajes[i:i + 100], timeout=20)
            malos += sum(1 for t in (r.json().get("data") or []) if isinstance(t, dict) and t.get("status") == "error")
        except Exception as e:  # nunca debe tumbar el servidor
            malos += len(mensajes[i:i + 100])
            log.warning("campaña push falló: %s", e)
    if cid and malos:
        from ..db import SessionLocal
        with SessionLocal() as db:
            c = db.get(CampanaPush, cid)
            if c:
                c.errores = malos
                db.commit()


def _mensaje(token: str, titulo: str, texto: str, data: dict, sonido: bool) -> dict:
    m = {"to": token, "title": titulo, "body": texto, "data": data, "channelId": "novedades"}
    if sonido:
        m["sound"] = "default"
    return m


def enviar(db: Session, c: CampanaPush) -> None:
    gente = _destinatarios(db, c.para)
    data = {"campana": c.id, "tipo": c.tipo, "destino": c.destino, "enlace": c.enlace, "codigo": c.codigo}
    sonido = publicada(db)["push"]["sonido"]
    texto, mensajes = cuerpo(c), []
    for u in gente:
        db.add(Notificacion(user_id=u.id, titulo=c.titulo[:120], texto=texto[:400], tipo="promo"))
        if u.push_token:
            mensajes.append(_mensaje(u.push_token, c.titulo, texto, data, sonido))
    c.personas, c.telefonos, c.estado, c.enviada_en = len(gente), len(mensajes), "enviada", ahora()
    db.commit()
    if config.PUSH_ENABLED and mensajes:
        threading.Thread(target=_enviar_expo, args=(mensajes, c.id), daemon=True).start()


def enviar_pendientes(db: Session) -> int:
    """Lo llama el servidor cada 30 segundos: envía las campañas programadas que ya llegaron a su hora."""
    n = 0
    s = publicada(db)["push"]["silencio"]
    for c in db.scalars(select(CampanaPush).where(CampanaPush.estado == "programada", CampanaPush.programada_para <= ahora())).all():
        movida = fuera_de_silencio(ahora(), s)  # el silencio pudo cambiar después de programarla
        if movida > ahora():
            c.programada_para, c.nota = movida, f"Movida a las {(movida + CARACAS):%H:%M} por el horario silencioso"
            db.commit()
            continue
        enviar(db, c)
        n += 1
    return n


def vista(c: CampanaPush, nombres: dict, aliados: dict) -> dict:
    return {"id": c.id, "tipo": c.tipo, "aliado_id": c.aliado_id, "aliado": aliados.get(c.aliado_id, ""), "codigo": c.codigo, "vence": c.vence,
            "cuerpo": cuerpo(c), "titulo": c.titulo, "texto": c.texto, "para": c.para, "destino": c.destino, "enlace": c.enlace,
            "programada_para": c.programada_para.isoformat() + "Z", "estado": c.estado, "personas": c.personas, "telefonos": c.telefonos,
            "errores": c.errores, "abiertas": c.abiertas, "nota": c.nota, "por": nombres.get(c.creado_por, "—"), "creado": c.creado.isoformat() + "Z",
            "enviada_en": c.enviada_en.isoformat() + "Z" if c.enviada_en else None}


def _resumen(db: Session) -> dict:
    cs = db.scalars(select(CampanaPush).order_by(CampanaPush.id.desc()).limit(40)).all()
    nombres = {u.id: u.nombre for u in db.scalars(select(User).where(User.id.in_({c.creado_por for c in cs if c.creado_por})))}
    us = db.scalars(select(User).where(User.activo.is_(True), User.eliminado_en.is_(None), User.rol.in_(ROLES["todos"]))).all()
    cuenta = lambda roles, tel: sum(1 for u in us if u.rol in roles and (u.push_token or not tel))
    aliados = {b.id: b.titulo for b in db.scalars(select(Banner).where(Banner.id.in_({c.aliado_id for c in cs if c.aliado_id})))}
    return {"campanas": [vista(c, nombres, aliados) for c in cs],
            "alcance": {k: {"personas": cuenta(r, False), "telefonos": cuenta(r, True)} for k, r in ROLES.items()}}


@router.get("/admin/push")
def ver(user: User = Depends(disenador), db: Session = Depends(get_db)):
    return _resumen(db)


class CampanaIn(BaseModel):
    tipo: str = "aha"
    aliado_id: int | None = None
    codigo: str = Field(default="", max_length=30)
    vence: str = Field(default="", max_length=10)
    titulo: str = Field(min_length=1, max_length=60)
    texto: str = Field(min_length=1, max_length=180)
    para: str = "cliente"
    destino: str = "avisos"
    enlace: str = Field(default="", max_length=300)
    cuando: str = ""  # vacío = ahora; si no, «AAAA-MM-DDTHH:MM» en hora de Caracas

    @field_validator("para")
    @classmethod
    def _para(cls, v):
        if v not in ROLES:
            raise ValueError("«para» debe ser cliente, tecnico o todos")
        return v

    @field_validator("tipo")
    @classmethod
    def _tipo(cls, v):
        if v not in TIPOS:
            raise ValueError("Tipo no válido")
        return v

    @field_validator("vence")
    @classmethod
    def _vence(cls, v):
        if v and not __import__("re").match(r"^\d{4}-\d{2}-\d{2}$", v):
            raise ValueError("La fecha debe ser AAAA-MM-DD")
        return v

    @field_validator("destino")
    @classmethod
    def _destino(cls, v):
        if v not in DESTINOS:
            raise ValueError("Destino no válido")
        return v


@router.post("/admin/push/campanas")
def crear(body: CampanaIn, user: User = Depends(disenador), db: Session = Depends(get_db)):
    titulo, texto, enlace = body.titulo.strip(), body.texto.strip(), body.enlace.strip()
    if not titulo or not texto:
        raise HTTPException(422, "Escribe el título y el texto")
    if body.destino == "enlace" and not enlace.startswith(("https://", "http://")):
        raise HTTPException(422, "El enlace debe empezar por https://")
    cuando = ahora()
    if body.cuando:
        try:
            cuando = dt.datetime.fromisoformat(body.cuando) - CARACAS
        except ValueError:
            raise HTTPException(422, "Fecha y hora no válidas")
        if cuando < ahora() - dt.timedelta(minutes=2):
            raise HTTPException(422, "Esa hora ya pasó")
    nota = ""
    movida = fuera_de_silencio(cuando, publicada(db)["push"]["silencio"])
    if movida != cuando:
        cuando, nota = movida, f"Movida a las {(movida + CARACAS):%H:%M} por el horario silencioso"
    aliado_id = None
    if body.tipo == "aliado":
        b = db.get(Banner, body.aliado_id) if body.aliado_id else None
        if not b or b.tipo != "aliado":
            raise HTTPException(422, "Elige el aliado (se crean en Banners y aliados)")
        aliado_id = b.id
    codigo = body.codigo.strip().upper() if body.tipo == "promo" else ""
    if body.tipo == "promo" and not codigo:
        raise HTTPException(422, "Escribe el código promocional")
    from .interfaz import aprobadores, puede_aprobar
    aprueba = puede_aprobar(user)
    c = CampanaPush(tipo=body.tipo, aliado_id=aliado_id, codigo=codigo, vence=body.vence if codigo else "", titulo=titulo, texto=texto, para=body.para, destino=body.destino, enlace=enlace if body.destino == "enlace" else "",
                    programada_para=cuando, nota=nota, creado_por=user.id, estado="programada" if aprueba else "por_aprobar")
    db.add(c)
    if not aprueba:  # Marketing la prepara; la envía quien aprueba (1.3.9)
        for a in aprobadores(db):
            db.add(Notificacion(user_id=a.id, titulo="Notificación push por aprobar", texto=f"{user.nombre} preparó «{titulo}»", tipo="alerta"))
    db.commit()
    if aprueba and c.programada_para <= ahora():
        enviar(db, c)
    return _resumen(db)


class Rechazo(BaseModel):
    motivo: str = ""


@router.post("/admin/push/campanas/{cid}/aprobar")
def aprobar_campana(cid: int, user: User = Depends(disenador), db: Session = Depends(get_db)):
    from .interfaz import puede_aprobar
    if not puede_aprobar(user):
        raise HTTPException(403, "No tienes permiso para: Aprobar y publicar el diseño de la app. Pídeselo al CEO.")
    c = db.get(CampanaPush, cid)
    if not c or c.estado != "por_aprobar":
        raise HTTPException(409, "Esa notificación no espera aprobación")
    c.estado = "programada"
    if c.creado_por and c.creado_por != user.id:
        db.add(Notificacion(user_id=c.creado_por, titulo="Notificación push aprobada", texto=f"«{c.titulo}» queda programada.", tipo="cuenta"))
    db.commit()
    if c.programada_para <= ahora():
        enviar(db, c)
    return _resumen(db)


@router.post("/admin/push/campanas/{cid}/rechazar")
def rechazar_campana(cid: int, body: Rechazo, user: User = Depends(disenador), db: Session = Depends(get_db)):
    from .interfaz import puede_aprobar
    if not puede_aprobar(user):
        raise HTTPException(403, "No tienes permiso para: Aprobar y publicar el diseño de la app. Pídeselo al CEO.")
    c = db.get(CampanaPush, cid)
    if not c or c.estado != "por_aprobar":
        raise HTTPException(409, "Esa notificación no espera aprobación")
    if not body.motivo.strip():
        raise HTTPException(422, "Escribe qué hay que cambiar")
    c.estado, c.nota = "rechazada", body.motivo.strip()[:120]
    if c.creado_por and c.creado_por != user.id:
        db.add(Notificacion(user_id=c.creado_por, titulo="Notificación push devuelta", texto=f"«{c.titulo}»: {c.nota}", tipo="alerta"))
    db.commit()
    return _resumen(db)


@router.post("/admin/push/campanas/{cid}/cancelar")
def cancelar(cid: int, user: User = Depends(disenador), db: Session = Depends(get_db)):
    c = db.get(CampanaPush, cid)
    if not c:
        raise HTTPException(404, "Campaña no encontrada")
    if c.estado not in ("programada", "por_aprobar"):
        raise HTTPException(409, "Solo se cancelan las que todavía no se envían")
    c.estado = "cancelada"
    db.commit()
    return _resumen(db)


class Prueba(BaseModel):
    titulo: str = Field(min_length=1, max_length=60)
    texto: str = Field(min_length=1, max_length=180)
    cedula: str = Field(default="", max_length=20)  # vacío = al teléfono de quien la pide


@router.post("/admin/push/prueba")
def prueba(body: Prueba, user: User = Depends(disenador), db: Session = Depends(get_db)):
    """A un solo teléfono (el tuyo o el de una cuenta de prueba): para ver cómo se ve antes de enviarla a todos."""
    quien = user
    if body.cedula.strip():
        ced = body.cedula.strip().upper().replace(".", "").replace("-", "")
        quien = db.scalar(select(User).where(User.cedula.in_((ced, ced.lstrip("VE"))), User.eliminado_en.is_(None)).limit(1))
        if not quien:
            raise HTTPException(404, "No hay ninguna cuenta con esa cédula")
    if not quien.push_token:
        raise HTTPException(409, ("Esa cuenta" if quien is not user else "Tu usuario") + " no tiene un teléfono con avisos activados. Hay que entrar una vez a la app AHA HOME con ella y aceptar los avisos.")
    if config.PUSH_ENABLED:
        msg = _mensaje(quien.push_token, "[Prueba] " + body.titulo.strip(), body.texto.strip(), {"destino": "avisos"}, True)
        threading.Thread(target=_enviar_expo, args=([msg], None), daemon=True).start()
    return {"ok": True}


@router.post("/notificaciones/campana/{cid}/abierta")
def abierta(cid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """La app avisa que tocaron la notificación: el panel muestra cuántas se abrieron (útil para medir a cada aliado)."""
    c = db.get(CampanaPush, cid)
    if c and c.estado == "enviada":
        c.abiertas += 1
        db.commit()
    return {"ok": True}
