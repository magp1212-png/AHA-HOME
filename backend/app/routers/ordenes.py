"""Órdenes de servicio: las crea el agente en caja (o el propio cliente) y las sigue el cliente."""
import datetime as dt
import io
import re

import qrcode
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import config
from .tasa import cobro, info_pago
from .. import ordenes as svc
from ..db import get_db
from ..deps import current_user, require
from ..models import METODOS_PAGO, TIPOS_EQUIPO, TIPOS_INMUEBLE, ZONAS, Articulo, Evento, Orden, Tienda, User, ahora, orden_ayudantes
from ..notificar import notificar
from ..security import new_qr_token
from .auth import limpiar_tel

router = APIRouter(tags=["ordenes"])
FRANJA_RE = re.compile(r"^\d{1,2}:\d{2}-\d{1,2}:\d{2}$")


def normalizar_franja(v: str) -> str:
    v = v.replace(" ", "").replace("–", "-")
    if not FRANJA_RE.match(v):
        raise ValueError("Franja inválida, ej. 10:00-12:00")
    return v


@router.get("/tiendas")
def tiendas(db: Session = Depends(get_db)):
    return [{"id": t.id, "nombre": t.nombre, "zona": t.zona, "direccion": t.direccion, "lat": t.lat, "lng": t.lng}
            for t in db.scalars(select(Tienda).where(Tienda.eliminada_en.is_(None)).order_by(Tienda.id))]


class ArticuloIn(BaseModel):
    tipo: str = "otro"
    precio_id: int | None = None  # artículo exacto de la tabulación de precios del superadmin
    producto_id: int | None = None  # producto elegido del catálogo: de ahí sale la foto del artículo
    descripcion: str = Field(default="", max_length=120)  # ej. "Juego de comedor 6 puestos"
    marca: str = Field(default="", max_length=60)
    modelo: str = Field(default="", max_length=80)
    serial: str = Field(default="", max_length=80)
    garantia: str = Field(default="", max_length=60)
    instalar: bool = False  # el cliente lo elige en caja y lo paga en ese momento

    @field_validator("tipo")
    @classmethod
    def _tipo(cls, v):
        if v not in TIPOS_EQUIPO:
            raise ValueError("Tipo de artículo inválido")
        return v


class PagoIn(BaseModel):
    metodo: str
    referencia: str = Field(default="", max_length=60)

    @field_validator("metodo")
    @classmethod
    def _metodo(cls, v):
        if v not in METODOS_PAGO:
            raise ValueError("Método de pago inválido")
        return v


@router.get("/metodos-pago")
def metodos_pago():
    from ..models import METODO_PAGO_TEXTO
    return [{"id": k, "texto": METODO_PAGO_TEXTO[k]} for k in METODOS_PAGO]


@router.get("/inspeccion/costo")
def costo_inspeccion(db: Session = Depends(get_db)):
    """Lo que cuesta la visita de inspección (se cobra en caja si el cliente la pide al comprar)."""
    from .precios import precio_inspeccion_centavos
    return {"costo": svc.dinero(precio_inspeccion_centavos(db))}


