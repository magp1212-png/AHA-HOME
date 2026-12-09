"""Módulo de campo: técnico instalador y sus ayudantes.

Alta con biometría, guardia del día, retiro con QR en almacén (traslado), salida directa (solo instalación),
checklist según el tipo de servicio, fotos y cierre.
"""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from .. import asignacion
from .. import ordenes as svc
from ..db import get_db
from ..deps import require
from ..models import Incidencia, Orden, Tecnico, Tienda, User, ahora, con_retiro, orden_ayudantes
from ..notificar import notificar
from ..avisos_push import aviso
from ..security import hash_password, make_token
from .auth import limpiar_tel, perfil
from .ordenes import obtener

from ..formacion import NuevaFormacion as NuevaFormacionApp  # noqa: E402

router = APIRouter(prefix="/tecnico", tags=["tecnico"])
solo_tecnico = require("tecnico")
campo = require("tecnico", "ayudante")


def mi_tecnico(user: User) -> Tecnico:
    if not user.tecnico:
        raise HTTPException(403, "Tu usuario no está registrado como técnico o ayudante")
    return user.tecnico


def verificado(user: User) -> Tecnico:
    t = mi_tecnico(user)
    if not t.verificado:
        raise HTTPException(403, "Tu identidad aún no ha sido verificada por el supervisor")
    return t


class RegistroCampo(BaseModel):
    """Paso 1 en la app: datos escritos. Luego se suben las fotos y la huella con /tecnico/onboarding."""
    nombre: str = Field(min_length=3, max_length=120)
    cedula: str = Field(min_length=5, max_length=20)
    telefono: str = Field(min_length=7, max_length=30)
    email: str = Field(min_length=5, max_length=160)
    password: str | None = Field(default=None, max_length=100)  # ya no se pide: la clave de acceso la asigna la oficina
    pin: str | None = Field(default=None, max_length=8)          # (se aceptan por compatibilidad con versiones viejas de la app)
    rol: str = "tecnico"  # tecnico o ayudante
    tienda_id: int
    conduce: bool = False  # al registrarse elige: conductor, instalador o ambas
    instala: bool = True
    municipio: str = Field(default="", max_length=30)   # dónde vive: GOMO IA lo usa como ubicación base
    parroquia: str = Field(default="", max_length=40)


def normalizar_cedula(c: str) -> str:
    c = c.upper().replace(".", "").replace(" ", "").replace("-", "")
    letra = c[0] if c[:1] in ("V", "E") else "V"
    num = "".join(ch for ch in c if ch.isdigit())
    if not 5 <= len(num) <= 9:
        raise HTTPException(422, "Número de cédula inválido")
    return f"{letra}-{int(num):,}".replace(",", ".")


def liberar_contacto(u: User) -> None:
    """El teléfono y el correo del ayudante pasan a su ficha (solo contacto) y quedan libres para otra cuenta."""
    t = u.tecnico
    if t:
        t.contacto_telefono = t.contacto_telefono or (u.telefono or "")
        t.contacto_email = t.contacto_email or (u.email or "")
    u.telefono = u.email = None


@router.get("/municipios")
def ver_municipios():
    """Municipios y parroquias de Caracas para el registro del profesional."""
    from .. import municipios
    return municipios.catalogo()


@router.post("/registro")
def registro_campo(body: RegistroCampo, db: Session = Depends(get_db)):
    from .. import config
    if config.bloqueado_por_modo_equipo(db, "tecnico", body.email, body.telefono):
        raise HTTPException(403, config.MENSAJE_SOLO_EQUIPO)
    if body.rol != "tecnico":
        raise HTTPException(403, "Los ayudantes no se registran solos: tu profesional te agrega a su equipo desde su app. "
                                 "Si quieres trabajar por tu cuenta, regístrate como profesional.")
    if not (body.conduce or body.instala):
        raise HTTPException(422, "Elige tu perfil: conductor, técnico instalador o mixto")
    from .. import municipios
    if not municipios.valido(body.municipio, body.parroquia):
        raise HTTPException(422, "Elige el municipio y la parroquia donde vives")
    if not db.get(Tienda, body.tienda_id):
        raise HTTPException(422, "Tienda no válida")
    tel = limpiar_tel(body.telefono)
    email = body.email.strip().lower()
    cedula = normalizar_cedula(body.cedula)
    # Si era ayudante de alguien, su ficha de ayudante sigue igual y este es un registro aparte como profesional independiente
    for viejo in db.scalars(select(User).where(User.rol == "ayudante", or_(User.telefono == tel, User.email == email))):
        liberar_contacto(viejo)
    db.flush()
    if db.scalar(select(User).where(User.telefono == tel)):
        raise HTTPException(409, "Ese teléfono ya está registrado")
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(409, "Ese correo ya está registrado")
    if db.scalar(select(User).where(User.cedula == cedula, User.rol != "ayudante")):
        raise HTTPException(409, "Esa cédula ya está registrada")
    u = User(nombre=body.nombre.strip(), cedula=cedula, telefono=tel, email=email, password_hash=None,
             rol="tecnico", tienda_id=body.tienda_id)
    db.add(u)
    db.flush()
    db.add(Tecnico(user_id=u.id, tienda_id=body.tienda_id, grupo=None, es_ayudante=False,
                   pin_hash=None, conduce=body.conduce, instala=body.instala,  # la clave se la da la oficina al darle el alta
                   cuenta_desde_app=True,  # se registró desde la app: carga sus datos financieros desde la app
                   municipio=body.municipio, parroquia=body.parroquia,
                   lat=municipios.punto(body.municipio, body.parroquia)[0], lng=municipios.punto(body.municipio, body.parroquia)[1]))
    db.commit()
    db.refresh(u)
    return {"token": make_token(u.id), "usuario": perfil(u)}


