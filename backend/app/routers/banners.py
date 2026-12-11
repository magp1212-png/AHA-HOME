"""Banners del inicio del cliente y del profesional: mensajes de AHA HOME y publicidad de aliados.
Los administra el superadmin desde el panel (Anuncios) o desde la app (Banners y aliados)."""
import re
import urllib.parse

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import asignacion
from ..db import get_db
from ..deps import current_user, exigir_permiso, require
from ..models import Banner, BannerDia, Franquicia, Orden, Tecnico, Tienda, User

router = APIRouter(tags=["banners"])
COLORES = ("lima", "azul", "marino", "naranja", "verde")
PARA = ("cliente", "tecnico", "todos")
CLIENTES = ("todos", "nuevos", "recurrentes")
DESTINOS = ("web", "whatsapp", "pantalla", "codigo")
# pantallas de la app que puede abrir el botón de un banner (clave de la app → nombre que ve el panel)
PANTALLAS = {"misPedidos": "Mis pedidos", "misEquipos": "Mis equipos", "soporte": "Hablar con AHA HOME", "notificaciones": "Notificaciones",
             "miCuenta": "Mi cuenta", "ordenesTecnico": "Mis órdenes (profesional)", "formacion": "Formación (profesional)", "pagos": "Mis pagos (profesional)"}
AVISO_DIAS = 3  # cuántos días antes de vencer se avisa a Marketing
POR_DEFECTO = [
    ("aha", "", "Instalación + retiro de cajas", "Todo incluido desde la caja de tu tienda", "", "marino"),
    ("aha", "", "Inspección antes de instalar", "Por USD 10 el técnico revisa y te da el presupuesto", "", "marino"),
    ("aha", "", "Califica a tu técnico", "Tu opinión premia a los mejores", "", "marino"),
    ("aliado", "ALIADO · PRÓXIMAMENTE", "Tu marca aquí", "", "VER BENEFICIO", "lima"),
    ("aliado", "ALIADO · PRÓXIMAMENTE", "Promoción de la tienda", "", "VER MÁS", "azul"),
]


def crear_por_defecto(db: Session) -> None:
    if db.scalar(select(Banner.id)):
        return
    for i, (tipo, etq, tit, txt, bot, col) in enumerate(POR_DEFECTO):
        db.add(Banner(tipo=tipo, etiqueta=etq, titulo=tit, texto=txt, boton=bot, color=col, orden=i))
    db.commit()


def estado(b: Banner, hoy: str | None = None) -> str:
    """borrador · pausado · programado (empieza más adelante) · vencido (ya pasó su fecha) · activo."""
    hoy = hoy or asignacion.hoy().isoformat()
    if b.borrador:
        return "borrador"
    if b.hasta and b.hasta < hoy:
        return "vencido"
    if not b.activo:
        return "pausado"
    if b.desde and b.desde > hoy:
        return "programado"
    return "activo"


def enlace_de(b: Banner) -> str:
    """Adónde lleva el botón: la página web, o el chat de WhatsApp del aliado con el mensaje ya escrito."""
    if b.destino == "whatsapp" and b.whatsapp:
        txt = f"?text={urllib.parse.quote(b.whatsapp_texto)}" if b.whatsapp_texto else ""
        return f"https://wa.me/{b.whatsapp}{txt}"
    if b.destino in ("web", "") or not b.destino:
        return b.enlace
    return ""


def vista(b: Banner, admin: bool = False, variante: str = "A") -> dict:
    b_ = variante == "B" and b.ab
    d = {"id": b.id, "tipo": b.tipo, "etiqueta": b.etiqueta,
         "titulo": (b.titulo_b if b_ and b.titulo_b else b.titulo), "texto": (b.texto_b if b_ and b.texto_b else b.texto),
         "boton": (b.boton_b if b_ and b.boton_b else b.boton), "enlace": enlace_de(b), "imagen": b.imagen or None, "color": b.color,
         "para": b.para or "cliente", "fondo": (b.fondo_b if b_ and b.fondo_b else b.fondo) or None,
         "destino": b.destino or "web", "pantalla": b.pantalla if b.destino == "pantalla" else "",
         "codigo": b.codigo if b.destino == "codigo" else "", "variante": "B" if b_ else "A"}
    if admin:
        d |= {"activo": b.activo, "orden": b.orden, "desde": b.desde, "hasta": b.hasta, "clics": b.clics, "borrador": b.borrador,
              "estado": estado(b), "zonas": b.zonas or [], "tiendas": b.tiendas or [], "franquicias": b.franquicias or [],
              "clientes": b.clientes or "todos", "enlace": b.enlace, "whatsapp": b.whatsapp, "whatsapp_texto": b.whatsapp_texto,
              "pantalla": b.pantalla, "codigo": b.codigo,
              "titulo": b.titulo, "texto": b.texto, "boton": b.boton, "fondo": b.fondo or None,
              "aliado_empresa": b.aliado_empresa, "aliado_contacto": b.aliado_contacto, "aliado_telefono": b.aliado_telefono,
              "aliado_correo": b.aliado_correo, "aliado_monto_centavos": b.aliado_monto_centavos,
              "contrato_desde": b.contrato_desde, "contrato_hasta": b.contrato_hasta,
              "ab": b.ab, "titulo_b": b.titulo_b, "texto_b": b.texto_b, "boton_b": b.boton_b, "fondo_b": b.fondo_b or None}
    return d


