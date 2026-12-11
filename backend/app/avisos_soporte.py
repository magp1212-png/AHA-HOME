"""Avisos del Centro de soporte (1.3.9): los reciben quienes tienen el módulo a su cargo, es decir, el permiso
«Mensajería, reportes y reseñas» (ver_soporte) que les da el CEO. El técnico supervisor sigue recibiendo los de
los profesionales de su tienda, como antes."""
from sqlalchemy import select
from sqlalchemy.orm import Session

from .deps import permisos_de
from .models import User
from .notificar import notificar

ROLES_PANEL = ("superadmin", "supervisor", "ventas", "sistemas", "tecnico_supervisor", "marketing", "finanzas", "contabilidad")


def responsables(db: Session, tienda_id: int | None = None) -> list[User]:
    gente = []
    for u in db.scalars(select(User).where(User.activo.is_(True), User.rol.in_(ROLES_PANEL))):
        if u.rol == "tecnico_supervisor":
            if tienda_id and u.tienda_id == tienda_id:
                gente.append(u)
        elif "ver_soporte" in permisos_de(u):
            gente.append(u)
    return gente


def avisar_soporte(db: Session, titulo: str, texto: str, orden_id: int | None = None, tienda_id: int | None = None) -> int:
    gente = responsables(db, tienda_id)
    for u in gente:
        notificar(db, u.id, titulo, texto, orden_id, tipo="alerta")
    return len(gente)