CLAUSULA_AYUDANTE = ("Declaro que esta persona es parte de mi equipo de trabajo y que queda bajo mi responsabilidad mientras me acompaña "
                     "en los servicios de AHA HOME: su conducta, el trato con los clientes y el cuidado de los artículos.")


class NuevoAyudante(BaseModel):
    nombre: str = Field(min_length=3, max_length=120)          # nombre completo
    telefono: str = Field(min_length=7, max_length=30)
    email: str = Field(min_length=5, max_length=160)
    foto: str = Field(min_length=5, max_length=200)            # foto de perfil, subida antes con POST /archivos
    cedula: str | None = Field(default=None, max_length=20)    # opcional: se completa en la oficina
    acepta_clausula: bool = False                             # «queda bajo mi responsabilidad»


@router.get("/formacion")
def mi_formacion(user: User = Depends(solo_tecnico), db: Session = Depends(get_db)):
    """Mis títulos y cursos."""
    from .. import formacion
    return formacion.lista(db, mi_tecnico(user))


@router.post("/formacion")
def subir_formacion(body: NuevaFormacionApp, user: User = Depends(solo_tecnico), db: Session = Depends(get_db)):
    from .. import formacion
    f = formacion.agregar(db, mi_tecnico(user), body, user)
    db.commit()
    return formacion.ficha(f)


@router.delete("/formacion/{fid}")
def quitar_formacion(fid: int, user: User = Depends(solo_tecnico), db: Session = Depends(get_db)):
    from .. import formacion
    formacion.quitar(db, mi_tecnico(user), fid, user)
    db.commit()
    return {"ok": True}


@router.get("/ayudantes")
def mis_ayudantes(user: User = Depends(solo_tecnico), db: Session = Depends(get_db)):
    t = mi_tecnico(user)
    return [svc.ficha(a) | {"alta": a.alta_en is not None, "telefono": a.contacto_telefono or a.user.telefono, "email": a.contacto_email or a.user.email}
            for a in t.ayudantes if a.retirado_en is None]


@router.delete("/ayudantes/{aid}")
def quitar_ayudante(aid: int, user: User = Depends(solo_tecnico), db: Session = Depends(get_db)):
    """El profesional saca a un ayudante de su equipo. Su historial de servicios se conserva."""
    retirar_ayudante(db, mi_tecnico(user), aid, user)
    db.commit()
    return {"ok": True}


@router.post("/ayudantes")
def anotar_ayudante(body: NuevoAyudante, user: User = Depends(solo_tecnico), db: Session = Depends(get_db)):
    """El técnico anota a su ayudante con foto y nombre. Sale en órdenes solo después del registro completo en la oficina."""
    t = mi_tecnico(user)
    if t.es_ayudante:
        raise HTTPException(403, "Solo el profesional registra a sus ayudantes")
    if not body.acepta_clausula:
        raise HTTPException(422, "Para registrar a un ayudante debes aceptar que queda bajo tu responsabilidad")
    a = crear_ayudante(db, t, body.nombre, body.telefono, body.email, body.foto, body.cedula, user,
                       f"{user.nombre} registró a {body.nombre.strip()} como su ayudante (bajo su responsabilidad). Completa su verificación en la oficina.")
    db.commit()
    return svc.ficha(a) | {"alta": False}


def crear_ayudante(db: Session, t: Tecnico, nombre: str, telefono: str, email: str, foto: str | None, cedula: str | None, quien: User, aviso: str) -> Tecnico:
    """Ayudante anexado al profesional t (sin acceso a la app)."""
    from ..models import PerfilCambio
    if t.es_ayudante:
        raise HTTPException(422, "Un ayudante no puede tener ayudantes")
    cedula = normalizar_cedula(cedula) if cedula and cedula.strip() else None
    tel = limpiar_tel(telefono)
    email = (email or "").strip().lower()
    if "@" not in email:
        raise HTTPException(422, "Escribe un correo válido")
    if any(x.retirado_en is None and (x.contacto_telefono == tel or x.contacto_email == email) for x in t.ayudantes):
        raise HTTPException(409, "Ese ayudante ya está en el equipo")
    u = User(nombre=nombre.strip(), cedula=cedula, rol="ayudante", tienda_id=t.tienda_id)  # sin acceso a la app
    db.add(u)
    db.flush()
    a = Tecnico(user_id=u.id, tienda_id=t.tienda_id, grupo=t.grupo, es_ayudante=True, jefe=t, foto_perfil=foto or None,
                conduce=False, instala=True, clausula_aceptada_en=ahora() if quien.id == t.user_id else None, contacto_telefono=tel, contacto_email=email)
    db.add(a)
    db.flush()
    por_oficina = quien.id != t.user_id
    db.add(PerfilCambio(tecnico_id=t.id, user_id=quien.id, texto=f"agregó a {u.nombre} a su equipo" if not por_oficina else f"agregó a {u.nombre} a su equipo de ayudantes"))
    db.add(PerfilCambio(tecnico_id=a.id, user_id=quien.id, texto=f"lo registró como ayudante de {t.user.nombre}"))
    if por_oficina:
        notificar(db, t.user_id, "Nuevo ayudante en tu equipo", f"La oficina agregó a {u.nombre} a tu equipo. Queda bajo tu responsabilidad mientras te acompañe.")
    else:
        for s_ in db.scalars(select(User).where(User.activo.is_(True), or_(
                User.rol.in_(("supervisor", "superadmin")),
                (User.rol == "tecnico_supervisor") & (User.tienda_id == t.tienda_id)))):
            notificar(db, s_.id, "Ayudante por registrar", aviso)
    return a