@router.get("/caja/precios")
def precios_caja(user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Tabulación de precios del superadmin, para que la caja cobre: por artículo, traslado, instalación o los dos."""
    from .precios import crear_por_defecto, precio_inspeccion_centavos, vista as vista_precio
    from ..models import PrecioItem
    crear_por_defecto(db)
    items = db.scalars(select(PrecioItem).where(PrecioItem.activo.is_(True)).order_by(PrecioItem.orden, PrecioItem.id)).all()
    return {"inspeccion": svc.dinero(precio_inspeccion_centavos(db)), "items": [vista_precio(p) for p in items]}


def _es_prueba(db, cliente, tel) -> bool:
    """La orden es de prueba si el cliente (por correo o teléfono) está en la lista de Cuentas de prueba."""
    from .. import config
    return config.es_cuenta_prueba(db, cliente.email if cliente else None, tel)


def precio_de(item, servicio: str) -> int:
    """Centavos que cobra la caja por un artículo de la tabulación según el servicio (0 = precio por definir)."""
    if not item:
        return 0
    if servicio == "traslado":
        return item.traslado_centavos
    if servicio == "instalacion":
        return item.instalacion_centavos
    return item.combo_centavos or (item.traslado_centavos + item.instalacion_centavos if item.traslado_centavos and item.instalacion_centavos else 0)


@router.get("/tarifas")
def tarifas(db: Session = Depends(get_db)):
    """Compatibilidad con versiones anteriores de la app: precio de instalación por tipo, tomado de la tabulación."""
    from ..models import PrecioItem, TIPO_EQUIPO_TEXTO
    por_tipo: dict[str, int] = {}
    for p in db.scalars(select(PrecioItem).where(PrecioItem.activo.is_(True)).order_by(PrecioItem.orden)):
        if p.instalacion_centavos and p.tipo_equipo not in por_tipo:
            por_tipo[p.tipo_equipo] = p.instalacion_centavos
    return [{"tipo": t, "tipo_texto": TIPO_EQUIPO_TEXTO.get(t, t), "precio": svc.dinero(c)} for t, c in sorted(por_tipo.items())]


ACCESOS = ("si", "no", "limitado")


def foto_de_catalogo(db: Session, articulos: list[ArticuloIn]) -> str | None:
    """La caja no toma fotos: la orden lleva la foto del primer producto del catálogo que la tenga (la sube el panel)."""
    from ..models import Producto
    for a in articulos:
        p = db.get(Producto, a.producto_id) if a.producto_id else None
        if p and p.foto:
            return p.foto
    return None


class NuevaOrden(BaseModel):
    cliente_nombre: str = Field(min_length=2, max_length=120)
    cliente_telefono: str = Field(min_length=7, max_length=30)
    cliente_documento: str = Field(default="", max_length=20)  # cédula o RIF para la factura (V-12345678, J-123456789)
    direccion: str = Field(min_length=5, max_length=250)
    referencia: str = Field(default="", max_length=250)
    lat: float | None = None
    lng: float | None = None
    zona: str
    tipo_inmueble: str = ""   # casa | edificio | oficina (la caja lo pide siempre)
    piso: int | None = Field(default=None, ge=0, le=80)        # obligatorio en edificio u oficina
    ascensor: bool | None = None                               # obligatorio en edificio u oficina
    acceso_camion: str = ""                                    # si | no | limitado (obligatorio si hay traslado)
    foto_articulo: str | None = Field(default=None, max_length=200)  # ya no se usa: la foto sale del catálogo (se ignora la de apps viejas)
    articulos: list[ArticuloIn] = Field(min_length=1, max_length=30)
    solo_instalacion: bool = False  # el cliente ya tiene los artículos en casa: no hay traslado
    retirar_residuos: bool = True     # opcional: el cliente puede quedarse con el empaque por la garantía
    requiere_inspeccion: bool = False  # el cliente pide que el técnico inspeccione y presupueste antes del retiro
    pago: PagoIn | None = None      # obligatorio si hay artículos para instalar
    numero_factura: str = Field(default="", max_length=40)
    fecha_compra: str = Field(default="", max_length=10)
    factura: str | None = Field(default=None, max_length=200)
    fecha: dt.date
    franja: str
    tienda_id: int | None = None  # el agente usa su tienda; el cliente la elige
    acepta_terminos: bool

    @field_validator("zona")
    @classmethod
    def _zona(cls, v):
        if v not in ZONAS:
            raise ValueError("Zona inválida (Oeste, Central o Este)")
        return v

    @field_validator("franja")
    @classmethod
    def _franja(cls, v):
        return normalizar_franja(v)


def obtener(db: Session, orden_id: int, user: User) -> Orden:
    o = db.get(Orden, orden_id)
    if not o:
        raise HTTPException(404, "Orden no encontrada")
    if user.rol == "cliente" and o.cliente_id != user.id:
        raise HTTPException(404, "Orden no encontrada")
    if user.rol == "tecnico" and (not user.tecnico or user.tecnico.id not in (o.tecnico_id, o.instalador_id)):
        raise HTTPException(404, "Orden no encontrada")
    if user.rol == "ayudante" and (not user.tecnico or user.tecnico not in o.ayudantes):
        raise HTTPException(404, "Orden no encontrada")
    if user.rol in ("agente", "tecnico_supervisor") and o.tienda_id != user.tienda_id:
        raise HTTPException(404, "Orden no encontrada")
    return o


@router.post("/ordenes")
def crear(body: NuevaOrden, user: User = Depends(require("agente", "supervisor")), db: Session = Depends(get_db)):
    """Se crea en la caja de la tienda aliada. Traslado de todo lo comprado; instalación solo de lo que el cliente elige y paga ahí mismo."""
    if not body.acepta_terminos:
        raise HTTPException(422, "Debe aceptar los términos del servicio")
    if body.fecha < dt.date.today() - dt.timedelta(days=1):
        raise HTTPException(422, "La fecha de instalación ya pasó")
    tienda_id = user.tienda_id if user.rol == "agente" else body.tienda_id
    tienda = db.get(Tienda, tienda_id) if tienda_id else None
    if not tienda:
        raise HTTPException(422, "Indica la tienda donde se compró el equipo")
    # Tipo de servicio según lo que el cliente pidió
    a_instalar = [a for a in body.articulos if a.instalar]
    if body.solo_instalacion:
        if len(a_instalar) != len(body.articulos):
            raise HTTPException(422, "En «solo instalación» todos los artículos deben ser para instalar")
        tipo_servicio = "instalacion"
    else:
        tipo_servicio = "traslado_instalacion" if a_instalar else "traslado"
    # Precio de cada artículo según la tabulación del superadmin (traslado, instalación o los dos).
    # Lo que aún no tiene precio queda «por definir» y no se cobra en caja.
    from ..models import PrecioItem
    lineas = []
    for a in body.articulos:
        item = db.get(PrecioItem, a.precio_id) if a.precio_id else None
        if a.precio_id and (not item or not item.activo):
            raise HTTPException(422, "Ese artículo ya no está en la tabla de precios")
        servicio = "instalacion" if body.solo_instalacion else ("combo" if a.instalar else "traslado")
        lineas.append((a, item, servicio, precio_de(item, servicio)))
    total = sum(c for *_, c in lineas)
    if body.tipo_inmueble not in TIPOS_INMUEBLE:
        raise HTTPException(422, "Indica si el servicio es en casa, edificio u oficina")
    if body.tipo_inmueble in ("edificio", "oficina") and (body.piso is None or body.ascensor is None):
        raise HTTPException(422, "Indica el piso y si hay ascensor")
    if tipo_servicio != "instalacion" and body.acceso_camion not in ACCESOS:
        raise HTTPException(422, "Indica si el camión puede llegar a la puerta (sí, no o con limitaciones)")
    # La inspección se cobra en caja, en el momento, junto con la instalación
    from .precios import precio_inspeccion_centavos
    insp = precio_inspeccion_centavos(db) if body.requiere_inspeccion else 0
    if (total or insp) and not body.pago:
        raise HTTPException(422, "Registra el pago en caja")

    tel = limpiar_tel(body.cliente_telefono)
    cliente = db.scalar(select(User).where(User.telefono == tel, User.rol == "cliente"))
    o = Orden(codigo=svc.nuevo_codigo(db), cliente_id=cliente.id if cliente else None,
              cliente_nombre=body.cliente_nombre.strip(), cliente_telefono=tel, cliente_documento=body.cliente_documento.strip().upper().replace(" ", ""), direccion=body.direccion.strip(),
              referencia=body.referencia.strip(), lat=body.lat, lng=body.lng, zona=body.zona, tipo_inmueble=body.tipo_inmueble, tipo_servicio=tipo_servicio,
              numero_factura=body.numero_factura.strip(), fecha_compra=body.fecha_compra, factura=body.factura,
              monto_instalacion_centavos=total, inspeccion_centavos=insp, retirar_residuos=body.retirar_residuos, requiere_inspeccion=body.requiere_inspeccion,
              inspeccion_fecha=body.fecha.isoformat() if body.requiere_inspeccion else "", inspeccion_franja=body.franja if body.requiere_inspeccion else "", fecha=body.fecha.isoformat(), franja=body.franja, tienda_id=tienda.id,
              agente_id=user.id if user.rol == "agente" else None, es_prueba=_es_prueba(db, cliente, tel), qr_token=new_qr_token(), token_cierre=svc.nuevo_token_cierre(), checklist={}, fotos={})
    if body.requiere_inspeccion:
        o.pausa_desde = ahora()
    if total or insp:
        o.pago_metodo, o.pago_referencia, o.pagado_en, o.cobrado_por = body.pago.metodo, body.pago.referencia.strip(), ahora(), user.id
        o.pago_moneda, o.pago_tasa = cobro(db, body.pago.metodo)
    o.articulos = [Articulo(tipo=item.tipo_equipo if item else a.tipo, descripcion=a.descripcion.strip() or (item.nombre if item else ""),
                            marca=a.marca.strip(), modelo=a.modelo.strip(), serial=a.serial.strip(), garantia=a.garantia.strip(),
                            instalar=a.instalar or body.solo_instalacion, precio_item_id=item.id if item else None, servicio=servicio,
                            precio_instalacion_centavos=c) for a, item, servicio, c in lineas]
    o.piso = body.piso if body.tipo_inmueble in ("edificio", "oficina") else None
    o.ascensor = body.ascensor if body.tipo_inmueble in ("edificio", "oficina") else None
    o.acceso_camion = body.acceso_camion if body.acceso_camion in ACCESOS else ""
    o.foto_articulo = foto_de_catalogo(db, body.articulos)
    if body.lat is not None and body.lng is not None:
        o.ubicacion_fuente, o.ubicacion_confirmada = "caja", True
    else:
        # GOMO IA convierte la dirección exacta en un pin del mapa; el cliente lo confirma o lo mueve después
        from .. import geocodificar
        pin = geocodificar.ubicar(o.direccion, o.referencia)
        if pin:
            o.lat, o.lng, o.ubicacion_fuente = pin["lat"], pin["lng"], pin["fuente"]
    if user.rol == "agente":
        from .catalogo import proponer
        for a, item, *_ in lineas:
            proponer(db, user, a.marca, a.modelo, a.descripcion, item)
    from .. import cerebro
    cerebro.revisar_orden(o)
    db.add(o)
    db.flush()
    svc.asignar_codigo(o)
    o.tienda = tienda
    pago = (f" · cobrado en caja {info_pago(o.pago_metodo, total + insp, o.pago_moneda, o.pago_tasa)['cobrado']} ({o.pago_metodo})"
            + (f": servicio {svc.dinero(total)} + inspección {svc.dinero(insp)}" if insp else "")) if total or insp else ""
    svc.registrar(db, o, "solicitud_enviada", user, f"Registrada en {tienda.nombre}: {len(o.articulos)} artículo(s){pago}"
                  + ("" if o.retirar_residuos or tipo_servicio == "traslado" else " · el cliente se queda con el empaque (garantía)"))
    svc.asignar(db, o, user)
    svc.avisar_nueva_orden(db, o)
    db.commit()
    db.refresh(o)
    return svc.vista(o, user.rol)


@router.get("/ordenes")
def listar(fecha: dt.date | None = None, zona: str | None = None, estado: str | None = None,
           user: User = Depends(current_user), db: Session = Depends(get_db)):
    q = select(Orden).order_by(Orden.fecha.desc(), Orden.id.desc())
    if user.rol == "cliente":
        q = q.where(Orden.cliente_id == user.id)
    elif user.rol in ("agente", "tecnico_supervisor"):
        q = q.where(Orden.tienda_id == user.tienda_id)
    elif user.rol == "tecnico":
        q = q.where(Orden.tecnico_id == (user.tecnico.id if user.tecnico else -1))
    elif user.rol == "ayudante":
        q = q.join(orden_ayudantes, orden_ayudantes.c.orden_id == Orden.id).where(
            orden_ayudantes.c.tecnico_id == (user.tecnico.id if user.tecnico else -1))
    if fecha:
        q = q.where(Orden.fecha == fecha.isoformat())
    if zona:
        q = q.where(Orden.zona == zona)
    if estado:
        q = q.where(Orden.estado == estado)
    return [svc.vista(o, user.rol) for o in db.scalars(q.limit(200))]


@router.get("/ordenes/{orden_id}")
def detalle(orden_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return svc.vista(obtener(db, orden_id, user), user.rol)


@router.get("/ordenes/{orden_id}/qr.png")
def qr_png(orden_id: int, user: User = Depends(require("agente", "tecnico_supervisor", "supervisor")), db: Session = Depends(get_db)):
    o = obtener(db, orden_id, user)
    if o.tipo_servicio == "instalacion":
        raise HTTPException(404, "Las órdenes de solo instalación no pasan por el almacén")
    from .. import config
    if not config.RETIRO_QR_ORDEN:  # en papelera: el retiro es con el QR de la tienda
        raise HTTPException(404, "El retiro se hace con el QR de la tienda y el OK de la caja")
    img = qrcode.make(f"AHAHOME:{o.qr_token}", box_size=10, border=2)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return Response(buf.getvalue(), media_type="image/png")


class Residuos(BaseModel):
    retirar: bool


@router.post("/ordenes/{orden_id}/residuos")
def cambiar_residuos(orden_id: int, body: Residuos, user: User = Depends(require("cliente", "agente", "tecnico_supervisor", "supervisor")),
                     db: Session = Depends(get_db)):
    """Retiro de residuos para reciclar: opcional. El cliente puede quedarse con el empaque (garantía) hasta que empiece el servicio."""
    o = obtener(db, orden_id, user)
    if o.tipo_servicio == "traslado":
        raise HTTPException(409, "En traslado se entrega en su caja: no hay residuos que retirar")
    svc.exigir_estado(o, "solicitud_enviada", "tecnico_asignado", "cita_confirmada", "en_ruta")
    if o.retirar_residuos != body.retirar:
        o.retirar_residuos = body.retirar
        o.checklist = {k: v for k, v in (o.checklist or {}).items() if k in svc.requeridos(o)[0]}
        svc.registrar(db, o, o.estado, user, "Retiro de residuos para reciclar: " + ("SÍ" if body.retirar else "NO, el cliente se queda con el empaque (garantía)"))
        if o.tecnico:
            notificar(db, o.tecnico.user_id, "Cambio en el retiro de residuos",
                      f"{o.codigo}: " + ("retira los residuos para reciclar." if body.retirar else "el cliente se queda con la caja y el empaque (garantía). No los retires."), o.id)
        db.commit()
    return svc.vista(o, user.rol)


class Motivo(BaseModel):
    motivo: str = Field(default="", max_length=300)


@router.post("/ordenes/{orden_id}/cancelar")
def cancelar(orden_id: int, body: Motivo, user: User = Depends(require("cliente", "agente", "supervisor")),
             db: Session = Depends(get_db)):
    o = obtener(db, orden_id, user)
    svc.cancelar(db, o, user, body.motivo)
    db.commit()
    return svc.vista(o, user.rol)


class Reprogramar(BaseModel):
    fecha: dt.date
    franja: str
    motivo: str = Field(default="", max_length=120)  # opcional: por qué la cambia (Marketing lo cuenta)

    @field_validator("franja")
    @classmethod
    def _franja(cls, v):
        return normalizar_franja(v)


@router.post("/ordenes/{orden_id}/reprogramar")
def reprogramar(orden_id: int, body: Reprogramar, user: User = Depends(require("cliente", "agente", "supervisor")),
                db: Session = Depends(get_db)):
    o = obtener(db, orden_id, user)
    from .penalidad import info_reprogramar
    info = info_reprogramar(o)
    if o.estado == "entrega_fallida":
        if not info["puede"]:
            raise HTTPException(409, info["motivo"])
        o.retirado_en = None
    else:
        svc.exigir_estado(o, "solicitud_enviada", "tecnico_asignado", "cita_confirmada")
        if user.rol == "cliente" and not info["puede"]:
            raise HTTPException(409, info["motivo"])
    anteriores = ([o.tecnico] if o.tecnico else []) + list(o.ayudantes)
    o.fecha, o.franja = body.fecha.isoformat(), body.franja
    svc.registrar(db, o, "solicitud_enviada", user, f"Reprogramada para {o.fecha} {o.franja}" + (f" · {body.motivo.strip()}" if body.motivo.strip() else ""))
    svc.poner_cuadrilla(db, o, None)
    o.rechazados, o.sugerido_id = [], None  # fecha nueva: todos vuelven a estar disponibles para esta orden
    db.flush()
    svc.asignar(db, o, user, "Reasignada por cambio de fecha")
    actuales = ([o.tecnico] if o.tecnico else []) + list(o.ayudantes)
    from ..notificar import notificar
    for t in anteriores:
        if t not in actuales:
            notificar(db, t.user_id, f"{o.codigo} reprogramada", "Esta orden ya no está en tu ruta.", o.id)
    svc.avisar_seguimiento(db, o, f"{o.codigo} reprogramada", f"{o.fecha} {o.franja} · {svc.nombres_cuadrilla(o)}")
    db.commit()
    return svc.vista(o, user.rol)


# lo que el cliente puede marcar en la pantalla de cierre, además de las estrellas y su reseña
ETIQUETAS_BUENAS = ("Puntual", "Cuidadoso con mi casa", "Dejó todo limpio", "Amable", "Explicó el funcionamiento", "Trabajo impecable")
ETIQUETAS_MEJORA = ("Llegó tarde", "Dejó sucio", "Poco cuidadoso", "No explicó", "Trato poco amable", "El equipo quedó mal instalado")


class Calificar(BaseModel):
    estrellas: int = Field(ge=1, le=5)
    comentario: str = Field(default="", max_length=1000)
    etiquetas: list[str] | None = Field(default=None, max_length=12)  # None = sin cambio (la app de versiones anteriores no lo envía)

    @field_validator("etiquetas")
    @classmethod
    def _e(cls, v):
        if v is not None and any(x not in ETIQUETAS_BUENAS + ETIQUETAS_MEJORA for x in v):
            raise ValueError("etiqueta desconocida")
        return v


@router.get("/calificacion/opciones")
def opciones_calificacion(user: User = Depends(current_user)):
    return {"buenas": list(ETIQUETAS_BUENAS), "mejorar": list(ETIQUETAS_MEJORA)}


@router.post("/ordenes/{orden_id}/calificar")
def calificar(orden_id: int, body: Calificar, user: User = Depends(require("cliente")), db: Session = Depends(get_db)):
    o = obtener(db, orden_id, user)
    # se califica en la pantalla de cierre, junto al código (con la cuadrilla en casa) o después de completado
    svc.exigir_estado(o, "en_progreso", "completado")
    antes = o.calificacion
    o.calificacion = body.estrellas
    # con solo las estrellas (al tocarlas junto al código) no se borra la reseña ya escrita
    if body.comentario.strip() or body.etiquetas is not None:
        o.comentario = body.comentario.strip()
    if body.etiquetas is not None:
        o.calificacion_etiquetas = list(dict.fromkeys(body.etiquetas))
    # reseña baja (nueva, o que bajó de 4-5 a 1-3): el Centro de soporte la ve y contacta al cliente
    if body.estrellas <= 3 and (antes is None or antes > 3):
        from ..avisos_soporte import avisar_soporte
        o.resena_atendida = False
        avisar_soporte(db, f"Reseña de {body.estrellas} ★ en {o.codigo}", f"{o.cliente_nombre}: {o.comentario or 'sin comentario'}"[:200], o.id, o.tienda_id)
    db.commit()
    return svc.vista(o, user.rol)


class Pin(BaseModel):
    lat: float
    lng: float


@router.put("/ordenes/{orden_id}/ubicacion")
def confirmar_pin(orden_id: int, body: Pin, user: User = Depends(require("cliente", "agente", "supervisor", "tecnico_supervisor")),
                  db: Session = Depends(get_db)):
    """El cliente (o la caja) confirma el pin o lo mueve a la puerta exacta."""
    from .. import cerebro, geocodificar
    o = obtener(db, orden_id, user)
    if o.estado in ("completado", "cancelado", "en_progreso"):
        raise HTTPException(409, "El servicio ya no permite cambiar la ubicación")
    if not geocodificar.dentro(body.lat, body.lng):
        raise HTTPException(422, "Ese punto está fuera de Caracas: revisa el mapa")
    o.lat, o.lng = round(body.lat, 6), round(body.lng, 6)
    o.ubicacion_fuente, o.ubicacion_confirmada = ("cliente" if user.rol == "cliente" else "caja"), True
    cerebro.revisar_orden(o)
    db.add(Evento(orden_id=o.id, estado=o.estado, nota=f"Ubicación confirmada por {user.nombre}", actor_id=user.id))
    db.commit()
    return svc.vista(o, user.rol)


class DatosOrden(BaseModel):
    tipo_inmueble: str | None = None
    piso: int | None = Field(default=None, ge=0, le=80)
    ascensor: bool | None = None
    acceso_camion: str | None = None
    foto_articulo: str | None = Field(default=None, max_length=200)  # se ignora: la foto sale del catálogo


@router.put("/ordenes/{orden_id}/datos")
def completar_datos(orden_id: int, body: DatosOrden, user: User = Depends(require("agente", "supervisor", "tecnico_supervisor")),
                    db: Session = Depends(get_db)):
    """Completar lo que la revisión de GOMO IA marcó como faltante."""
    from .. import cerebro
    o = obtener(db, orden_id, user)
    if o.estado in ("completado", "cancelado"):
        raise HTTPException(409, "La orden ya está cerrada")
    if body.tipo_inmueble is not None:
        if body.tipo_inmueble not in TIPOS_INMUEBLE:
            raise HTTPException(422, "Indica si el servicio es en casa, edificio u oficina")
        o.tipo_inmueble = body.tipo_inmueble
    for campo in ("piso", "ascensor"):
        if getattr(body, campo) is not None:
            setattr(o, campo, getattr(body, campo))
    if body.acceso_camion is not None:
        if body.acceso_camion not in ACCESOS:
            raise HTTPException(422, "Acceso del camión: sí, no o con limitaciones")
        o.acceso_camion = body.acceso_camion
    antes_dos = o.requiere_dos
    cerebro.revisar_orden(o)
    db.add(Evento(orden_id=o.id, estado=o.estado, nota=f"Datos de la orden completados por {user.nombre}", actor_id=user.id))
    if o.requiere_dos and not antes_dos and o.tecnico:
        svc.avisar_seguimiento(db, o, f"{o.codigo}: ahora van 2 personas", "La orden necesita ayudante: revisa que la cuadrilla salga con uno.")
    db.commit()
    return svc.vista(o, user.rol)
