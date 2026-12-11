"""Catálogo de productos (categoría, marca y modelo) para la caja. Lo administra el panel (permiso «precios»):
se carga a mano, pegando desde Excel o subiendo un CSV, y aprueba lo que la caja propone al escribir un producto que no estaba.
Cada producto se enlaza con su línea de la tabla de precios, así la caja cobra sola al elegirlo."""
import csv
import io
import re
import unicodedata

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import exigir_permiso, require
from ..models import PrecioItem, Producto, User
from .precios import crear_por_defecto

router = APIRouter(tags=["catálogo"])
_ADMIN = require("superadmin")

# Base inicial: las marcas que se venden en Venezuela por tipo de artículo, sin modelos (los modelos llegan con la lista de cada franquicia).
MARCAS = {
    "nevera": ["Samsung", "LG", "Whirlpool", "Mabe", "Frigilux", "Electrolux", "Premium", "Haier", "Midea", "Oster", "Daewoo", "Hisense"],
    "nevera_side": ["Samsung", "LG", "Whirlpool", "Mabe", "Electrolux", "Haier", "Hisense"],
    "congelador": ["Frigilux", "Premium", "Electrolux", "Mabe", "Midea", "Haier", "Whirlpool"],
    "aire_12000": ["LG", "Samsung", "Midea", "Gree", "Carrier", "Daewoo", "Premium", "Frigilux", "Hisense", "TCL", "Electrolux"],
    "aire_18000": ["LG", "Samsung", "Midea", "Gree", "Carrier", "Daewoo", "Premium", "Frigilux", "Hisense", "TCL", "Electrolux"],
    "aire_24000": ["LG", "Samsung", "Midea", "Gree", "Carrier", "Daewoo", "Premium", "Hisense", "TCL"],
    "lavadora": ["Samsung", "LG", "Whirlpool", "Mabe", "Electrolux", "Frigilux", "Premium", "Midea", "Haier", "Drija"],
    "secadora": ["Samsung", "LG", "Whirlpool", "Mabe", "Electrolux", "Frigilux"],
    "morochas": ["Samsung", "LG", "Whirlpool", "Mabe", "Electrolux"],
    "lavavajillas": ["Samsung", "LG", "Whirlpool", "Electrolux", "Mabe"],
    "tope_cocina": ["Mabe", "Whirlpool", "Electrolux", "Frigilux", "Premium", "Oster", "Haceb"],
    "cocina": ["Mabe", "Whirlpool", "Electrolux", "Frigilux", "Premium", "Haceb", "Drija"],
    "horno_empotrable": ["Mabe", "Whirlpool", "Electrolux", "Frigilux"],
    "campana": ["Mabe", "Whirlpool", "Electrolux", "Frigilux", "Premium"],
    "microondas": ["Samsung", "LG", "Whirlpool", "Oster", "Panasonic", "Premium", "Midea"],
    "calentador": ["Ariston", "Rheem", "Frigilux", "Premium", "Mabe"],
    "dispensador": ["Frigilux", "Premium", "Oster", "Midea"],
}


def plano(x: str | None) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", (x or "").lower()) if unicodedata.category(c) != "Mn")


def limpio(x: str | None, n: int) -> str:
    return " ".join((x or "").split())[:n]


def sembrar(db: Session) -> None:
    """La primera vez, el catálogo arranca con las marcas de cada artículo de la tabla de precios."""
    if db.scalar(select(func.count(Producto.id))):
        return
    crear_por_defecto(db)
    for it in db.scalars(select(PrecioItem)):
        for m in MARCAS.get(it.clave, []):
            db.add(Producto(categoria=it.categoria, marca=m, modelo="", nombre=it.nombre, precio_item_id=it.id))
    db.commit()


def buscar_igual(db: Session, marca: str, modelo: str) -> Producto | None:
    return db.scalar(select(Producto).where(func.lower(Producto.marca) == marca.lower(), func.lower(Producto.modelo) == modelo.lower()))


def proponer(db: Session, user: User, marca: str, modelo: str, nombre: str, item: PrecioItem | None) -> Producto | None:
    """La caja escribió a mano un producto que no está: queda propuesto para que el panel lo apruebe."""
    marca, modelo = limpio(marca, 60), limpio(modelo, 80)
    if not marca or not modelo or buscar_igual(db, marca, modelo):
        return None
    p = Producto(categoria=item.categoria if item else "Otros", marca=marca, modelo=modelo, nombre=limpio(nombre, 140) or (item.nombre if item else ""),
                 precio_item_id=item.id if item else None, activo=False, propuesto=True, propuesto_por=user.id)
    db.add(p)
    return p