def retirar_ayudante(db: Session, t: Tecnico, aid: int, quien: User) -> Tecnico:
    from ..models import PerfilCambio
    a = db.get(Tecnico, aid)
    if not a or not a.es_ayudante or a.jefe_id != t.id or a.retirado_en:
        raise HTTPException(404, "Ese ayudante no está en el equipo")
    a.retirado_en, a.disponible, a.user.activo = ahora(), False, False
    por_oficina = quien.id != t.user_id
    db.add(PerfilCambio(tecnico_id=a.id, user_id=quien.id, texto="lo retiró del equipo" + ("" if por_oficina else " (su profesional)")))
    db.add(PerfilCambio(tecnico_id=t.id, user_id=quien.id, texto=f"retiró a {a.user.nombre} de su equipo"))
    if por_oficina:
        notificar(db, t.user_id, "Ayudante retirado de tu equipo", f"La oficina retiró a {a.user.nombre} de tu equipo.")
    else:
        for s_ in db.scalars(select(User).where(User.rol.in_(("tecnico_supervisor", "supervisor")), User.activo.is_(True))):
            if s_.rol == "supervisor" or s_.tienda_id == t.tienda_id:
                notificar(db, s_.id, "Ayudante retirado", f"{quien.nombre} retiró a {a.user.nombre} de su equipo.")
    return a


class Onboarding(BaseModel):
    foto_rostro: str = Field(min_length=5, max_length=200)    # escaneo facial
    selfie_cedula: str = Field(min_length=5, max_length=200)  # su cara con la cédula en alto, visible
    huella_registrada: bool                                   # la app confirmó la huella del teléfono
    pin: str | None = Field(default=None, min_length=4, max_length=8, pattern=r"^\d+$")


class VerificarRostro(BaseModel):
    selfie_cedula: str = Field(max_length=200)
    foto_rostro: str = Field(max_length=200)


def _archivo(url: str):
    from .. import almacen
    nombre = url.rsplit("/", 1)[-1]
    ruta = almacen.a_archivo_temporal(nombre) if url.startswith("/archivos/") else None
    if ruta is None:
        raise HTTPException(422, "Foto no encontrada: vuelve a tomarla")
    return ruta


@router.post("/verificar-rostro")
def verificar_rostro(body: VerificarRostro, user: User = Depends(campo), db: Session = Depends(get_db)):
    """Compara la foto con la cédula en el pecho con el escaneo de la cara. Tienen que ser la misma persona."""
    from .. import rostro
    t = mi_tecnico(user)
    t.rostro_intentos += 1
    if t.rostro_intentos > 10:
        raise HTTPException(429, "Demasiados intentos. Pasa por la oficina de AHA HOME para tu alta.")
    r = rostro.comparar(_archivo(body.selfie_cedula), _archivo(body.foto_rostro))
    t.selfie_cedula, t.foto_rostro = body.selfie_cedula, body.foto_rostro
    t.rostro_resultado = "revision_manual" if not r["disponible"] else "coincide" if r["coincide"] else "no_coincide"
    t.rostro_similitud = r.get("similitud") or 0.0
    t.rostro_similitud_cedula = r.get("similitud_cedula") or 0.0
    db.commit()
    return r


@router.post("/onboarding")
def onboarding(body: Onboarding, user: User = Depends(campo), db: Session = Depends(get_db)):
    t = mi_tecnico(user)
    if not body.huella_registrada:
        raise HTTPException(422, "Registra tu huella en el teléfono para continuar")
    if t.rostro_resultado not in ("coincide", "revision_manual", "oficina") or t.foto_rostro != body.foto_rostro or t.selfie_cedula != body.selfie_cedula:
        raise HTTPException(422, "Primero verifica tu cara: la foto con la cédula y el escaneo tienen que coincidir")
    t.foto_rostro, t.selfie_cedula, t.huella_registrada = body.foto_rostro, body.selfie_cedula, True
    t.verificado = False  # el alta (y la clave de acceso) se dan en la oficina, con el expediente completo
    quien = "Ayudante" if t.es_ayudante else "Técnico"
    for s in db.scalars(select(User).where(User.activo.is_(True), or_(
            User.rol.in_(("supervisor", "superadmin")),
            (User.rol == "tecnico_supervisor") & (User.tienda_id == t.tienda_id)))):
        notificar(db, s.id, f"{quien} por dar de alta", f"{user.nombre} ({user.cedula}) completó su registro en la app.")
    db.commit()
    return {"ok": True, "verificado": False}


# ---------- Conductor y técnico por separado ----------
def mi_parte(o: Orden, t: Tecnico) -> str:
    if not o.dividida:
        return "todo"
    return "traslado" if t.id == o.tecnico_id else "instalacion"


def parte_hecha(o: Orden, t: Tecnico) -> bool:
    """Ya terminó lo suyo: la orden cerró, o es el conductor y ya entregó."""
    return o.estado == "completado" or (o.dividida and t.id == o.tecnico_id and o.entrega_en is not None)


