"""Agregar, editar y eliminar registros desde el panel: clientes, empresas aliadas, conductores y técnicos.

Quién puede: lo autoriza el CEO con los permisos de cada usuario.
- Agregar y editar: «editar_clientes», «editar_empresas» y «editar_profesionales».
- Eliminar: «eliminar_registros». Eliminar no borra: el registro queda archivado con todo su historial (órdenes,
  pagos, reseñas), deja de aparecer en las tablas y la persona ya no puede entrar. Pide un motivo y escribir el
  código del registro para confirmar, y no se puede si tiene órdenes en curso.
Cada acción queda en la auditoría del equipo.
"""
import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from .. import codigos
from ..db import get_db
from ..deps import ROLES_OFICINA, exigir_permiso, require
from ..models import ESTADO_CANCELADO, ESTADO_FALLIDA, GRUPOS, ZONAS, Orden, PerfilCambio, Tecnico, Tienda, User, ahora
from .auth import limpiar_tel

router = APIRouter(prefix="/panel-api/registros", tags=["panel"])
panel = require(*ROLES_OFICINA)
CERRADOS = ("completado", ESTADO_CANCELADO, ESTADO_FALLIDA)


def _cedula(c: str | None) -> str | None:
    """Solo los números (12345678) o con su letra (V-/E-): se guarda como V-12.345.678, igual que el registro de la app."""
    if not (c or "").strip():
        return None
    from .tecnico import normalizar_cedula
    return normalizar_cedula(c.strip())


def _contacto(db: Session, telefono: str | None, email: str | None, salvo: int | None = None) -> tuple[str | None, str | None]:
    tel = limpiar_tel(telefono) if telefono else None
    if telefono and (not tel or len(re.sub(r"\D", "", tel)) < 10):
        raise HTTPException(422, "Teléfono inválido: usa el formato 0414-1234567")
    correo = (email or "").strip().lower() or None
    if correo and not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", correo):
        raise HTTPException(422, "Correo inválido")
    for campo, valor, texto in ((User.telefono, tel, "Ese teléfono"), (User.email, correo, "Ese correo")):
        if valor:
            otro = db.scalar(select(User).where(campo == valor))
            if otro and otro.id != salvo:
                raise HTTPException(409, f"{texto} ya está registrado ({otro.nombre}{' · eliminado' if otro.eliminado_en else ''})")
    return tel, correo


# ---------- Agregar ----------
class NuevoCliente(BaseModel):
    nombre: str = Field(min_length=3, max_length=120)
    telefono: str = Field(min_length=7, max_length=30)
    cedula: str | None = Field(default=None, max_length=20)
    email: str | None = Field(default=None, max_length=160)


@router.post("/clientes")
def crear_cliente(body: NuevoCliente, user: User = Depends(panel), db: Session = Depends(get_db)):
    """El cliente queda registrado sin clave (como cuando lo registra la caja): crea su clave al entrar a la app."""
    exigir_permiso(user, "editar_clientes")
    tel, correo = _contacto(db, body.telefono, body.email)
    u = User(nombre=" ".join(body.nombre.split()), telefono=tel, email=correo, cedula=_cedula(body.cedula), rol="cliente",
             email_verificado=False, creado_por=user.id)
    db.add(u)
    db.commit()
    return {"id": u.id, "codigo": codigos.cliente(u), "ir": f"cliente-{u.id}"}


class DatosEmpresa(BaseModel):
    nombre: str = Field(min_length=3, max_length=120)
    franquicia: str = Field(default="", max_length=80)  # cadena a la que pertenece la tienda; si es nueva, se crea
    zona: str
    direccion: str = Field(default="", max_length=250)
    lat: float = Field(ge=10.0, le=11.0)     # Gran Caracas y alrededores
    lng: float = Field(ge=-67.5, le=-66.3)


def _empresa(body: DatosEmpresa) -> DatosEmpresa:
    if body.zona not in ZONAS:
        raise HTTPException(422, "Zona inválida (Oeste, Central o Este)")
    return body


