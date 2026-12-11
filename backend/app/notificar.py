"""Notificaciones: se guardan en la bandeja del usuario y se envían por push (Expo)."""
import logging
import re
import threading
import unicodedata

import httpx
from sqlalchemy.orm import Session

from . import config
from .models import Notificacion, User

log = logging.getLogger("ahahome.push")
EXPO_URL = "https://exp.host/--/api/v2/push/send"


def _enviar_push(token: str, titulo: str, texto: str, data: dict) -> None:
    try:
        httpx.post(EXPO_URL, json={"to": token, "title": titulo, "body": texto, "data": data, "sound": "default", "channelId": "ordenes"}, timeout=10)
    except httpx.HTTPError as e:  # nunca debe tumbar la operación principal
        log.warning("push falló: %s", e)


TIPOS = ("orden", "pago", "alerta", "promo", "cuenta", "equipo")
# Palabras del título (y del texto) que deciden el tipo, en este orden. Sin acentos y en minúsculas.
_REGLAS = (
    ("cuenta", ("contrasena", "clave", "tu cuenta", "documento", "vence", "bienvenid", "alta esta lista", "verificacion")),
    ("pago", ("propina", "pago recibido", "pagaste", "liquidacion", "ganancia", "transferimos", "reembolso", "cobro", "pagada", "pagado")),
    ("alerta", ("presupuesto", "pausa", "penalidad", "fallida", "cancelad", "incidencia", "rechaz", "inspeccion", "listo para instalar",
                "salir a instalar", "reprogram", "hora estimada", "reten", "ya no esta en tu ruta", "urgente")),
    ("equipo", ("sales con", "tu equipo", "cuadrilla", "ayudante", "guardia", "retiro a")),
)


def _plano(t: str) -> str:
    return unicodedata.normalize("NFKD", t or "").encode("ascii", "ignore").decode().lower()


def clasificar(titulo: str, texto: str = "") -> str:
    """Tipo de un aviso según sus palabras (para los avisos que no lo traen guardado)."""
    t, x = _plano(titulo), _plano(texto)
    if "codigo de cierre" in t or "tu codigo es" in x:
        return "orden"
    for tipo, palabras in _REGLAS:
        if any(p in t for p in palabras):
            return tipo
    for tipo, palabras in _REGLAS:
        if any(p in x for p in palabras):
            return tipo
    return "orden"


_CODIGO = re.compile(r"tu c[oó]digo es (\w+)", re.I)


def destacar(titulo: str, texto: str) -> tuple[bool, str]:
    """Avisos que la app muestra destacados (en azul marino): el código de cierre y «sal a instalar».
    Devuelve si va destacado y, para el código de cierre, el código para mostrarlo en dígitos grandes."""
    m = _CODIGO.search(texto or "")
    if m:
        return True, m[1]
    t = _plano(titulo) + " " + _plano(texto)
    return ("listo para instalar" in t or "salir a instalar" in t), ""


def notificar(db: Session, user_id: int | None, titulo: str, texto: str, orden_id: int | None = None, tipo: str = "") -> None:
    if not user_id:
        return
    db.add(Notificacion(user_id=user_id, titulo=titulo, texto=texto, orden_id=orden_id, tipo=tipo if tipo in TIPOS else clasificar(titulo, texto)))
    user = db.get(User, user_id)
    if config.PUSH_ENABLED and user and user.push_token:
        threading.Thread(target=_enviar_push, args=(user.push_token, titulo, texto, {"orden_id": orden_id}), daemon=True).start()