def es_mi_turno(o: Orden, t: Tecnico) -> bool:
    return t.es_ayudante or not o.dividida or o.en_turno_id == t.id


def vista_pro(o: Orden, user: User) -> dict:
    d = svc.vista(o, user.rol if user.rol in ("tecnico", "ayudante") else "tecnico")
    t = user.tecnico
    if t:
        parte = mi_parte(o, t) if not t.es_ayudante else "traslado" if o.dividida else "todo"
        d["mi_parte"], d["mi_turno"], d["parte_hecha"] = parte, es_mi_turno(o, t), parte_hecha(o, t)
        d["mi_parte_texto"] = {"todo": "", "traslado": "Tu parte: el traslado (retirar y entregar)",
                               "instalacion": "Tu parte: la instalación (después de la entrega)"}[parte]
        if o.dividida and not d["mi_turno"] and not d["parte_hecha"]:
            d["espera"] = f"Espera a que {o.tecnico.user.nombre} entregue el equipo: te avisamos para que salgas a instalar."
    return d


def exigir_turno(o: Orden, user: User) -> Tecnico:
    """Con conductor y técnico por separado, cada paso lo da solo a quien le toca."""
    t = mi_tecnico(user)
    if o.dividida and o.en_turno_id != t.id:
        if t.id == o.tecnico_id:
            raise HTTPException(409, "Ya entregaste el equipo: la instalación la hace el técnico")
        raise HTTPException(409, f"Todavía no te toca: {o.tecnico.user.nombre} tiene que entregar el equipo primero")
    return t


@router.get("/hoy")
def hoy(user: User = Depends(campo), db: Session = Depends(get_db)):
    t = mi_tecnico(user)
    fecha = asignacion.hoy()
    guardia = asignacion.grupo_de_guardia(fecha)
    q = select(Orden).where(Orden.fecha == fecha.isoformat(), Orden.estado != "cancelado").order_by(Orden.franja, Orden.id)
    if t.es_ayudante:
        q = q.join(orden_ayudantes, orden_ayudantes.c.orden_id == Orden.id).where(orden_ayudantes.c.tecnico_id == t.id)
    else:
        q = q.where(or_(Orden.tecnico_id == t.id, Orden.instalador_id == t.id))
    ords = db.scalars(q).all()
    abiertas = [o for o in ords if not parte_hecha(o, t)]
    turno = [o for o in abiertas if es_mi_turno(o, t)]  # el técnico que espera la entrega no la tiene activa todavía
    activa = next((o for o in turno if o.estado in ("en_ruta", "en_progreso")), turno[0] if turno else None)
    jefe_tienda = db.scalar(select(User).where(User.rol == "tecnico_supervisor", User.tienda_id == t.tienda_id,
                                               User.activo.is_(True)).order_by(User.id))
    sup = jefe_tienda or db.scalar(select(User).where(User.rol == "supervisor", User.activo.is_(True)).order_by(User.id))
    grupo = t.jefe.grupo if t.es_ayudante and t.jefe else t.grupo
    return {
        "fecha": fecha.isoformat(), "rol": "ayudante" if t.es_ayudante else "tecnico",
        "grupo": grupo, "grupo_de_guardia_hoy": guardia,
        "de_guardia": grupo == guardia or (grupo == "RETEN" and (t.jefe.reten_activo if t.es_ayudante and t.jefe else t.reten_activo)),
        "verificado": t.verificado, "tienda": t.tienda.nombre, "zona": t.tienda.zona,
        "respaldo": t.respaldo_fecha == fecha.isoformat(), "respaldo_activo": t.respaldo_activo_fecha == fecha.isoformat(),
        "ausente": t.ausente_fecha == fecha.isoformat(),
        "jefe": svc.ficha(t.jefe) if t.es_ayudante else None,
        "mis_ayudantes": [svc.ficha(a) for a in t.ayudantes] if not t.es_ayudante else [],
        "supervisor": {"nombre": sup.nombre, "telefono": sup.telefono, "rol": sup.rol} if sup else None,
        "orden_activa": vista_pro(activa, user) if activa else None,
        "pendientes": [vista_pro(o, user) for o in abiertas if not activa or o.id != activa.id],
        "completadas": sum(1 for o in ords if parte_hecha(o, t)),
        "ubicacion": asignacion.estado_ubicacion(t),
        "jornada": jornada_de(t) if not t.es_ayudante else None,
    }


@router.post("/ordenes/{orden_id}/confirmar")
def confirmar_cita(orden_id: int, user: User = Depends(solo_tecnico), db: Session = Depends(get_db)):
    verificado(user)
    o = obtener(db, orden_id, user)
    exigir_turno(o, user)
    svc.exigir_estado(o, "tecnico_asignado")
    o.oferta_vence = None  # aceptó a tiempo
    svc.registrar(db, o, "cita_confirmada", user, f"Cita confirmada para {o.fecha} {o.franja}")
    aviso(db, o.cliente_id, "cita_confirmada", o.id, codigo=o.codigo, fecha=o.fecha, franja=o.franja)
    db.commit()
    return vista_pro(o, user)


class Rechazo(BaseModel):
    motivo: str = Field(min_length=3, max_length=200)


@router.post("/ordenes/{orden_id}/rechazar")
def rechazar_orden(orden_id: int, body: Rechazo, user: User = Depends(solo_tecnico), db: Session = Depends(get_db)):
    """El profesional no puede tomar la orden: pasa en el acto al siguiente de la lista."""
    o = obtener(db, orden_id, user)
    svc.exigir_estado(o, "tecnico_asignado")
    t = exigir_turno(o, user)
    svc.soltar_oferta(db, o, t, body.motivo.strip())
    db.commit()
    return {"ok": True}