@router.post("/empresas")
def crear_empresa(body: DatosEmpresa, user: User = Depends(panel), db: Session = Depends(get_db)):
    exigir_permiso(user, "editar_empresas")
    _empresa(body)
    from ..franquicias import obtener_o_crear
    f = obtener_o_crear(db, body.franquicia)
    t = Tienda(nombre=" ".join(body.nombre.split()), zona=body.zona, direccion=body.direccion.strip(), lat=body.lat, lng=body.lng, franquicia_id=f.id if f else None)
    db.add(t)
    db.commit()
    return {"id": t.id, "codigo": codigos.empresa(t), "ir": f"empresa-{t.id}"}


@router.put("/empresas/{tid}")
def editar_empresa(tid: int, body: DatosEmpresa, user: User = Depends(panel), db: Session = Depends(get_db)):
    exigir_permiso(user, "editar_empresas")
    t = db.get(Tienda, tid)
    if not t or t.eliminada_en:
        raise HTTPException(404, "Empresa no encontrada")
    _empresa(body)
    t.nombre, t.zona, t.direccion, t.lat, t.lng = " ".join(body.nombre.split()), body.zona, body.direccion.strip(), body.lat, body.lng
    if body.franquicia.strip():
        from ..franquicias import obtener_o_crear
        t.franquicia_id = obtener_o_crear(db, body.franquicia).id
    db.commit()
    return {"id": t.id, "codigo": codigos.empresa(t)}


@router.get("/franquicias")
def franquicias(user: User = Depends(panel), db: Session = Depends(get_db)):
    """Las cadenas aliadas, para elegir o escribir una nueva al crear una tienda."""
    from ..models import Franquicia
    tiendas = db.scalars(select(Tienda).where(Tienda.eliminada_en.is_(None))).all()
    return [{"id": f.id, "nombre": f.nombre, "tiendas": sum(1 for t in tiendas if t.franquicia_id == f.id)}
            for f in db.scalars(select(Franquicia).order_by(Franquicia.nombre))]


class NuevoProfesional(BaseModel):
    nombre: str = Field(min_length=3, max_length=120)
    telefono: str = Field(min_length=7, max_length=30)
    cedula: str = Field(min_length=6, max_length=20)
    email: str | None = Field(default=None, max_length=160)
    tienda_id: int
    actividad: str  # instalador | conductor | ambos
    grupo: str | None = None


@router.post("/profesionales")
def crear_profesional(body: NuevoProfesional, user: User = Depends(panel), db: Session = Depends(get_db)):
    """Lo deja registrado y pendiente: termina su registro en la app (escaneo facial, huella, datos de pago) y la oficina le da el alta."""
    exigir_permiso(user, "editar_profesionales")
    if body.actividad not in ("instalador", "conductor", "ambos"):
        raise HTTPException(422, "Elige si es técnico instalador, conductor o las dos cosas")
    if body.grupo and body.grupo not in GRUPOS:
        raise HTTPException(422, "Grupo inválido (A, B, C o RETEN)")
    tienda = db.get(Tienda, body.tienda_id)
    if not tienda or tienda.eliminada_en:
        raise HTTPException(422, "Indica la empresa aliada (tienda) a la que pertenece")
    tel, correo = _contacto(db, body.telefono, body.email)
    ced = _cedula(body.cedula)
    if db.scalar(select(User).where(User.cedula == ced, User.rol.in_(("tecnico", "ayudante")))):
        raise HTTPException(409, "Esa cédula ya está registrada como profesional")
    u = User(nombre=" ".join(body.nombre.split()), telefono=tel, email=correo, cedula=ced, rol="tecnico", tienda_id=tienda.id, creado_por=user.id)
    db.add(u)
    db.flush()
    t = Tecnico(user_id=u.id, tienda_id=tienda.id, grupo=body.grupo, lat=tienda.lat, lng=tienda.lng,
                conduce=body.actividad in ("conductor", "ambos"), instala=body.actividad in ("instalador", "ambos"))
    db.add(t)
    db.flush()
    db.add(PerfilCambio(tecnico_id=t.id, user_id=user.id, texto="lo registró desde el panel"))
    db.commit()
    return {"id": u.id, "tecnico_id": t.id, "codigo": codigos.profesional(t), "ir": f"profesional-{t.id}"}