def vista(p: Producto, precios: dict[int, PrecioItem], db: Session | None = None) -> dict:
    it = precios.get(p.precio_item_id) if p.precio_item_id else None
    quien = db.get(User, p.propuesto_por).nombre if db and p.propuesto_por and db.get(User, p.propuesto_por) else None
    return {"id": p.id, "categoria": p.categoria, "marca": p.marca, "modelo": p.modelo, "nombre": p.nombre, "precio_id": p.precio_item_id,
            "precio_nombre": it.nombre if it else None, "foto": p.foto or None, "activo": p.activo, "propuesto": p.propuesto, "propuesto_por": quien,
            "creado": p.creado.isoformat() + "Z" if p.creado else None}


@router.get("/admin/productos")
def listar(q: str = "", estado: str = "activos", user: User = Depends(_ADMIN), db: Session = Depends(get_db)):
    exigir_permiso(user, "precios")
    sembrar(db)
    precios = {i.id: i for i in db.scalars(select(PrecioItem))}
    palabras = plano(q).split()
    todos = db.scalars(select(Producto).order_by(Producto.categoria, Producto.marca, Producto.modelo)).all()
    filas = [p for p in todos if (estado == "todos" or (estado == "propuestos" and p.propuesto) or (estado == "activos" and p.activo and not p.propuesto)
                                  or (estado == "inactivos" and not p.activo and not p.propuesto))
             and all(w in plano(f"{p.categoria} {p.marca} {p.modelo} {p.nombre}") for w in palabras)]
    return {"total": len(filas), "propuestos": sum(1 for p in todos if p.propuesto), "activos": sum(1 for p in todos if p.activo and not p.propuesto),
            "productos": [vista(p, precios, db) for p in filas[:500]],
            "articulos": [{"id": i.id, "nombre": i.nombre, "categoria": i.categoria} for i in precios.values() if i.activo]}


class ProductoIn(BaseModel):
    categoria: str = Field(default="", max_length=40)
    marca: str = Field(min_length=1, max_length=60)
    modelo: str = Field(default="", max_length=80)
    nombre: str = Field(default="", max_length=140)
    precio_id: int | None = None
    activo: bool = True


def _aplicar(db: Session, p: Producto, body: ProductoIn) -> None:
    it = db.get(PrecioItem, body.precio_id) if body.precio_id else None
    if body.precio_id and not it:
        raise HTTPException(422, "Ese artículo no está en la tabla de precios")
    p.marca, p.modelo, p.nombre = limpio(body.marca, 60), limpio(body.modelo, 80), limpio(body.nombre, 140) or (it.nombre if it else "")
    p.categoria = limpio(body.categoria, 40) or (it.categoria if it else "Otros")
    p.precio_item_id, p.activo = (it.id if it else None), body.activo


@router.post("/admin/productos")
def crear(body: ProductoIn, user: User = Depends(_ADMIN), db: Session = Depends(get_db)):
    exigir_permiso(user, "precios")
    if body.modelo.strip() and buscar_igual(db, body.marca.strip(), body.modelo.strip()):
        raise HTTPException(409, "Ese modelo de esa marca ya está en el catálogo")
    p = Producto(marca="")
    _aplicar(db, p, body)
    db.add(p)
    db.commit()
    return vista(p, {i.id: i for i in db.scalars(select(PrecioItem))})


@router.put("/admin/productos/{pid}")
def editar(pid: int, body: ProductoIn, user: User = Depends(_ADMIN), db: Session = Depends(get_db)):
    exigir_permiso(user, "precios")
    p = db.get(Producto, pid)
    if not p:
        raise HTTPException(404, "Producto no encontrado")
    otro = buscar_igual(db, body.marca.strip(), body.modelo.strip()) if body.modelo.strip() else None
    if otro and otro.id != p.id:
        raise HTTPException(409, "Ese modelo de esa marca ya está en el catálogo")
    _aplicar(db, p, body)
    p.propuesto = False  # editarlo desde el panel lo aprueba
    db.commit()
    return vista(p, {i.id: i for i in db.scalars(select(PrecioItem))})


class FotoIn(BaseModel):
    foto: str = Field(default="", max_length=200)  # vacío = quitar la foto


@router.put("/admin/productos/{pid}/foto")
def foto(pid: int, body: FotoIn, user: User = Depends(_ADMIN), db: Session = Depends(get_db)):
    """La foto del producto se carga solo desde el panel: la caja ya no toma fotos al crear la orden."""
    exigir_permiso(user, "precios")
    p = db.get(Producto, pid)
    if not p:
        raise HTTPException(404, "Producto no encontrado")
    if body.foto and not body.foto.startswith("/archivos/"):
        raise HTTPException(422, "Sube la foto desde el panel")
    p.foto = body.foto
    db.commit()
    return vista(p, {i.id: i for i in db.scalars(select(PrecioItem))})