class Jornada(BaseModel):
    vehiculo_ok: bool = False     # tiene el vehículo listo (solo cuenta si conduce)
    con_ayudante: bool = False    # sale hoy con ayudante


@router.post("/jornada")
def confirmar_jornada(body: Jornada, user: User = Depends(solo_tecnico), db: Session = Depends(get_db)):
    """Al empezar el día el profesional confirma su vehículo y si va con ayudante: GOMO IA solo le da lo que puede hacer."""
    t = mi_tecnico(user)
    if body.con_ayudante and not svc.ayudantes_disponibles(t):
        raise HTTPException(422, "No tienes ayudantes registrados y verificados: pídele a la oficina que lo agregue")
    t.jornada_fecha = asignacion.hoy().isoformat()
    t.jornada_vehiculo_ok = bool(body.vehiculo_ok and t.conduce)
    t.jornada_con_ayudante = body.con_ayudante
    db.commit()
    return jornada_de(t)


def jornada_de(t) -> dict:
    hoy_ = asignacion.hoy().isoformat()
    lista = t.jornada_fecha == hoy_
    return {"confirmada": lista, "conduce": t.conduce, "vehiculo": t.vehiculo_tipo or "",
            "vehiculo_ok": t.jornada_vehiculo_ok if lista else None, "con_ayudante": t.jornada_con_ayudante if lista else None,
            "tiene_ayudantes": bool(svc.ayudantes_disponibles(t))}


class CambiarAyudantes(BaseModel):
    ayudantes: list[int]


@router.put("/ordenes/{orden_id}/ayudantes")
def elegir_ayudantes(orden_id: int, body: CambiarAyudantes, user: User = Depends(solo_tecnico), db: Session = Depends(get_db)):
    """El técnico indica qué ayudantes salen con él (solo de su propia cuadrilla)."""
    t = verificado(user)
    o = obtener(db, orden_id, user)
    exigir_turno(o, user)
    svc.exigir_estado(o, "tecnico_asignado", "cita_confirmada")
    mios = {a.id: a for a in svc.ayudantes_disponibles(t)}
    if any(i not in mios for i in body.ayudantes):
        raise HTTPException(422, "Solo puedes elegir ayudantes verificados de tu cuadrilla")
    o.ayudantes = [mios[i] for i in body.ayudantes]
    svc.registrar(db, o, o.estado, user, f"Cuadrilla: {svc.nombres_cuadrilla(o)}")
    db.commit()
    return vista_pro(o, user)


def _salida(db: Session, o: Orden, user: User, nota: str) -> None:
    svc.registrar(db, o, "en_ruta", user, nota)
    from .. import llegada as viaje
    viaje.iniciar_viaje(db, o)  # hora estimada de llegada: se le dice al cliente
    equipo = svc.nombres_cuadrilla(o)
    aviso(db, o.cliente_id, "en_camino", o.id, equipo=equipo, codigo=o.codigo)
    svc.avisar_seguimiento(db, o, f"{o.codigo} en ruta", nota)


class Retiro(BaseModel):
    qr: str = Field(max_length=200)
    seriales: dict[int, str] = {}  # id del artículo → serial, si en caja no se escaneó


@router.post("/retiro")
def retiro_en_almacen(body: Retiro, user: User = Depends(solo_tecnico), db: Session = Depends(get_db)):
    """Fase B: el técnico (ya validado con huella/rostro en su teléfono) escanea el QR en despacho."""
    t = verificado(user)
    token = body.qr.strip().removeprefix("AHAHOME:")
    o = db.scalar(select(Orden).where(Orden.qr_token == token))
    if not o or not con_retiro(o.tipo_servicio):
        raise HTTPException(404, "Código QR no válido")
    if o.tecnico_id != t.id:
        raise HTTPException(403, "Esta orden está asignada a otro técnico. Contacta a tu supervisor.")
    if o.en_instalacion:
        raise HTTPException(409, "El equipo ya se entregó al cliente")
    svc.exigir_estado(o, "tecnico_asignado", "cita_confirmada")
    from .presupuestos import exigir_listo
    exigir_listo(o)
    for a in o.articulos:
        if body.seriales.get(a.id) and not a.serial:
            a.serial = body.seriales[a.id].strip()[:80]
    o.retirado_en = ahora()
    lista = "; ".join(f"{svc.nombre_articulo(a)} {a.modelo} serial {a.serial or 's/n'}".strip() for a in o.articulos)
    _salida(db, o, user, f"Retiro en almacén: {svc.nombres_cuadrilla(o)} · {len(o.articulos)} artículo(s): {lista} · {o.tienda.nombre}")
    db.commit()
    return vista_pro(o, user)


@router.post("/ordenes/{orden_id}/salir")
def salir_a_instalar(orden_id: int, user: User = Depends(solo_tecnico), db: Session = Depends(get_db)):
    """Solo instalación: el equipo ya está en casa del cliente, la cuadrilla sale directo sin pasar por el almacén."""
    verificado(user)
    o = obtener(db, orden_id, user)
    exigir_turno(o, user)
    if con_retiro(o.tipo_servicio) and not o.en_instalacion:  # el técnico que instala después de la entrega sale directo
        raise HTTPException(409, "Esta orden requiere retirar el equipo en el almacén con el código QR")
    svc.exigir_estado(o, "tecnico_asignado", "cita_confirmada")
    from .presupuestos import exigir_listo
    exigir_listo(o)
    _salida(db, o, user, f"Salida a instalar: {o.instalador.user.nombre}" if o.en_instalacion else f"Salida directa al domicilio: {svc.nombres_cuadrilla(o)}")
    db.commit()
    return vista_pro(o, user)