# ---------- Eliminar (archivar) ----------
class Eliminar(BaseModel):
    motivo: str = Field(min_length=5, max_length=200)
    confirmacion: str = Field(max_length=20)  # el código del registro, escrito a mano


def _abiertas(db: Session, *cond) -> list[str]:
    return [o.codigo for o in db.scalars(select(Orden).where(or_(*cond), Orden.estado.not_in(CERRADOS)))]


def _archivar_usuario(u: User, user: User, motivo: str) -> None:
    u.activo, u.eliminado_en, u.eliminado_por, u.eliminado_motivo = False, ahora(), user.id, motivo.strip()
    u.sesiones_desde, u.push_token = ahora(), None  # cierra sus sesiones abiertas


@router.post("/{tipo}/{rid}/eliminar")
def eliminar(tipo: str, rid: int, body: Eliminar, user: User = Depends(panel), db: Session = Depends(get_db)):
    exigir_permiso(user, "eliminar_registros")
    conf = body.confirmacion.strip().upper()
    if tipo == "clientes":
        u = db.get(User, rid)
        if not u or u.rol != "cliente" or u.eliminado_en:
            raise HTTPException(404, "Cliente no encontrado")
        if conf != codigos.cliente(u):
            raise HTTPException(422, f"Para confirmar escribe el código {codigos.cliente(u)}")
        conds = [Orden.cliente_id == u.id] + ([Orden.cliente_telefono == u.telefono] if u.telefono else [])
        if (ab := _abiertas(db, *conds)):
            raise HTTPException(409, f"Tiene órdenes en curso ({', '.join(ab[:5])}). Ciérralas o cancélalas antes de eliminarlo.")
        _archivar_usuario(u, user, body.motivo)
        nombre, codigo = u.nombre, codigos.cliente(u)
    elif tipo == "profesionales":
        t = db.get(Tecnico, rid)
        if not t or t.user.eliminado_en:
            raise HTTPException(404, "Profesional no encontrado")
        if conf != codigos.profesional(t):
            raise HTTPException(422, f"Para confirmar escribe el código {codigos.profesional(t)}")
        if (ab := _abiertas(db, Orden.tecnico_id == t.id)):
            raise HTTPException(409, f"Tiene órdenes en curso ({', '.join(ab[:5])}). Reasígnalas antes de eliminarlo.")
        ayud = [a.user.nombre for a in t.ayudantes if not a.retirado_en and not a.user.eliminado_en]
        if ayud:
            raise HTTPException(409, f"Tiene ayudantes a su cargo ({', '.join(ayud)}). Pásalos a otro profesional antes de eliminarlo.")
        _archivar_usuario(t.user, user, body.motivo)
        t.disponible = False
        db.add(PerfilCambio(tecnico_id=t.id, user_id=user.id, texto=f"lo eliminó desde el panel: {body.motivo.strip()}"))
        nombre, codigo = t.user.nombre, codigos.profesional(t)
    elif tipo == "empresas":
        t = db.get(Tienda, rid)
        if not t or t.eliminada_en:
            raise HTTPException(404, "Empresa no encontrada")
        if conf != codigos.empresa(t):
            raise HTTPException(422, f"Para confirmar escribe el código {codigos.empresa(t)}")
        if (ab := _abiertas(db, Orden.tienda_id == t.id)):
            raise HTTPException(409, f"Tiene órdenes en curso ({', '.join(ab[:5])}). Ciérralas antes de eliminarla.")
        gente = db.scalars(select(User).where(User.tienda_id == t.id, User.activo.is_(True), User.eliminado_en.is_(None))).all()
        if gente:
            raise HTTPException(409, f"Todavía tiene {len(gente)} persona(s) activas (caja, supervisores o profesionales). Muévelas o elimínalas antes.")
        t.eliminada_en, t.eliminada_por, t.eliminada_motivo = ahora(), user.id, body.motivo.strip()
        nombre, codigo = t.nombre, codigos.empresa(t)
    else:
        raise HTTPException(404, "Tipo de registro no válido")
    db.commit()
    return {"ok": True, "nombre": nombre, "codigo": codigo}