def publico_de(db: Session, user: User) -> dict:
    """Dónde está y qué tipo de cliente es quien abre la app, para mostrarle solo los banners de su público.
    El cliente: la zona y la tienda de su último pedido, y es «nuevo» si aún no tiene un servicio completado.
    El profesional: la tienda donde trabaja."""
    tienda_id, zona = None, ""
    if user.rol in ("tecnico", "ayudante"):
        t = db.scalar(select(Tecnico).where(Tecnico.user_id == user.id))
        tienda_id = t.tienda_id if t else None
    else:
        o = db.scalar(select(Orden).where(Orden.cliente_id == user.id).order_by(Orden.id.desc()).limit(1))
        if o:
            tienda_id, zona = o.tienda_id, o.zona or ""
        tienda_id = tienda_id or getattr(user, "tienda_id", None)
    tienda = db.get(Tienda, tienda_id) if tienda_id else None
    hechos = db.scalar(select(func.count(Orden.id)).where(Orden.cliente_id == user.id, Orden.estado == "completado")) or 0
    return {"tienda": tienda_id, "zona": zona or (tienda.zona if tienda else ""), "franquicia": tienda.franquicia_id if tienda else None,
            "nuevo": hechos == 0}


def le_toca(b: Banner, p: dict, perfil: str) -> bool:
    if b.zonas and p["zona"] not in b.zonas:
        return False
    if b.tiendas and p["tienda"] not in b.tiendas:
        return False
    if b.franquicias and p["franquicia"] not in b.franquicias:
        return False
    if perfil == "cliente" and b.clientes == "nuevos" and not p["nuevo"]:
        return False
    if perfil == "cliente" and b.clientes == "recurrentes" and p["nuevo"]:
        return False
    return True


def variante_de(user: User, b: Banner) -> str:
    """Prueba A/B: cada persona ve siempre la misma versión; la mitad ve la A y la otra mitad la B."""
    return "B" if b.ab and (user.id + b.id) % 2 else "A"


def _sumar(db: Session, banner_id: int, variante: str, campo: str) -> None:
    dia = asignacion.hoy().isoformat()
    v = "B" if variante == "B" else "A"
    fila = db.scalar(select(BannerDia).where(BannerDia.banner_id == banner_id, BannerDia.dia == dia, BannerDia.variante == v))
    if not fila:
        fila = BannerDia(banner_id=banner_id, dia=dia, variante=v, vistas=0, clics=0)
        db.add(fila)
        db.flush()
    setattr(fila, campo, getattr(fila, campo) + 1)


@router.get("/banners")
def banners(user: User = Depends(current_user), db: Session = Depends(get_db)):
    crear_por_defecto(db)
    hoy = asignacion.hoy().isoformat()
    bs = db.scalars(select(Banner).where(Banner.activo.is_(True), Banner.borrador.is_(False)).order_by(Banner.tipo, Banner.orden, Banner.id)).all()
    bs = [b for b in bs if (not b.desde or b.desde <= hoy) and (not b.hasta or b.hasta >= hoy)]
    # cada perfil ve los suyos: el profesional (técnico o ayudante) los de «tecnico»; los demás, los de «cliente»; «todos» lo ven todos
    perfil = "tecnico" if user.rol in ("tecnico", "ayudante") else "cliente"
    bs = [b for b in bs if (b.para or "cliente") in (perfil, "todos")]
    if any(b.zonas or b.tiendas or b.franquicias or (b.clientes or "todos") != "todos" for b in bs):
        p = publico_de(db, user)
        bs = [b for b in bs if le_toca(b, p, perfil)]
    vs = [vista(b, variante=variante_de(user, b)) for b in bs]
    return {"aha": [v for v in vs if v["tipo"] == "aha"], "aliados": [v for v in vs if v["tipo"] == "aliado"]}