@router.post("/ordenes/{orden_id}/llegada")
def llegada(orden_id: int, user: User = Depends(solo_tecnico), db: Session = Depends(get_db)):
    o = obtener(db, orden_id, user)
    exigir_turno(o, user)
    svc.exigir_estado(o, "en_ruta")
    svc.marcar_llegada(db, o, user, "El técnico llegó a instalar" if o.en_instalacion else "La cuadrilla llegó al domicilio")
    db.commit()
    return vista_pro(o, user)


class Checklist(BaseModel):
    items: dict[str, bool]


@router.put("/ordenes/{orden_id}/checklist")
def checklist(orden_id: int, body: Checklist, user: User = Depends(solo_tecnico), db: Session = Depends(get_db)):
    o = obtener(db, orden_id, user)
    exigir_turno(o, user)
    svc.exigir_estado(o, "en_progreso")
    validos = set(svc.requeridos(o)[0])
    malos = [k for k in body.items if k not in validos]
    if malos:
        raise HTTPException(422, f"Puntos que no aplican a este servicio: {', '.join(malos)}")
    o.checklist = {**(o.checklist or {}), **body.items}
    db.commit()
    return vista_pro(o, user)


class Fotos(BaseModel):
    fotos: dict[str, str]


@router.put("/ordenes/{orden_id}/fotos")
def fotos(orden_id: int, body: Fotos, user: User = Depends(solo_tecnico), db: Session = Depends(get_db)):
    o = obtener(db, orden_id, user)
    exigir_turno(o, user)
    svc.exigir_estado(o, "en_progreso")
    malos = [k for k in body.fotos if k not in svc.requeridos(o)[1]]
    if malos:
        raise HTTPException(422, f"Fotos que no aplican a este servicio: {', '.join(malos)}")
    o.fotos = {**(o.fotos or {}), **body.fotos}
    db.commit()
    return vista_pro(o, user)


class Cierre(BaseModel):
    token: str = Field(default="", max_length=12)


INTENTOS_TOKEN = 5


@router.post("/ordenes/{orden_id}/completar")
def completar(orden_id: int, body: Cierre | None = None, user: User = Depends(solo_tecnico), db: Session = Depends(get_db)):
    """Cerrar el servicio: fotos y checklist completos + el código que dicta el cliente (o que envía por el chat)."""
    o = obtener(db, orden_id, user)
    exigir_turno(o, user)
    svc.exigir_estado(o, "en_progreso")
    if o.dividida and not o.en_instalacion:
        raise HTTPException(409, "Tu parte es la entrega: toca «Cerrar mi entrega» con el código del cliente. La instalación la cierra el técnico")
    falta = svc.faltantes_cierre(o)
    if falta:
        raise HTTPException(422, {"mensaje": "Completa el checklist y las fotos antes de cerrar", "faltan": falta})
    validar_codigo(db, o, user, body)
    svc.marcar_completada(db, o, user)
    db.commit()
    return vista_pro(o, user)


def validar_codigo(db: Session, o: Orden, user: User, body: "Cierre | None") -> None:
    """El código que dicta el cliente: lo pide el cierre del servicio y también la entrega del conductor (el mismo código)."""
    if not (o.acta or {}).get("en"):
        raise HTTPException(409, "Falta que el cliente confirme el acta de conformidad en su app")
    dado = "".join(ch for ch in (body.token if body else "") if ch.isdigit())
    if not dado:
        raise HTTPException(422, "Escribe el código de cierre que te da el cliente")
    if not svc.codigo_vigente(o):
        raise HTTPException(422, "El código venció: pídele al cliente que toque «Pedir otro código» en su app")
    if dado != o.token_cierre:
        o.token_intentos += 1
        if o.token_intentos >= INTENTOS_TOKEN:
            svc.emitir_codigo_cierre(db, o)
            svc.avisar_seguimiento(db, o, f"{o.codigo}: código de cierre bloqueado", f"{user.nombre} falló {INTENTOS_TOKEN} veces; se generó uno nuevo")
            db.commit()
            raise HTTPException(422, "Código incorrecto. Por seguridad se generó uno nuevo: pídeselo al cliente")
        db.commit()
        quedan = INTENTOS_TOKEN - o.token_intentos
        raise HTTPException(422, f"Código de cierre incorrecto. Te quedan {quedan} intento(s)")


@router.post("/ordenes/{orden_id}/entregar")
def entregar(orden_id: int, body: Cierre | None = None, user: User = Depends(solo_tecnico), db: Session = Depends(get_db)):
    """El conductor cierra su parte con el código del cliente (checklist y foto de la entrega): sigue el técnico con la
    instalación, que cierra con ese mismo código."""
    o = obtener(db, orden_id, user)
    if not o.dividida:
        raise HTTPException(409, "Esta orden la cierra la misma cuadrilla al terminar el servicio")
    exigir_turno(o, user)
    svc.exigir_estado(o, "en_progreso")
    falta = svc.faltantes_cierre(o)
    if falta:
        raise HTTPException(422, {"mensaje": "Completa el checklist y la foto de la entrega", "faltan": falta})
    validar_codigo(db, o, user, body)
    svc.entregar(db, o, user)
    db.commit()
    return vista_pro(o, user)