# ---------- Contraseña temporal para entrar a la app ----------
@router.post("/{tipo}/{rid}/clave-temporal")
def clave_temporal(tipo: str, rid: int, user: User = Depends(panel), db: Session = Depends(get_db)):
    """Le da al cliente o al profesional una contraseña temporal para entrar a la app con su teléfono
    (por la entrada «Ya tengo cuenta» o, en modo equipo, «Entrar · Equipo AHA HOME»). Se muestra una sola vez,
    se entrega en persona y la app le pide cambiarla por una propia al entrar. Cierra sus sesiones abiertas."""
    from .ceo import _clave_generada
    from ..security import hash_password
    if tipo == "clientes":
        exigir_permiso(user, "editar_clientes")
        u = db.get(User, rid)
        if not u or u.rol != "cliente" or u.eliminado_en:
            raise HTTPException(404, "Cliente no encontrado")
    elif tipo == "profesionales":
        exigir_permiso(user, "altas_tecnicos")
        t = db.get(Tecnico, rid)
        if not t or t.es_ayudante or t.user.eliminado_en:
            raise HTTPException(404, "Profesional no encontrado (los ayudantes no usan la app)")
        u = t.user
        db.add(PerfilCambio(tecnico_id=t.id, user_id=user.id, texto="le asignó una contraseña temporal para entrar a la app"))
    else:
        raise HTTPException(404, "Tipo de registro no válido")
    if not u.telefono:
        raise HTTPException(422, "Primero registra su teléfono: con él entra a la app")
    clave = _clave_generada()
    u.password_hash, u.clave_temporal, u.sesiones_desde = hash_password(clave), True, ahora()
    db.commit()
    return {"clave": clave, "telefono": u.telefono}


# ---------- Verificación de identidad del cliente (desde el panel) ----------
class FotoCliente(BaseModel):
    tipo: str  # foto | foto_cedula
    url: str = Field(min_length=10, max_length=200)


@router.post("/clientes/{cid}/foto")
def foto_cliente(cid: int, body: FotoCliente, user: User = Depends(panel), db: Session = Depends(get_db)):
    """La oficina sube la foto del cliente o la foto con su cédula (las mismas que tomaría la app al registrarse)."""
    exigir_permiso(user, "editar_clientes")
    u = db.get(User, cid)
    if not u or u.rol != "cliente" or u.eliminado_en:
        raise HTTPException(404, "Cliente no encontrado")
    if body.tipo not in ("foto", "foto_cedula") or not body.url.startswith("/archivos/"):
        raise HTTPException(422, "Foto inválida")
    if body.tipo == "foto":
        u.foto = body.url
    else:
        u.foto_cedula = body.url
    db.commit()
    return {"ok": True}


class VerificacionCliente(BaseModel):
    nota: str = Field(default="", max_length=200)


@router.post("/clientes/{cid}/verificacion-oficina")
def verificar_cliente(cid: int, body: VerificacionCliente, user: User = Depends(panel), db: Session = Depends(get_db)):
    """La oficina comprobó en persona que el cliente es quien dice ser (cara y cédula original)."""
    exigir_permiso(user, "editar_clientes")
    u = db.get(User, cid)
    if not u or u.rol != "cliente" or u.eliminado_en:
        raise HTTPException(404, "Cliente no encontrado")
    u.identidad_oficina_en, u.identidad_oficina_por, u.identidad_nota = ahora(), user.id, body.nota.strip()
    db.commit()
    return {"ok": True}