class VariantesIn(BaseModel):
    items: list[dict] = Field(default_factory=list, max_length=40)


@router.post("/banners/vistas")
def vistas(body: VariantesIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """La app avisa qué banners mostró (una vez cada vez que se abre el inicio): así se cuentan las vistas por día."""
    for it in body.items:
        try:
            bid = int(it.get("id"))
        except (TypeError, ValueError):
            continue
        if db.get(Banner, bid):
            _sumar(db, bid, str(it.get("variante") or "A"), "vistas")
    db.commit()
    return {"ok": True}


class ClicIn(BaseModel):
    variante: str = "A"


@router.post("/banners/{banner_id}/clic")
def clic(banner_id: int, body: ClicIn | None = None, user: User = Depends(current_user), db: Session = Depends(get_db)):
    b = db.get(Banner, banner_id)
    if b:
        b.clics += 1
        _sumar(db, b.id, (body.variante if body else "A"), "clics")
        db.commit()
    return {"ok": True}


def asignacion_zonas() -> tuple:
    from ..models import ZONAS
    return ZONAS


class BannerIn(BaseModel):
    tipo: str = "aliado"
    etiqueta: str = Field(default="", max_length=40)
    titulo: str = Field(min_length=2, max_length=80)
    texto: str = Field(default="", max_length=160)
    boton: str = Field(default="", max_length=30)
    enlace: str = Field(default="", max_length=300)
    imagen: str | None = Field(default="", max_length=200)
    color: str = "lima"
    para: str | None = None  # None = sin cambio (la app de versiones anteriores no lo envía)
    fondo: str | None = Field(default=None, max_length=200)
    activo: bool = True
    orden: int = 0
    desde: str = Field(default="", max_length=10)
    hasta: str = Field(default="", max_length=10)
    # 1.3.9 (None = sin cambio: la app de versiones anteriores no los envía)
    borrador: bool | None = None
    zonas: list[str] | None = None
    tiendas: list[int] | None = None
    franquicias: list[int] | None = None
    clientes: str | None = None
    destino: str | None = None
    whatsapp: str | None = Field(default=None, max_length=20)
    whatsapp_texto: str | None = Field(default=None, max_length=200)
    pantalla: str | None = None
    codigo: str | None = Field(default=None, max_length=30)
    aliado_empresa: str | None = Field(default=None, max_length=120)
    aliado_contacto: str | None = Field(default=None, max_length=120)
    aliado_telefono: str | None = Field(default=None, max_length=30)
    aliado_correo: str | None = Field(default=None, max_length=160)
    aliado_monto_centavos: int | None = Field(default=None, ge=0)
    contrato_desde: str | None = Field(default=None, max_length=10)
    contrato_hasta: str | None = Field(default=None, max_length=10)
    ab: bool | None = None
    titulo_b: str | None = Field(default=None, max_length=80)
    texto_b: str | None = Field(default=None, max_length=160)
    boton_b: str | None = Field(default=None, max_length=30)
    fondo_b: str | None = Field(default=None, max_length=200)

    @field_validator("zonas")
    @classmethod
    def _z(cls, v):
        if v is not None and any(z not in asignacion_zonas() for z in v):
            raise ValueError("zona inválida")
        return v

    @field_validator("clientes")
    @classmethod
    def _cl(cls, v):
        if v is not None and v not in CLIENTES:
            raise ValueError("clientes debe ser todos, nuevos o recurrentes")
        return v

    @field_validator("destino")
    @classmethod
    def _d(cls, v):
        if v is not None and v not in DESTINOS:
            raise ValueError("destino debe ser web, whatsapp, pantalla o codigo")
        return v

    @field_validator("pantalla")
    @classmethod
    def _pa(cls, v):
        if v and v not in PANTALLAS:
            raise ValueError("pantalla de la app desconocida")
        return v

    @field_validator("whatsapp")
    @classmethod
    def _w(cls, v):
        if v is None:
            return v
        v = re.sub(r"\D", "", v)
        if v.startswith("0"):
            v = "58" + v[1:]  # 0412… → 58412…
        if v and not 10 <= len(v) <= 15:
            raise ValueError("número de WhatsApp inválido")
        return v

    @field_validator("contrato_desde", "contrato_hasta")
    @classmethod
    def _fc(cls, v):
        if v and not re.match(r"^\d{4}-\d{2}-\d{2}$", v):
            raise ValueError("la fecha debe ser AAAA-MM-DD")
        return v

    @field_validator("tipo")
    @classmethod
    def _t(cls, v):
        if v not in ("aha", "aliado"):
            raise ValueError("tipo debe ser aha o aliado")
        return v

    @field_validator("color")
    @classmethod
    def _c(cls, v):
        if v not in COLORES:
            raise ValueError("color inválido")
        return v

    @field_validator("para")
    @classmethod
    def _p(cls, v):
        if v is not None and v not in PARA:
            raise ValueError("para debe ser cliente, tecnico o todos")
        return v

    @field_validator("desde", "hasta")
    @classmethod
    def _f(cls, v):
        if v and not re.match(r"^\d{4}-\d{2}-\d{2}$", v):
            raise ValueError("la fecha debe ser AAAA-MM-DD")
        return v

    @field_validator("enlace")
    @classmethod
    def _e(cls, v):
        if v and not v.startswith(("https://", "http://")):
            raise ValueError("el enlace debe empezar por https://")
        return v


def solo_superadmin(user: User = Depends(require("superadmin", "marketing"))) -> User:
    """Banners y aliados: superadmin o Marketing, con el permiso «Banners y aliados»."""
    exigir_permiso(user, "banners")
    return user


@router.get("/admin/banners")
def listar(user: User = Depends(solo_superadmin), db: Session = Depends(get_db)):
    crear_por_defecto(db)
    desde = (asignacion.hoy() - asignacion.dt.timedelta(days=29)).isoformat()
    suma = {bid: (v or 0, c or 0) for bid, v, c in db.execute(
        select(BannerDia.banner_id, func.sum(BannerDia.vistas), func.sum(BannerDia.clics)).where(BannerDia.dia >= desde).group_by(BannerDia.banner_id))}
    out = []
    for b in db.scalars(select(Banner).order_by(Banner.tipo, Banner.orden, Banner.id)):
        v, c = suma.get(b.id, (0, 0))
        out.append(vista(b, True) | {"vistas_30": v, "clics_30": c, "ctr_30": round(100 * c / v, 2) if v else 0.0})
    return out


def revisar_destino(body: BannerIn, b: Banner | None = None) -> None:
    destino = body.destino or (b.destino if b else "web")
    if destino == "whatsapp" and not (body.whatsapp if body.whatsapp is not None else (b.whatsapp if b else "")):
        raise HTTPException(422, "Falta el número de WhatsApp del botón")
    if destino == "pantalla" and not (body.pantalla if body.pantalla is not None else (b.pantalla if b else "")):
        raise HTTPException(422, "Elige la pantalla de la app que abre el botón")
    if destino == "codigo" and not (body.codigo if body.codigo is not None else (b.codigo if b else "")):
        raise HTTPException(422, "Falta el código promocional")


@router.get("/admin/banners/opciones")
def opciones(user: User = Depends(solo_superadmin), db: Session = Depends(get_db)):
    """Lo que el panel ofrece para elegir el público y el destino del botón."""
    from ..models import ZONAS
    return {"zonas": list(ZONAS), "pantallas": [{"clave": k, "nombre": v} for k, v in PANTALLAS.items()],
            "tiendas": [{"id": t.id, "nombre": t.nombre, "zona": t.zona, "franquicia_id": t.franquicia_id} for t in db.scalars(select(Tienda).order_by(Tienda.nombre))],
            "franquicias": [{"id": f.id, "nombre": f.nombre} for f in db.scalars(select(Franquicia).order_by(Franquicia.nombre))]}


@router.get("/admin/banners/{banner_id}/estadisticas")
def estadisticas(banner_id: int, dias: int = 30, user: User = Depends(solo_superadmin), db: Session = Depends(get_db)):
    """Vistas, toques y CTR por día, y la comparación de la prueba A/B."""
    b = db.get(Banner, banner_id)
    if not b:
        raise HTTPException(404, "Banner no encontrado")
    dias = max(1, min(dias, 366))
    hoy = asignacion.hoy()
    inicio = (hoy - asignacion.dt.timedelta(days=dias - 1)).isoformat()
    filas = db.scalars(select(BannerDia).where(BannerDia.banner_id == b.id, BannerDia.dia >= inicio)).all()
    por_dia: dict[str, dict] = {}
    for i in range(dias):
        d = (hoy - asignacion.dt.timedelta(days=dias - 1 - i)).isoformat()
        por_dia[d] = {"dia": d, "vistas": 0, "clics": 0}
    ab = {"A": {"vistas": 0, "clics": 0}, "B": {"vistas": 0, "clics": 0}}
    for f in filas:
        if f.dia in por_dia:
            por_dia[f.dia]["vistas"] += f.vistas
            por_dia[f.dia]["clics"] += f.clics
        ab[f.variante if f.variante in ab else "A"]["vistas"] += f.vistas
        ab[f.variante if f.variante in ab else "A"]["clics"] += f.clics
    ctr = lambda v, c: round(100 * c / v, 2) if v else 0.0  # noqa: E731
    serie = [x | {"ctr": ctr(x["vistas"], x["clics"])} for x in por_dia.values()]
    vistas_t = sum(x["vistas"] for x in serie)
    clics_t = sum(x["clics"] for x in serie)
    for v in ab.values():
        v["ctr"] = ctr(v["vistas"], v["clics"])
    ganador = None
    if b.ab and min(ab["A"]["vistas"], ab["B"]["vistas"]) >= 30 and ab["A"]["ctr"] != ab["B"]["ctr"]:
        ganador = "A" if ab["A"]["ctr"] > ab["B"]["ctr"] else "B"  # con menos de 30 vistas por versión aún no hay ganador
    return {"banner": vista(b, True), "dias": serie, "total": {"vistas": vistas_t, "clics": clics_t, "ctr": ctr(vistas_t, clics_t)},
            "clics_historicos": b.clics, "ab": ab if b.ab else None, "ganador": ganador}


def revisar_vencimientos(db: Session) -> int:
    """Avisa a Marketing (quien tiene el permiso «Banners y aliados») cuando un banner está por vencer y cuando venció. Una vez por fecha."""
    from ..deps import permisos_de
    from ..notificar import notificar
    hoy = asignacion.hoy()
    limite = (hoy + asignacion.dt.timedelta(days=AVISO_DIAS)).isoformat()
    bs = [b for b in db.scalars(select(Banner).where(Banner.hasta != "", Banner.borrador.is_(False))) if b.hasta <= limite]
    marca = lambda b: (b.hasta + ":vencido") if b.hasta < hoy.isoformat() else b.hasta  # noqa: E731
    bs = [b for b in bs if b.activo and b.aviso_vence != marca(b)]
    if not bs:
        return 0
    quienes = [u for u in db.scalars(select(User).where(User.activo.is_(True), User.rol.in_(("superadmin", "marketing")))) if "banners" in permisos_de(u)]
    for b in bs:
        nombre = b.aliado_empresa or b.titulo
        if b.hasta < hoy.isoformat():
            titulo, texto = "Banner vencido", f"«{b.titulo}» ({nombre}) dejó de salir en la app el {b.hasta}. Renueva la fecha o prepara el informe para el aliado."
        else:
            titulo, texto = "Banner por vencer", f"«{b.titulo}» ({nombre}) deja de salir en la app el {b.hasta}."
        for u in quienes:
            notificar(db, u.id, titulo, texto, tipo="alerta")
        b.aviso_vence = marca(b)
    db.commit()
    return len(bs)


@router.post("/admin/banners")
def crear(body: BannerIn, user: User = Depends(solo_superadmin), db: Session = Depends(get_db)):
    exigir_permiso(user, "banners")
    crear_por_defecto(db)  # los mensajes de fábrica de AHA HOME existen antes del primer banner propio
    revisar_destino(body)
    datos = {k: v for k, v in body.model_dump().items() if v is not None}
    b = Banner(**(datos | {"imagen": body.imagen or "", "para": body.para or "cliente", "fondo": body.fondo or ""}))
    db.add(b)
    db.commit()
    return vista(b, True)


@router.put("/admin/banners/{banner_id}")
def editar(banner_id: int, body: BannerIn, user: User = Depends(solo_superadmin), db: Session = Depends(get_db)):
    exigir_permiso(user, "banners")
    b = db.get(Banner, banner_id)
    if not b:
        raise HTTPException(404, "Banner no encontrado")
    revisar_destino(body, b)
    hasta_antes = b.hasta
    for k, v in (body.model_dump(exclude_none=False) | {"imagen": body.imagen or ""}).items():
        if v is None:  # lo que no llega no cambia (la app de versiones anteriores no envía los campos nuevos)
            continue
        setattr(b, k, v)
    if b.hasta != hasta_antes:
        b.aviso_vence = ""  # si se extendió la fecha, se vuelve a avisar cuando esté por vencer
    db.commit()
    return vista(b, True)


@router.delete("/admin/banners/{banner_id}")
def borrar(banner_id: int, user: User = Depends(solo_superadmin), db: Session = Depends(get_db)):
    exigir_permiso(user, "banners")
    b = db.get(Banner, banner_id)
    if not b:
        raise HTTPException(404, "Banner no encontrado")
    db.delete(b)
    db.commit()
    return {"ok": True}