class Disponible(BaseModel):
    disponible: bool
    motivo: str = Field(default="", max_length=200)


def _avisar_control(db: Session, t: Tecnico, titulo: str, texto: str) -> None:
    for s in db.scalars(select(User).where(User.activo.is_(True), or_(
            User.rol.in_(("supervisor", "superadmin")),
            (User.rol == "tecnico_supervisor") & (User.tienda_id == t.tienda_id)))):
        notificar(db, s.id, titulo, texto)


@router.post("/respaldo")
def ofrecer_respaldo(body: Disponible, user: User = Depends(solo_tecnico), db: Session = Depends(get_db)):
    """El técnico que no está de guardia se ofrece (o se retira) como respaldo para hoy."""
    t = verificado(user)
    hoy_ = asignacion.hoy().isoformat()
    t.respaldo_fecha = hoy_ if body.disponible else None
    if not body.disponible and t.respaldo_activo_fecha == hoy_:
        t.respaldo_activo_fecha = None
    if body.disponible:
        _avisar_control(db, t, "Técnico de respaldo disponible", f"{user.nombre} (Grupo {t.grupo}) está disponible hoy como respaldo.")
    db.commit()
    return {"respaldo": t.respaldo_fecha == hoy_}


@router.post("/ausencia")
def avisar_ausencia(body: Disponible, user: User = Depends(solo_tecnico), db: Session = Depends(get_db)):
    """«No puedo trabajar hoy» (disponible=false) o «ya puedo» (disponible=true). Avisa al centro de control."""
    t = verificado(user)
    hoy_ = asignacion.hoy().isoformat()
    t.ausente_fecha = None if body.disponible else hoy_
    t.ausente_motivo = "" if body.disponible else body.motivo.strip()
    pendientes = 0
    if not body.disponible:
        pendientes = db.scalar(select(func.count(Orden.id)).where(Orden.tecnico_id == t.id, Orden.fecha == hoy_,
                                                               Orden.estado.in_(("tecnico_asignado", "cita_confirmada")))) or 0
        _avisar_control(db, t, "Falta un técnico hoy",
                        f"{user.nombre} no puede trabajar hoy ({t.ausente_motivo or 'sin motivo'}). Órdenes por reasignar: {pendientes}. Revisa el respaldo del día.")
    db.commit()
    return {"ausente": t.ausente_fecha == hoy_, "ordenes_por_reasignar": pendientes}


class Ubicacion(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)


class CompartirUbicacion(BaseModel):
    activo: bool
    permiso: str | None = Field(default=None, max_length=12)  # lo que el teléfono permite: siempre | en_uso | negado


@router.get("/ubicacion/estado")
def ubicacion_estado(user: User = Depends(solo_tecnico), db: Session = Depends(get_db)):
    return asignacion.estado_ubicacion(mi_tecnico(user))


@router.put("/ubicacion/compartir")
def compartir_ubicacion(body: CompartirUbicacion, user: User = Depends(solo_tecnico), db: Session = Depends(get_db)):
    """El profesional prende o apaga su ubicación en vivo desde su perfil. Si está de guardia, es obligatoria."""
    from ..models import PerfilCambio
    t = mi_tecnico(user)
    if body.permiso in ("siempre", "en_uso", "negado"):
        t.ubicacion_permiso = body.permiso
    if not body.activo and t.comparte_ubicacion and t.verificado and asignacion.de_guardia(t):
        raise HTTPException(422, "Hoy estás de guardia: tu ubicación es obligatoria hasta que termine tu guardia.")
    if body.activo and body.permiso == "negado":
        raise HTTPException(422, "Tu teléfono no le da permiso de ubicación a AHA HOME. Actívalo en los ajustes del teléfono.")
    if body.activo != t.comparte_ubicacion:
        t.comparte_ubicacion = body.activo
        t.comparte_desde = ahora() if body.activo else None
        db.add(PerfilCambio(tecnico_id=t.id, user_id=user.id, texto="encendió su ubicación en vivo" if body.activo else "apagó su ubicación en vivo"))
    db.commit()
    return asignacion.estado_ubicacion(t)


@router.post("/ubicacion")
def ubicacion(body: Ubicacion, user: User = Depends(campo), db: Session = Depends(get_db)):
    """La app del técnico envía su posición mientras va en ruta o está en servicio (mapa en vivo)."""
    t = mi_tecnico(user)
    if t.es_ayudante and t.jefe:  # el ayudante va con su técnico: se actualiza la cuadrilla
        t = t.jefe
    t.lat_actual, t.lng_actual, t.ubicacion_en = body.lat, body.lng, ahora()
    from .. import llegada as viaje
    from .. import rutas
    for o in db.scalars(select(Orden).where(Orden.tecnico_id == t.id, Orden.estado == "en_ruta")).all():
        o.vigilancia = rutas.anotar_recorrido(o.vigilancia, body.lat, body.lng)  # por dónde ha ido (para el mapa)
    llegaron = viaje.llegada_automatica(db, t, body.lat, body.lng)  # en la puerta del cliente: llegada confirmada sola
    db.commit()
    return {"ok": True, "llegada_confirmada": [o.id for o in llegaron]}


class NuevaIncidencia(BaseModel):
    orden_id: int | None = None
    texto: str = Field(min_length=3, max_length=500)


