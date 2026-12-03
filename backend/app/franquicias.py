"""Franquicias (cadenas aliadas) y sus tiendas. AHA HOME presta servicio a varias: ninguna va escrita en el sistema."""
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .models import Franquicia, Tienda


def nombre_limpio(x: str | None) -> str:
    return " ".join((x or "").split())


def obtener_o_crear(db: Session, nombre: str) -> Franquicia | None:
    """Busca la franquicia por nombre (sin importar mayúsculas) y, si no existe, la crea."""
    nombre = nombre_limpio(nombre)
    if not nombre:
        return None
    f = db.scalar(select(Franquicia).where(func.lower(Franquicia.nombre) == nombre.lower()))
    if not f:
        f = Franquicia(nombre=nombre)
        db.add(f)
        db.flush()
    return f


def sembrar(db: Session) -> int:
    """Las tiendas creadas antes de las franquicias quedan en una con la primera palabra de su nombre
    («Tienda X Los Ruices» → «Tienda»… se corrige desde el panel). Devuelve cuántas se asignaron."""
    n = 0
    for t in db.scalars(select(Tienda).where(Tienda.franquicia_id.is_(None))):
        palabra = (nombre_limpio(t.nombre).split() or ["Tiendas"])[0]
        t.franquicia_id = obtener_o_crear(db, palabra).id
        n += 1
    if n:
        db.commit()
    return n


def vista(db: Session, t: Tienda) -> dict:
    f = db.get(Franquicia, t.franquicia_id) if t.franquicia_id else None
    return {"id": t.id, "nombre": t.nombre, "zona": t.zona, "direccion": t.direccion, "franquicia_id": f.id if f else None, "franquicia": f.nombre if f else ""}