@router.post("/admin/productos/{pid}/aprobar")
def aprobar(pid: int, user: User = Depends(_ADMIN), db: Session = Depends(get_db)):
    exigir_permiso(user, "precios")
    p = db.get(Producto, pid)
    if not p:
        raise HTTPException(404, "Producto no encontrado")
    p.propuesto, p.activo = False, True
    db.commit()
    return vista(p, {i.id: i for i in db.scalars(select(PrecioItem))})


@router.delete("/admin/productos/{pid}")
def quitar(pid: int, user: User = Depends(_ADMIN), db: Session = Depends(get_db)):
    """Un propuesto se descarta; uno del catálogo queda inactivo (las órdenes ya hechas guardan su marca y modelo)."""
    exigir_permiso(user, "precios")
    p = db.get(Producto, pid)
    if not p:
        raise HTTPException(404, "Producto no encontrado")
    if p.propuesto:
        db.delete(p)
    else:
        p.activo = False
    db.commit()
    return {"ok": True}


class Importar(BaseModel):
    texto: str = Field(min_length=3, max_length=3_000_000)


COLUMNAS = {"categoria": "categoria", "categoría": "categoria", "marca": "marca", "modelo": "modelo", "nombre": "nombre", "descripcion": "nombre",
            "descripción": "nombre", "producto": "nombre", "articulo": "articulo", "artículo": "articulo", "precio": "articulo", "tipo": "articulo"}


@router.post("/admin/productos/importar")
def importar(body: Importar, user: User = Depends(_ADMIN), db: Session = Depends(get_db)):
    """Carga una lista copiada de Excel (columnas separadas por tabulador) o un CSV (coma o punto y coma).
    La primera fila dice las columnas: Categoría, Marca, Modelo, Descripción y, opcional, Artículo (la línea de la tabla de precios).
    Si la marca y el modelo ya están, se actualiza; si no, se agrega."""
    exigir_permiso(user, "precios")
    sembrar(db)
    texto = body.texto.lstrip("﻿")
    primera = texto.splitlines()[0] if texto.splitlines() else ""
    sep = "\t" if "\t" in primera else (";" if primera.count(";") >= primera.count(",") else ",")
    filas = list(csv.reader(io.StringIO(texto), delimiter=sep))
    if len(filas) < 2:
        raise HTTPException(422, "La lista no tiene filas: la primera fila son los títulos (Categoría, Marca, Modelo, Descripción) y luego un producto por fila")
    cab = [COLUMNAS.get(plano(c).strip(), COLUMNAS.get(c.strip().lower(), "")) for c in filas[0]]
    if "marca" not in cab or "modelo" not in cab:
        raise HTTPException(422, "Faltan las columnas «Marca» y «Modelo» en la primera fila")
    items = list(db.scalars(select(PrecioItem)))
    por_nombre = {plano(i.nombre): i for i in items} | {plano(i.clave): i for i in items}
    nuevos = actualizados = 0
    errores = []
    for n, f in enumerate(filas[1:], start=2):
        if not any(x.strip() for x in f):
            continue
        d = {k: (f[i].strip() if i < len(f) else "") for i, k in enumerate(cab) if k}
        if not d.get("marca") or not d.get("modelo"):
            errores.append({"fila": n, "motivo": "sin marca o sin modelo"})
            continue
        it = por_nombre.get(plano(d.get("articulo", ""))) if d.get("articulo") else None
        if d.get("articulo") and not it:
            errores.append({"fila": n, "motivo": f"«{d['articulo']}» no está en la tabla de precios: se cargó sin precio"})
        p = buscar_igual(db, limpio(d["marca"], 60), limpio(d["modelo"], 80))
        if p:
            actualizados += 1
        else:
            p = Producto(marca="")
            db.add(p)
            nuevos += 1
        p.marca, p.modelo = limpio(d["marca"], 60), limpio(d["modelo"], 80)
        p.nombre = limpio(d.get("nombre"), 140) or p.nombre or (it.nombre if it else "")
        p.categoria = limpio(d.get("categoria"), 40) or (it.categoria if it else p.categoria or "Otros")
        if it:
            p.precio_item_id = it.id
        p.activo, p.propuesto = True, False
        db.flush()
        if nuevos + actualizados > 20000:
            raise HTTPException(422, "Máximo 20.000 productos por carga")
    db.commit()
    return {"nuevos": nuevos, "actualizados": actualizados, "errores": errores[:200], "con_errores": len(errores)}