@router.post("/incidencias")
def incidencia(body: NuevaIncidencia, user: User = Depends(campo), db: Session = Depends(get_db)):
    t = mi_tecnico(user)
    o = obtener(db, body.orden_id, user) if body.orden_id else None
    inc = Incidencia(orden_id=o.id if o else None, tecnico_id=t.id, texto=body.texto.strip())
    db.add(inc)
    titulo = "Incidencia" + (f" en {o.codigo}" if o else "")
    for s in db.scalars(select(User).where(User.activo.is_(True), or_(
            User.rol.in_(("supervisor", "superadmin")),
            (User.rol == "tecnico_supervisor") & (User.tienda_id == t.tienda_id)))):
        notificar(db, s.id, titulo, f"{user.nombre}: {inc.texto}", o.id if o else None)
    db.commit()
    return {"id": inc.id}


# ---------- Historial del profesional: sus órdenes y lo que ganó en cada servicio ----------
@router.get("/historial")
def historial(desde: str | None = None, hasta: str | None = None, dias: int = 30, user: User = Depends(require("tecnico")), db: Session = Depends(get_db)):
    """Órdenes del profesional en el período (por fecha de la cita), con su parte de cada servicio y si ya se la pagaron.
    Su parte es la misma de la liquidación: el porcentaje del servicio, más inspección y materiales; la propina va aparte."""
    from ..finanzas_orden import datos_liq, lineas, totales
    from ..models import ESTADO_TEXTO, TIPO_SERVICIO_TEXTO
    from ..periodo import rango
    t = mi_tecnico(user)
    _, _, d0, d1 = rango(desde, hasta, dias)
    ords = db.scalars(select(Orden).where(or_(Orden.tecnico_id == t.id, Orden.instalador_id == t.id), Orden.fecha >= d0.isoformat(), Orden.fecha <= d1.isoformat())
                      .order_by(Orden.fecha.desc(), Orden.franja.desc(), Orden.id.desc())).all()
    filas, gan, prop, pagado, por_pagar, califs = [], 0, 0, 0, 0, []
    por_servicio: dict[str, dict] = {}
    for o in ords:
        g = None
        if o.estado == "completado":
            parte = mi_parte(o, t)  # con conductor y técnico por separado, cada uno ve solo lo suyo
            ls = lineas(db, o)
            if parte != "todo":
                ls = [x for x in ls if x.get("para") == ("conductor" if parte == "traslado" else "instalador")]
            tt = totales(o, ls)
            p, pr = tt["profesional"], (tt["propina"] if parte != "traslado" else 0)
            L = datos_liq(o, "instalador" if parte == "instalacion" else "")
            pagada = L["estado"] == "pagada"
            g = {"servicio": dinero_(p - tt["inspecciones"] - tt["materiales"]),
                 "inspeccion": dinero_(tt["inspecciones"]), "materiales": dinero_(tt["materiales"]),
                 "propina": dinero_(pr), "total": dinero_(p), "total_con_propina": dinero_(p + pr),
                 "estado": "Pagada" if pagada else "Por pagar", "pagada": pagada,
                 "pagada_el": svc.dia_caracas(L["en"]) if pagada and L["en"] else None,
                 "referencia": L["referencia"] if pagada else "", "banco": L["banco"] if pagada else "",
                 "parte": {"todo": "", "traslado": "Tu parte: traslado", "instalacion": "Tu parte: instalación"}[parte]}
            gan += p; prop += pr
            if pagada:
                pagado += p
            else:
                por_pagar += p
            if o.calificacion:
                califs.append(o.calificacion)
            s = por_servicio.setdefault(o.tipo_servicio, {"servicio": TIPO_SERVICIO_TEXTO.get(o.tipo_servicio, o.tipo_servicio), "ordenes": 0, "centavos": 0})
            s["ordenes"] += 1; s["centavos"] += p
        filas.append({"id": o.id, "codigo": o.codigo, "fecha": o.fecha, "franja": o.franja, "estado": o.estado, "estado_texto": ESTADO_TEXTO.get(o.estado, o.estado),
                      "tipo_servicio": o.tipo_servicio, "tipo_servicio_texto": TIPO_SERVICIO_TEXTO.get(o.tipo_servicio, o.tipo_servicio),
                      "cliente": o.cliente_nombre, "zona": o.zona, "tienda": o.tienda.nombre,
                      "articulos": [svc.nombre_articulo(a) for a in o.articulos], "ayudantes": [a.user.nombre for a in o.ayudantes],
                      "calificacion": o.calificacion, "ganancia": g})
    hechas = sum(1 for f in filas if f["estado"] == "completado")
    return {"desde": d0.isoformat(), "hasta": d1.isoformat(),
            "resumen": {"ordenes": len(filas), "completadas": hechas, "canceladas": sum(1 for f in filas if f["estado"] == "cancelado"),
                        "ganado": dinero_(gan), "propinas": dinero_(prop), "pagado": dinero_(pagado), "por_pagar": dinero_(por_pagar),
                        "promedio": dinero_(gan // hechas) if hechas else "0.00",
                        "calificacion": round(sum(califs) / len(califs), 1) if califs else None},
            "por_servicio": [{**v, "total": dinero_(v.pop("centavos"))} for v in sorted(por_servicio.values(), key=lambda x: -x["centavos"])],
            "ordenes": filas}


def dinero_(c: int) -> str:
    return f"{c / 100:.2f}"
