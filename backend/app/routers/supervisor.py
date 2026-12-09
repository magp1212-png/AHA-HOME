"""Centro de control: técnico supervisor (su tienda), equipo supervisor y superadmin (todas las tiendas)."""
import datetime as dt

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import asignacion, cerebro, codigos, municipios
from .. import ordenes as svc
from ..db import get_db
from ..deps import current_user, require, exigir_permiso
from ..models import (ConfigSistema, DOCUMENTOS_OBLIGATORIOS, GRUPOS, ROLES, TIPOS_DOCUMENTO, Documento, Incidencia, Orden, PerfilCambio, Tecnico, Tienda, documentos_pendientes,
                      User, ahora)
from ..notificar import notificar
from ..avisos_push import aviso
from ..security import hash_password
from .auth import limpiar_tel, perfil

router = APIRouter(prefix="/supervisor", tags=["supervisor"])
control = require("tecnico_supervisor", "supervisor")
asigna = require("tecnico_supervisor", "supervisor", "ventas")  # el departamento de ventas también aprueba asignaciones

# Quién puede crear qué usuario
PUEDE_CREAR = {
    "tecnico_supervisor": ("tecnico", "ayudante"),
    "supervisor": ("agente", "tecnico", "ayudante", "tecnico_supervisor"),
    "superadmin": ROLES,
}


def tienda_permitida(user: User, tienda_id: int | None) -> int | None:
    """El técnico supervisor solo ve su tienda; supervisor y superadmin ven todas (o filtran una)."""
    if user.rol == "tecnico_supervisor":
        if tienda_id and tienda_id != user.tienda_id:
            raise HTTPException(403, "Solo puedes ver tu tienda")
        return user.tienda_id
    return tienda_id


def nueva_clave(t: Tecnico) -> str:
    """Clave de acceso del profesional (6 números). La asigna la oficina; se muestra una sola vez para entregarla en persona."""
    import secrets
    from ..security import hash_password
    clave = f"{secrets.randbelow(1000000):06d}"
    t.pin_hash = hash_password(clave)
    return clave


def tecnico_dict(db: Session, t: Tecnico, fecha: str) -> dict:
    return {"id": t.id, "nombre": t.user.nombre, "telefono": t.user.telefono, "cedula": t.user.cedula,
            "rol": "ayudante" if t.es_ayudante else "tecnico", "grupo": t.grupo, "tienda": t.tienda.nombre,
            "zona": t.tienda.zona, "verificado": t.verificado, "disponible": t.disponible, "reten_activo": t.reten_activo,
            "foto_rostro": t.foto_rostro, "selfie_cedula": t.selfie_cedula, "foto_perfil": t.foto_perfil,
            "verificacion_facial": {"resultado": t.rostro_resultado, "similitud": round(t.rostro_similitud, 3),
                                    "similitud_cedula": round(t.rostro_similitud_cedula, 3) if t.rostro_similitud_cedula else None},
            "huella_registrada": t.huella_registrada, "email": t.user.email,
            "registro_app_completo": bool(t.foto_rostro and t.selfie_cedula and t.huella_registrada),
            "documentos_faltantes": [d for d, _ in documentos_pendientes(t)],
            "alta_en": t.alta_en.isoformat() + "Z" if t.alta_en else None,
            "jefe": t.jefe.user.nombre if t.jefe else None,
            "ayudantes": [{"id": a.id, "nombre": a.user.nombre, "verificado": a.verificado} for a in t.ayudantes],
            "ordenes_hoy": asignacion.carga(db, t.id, fecha) if not t.es_ayudante else None}


@router.get("/resumen")
def resumen(fecha: dt.date | None = None, zona: str | None = None, tienda_id: int | None = None,
            user: User = Depends(control), db: Session = Depends(get_db)):
    f = fecha or asignacion.hoy()
    tid = tienda_permitida(user, tienda_id)
    q = select(Orden).where(Orden.fecha == f.isoformat()).order_by(Orden.franja, Orden.id)
    if zona:
        q = q.where(Orden.zona == zona)
    if tid:
        q = q.where(Orden.tienda_id == tid)
    ords = db.scalars(q).all()
    cuenta = lambda *est: sum(1 for o in ords if o.estado in est)
    guardia = asignacion.grupo_de_guardia(f)
    tecs = [t for t in db.scalars(select(Tecnico).order_by(Tecnico.tienda_id, Tecnico.grupo, Tecnico.id)) if not tid or t.tienda_id == tid]
    principales = [t for t in tecs if not t.es_ayudante]
    tiendas = [ti for ti in db.scalars(select(Tienda).where(Tienda.eliminada_en.is_(None)).order_by(Tienda.id)) if not tid or ti.id == tid]
    incs = [i for i in db.scalars(select(Incidencia).where(Incidencia.abierta.is_(True)).order_by(Incidencia.id.desc()))
            if not tid or (i.tecnico_id and db.get(Tecnico, i.tecnico_id).tienda_id == tid)]
    por_tipo = {k: sum(1 for o in ords if o.tipo_servicio == k) for k in ("traslado", "instalacion", "traslado_instalacion")}
    return {
        "fecha": f.isoformat(), "grupo_de_guardia": guardia,
        "indicadores": {"ordenes": len(ords), "sin_tecnico": sum(1 for o in ords if not o.tecnico_id and o.estado != "cancelado"),
                        "en_ruta_o_en_servicio": cuenta("en_ruta", "en_progreso"), "completadas": cuenta("completado"),
                        "incidencias_abiertas": len(incs),
                        "en_pausa_inspeccion": sum(1 for o in ords if o.requiere_inspeccion and o.estado in ("solicitud_enviada", "tecnico_asignado", "cita_confirmada") and o.pausa_desde is not None), "por_tipo_servicio": por_tipo},
        "ordenes": [svc.vista(o, user.rol) for o in ords],
        "incidencias": [{"id": i.id, "texto": i.texto, "orden_id": i.orden_id,
                         "tecnico": db.get(Tecnico, i.tecnico_id).user.nombre if i.tecnico_id else None,
                         "fecha": i.creado.isoformat() + "Z"} for i in incs],
        "reten": [tecnico_dict(db, t, f.isoformat()) for t in principales if t.grupo == "RETEN"],
        "tiendas": [{"id": ti.id, "nombre": ti.nombre, "zona": ti.zona,
                     "grupos": [{"grupo": g, "de_guardia": g == guardia,
                                 "tecnicos": [tecnico_dict(db, t, f.isoformat()) for t in principales if t.tienda_id == ti.id and t.grupo == g]}
                                for g in GRUPOS if g != "RETEN"]} for ti in tiendas],
        "pendientes_de_alta": [tecnico_dict(db, t, f.isoformat()) for t in tecs if not t.verificado and t.alta_en is None],
    }


def orden_controlada(db: Session, user: User, orden_id: int) -> Orden:
    o = db.get(Orden, orden_id)
    if not o or (user.rol == "tecnico_supervisor" and o.tienda_id != user.tienda_id):
        raise HTTPException(404, "Orden no encontrada")
    return o


def tecnico_controlado(db: Session, user: User, tec_id: int) -> Tecnico:
    t = db.get(Tecnico, tec_id)
    if not t or (user.rol == "tecnico_supervisor" and t.tienda_id != user.tienda_id):
        raise HTTPException(404, "Técnico no encontrado")
    return t


class Reasignar(BaseModel):
    tecnico_id: int | None = None       # vacío = el sistema elige (los ayudantes salen solos: los activos de su equipo)
    instalador_id: int | None = None    # traslado e instalación: otro profesional instala después de la entrega (vacío = el mismo)
    motivo: str = Field(default="", max_length=300)  # por qué se cambió lo que eligió GOMO IA (le enseña)


@router.post("/ordenes/{orden_id}/reasignar")
def reasignar(orden_id: int, body: Reasignar, user: User = Depends(asigna), db: Session = Depends(get_db)):
    o = orden_controlada(db, user, orden_id)
    svc.exigir_estado(o, "solicitud_enviada", "tecnico_asignado", "cita_confirmada")
    if o.en_instalacion:
        return _cambiar_instalador(db, o, body, user)
    anteriores = ([o.tecnico] if o.tecnico else []) + list(o.ayudantes) + ([o.instalador] if o.dividida else [])
    if body.tecnico_id:
        t = tecnico_controlado(db, user, body.tecnico_id)
        if not t.verificado or t.es_ayudante:
            raise HTTPException(422, "Elige un técnico principal verificado")
        svc.poner_cuadrilla(db, o, t)
        svc.poner_instalador(db, o, _instalador(db, user, o, body.instalador_id) if body.instalador_id and body.instalador_id != t.id else None)
        o.sugerido_id, o.oferta_vence = None, cerebro.plazo_oferta(o)
        svc.registrar(db, o, "tecnico_asignado", user, f"Asignada por {user.nombre} a {svc.nombres_cuadrilla(o)}"
                      + (f" · motivo: {body.motivo.strip()}" if body.motivo.strip() else ""))
        svc.avisar_cuadrilla(db, o)
        svc.avisar_instalador(db, o)
        cerebro.resolver(db, o, t.id, user.id, body.motivo)
    else:
        svc.poner_cuadrilla(db, o, None)
        svc.poner_instalador(db, o, None)
        o.sugerido_id = None
        db.flush()
        if not svc.asignar(db, o, user, f"Reasignación automática pedida por {user.nombre}", automatico=False):
            svc.registrar(db, o, "solicitud_enviada", user, "Sin técnico disponible")
        cerebro.resolver(db, o, o.tecnico_id, user.id, body.motivo or "Pidió que el sistema eligiera de nuevo")
    actuales = ([o.tecnico] if o.tecnico else []) + list(o.ayudantes) + ([o.instalador] if o.dividida else [])
    for t in anteriores:
        if t not in actuales:
            notificar(db, t.user_id, f"{o.codigo} reasignada", "Esta orden ya no está en tu ruta.", o.id)
    svc.avisar_seguimiento(db, o, f"{o.codigo} reasignada", svc.nombres_cuadrilla(o))
    db.commit()
    return svc.vista(o, user.rol)


def _instalador(db: Session, user: User, o: Orden, tid: int) -> Tecnico:
    """El técnico que instala por separado: solo en «traslado e instalación», principal, verificado y que instale."""
    if o.tipo_servicio != "traslado_instalacion":
        raise HTTPException(422, "Solo las órdenes de traslado e instalación llevan conductor y técnico por separado")
    t = tecnico_controlado(db, user, tid)
    if not t.verificado or t.es_ayudante or not t.instala:
        raise HTTPException(422, "El técnico que instala debe ser un técnico instalador verificado")
    return t


def _cambiar_instalador(db: Session, o: Orden, body: Reasignar, user: User):
    """El conductor ya entregó: solo se puede cambiar quién instala."""
    if not body.instalador_id or body.instalador_id == o.tecnico_id:
        raise HTTPException(422, "El equipo ya se entregó: elige el técnico que va a instalar")
    anterior = o.instalador
    t = _instalador(db, user, o, body.instalador_id)
    svc.poner_instalador(db, o, t)
    svc.registrar(db, o, o.estado, user, f"Instalación reasignada por {user.nombre} a {t.user.nombre}"
                  + (f" · motivo: {body.motivo.strip()}" if body.motivo.strip() else ""))
    svc.avisar_instalador(db, o)
    notificar(db, t.user_id, f"{o.codigo}: ya puedes salir a instalar", f"El equipo ya está en {o.direccion}.", o.id)
    if anterior and anterior.id != t.id:
        notificar(db, anterior.user_id, f"{o.codigo} reasignada", "Esta instalación ya no está en tu ruta.", o.id)
    svc.avisar_seguimiento(db, o, f"{o.codigo}: instalación reasignada", svc.nombres_cuadrilla(o))
    db.commit()
    return svc.vista(o, user.rol)


@router.post("/incidencias/{inc_id}/resolver")
def resolver(inc_id: int, user: User = Depends(control), db: Session = Depends(get_db)):
    i = db.get(Incidencia, inc_id)
    if not i:
        raise HTTPException(404)
    if i.tecnico_id:
        tecnico_controlado(db, user, i.tecnico_id)
    i.abierta = False
    db.commit()
    return {"ok": True}


class Activo(BaseModel):
    activo: bool


@router.post("/tecnicos/{tec_id}/reten")
def activar_reten(tec_id: int, body: Activo, user: User = Depends(control), db: Session = Depends(get_db)):
    t = tecnico_controlado(db, user, tec_id)
    if t.grupo != "RETEN" or t.es_ayudante:
        raise HTTPException(422, "Ese técnico no es de la Guardia Retén")
    t.reten_activo = body.activo
    if body.activo:
        notificar(db, t.user_id, "Guardia Retén activada", "Quedas disponible para recibir órdenes hoy.")
        for a in t.ayudantes:
            notificar(db, a.user_id, "Guardia Retén activada", f"Sales con {t.user.nombre} si llega una orden.")
        db.flush()
        for o in db.scalars(select(Orden).where(Orden.tecnico_id.is_(None), Orden.estado == "solicitud_enviada")):
            if svc.asignar(db, o, user, "Asignada a Guardia Retén", automatico=False):
                svc.avisar_seguimiento(db, o, f"{o.codigo} asignada", svc.nombres_cuadrilla(o))
    db.commit()
    return tecnico_dict(db, t, asignacion.hoy().isoformat())


# ---------- Expediente y alta en la oficina ----------

def doc_dict(d: Documento) -> dict:
    return {"id": d.id, "tipo": d.tipo, "tipo_texto": TIPOS_DOCUMENTO.get(d.tipo, d.tipo), "url": d.url,
            "descripcion": d.descripcion, "vence": d.vence, "fecha": d.creado.isoformat() + "Z"}


@router.get("/tecnicos/{tec_id}/expediente")
def expediente(tec_id: int, user: User = Depends(control), db: Session = Depends(get_db)):
    t = tecnico_controlado(db, user, tec_id)
    from .presupuestos import cuenta_tecnico
    return tecnico_dict(db, t, asignacion.hoy().isoformat()) | {
        "documentos": [doc_dict(d) for d in t.documentos], "tipos_documento": TIPOS_DOCUMENTO, "cuenta_pago": cuenta_tecnico(t)}


class NuevoDocumento(BaseModel):
    tipo: str
    url: str = Field(min_length=5, max_length=200)  # foto subida antes con POST /archivos
    descripcion: str = Field(default="", max_length=200)
    vence: str = Field(default="", max_length=10)


FOTOS_IDENTIDAD = {"selfie_cedula": "Foto con la cédula", "foto_rostro": "Foto del rostro"}


def _permiso_documentos(user: User) -> None:
    from ..deps import permisos_de
    if not ({"altas_tecnicos", "editar_profesionales"} & set(permisos_de(user))):
        exigir_permiso(user, "editar_profesionales")


@router.post("/tecnicos/{tec_id}/documentos")
def agregar_documento(tec_id: int, body: NuevoDocumento, user: User = Depends(require("tecnico_supervisor", "supervisor", "sistemas")), db: Session = Depends(get_db)):
    """En la oficina: foto de perfil, cédula, licencia, documentos del vehículo y otros."""
    _permiso_documentos(user)
    t = tecnico_controlado(db, user, tec_id)
    if body.tipo in FOTOS_IDENTIDAD:  # se guardan en la verificación de identidad, no como documento
        if t.es_ayudante:
            raise HTTPException(422, "El ayudante no necesita fotos de verificación: basta su foto de perfil y su cédula")
        if body.tipo == "selfie_cedula":
            t.selfie_cedula = body.url
        else:
            t.foto_rostro = body.url
            if t.rostro_resultado != "oficina":
                t.rostro_resultado = "revision_manual"  # foto subida en la oficina: falta confirmar en persona o compararla a mano
        db.add(PerfilCambio(tecnico_id=t.id, user_id=user.id, texto=f"subió desde el panel la {FOTOS_IDENTIDAD[body.tipo].lower()}"))
        db.commit()
        return {"tipo": body.tipo, "url": body.url, "identidad": True}
    if body.tipo not in TIPOS_DOCUMENTO:
        raise HTTPException(422, "Tipo de documento inválido")
    d = Documento(tecnico_id=t.id, tipo=body.tipo, url=body.url, descripcion=body.descripcion.strip(), vence=body.vence,
                  subido_por=user.id)
    db.add(d)
    db.add(PerfilCambio(tecnico_id=t.id, user_id=user.id, texto=f"agregó el documento «{TIPOS_DOCUMENTO[body.tipo]}»", despues=body.vence and f"vence {body.vence}" or ""))
    if body.tipo == "foto_perfil":
        t.foto_perfil = body.url
    db.commit()
    return doc_dict(d)


@router.delete("/tecnicos/{tec_id}/documentos/{doc_id}")
def borrar_documento(tec_id: int, doc_id: int, user: User = Depends(require("tecnico_supervisor", "supervisor", "sistemas")), db: Session = Depends(get_db)):
    _permiso_documentos(user)
    t = tecnico_controlado(db, user, tec_id)
    d = db.get(Documento, doc_id)
    if not d or d.tecnico_id != t.id:
        raise HTTPException(404)
    if d.tipo == "foto_perfil" and t.foto_perfil == d.url:
        t.foto_perfil = None
    db.add(PerfilCambio(tecnico_id=t.id, user_id=user.id, texto=f"quitó el documento «{TIPOS_DOCUMENTO.get(d.tipo, d.tipo)}»"))
    db.delete(d)
    db.commit()
    return {"ok": True}


class Alta(BaseModel):
    grupo: str | None = None    # técnicos: A, B, C (o RETEN)
    jefe_id: int | None = None  # ayudantes: técnico con el que salen (toma su grupo)
    forzar: bool = False        # dar el alta aunque falten requisitos (permiso «alta_sin_requisitos»)
    motivo: str = Field(default="", max_length=200)


def requisitos_faltantes(t: Tecnico) -> list[dict]:
    """Lo que le falta para el alta, con una clave para que el panel ofrezca cómo resolverlo."""
    falta = []
    if not t.es_ayudante:  # el técnico se registra en la app; el ayudante puede registrarse completo en la oficina
        oficina = t.rostro_resultado == "oficina"
        if not t.selfie_cedula and not oficina:
            falta.append({"clave": "selfie_cedula", "texto": "Foto con la cédula (se toma en la app o se sube en el Expediente)"})
        if t.rostro_resultado == "no_coincide":
            falta.append({"clave": "verificacion_facial", "texto": "Verificación facial aprobada (la cara no coincide con la de la cédula: pide un nuevo escaneo o verifícalo en persona)"})
        elif not oficina and not t.foto_rostro:
            falta.append({"clave": "verificacion_facial", "texto": "Verificación facial (escaneo en la app, o verificarlo en persona en la oficina)"})
        if not t.huella_registrada and not oficina:
            falta.append({"clave": "huella", "texto": "Huella (se activa en la app, en su teléfono)"})
        from .presupuestos import cuenta_tecnico
        if not cuenta_tecnico(t)["registrada"]:
            falta.append({"clave": "cuenta", "texto": "Datos bancarios o de pago móvil (para pagarle sus servicios)"})
    for d, motivo in documentos_pendientes(t):
        falta.append({"clave": "doc:" + d, "texto": TIPOS_DOCUMENTO[d] + (" (vencido)" if motivo == "vencido" else "")})
    return falta


@router.post("/tecnicos/{tec_id}/alta")
def dar_de_alta(tec_id: int, body: Alta, user: User = Depends(control), db: Session = Depends(get_db)):
    """Alta inmediata en la oficina: exige registro completo en la app y expediente mínimo."""
    exigir_permiso(user, "altas_tecnicos")
    t = tecnico_controlado(db, user, tec_id)
    from ..deps import permisos_de
    falta = requisitos_faltantes(t)
    puede_forzar = "alta_sin_requisitos" in permisos_de(user)
    if falta and not body.forzar:
        raise HTTPException(422, {"mensaje": f"Le falta{'n' if len(falta) > 1 else ''} {len(falta)} requisito{'s' if len(falta) > 1 else ''} para el alta",
                                  "faltan": [f["texto"] for f in falta], "faltan_claves": [f["clave"] for f in falta], "puede_forzar": puede_forzar})
    if falta:
        if not puede_forzar:
            raise HTTPException(403, "Para dar el alta aunque falten requisitos necesitas el permiso «Dar el alta aunque falten requisitos»")
        if len(body.motivo.strip()) < 5:
            raise HTTPException(422, "Escribe el motivo para dar el alta aunque falten requisitos")
    t.alta_excepciones = [f["texto"] for f in falta]
    if falta:
        db.add(PerfilCambio(tecnico_id=t.id, user_id=user.id, texto=f"le dio el alta aunque faltaba: {'; '.join(t.alta_excepciones)}"[:300],
                            despues=f"Motivo: {body.motivo.strip()}"[:200]))
    if t.es_ayudante:
        jefe_id = body.jefe_id or t.jefe_id  # si su técnico ya lo anotó, sale con él
        jefe = tecnico_controlado(db, user, jefe_id) if jefe_id else None
        if not jefe or jefe.es_ayudante or jefe.tienda_id != t.tienda_id:
            raise HTTPException(422, "Indica el técnico de la tienda con el que saldrá el ayudante")
        t.jefe_id, t.grupo = jefe.id, jefe.grupo
    else:
        if body.grupo not in GRUPOS:
            raise HTTPException(422, "Asigna uno de los grupos: A, B o C (o RETEN)")
        t.grupo = body.grupo
        for a in t.ayudantes:
            a.grupo = t.grupo
    t.verificado, t.alta_en, t.alta_por = True, ahora(), user.id
    if t.es_ayudante:  # con el alta ya sale con su profesional en las órdenes por salir
        svc.sincronizar_ayudantes(db, t.jefe)
    grupo_txt = f"Grupo {t.grupo}" if t.grupo != "RETEN" else "Guardia Retén"
    clave = None
    if not t.es_ayudante:  # la oficina le asigna su clave de acceso a la app
        clave = nueva_clave(t)
        db.add(PerfilCambio(tecnico_id=t.id, user_id=user.id, texto="le asignó su clave de acceso al darle el alta"))
    aviso(db, t.user_id, "bienvenida_profesional", tienda=t.tienda.nombre, grupo=grupo_txt)
    db.commit()
    return tecnico_dict(db, t, asignacion.hoy().isoformat()) | ({"clave": clave} if clave else {})


@router.post("/tecnicos/{tec_id}/suspender")
def suspender(tec_id: int, body: Activo, user: User = Depends(control), db: Session = Depends(get_db)):
    """Quita (activo=true) o devuelve (activo=false) la verificación: un técnico suspendido no recibe órdenes."""
    t = tecnico_controlado(db, user, tec_id)
    if not body.activo and t.alta_en is None:
        raise HTTPException(422, "Ese técnico aún no tiene alta; usa «dar de alta»")
    t.verificado = not body.activo
    notificar(db, t.user_id, "Cuenta suspendida" if body.activo else "Cuenta reactivada",
              "Comunícate con la oficina." if body.activo else "Ya puedes recibir órdenes.")
    db.commit()
    return tecnico_dict(db, t, asignacion.hoy().isoformat())


@router.post("/tecnicos/{tec_id}/disponible")
def disponible(tec_id: int, body: Activo, user: User = Depends(control), db: Session = Depends(get_db)):
    t = tecnico_controlado(db, user, tec_id)
    t.disponible = body.activo
    db.commit()
    return tecnico_dict(db, t, asignacion.hoy().isoformat())


class NuevoUsuario(BaseModel):
    nombre: str = Field(min_length=2, max_length=120)
    telefono: str = Field(min_length=7, max_length=30)
    email: str | None = None
    cedula: str | None = Field(default=None, max_length=20)
    password: str = Field(min_length=6, max_length=100)
    rol: str
    tienda_id: int | None = None
    grupo: str | None = None   # técnicos: A, B, C o RETEN
    jefe_id: int | None = None  # ayudantes: el técnico con el que salen
    lat: float | None = None
    lng: float | None = None


@router.post("/usuarios")
def crear_usuario(body: NuevoUsuario, user: User = Depends(control), db: Session = Depends(get_db)):
    if body.rol not in PUEDE_CREAR.get(user.rol, ()):
        raise HTTPException(403, "No puedes crear usuarios con ese rol")
    tienda_id = user.tienda_id if user.rol == "tecnico_supervisor" else body.tienda_id
    tel = limpiar_tel(body.telefono)
    if db.scalar(select(User).where(User.telefono == tel)):
        raise HTTPException(409, "Ese teléfono ya está registrado")
    if body.rol in ("agente", "tecnico", "ayudante", "tecnico_supervisor") and not db.get(Tienda, tienda_id or 0):
        raise HTTPException(422, "Indica la tienda")
    jefe = None
    if body.rol == "ayudante":
        jefe = db.get(Tecnico, body.jefe_id or 0)
        if not jefe or jefe.es_ayudante or jefe.tienda_id != tienda_id:
            raise HTTPException(422, "Indica el técnico de esa tienda con el que sale el ayudante")
    if body.rol == "tecnico" and body.grupo not in GRUPOS:
        raise HTTPException(422, "Grupo inválido (A, B, C o RETEN)")
    u = User(nombre=body.nombre.strip(), telefono=tel, email=(body.email or "").strip().lower() or None, cedula=body.cedula,
             password_hash=hash_password(body.password), rol=body.rol, tienda_id=tienda_id)
    db.add(u)
    db.flush()
    if body.rol in ("tecnico", "ayudante"):
        db.add(Tecnico(user_id=u.id, tienda_id=tienda_id, grupo=jefe.grupo if jefe else body.grupo,
                       lat=body.lat, lng=body.lng, es_ayudante=bool(jefe), jefe_id=jefe.id if jefe else None))
    db.commit()
    db.refresh(u)
    return perfil(u)


class CambiarJefe(BaseModel):
    jefe_id: int


@router.post("/ayudantes/{tec_id}/jefe")
def cambiar_jefe(tec_id: int, body: CambiarJefe, user: User = Depends(control), db: Session = Depends(get_db)):
    a = tecnico_controlado(db, user, tec_id)
    jefe = tecnico_controlado(db, user, body.jefe_id)
    if not a.es_ayudante or jefe.es_ayudante:
        raise HTTPException(422, "Asigna un ayudante a un técnico principal")
    antes = a.jefe
    a.jefe_id, a.grupo = jefe.id, jefe.grupo
    for j in (antes, jefe):  # sus órdenes por salir toman el equipo nuevo
        svc.sincronizar_ayudantes(db, j)
    db.commit()
    return tecnico_dict(db, a, asignacion.hoy().isoformat())


# ---------- Analítica y mapa en vivo ----------

@router.get("/analitica")
def ver_analitica(desde: dt.date | None = None, hasta: dt.date | None = None, tienda_id: int | None = None,
                  user: User = Depends(control), db: Session = Depends(get_db)):
    from .. import analitica
    h = hasta or asignacion.hoy()
    d = desde or (h - dt.timedelta(days=29))
    return analitica.calcular(db, d, h, tienda_permitida(user, tienda_id))


@router.get("/mapa")
def mapa(user: User = Depends(control), db: Session = Depends(get_db)):
    """Tiendas, cuadrillas con su última posición GPS y destino, para el mapa en vivo."""
    tid = tienda_permitida(user, None)
    hoy = asignacion.hoy().isoformat()
    tiendas = [t for t in db.scalars(select(Tienda).where(Tienda.eliminada_en.is_(None))) if not tid or t.id == tid]
    abiertas = db.scalars(select(Orden).where(Orden.fecha == hoy, Orden.estado.in_(("tecnico_asignado", "cita_confirmada", "en_ruta", "en_progreso")))).all()
    por_tec = {}
    for o in abiertas:
        if o.tecnico_id and (o.tecnico_id not in por_tec or o.estado in ("en_ruta", "en_progreso")):
            por_tec[o.tecnico_id] = o
    guardia = asignacion.grupo_de_guardia(asignacion.hoy())
    tecs = []
    for t in db.scalars(select(Tecnico).where(Tecnico.es_ayudante.is_(False), Tecnico.verificado.is_(True))):
        if tid and t.tienda_id != tid:
            continue
        o = por_tec.get(t.id)
        de_guardia = (t.grupo == guardia or (t.grupo == "RETEN" and t.reten_activo) or t.respaldo_activo_fecha == hoy) and t.ausente_fecha != hoy
        if not o and not de_guardia:
            continue
        estado = "en_ruta" if o and o.estado == "en_ruta" else "en_servicio" if o and o.estado == "en_progreso" else "asignado" if o else "disponible"
        tecs.append({"id": t.id, "nombre": t.user.nombre, "ayudantes": [a.user.nombre for a in t.ayudantes], "grupo": t.grupo,
                     "estado": estado, "luz": "roja" if estado in ("en_ruta", "en_servicio") else "verde", "lat": t.lat_actual or t.lat or t.tienda.lat, "lng": t.lng_actual or t.lng or t.tienda.lng,
                     "gps_en": t.ubicacion_en.isoformat() + "Z" if t.ubicacion_en else None,
                     "orden": {"codigo": o.codigo, "servicio": o.tipo_servicio, "direccion": o.direccion, "lat": o.lat, "lng": o.lng,
                               "franja": o.franja} if o else None})
    return {"tiendas": [{"id": t.id, "nombre": t.nombre, "zona": t.zona, "direccion": t.direccion, "lat": t.lat, "lng": t.lng} for t in tiendas],
            "tecnicos": tecs}


# ---------- Equipo de hoy: luz verde/roja y respaldo del día ----------

def _luz(db: Session, t: Tecnico, hoy_: str, guardia: str) -> dict:
    activa = db.scalar(select(Orden).where(Orden.tecnico_id == t.id, Orden.fecha == hoy_, Orden.estado.in_(("en_ruta", "en_progreso"))))
    pendientes = db.scalars(select(Orden).where(Orden.tecnico_id == t.id, Orden.fecha == hoy_,
                                                Orden.estado.in_(("tecnico_asignado", "cita_confirmada")))).all()
    trabaja = (t.grupo == guardia or (t.grupo == "RETEN" and t.reten_activo) or t.respaldo_activo_fecha == hoy_)
    if t.ausente_fecha == hoy_ or not t.disponible:
        luz, texto = "gris", "No disponible hoy"
    elif activa:
        luz, texto = "roja", f"Ocupado · {activa.codigo} {'en ruta' if activa.estado == 'en_ruta' else 'en servicio'}"
    else:
        luz, texto = "verde", "Disponible" + (f" · {len(pendientes)} orden(es) más tarde" if pendientes else "")
    return tecnico_dict(db, t, hoy_) | {"luz": luz, "estado_texto": texto, "trabaja_hoy": trabaja,
                                         "ausente_motivo": t.ausente_motivo if t.ausente_fecha == hoy_ else "",
                                         "orden_activa": activa.codigo if activa else None, "pendientes_hoy": len(pendientes),
                                         "respaldo_ofrecido": t.respaldo_fecha == hoy_, "respaldo_activo": t.respaldo_activo_fecha == hoy_,
                                         "ubicacion": asignacion.estado_ubicacion(t)}


@router.get("/equipo-hoy")
def equipo_hoy(user: User = Depends(control), db: Session = Depends(get_db)):
    """Quién trabaja hoy (luz verde = disponible, roja = ocupado, gris = no disponible) y el respaldo del día."""
    tid = tienda_permitida(user, None)
    hoy_d = asignacion.hoy()
    hoy_, guardia = hoy_d.isoformat(), asignacion.grupo_de_guardia(hoy_d)
    tecs = [t for t in db.scalars(select(Tecnico).where(Tecnico.es_ayudante.is_(False), Tecnico.verificado.is_(True)).order_by(Tecnico.id))
            if not tid or t.tienda_id == tid]
    filas = [_luz(db, t, hoy_, guardia) for t in tecs]
    equipo = [f for f in filas if f["trabaja_hoy"]]
    respaldo = [f for f in filas if not f["trabaja_hoy"] and (f["grupo"] == "RETEN" or f["respaldo_ofrecido"]) and f["luz"] != "gris"]
    sin_tecnico = db.scalar(select(func.count(Orden.id)).where(Orden.fecha == hoy_, Orden.tecnico_id.is_(None), Orden.estado == "solicitud_enviada")) or 0
    ausentes = [f for f in equipo if f["luz"] == "gris"]
    por_reasignar = sum(f["pendientes_hoy"] for f in ausentes)
    return {
        "fecha": hoy_, "grupo_de_guardia": guardia,
        "resumen": {"verdes": sum(f["luz"] == "verde" for f in equipo), "rojas": sum(f["luz"] == "roja" for f in equipo),
                    "grises": len(ausentes), "ordenes_sin_tecnico": sin_tecnico, "ordenes_de_ausentes": por_reasignar},
        "faltan_tecnicos": bool(ausentes or sin_tecnico),
        "sin_ubicacion": [f["nombre"] for f in equipo if f["ubicacion"]["obligatoria"] and not f["ubicacion"]["compartiendo"]],
        "equipo": equipo,
        "respaldo": respaldo,
    }


@router.post("/tecnicos/{tec_id}/respaldo")
def activar_respaldo(tec_id: int, body: Activo, user: User = Depends(control), db: Session = Depends(get_db)):
    """Activa a un técnico de respaldo para hoy y le pasa las órdenes sin técnico o de técnicos ausentes."""
    t = tecnico_controlado(db, user, tec_id)
    if t.es_ayudante or not t.verificado:
        raise HTTPException(422, "Elige un técnico principal con alta")
    hoy_ = asignacion.hoy().isoformat()
    t.respaldo_activo_fecha = hoy_ if body.activo else None
    if t.grupo == "RETEN":
        t.reten_activo = body.activo
    reasignadas = []
    if body.activo:
        notificar(db, t.user_id, "Te activaron como respaldo", "Hoy recibirás órdenes. Revisa tu app.")
        for a in t.ayudantes:
            notificar(db, a.user_id, "Respaldo activado", f"Hoy sales con {t.user.nombre}.")
        db.flush()
        huerfanas = db.scalars(select(Orden).where(Orden.fecha == hoy_, Orden.estado.in_(("solicitud_enviada", "tecnico_asignado", "cita_confirmada")))).all()
        for o in huerfanas:
            ausente = o.tecnico and (o.tecnico.ausente_fecha == hoy_ or not o.tecnico.disponible)
            if o.tecnico_id is None or ausente:
                anteriores = ([o.tecnico] if o.tecnico else []) + list(o.ayudantes)
                svc.poner_cuadrilla(db, o, None)
                db.flush()
                if svc.asignar(db, o, user, "Reasignada al respaldo del día", automatico=False):
                    reasignadas.append(o.codigo)
                    for x in anteriores:
                        notificar(db, x.user_id, f"{o.codigo} reasignada", "Esta orden pasó al respaldo del día.", o.id)
                    svc.avisar_seguimiento(db, o, f"{o.codigo} reasignada", svc.nombres_cuadrilla(o))
                else:
                    svc.registrar(db, o, "solicitud_enviada", user, "Sin técnico disponible")
    db.commit()
    return {"activo": body.activo, "reasignadas": reasignadas}


# ---------- Cerebro de asignación: aprobar sugerencias, medir aciertos, modo y pesos ----------
@router.post("/ordenes/{orden_id}/aprobar")
def aprobar(orden_id: int, user: User = Depends(asigna), db: Session = Depends(get_db)):
    """Modo «Sugerir»: la persona aprueba al profesional que propuso el cerebro."""
    o = orden_controlada(db, user, orden_id)
    svc.exigir_estado(o, "solicitud_enviada")
    svc.aprobar_sugerencia(db, o, user)
    db.commit()
    return svc.vista(o, user.rol)


@router.post("/ordenes/{orden_id}/visto-bueno")
def visto_bueno(orden_id: int, user: User = Depends(asigna), db: Session = Depends(get_db)):
    """Modo «Automático con revisión»: la persona revisó la asignación y está bien."""
    o = orden_controlada(db, user, orden_id)
    d = cerebro.ultima_decision(db, o.id)
    if not d or d.resultado != "pendiente":
        raise HTTPException(409, "Esta orden no tiene una asignación de GOMO IA por revisar")
    cerebro.resolver(db, o, d.sugerido_id, user.id)
    db.commit()
    return {"ok": True}


@router.get("/en-camino")
def en_camino(user: User = Depends(asigna), db: Session = Depends(get_db)):
    """Órdenes de hoy por salir o en camino, con su hora de llegada y la vigilancia (alarma y plan B)."""
    from .. import llegada
    filas = []
    for o in db.scalars(select(Orden).where(Orden.fecha == asignacion.hoy().isoformat(),
                                            Orden.estado.in_(("tecnico_asignado", "cita_confirmada", "en_ruta", "en_progreso"))).order_by(Orden.franja, Orden.id)):
        if user.rol == "tecnico_supervisor" and o.tienda_id != user.tienda_id:
            continue
        filas.append({"orden_id": o.id, "codigo": o.codigo, "estado": o.estado, "franja": o.franja, "direccion": o.direccion,
                      "zona": o.zona, "tecnico": svc.ficha(o.tecnico), "llegada": llegada.vista(o)})
    return {"ordenes": filas, "precision": llegada.precision(db)}


@router.post("/ordenes/{orden_id}/plan-b")
def usar_plan_b(orden_id: int, user: User = Depends(asigna), db: Session = Depends(get_db)):
    """Pasa la orden al profesional del plan B (si todavía no lleva la compra en el camión)."""
    o = orden_controlada(db, user, orden_id)
    pb = (o.vigilancia or {}).get("plan_b")
    if not pb:
        raise HTTPException(409, "Esta orden no tiene un plan B")
    if o.estado == "en_ruta" and o.retirado_en:
        raise HTTPException(409, "La cuadrilla ya lleva la compra en el camión: llama al profesional antes de cambiarla")
    svc.exigir_estado(o, "tecnico_asignado", "cita_confirmada", "en_ruta")
    t = db.get(Tecnico, pb["id"])
    if not t or not t.verificado or not t.disponible:
        raise HTTPException(409, "El profesional del plan B ya no está disponible")
    anterior = o.tecnico
    o.rechazados = list(o.rechazados or []) + ([anterior.id] if anterior else [])
    o.salida_en = o.eta_llegada = o.eta_prometida = None
    o.vigilancia = {}
    svc.dar_orden(db, o, t, user, f"Plan B activado por {user.nombre}")
    if anterior:
        notificar(db, anterior.user_id, f"{o.codigo} pasó a otro profesional", "El centro de control activó el plan B.", o.id)
    db.commit()
    return svc.vista(o, user.rol)


def _pendientes(db: Session, user: User) -> list[dict]:
    from ..models import DecisionCerebro
    q = select(DecisionCerebro).where(DecisionCerebro.resultado == "pendiente").order_by(DecisionCerebro.id.desc()).limit(60)
    filas = []
    for d in db.scalars(q):
        o = db.get(Orden, d.orden_id)
        if not o or o.estado in ("cancelado", "completado") or (user.rol == "tecnico_supervisor" and o.tienda_id != user.tienda_id):
            continue
        sug = db.get(Tecnico, d.sugerido_id) if d.sugerido_id else None
        filas.append({"orden_id": o.id, "codigo": o.codigo, "modo": d.modo, "fecha": o.fecha, "franja": o.franja,
                      "servicio": svc.descripcion(o), "direccion": o.direccion, "zona": o.zona,
                      "sugerido": svc.ficha(sug), "asignado": svc.ficha(o.tecnico), "revision": o.revision or [],
                      "requiere_dos": o.requiere_dos, "creado": d.creado.isoformat() + "Z"})
    return filas


@router.get("/asignaciones/cuenta")
def cuenta_asignaciones(user: User = Depends(asigna), db: Session = Depends(get_db)):
    """Para el contador del menú: cuántas asignaciones esperan aprobación o revisión."""
    return {"pendientes": len(_pendientes(db, user))}


@router.get("/asignaciones")
def asignaciones(user: User = Depends(asigna), db: Session = Depends(get_db)):
    """Centro de control: lo que GOMO IA sugirió (o asignó en modo revisión) y espera una persona."""
    return {"activo": cerebro.activo(db), "modo": cerebro.modo(db), "modo_texto": cerebro.MODOS[cerebro.modo(db)], "pendientes": _pendientes(db, user)}


# ---------- GOMO IA: solo el CEO, con su clave de acceso ----------
import secrets as _secrets
import time as _time

_LLAVES: dict[str, float] = {}           # llave de sesión de GOMO IA → vence (segundos)
_FALLOS: dict[int, list[float]] = {}     # intentos fallidos por usuario
MINUTOS_LLAVE = 15


def solo_ceo(user: User = Depends(current_user)) -> User:
    if user.rol != "superadmin" or not user.es_ceo:
        raise HTTPException(403, "GOMO IA es solo para el CEO")
    return user


def con_llave(x_cerebro: str = Header(default=""), user: User = Depends(solo_ceo)) -> User:
    vence = _LLAVES.get(x_cerebro)
    if not vence or vence < _time.time():
        _LLAVES.pop(x_cerebro, None)
        raise HTTPException(423, "Escribe tu clave de GOMO IA")
    _LLAVES[x_cerebro] = _time.time() + MINUTOS_LLAVE * 60  # se mantiene abierto mientras se usa
    return user


class ClaveCerebro(BaseModel):
    clave: str = Field(min_length=6, max_length=64)
    nueva: str | None = Field(default=None, min_length=6, max_length=64)


@router.get("/cerebro/acceso")
def acceso_cerebro(user: User = Depends(solo_ceo), db: Session = Depends(get_db)):
    return {"tiene_clave": bool(db.get(ConfigSistema, "cerebro_clave"))}


@router.post("/cerebro/clave")
def crear_clave(body: ClaveCerebro, user: User = Depends(solo_ceo), db: Session = Depends(get_db)):
    """La primera vez el CEO crea su clave; para cambiarla escribe la actual y la nueva."""
    from ..security import hash_password, verify_password
    c = db.get(ConfigSistema, "cerebro_clave")
    if c:
        if not body.nueva:
            raise HTTPException(409, "Ya tienes clave: escribe la actual y la nueva para cambiarla")
        if not verify_password(body.clave, c.valor):
            raise HTTPException(403, "La clave actual no es correcta")
        c.valor = hash_password(body.nueva)
    else:
        db.add(ConfigSistema(clave="cerebro_clave", valor=hash_password(body.clave)))
    db.commit()
    return abrir_cerebro(ClaveCerebro(clave=body.nueva or body.clave), user, db)


@router.post("/cerebro/abrir")
def abrir_cerebro(body: ClaveCerebro, user: User = Depends(solo_ceo), db: Session = Depends(get_db)):
    from ..security import verify_password
    ahora_ = _time.time()
    fallos = [t for t in _FALLOS.get(user.id, []) if t > ahora_ - 900]
    if len(fallos) >= 5:
        raise HTTPException(429, "Demasiados intentos: espera 15 minutos")
    c = db.get(ConfigSistema, "cerebro_clave")
    if not c:
        raise HTTPException(409, "Primero crea tu clave de GOMO IA")
    if not verify_password(body.clave, c.valor):
        _FALLOS[user.id] = fallos + [ahora_]
        raise HTTPException(403, f"Clave incorrecta ({4 - len(fallos)} intentos más)")
    _FALLOS.pop(user.id, None)
    llave = _secrets.token_urlsafe(24)
    _LLAVES[llave] = ahora_ + MINUTOS_LLAVE * 60
    return {"llave": llave, "minutos": MINUTOS_LLAVE}


@router.post("/cerebro/cerrar")
def cerrar_cerebro(x_cerebro: str = Header(default=""), user: User = Depends(solo_ceo)):
    _LLAVES.pop(x_cerebro, None)
    return {"ok": True}


@router.get("/cerebro")
def ver_cerebro(user: User = Depends(con_llave), db: Session = Depends(get_db)):
    from .. import llegada
    return {"activo": cerebro.activo(db), "modo": cerebro.modo(db), "modos": cerebro.MODOS, "pesos": cerebro.pesos(db), "pesos_texto": cerebro.PESO_TEXTO,
            "estadisticas": cerebro.estadisticas(db), "llegadas": llegada.precision(db) | {"google": llegada.consultas_google(db)}, "puede_cambiar": True}


@router.get("/cerebro/red")
def red_cerebro(user: User = Depends(con_llave), db: Session = Depends(get_db)):
    """Los profesionales conectados a GOMO IA (la circunferencia del núcleo): cada alta nueva se agrega sola.
    Brillan los que están de guardia activa hoy; los demás quedan apagados."""
    return _red(db)


@router.get("/mapa-vivo")
def mapa_vivo(user: User = Depends(asigna), db: Session = Depends(get_db)):
    """El mismo mapa de Caracas para ventas y el centro de control: dónde está cada profesional y las órdenes de hoy.
    Sin los puntajes ni los pesos de GOMO IA (eso es solo del CEO)."""
    r = _red(db)
    for d in r["profesionales"]:
        d.pop("factores", None); d.pop("puntos", None)
    r.pop("pesos", None)
    return r


def _red(db: Session) -> dict:
    from ..models import ahora
    hoy_d = asignacion.hoy()
    hoy_ = hoy_d.isoformat()
    calif = cerebro.calificaciones(db)
    pesos_ = cerebro.pesos(db)
    tecs = db.scalars(select(Tecnico).join(User, User.id == Tecnico.user_id)
                      .where(Tecnico.es_ayudante.is_(False), Tecnico.retirado_en.is_(None)).order_by(User.creado, Tecnico.id)).all()
    abiertas = db.scalars(select(Orden).where(Orden.fecha == hoy_, Orden.estado.in_(("en_ruta", "en_progreso")))).all()
    en = {o.tecnico_id: o.estado for o in abiertas}
    cargas = {t.id: asignacion.carga(db, t.id, hoy_) for t in tecs}
    minimo = min(cargas.values()) if cargas else 0
    filas = []
    for t in tecs:
        guardia = bool(t.verificado and t.disponible and t.user.activo and t.ausente_fecha != hoy_ and asignacion.de_guardia(t, hoy_d))
        ub = asignacion.estado_ubicacion(t)
        estado = "servicio" if en.get(t.id) == "en_progreso" else "camino" if en.get(t.id) == "en_ruta" else ("libre" if ub["al_dia"] else "apagada")
        prom, hechos = calif.get(t.id, (None, 0))
        f = cerebro.factores(t, t.tienda.lat, t.tienda.lng, cargas[t.id], minimo, prom, hechos, ub["al_dia"])
        # Dónde está: en vivo si comparte y está al día; si no, su punto base (residencia, su parroquia o su tienda)
        if ub["al_dia"] and t.lat_actual is not None:
            lat, lng, donde = t.lat_actual, t.lng_actual, "vivo"
        else:
            pp = municipios.punto(t.municipio, t.parroquia) if t.municipio else None
            lat, lng = (t.lat, t.lng) if t.lat is not None else (pp or (t.tienda.lat, t.tienda.lng))
            donde = "base"
        filas.append({"id": t.id, "nombre": t.user.nombre, "tipo": "M" if t.conduce and t.instala else "C" if t.conduce else "I",
                      "perfil": codigos.actividad_texto(t), "codigo": codigos.profesional(t), "grupo": t.grupo or "", "tienda": t.tienda.nombre,
                      "municipio": t.municipio, "parroquia": t.parroquia, "vehiculo": t.vehiculo_tipo, "calificacion": round(prom, 1) if prom else None,
                      "servicios_hoy": cargas[t.id], "verificado": t.verificado, "de_guardia": guardia, "estado": estado,
                      "ubicacion": ub["texto"], "jornada": t.jornada_fecha == hoy_,
                      "nuevo": bool(t.user.creado and (ahora() - t.user.creado).days < 7),
                      "factores": {k: round(v) for k, v in f.items()}, "puntos": round(cerebro.total(f, pesos_)),
                      "lat": lat, "lng": lng, "donde": donde,
                      "ultima_en": ub["ultima_en"]})
    # Órdenes de hoy en el mapa, con su profesional y cómo va
    from .. import llegada
    ords = []
    for o in db.scalars(select(Orden).where(Orden.fecha == hoy_, Orden.estado.not_in(("cancelado",))).order_by(Orden.id)):
        if o.lat is None:
            continue
        lv = llegada.vista(o) or {}
        camino = None
        if o.estado == "en_ruta" and o.tecnico:
            from .. import rutas
            vivo = asignacion.estado_ubicacion(o.tecnico)["al_dia"] and o.tecnico.lat_actual is not None
            desde = (o.tecnico.lat_actual, o.tecnico.lng_actual) if vivo else None
            r = rutas.ruta(desde, (o.lat, o.lng)) if desde else None
            camino = {"recorrido": (o.vigilancia or {}).get("recorrido") or [], "ruta": r, "desde": list(desde) if desde else None,
                      "tecnico": o.tecnico.user.nombre}
        ords.append({"camino": camino, "id": o.id, "codigo": o.codigo, "estado": o.estado, "estado_texto": svc.ESTADO_TEXTO.get(o.estado, o.estado),
                     "lat": o.lat, "lng": o.lng, "zona": o.zona, "franja": o.franja, "tecnico_id": o.tecnico_id or o.sugerido_id,
                     "sugerida": bool(o.sugerido_id and not o.tecnico_id), "eta": lv.get("eta_texto"), "nivel": lv.get("nivel", "ok"),
                     "alerta": lv.get("texto") if lv.get("nivel") in ("alerta", "atencion") else None})
    tiendas = [{"nombre": x.nombre, "lat": x.lat, "lng": x.lng} for x in db.scalars(select(Tienda).where(Tienda.eliminada_en.is_(None))) if x.lat is not None]
    return {"activo": cerebro.activo(db), "guardia_hoy": asignacion.grupo_de_guardia(hoy_d), "pesos": pesos_, "profesionales": filas,
            "ordenes": ords, "tiendas": tiendas, "verificado_en": ahora().isoformat() + "Z", "cada_segundos": cerebro.CADA_SEGUNDOS}


@router.get("/cerebro/tiempos")
def tiempos_cerebro(dias: int = 90, user: User = Depends(con_llave), db: Session = Depends(get_db)):
    """Lo que GOMO IA va aprendiendo: viajes por zona y hora, duración de cada tipo de servicio y ritmo de cada profesional."""
    from .. import llegada
    return llegada.estadistica(db, max(7, min(365, dias)))


ORDENES_EQUILIBRIO = 30  # tope de la prueba


def _volumen_del_dia(db: Session) -> int:
    """Un día realista: el promedio de órdenes por día de los últimos 30 días, con 20 % de margen (entre 10 y 30)."""
    desde = (asignacion.hoy() - dt.timedelta(days=30)).isoformat()
    filas = db.execute(select(Orden.fecha, func.count(Orden.id)).where(Orden.fecha >= desde, Orden.estado != "cancelado").group_by(Orden.fecha)).all()
    prom = (sum(n for _, n in filas) / len(filas)) if filas else 0
    return max(10, min(ORDENES_EQUILIBRIO, round(prom * 1.2)))


def _prueba_equilibrio(db: Session, tienda) -> dict:
    """GOMO IA reparte en silencio 30 órdenes de prueba por toda Caracas (sin crear nada) y revisa si queda equilibrado:
    que ninguna orden quede sin profesional, que el trabajo quede parejo entre los de guardia y que las distancias sean razonables."""
    import random
    import statistics
    hoy_ = asignacion.hoy().isoformat()
    puntos = [(m, p, *v) for m, ps in municipios.MUNICIPIOS.items() for p, v in ps.items()]
    # Piloto: los clientes compran en la tienda (Damasco San Martín). Las órdenes salen más de las parroquias cercanas
    # a la tienda y menos de las lejanas, como en la realidad.
    if tienda and tienda.lat is not None:
        pesos_lugar = [1 / (1 + asignacion.distancia_km(tienda.lat, tienda.lng, x[3], x[4]) / 3) ** 2 for x in puntos]
    else:
        pesos_lugar = [1] * len(puntos)
    rnd = random.Random()
    cargas: dict[int, int] = {}
    base = {}
    reparto: dict[int, int] = {}
    kms, sin, por_zona = [], 0, {}
    calif = cerebro.calificaciones(db)
    total = _volumen_del_dia(db)
    for i in range(total):
        m, parroquia, zona_p, lat, lng = rnd.choices(puntos, weights=pesos_lugar)[0]
        zona = {"Oeste": "Oeste", "Centro": "Central", "Este": "Este"}.get(zona_p, "Central")
        tipo = rnd.choice(["traslado", "instalacion", "traslado_instalacion"])
        o = Orden(id=None, codigo=f"EQ{i}", fecha=hoy_, franja="10:00-12:00", zona=zona, lat=lat, lng=lng, tipo_servicio=tipo,
                  tienda_id=tienda.id if tienda else None, rechazados=[], requiere_dos=False)

        def carga_sim(tid, f):
            if tid not in base:
                base[tid] = asignacion.carga(db, tid, f)
            return base[tid] + cargas.get(tid, 0)
        t = asignacion.elegir_tecnico(db, o, carga_fn=carga_sim, calif=calif, en_vivo=True, excluir=())
        z = por_zona.setdefault(zona, {"ordenes": 0, "sin": 0})
        z["ordenes"] += 1
        if not t:
            sin += 1; z["sin"] += 1
            continue
        cargas[t.id] = cargas.get(t.id, 0) + 1
        reparto[t.id] = reparto.get(t.id, 0) + 1
        vivo = bool(t.comparte_ubicacion and t.lat_actual is not None)
        kms.append(asignacion.distancia_km(t.lat_actual if vivo else (t.lat or t.tienda.lat), t.lng_actual if vivo else (t.lng or t.tienda.lng), lat, lng))
    guardia = [t for t in asignacion._candidatos(db) if asignacion.de_guardia(t) and t.ausente_fecha != hoy_]
    filas = sorted(({"id": t.id, "nombre": t.user.nombre, "ordenes": reparto.get(t.id, 0)} for t in guardia), key=lambda x: -x["ordenes"])
    otros = [{"id": tid, "nombre": db.get(Tecnico, tid).user.nombre, "ordenes": n} for tid, n in reparto.items() if tid not in {t.id for t in guardia}]
    ns = [x["ordenes"] for x in filas]
    # Parejo se mide entre quienes pueden hacer lo mismo (mixto con mixto, conductor con conductor, instalador con instalador)
    perfil = {t.id: ("M" if t.conduce and t.instala else "C" if t.conduce else "I") for t in guardia}
    grupos: dict[str, list[int]] = {}
    for x in filas:
        grupos.setdefault(perfil[x["id"]], []).append(x["ordenes"])
    dif = max((max(v) - min(v) for v in grupos.values() if len(v) > 1), default=0)
    km = round(statistics.mean(kms), 1) if kms else None
    problemas = []
    capacidad = len(guardia) * asignacion.MAX_ORDENES_DIA
    if sin and total > capacidad:
        problemas.append(f"Capacidad: con {len(guardia)} de guardia caben {capacidad} órdenes al día (máximo {asignacion.MAX_ORDENES_DIA} cada uno) "
                         f"y un día normal trae unas {total}: activa la Guardia Retén o suma gente a la guardia")
    elif sin:
        problemas.append(f"{sin} de {total} órdenes quedarían sin profesional en " + ", ".join(z for z, v in por_zona.items() if v["sin"]) +
                         ": revisa perfiles (conductor o instalador), jornadas confirmadas y ausencias")
    if ns and dif > max(2, round(total / max(1, len(ns)) * 0.5)):
        problemas.append(f"El trabajo queda disparejo entre profesionales del mismo perfil (diferencia de {dif} órdenes): sube el peso «Reparto justo» y pruébalo")
    if km is not None and km > 8:
        problemas.append(f"Las distancias son largas: {km} km en promedio")
    if not guardia:
        problemas.append("No hay nadie de guardia hoy")
    return {"ordenes": total, "capacidad": capacidad, "tope_diario": asignacion.MAX_ORDENES_DIA, "tienda": tienda.nombre if tienda else "",
            "sin_profesional": sin, "km_promedio": km, "diferencia": dif,
            "reparto": filas + otros, "zonas": por_zona, "equilibrado": not problemas, "problemas": problemas,
            "veredicto": "Equilibrado: reparte parejo, cubre todas las zonas y con distancias razonables." if not problemas else "Revisar: " + "; ".join(problemas) + "."}


@router.post("/cerebro/prueba")
def orden_de_prueba(user: User = Depends(con_llave), db: Session = Depends(get_db)):
    """Simulacro: GOMO IA real decide una orden inventada con los profesionales reales.
    No se crea ninguna orden, no se avisa a nadie y no cuenta en las estadísticas."""
    import random
    from ..models import ahora
    tienda = db.scalars(select(Tienda).order_by(Tienda.id)).first()  # piloto: Damasco San Martín
    lugares = [(m_, p_, *v) for m_, ps in municipios.MUNICIPIOS.items() for p_, v in ps.items()]
    pesos_l = ([1 / (1 + asignacion.distancia_km(tienda.lat, tienda.lng, x[3], x[4]) / 3) ** 2 for x in lugares]
               if tienda and tienda.lat is not None else None)
    m, parroquia, zona_p, lat, lng = random.choices(lugares, weights=pesos_l)[0]
    lat, lng = lat + random.uniform(-0.004, 0.004), lng + random.uniform(-0.004, 0.004)
    tipo = random.choice(["traslado", "instalacion", "traslado_instalacion"])
    piso = random.choice([0, 0, 2, 6]); ascensor = piso < 3
    zona = {"Oeste": "Oeste", "Centro": "Central", "Este": "Este"}.get(zona_p, "Central")
    o = Orden(id=None, codigo="PRUEBA", fecha=asignacion.hoy().isoformat(), franja="10:00-12:00", zona=zona, lat=lat, lng=lng,
              tipo_servicio=tipo, piso=piso, ascensor=ascensor, tienda_id=tienda.id if tienda else None, rechazados=[],
              requiere_dos=bool(piso >= 3 and not ascensor and tipo != "instalacion"))
    try:
        todos = [t for t in asignacion._candidatos(db) if t.ausente_fecha != o.fecha]
        habiles = [t for t in todos if asignacion.apto(t, o)]
        ganador = asignacion.elegir_tecnico(db, o, excluir=())
        cargar = lambda tid, f: asignacion.carga(db, tid, f)
        nivel, aptos = "", []
        for nombre_nivel, lista in asignacion.niveles(o, habiles, cargar):  # donde compitió de verdad
            if lista:
                nivel, aptos = nombre_nivel, lista
                break
        calif = cerebro.calificaciones(db)
        pesos_ = cerebro.pesos(db)
        cargas = {t.id: asignacion.carga(db, t.id, o.fecha) for t in aptos}
        minimo = min(cargas.values()) if cargas else 0
        top = []
        for t in aptos:
            prom, hechos = calif.get(t.id, (None, 0))
            al_dia = bool(t.comparte_ubicacion and t.ubicacion_en and (ahora() - t.ubicacion_en).total_seconds() <= 600)
            f = cerebro.factores(t, lat, lng, cargas[t.id], minimo, prom, hechos, al_dia)
            top.append({"id": t.id, "nombre": t.user.nombre, "puntos": round(cerebro.total(f, pesos_)),
                        "km": round(asignacion.distancia_km(t.lat_actual if al_dia else (t.lat or t.tienda.lat), t.lng_actual if al_dia else (t.lng or t.tienda.lng), lat, lng), 1)})
        top.sort(key=lambda x: -x["puntos"])
        gana = {"id": ganador.id, "nombre": ganador.user.nombre} if ganador else None
        n_todos, n_aptos = len(todos), len(aptos)
        equilibrio = _prueba_equilibrio(db, tienda)
    finally:
        db.expunge_all()
        db.rollback()
    texto = {"traslado": "Traslado", "instalacion": "Instalación", "traslado_instalacion": "Traslado e instalación"}[tipo]
    return {"orden": {"lat": lat, "lng": lng, "municipio": m, "parroquia": parroquia, "servicio": texto, "piso": piso, "ascensor": ascensor,
                      "dos": o.requiere_dos},
            "profesionales": n_todos, "aptos": [x["id"] for x in top], "descartados": n_todos - n_aptos, "nivel": nivel,
            "ganador": gana, "top": top[:3], "equilibrio": equilibrio,
            "activo": cerebro.activo(db)}


def _dotacion(db: Session, ordenes_normal, ordenes_pico, margen: int, zona: str | None, municipio: str | None) -> dict:
    from .. import dotacion as dot
    if (ordenes_normal is not None and not 0 <= ordenes_normal <= 500) or (ordenes_pico is not None and not 0 <= ordenes_pico <= 500):
        raise HTTPException(422, "Escribe un número de órdenes por día entre 0 y 500")
    if zona and zona not in dot.ZONAS:
        raise HTTPException(422, "Zona inválida (Oeste, Central o Este)")
    if municipio and municipio not in municipios.MUNICIPIOS:
        raise HTTPException(422, "Municipio inválido")
    return dot.calcular(db, None, ordenes_normal, ordenes_pico, max(0, min(100, margen)) / 100, zona=zona or None, municipio=municipio or None)


@router.get("/cerebro/dotacion")
def dotacion(ordenes_normal: float | None = None, ordenes_pico: float | None = None, margen: int = 20, zona: str = "", municipio: str = "",
             user: User = Depends(con_llave), db: Session = Depends(get_db)):
    """¿Cuánta gente necesito? Con los datos reales de la tienda (o con las órdenes por día que escriba el CEO)."""
    return _dotacion(db, ordenes_normal, ordenes_pico, margen, zona, municipio)


@router.get("/dotacion")
def dotacion_ventas(ordenes_normal: float | None = None, ordenes_pico: float | None = None, margen: int = 20, zona: str = "", municipio: str = "",
                    user: User = Depends(asigna), db: Session = Depends(get_db)):
    """La misma calculadora para ventas y el centro de control."""
    return _dotacion(db, ordenes_normal, ordenes_pico, margen, zona, municipio)


class Turno(BaseModel):
    de: str = Field(max_length=20)
    t: str = Field(max_length=4000)


class Pregunta(BaseModel):
    texto: str = Field(min_length=1, max_length=500)
    historial: list[Turno] = Field(default_factory=list, max_length=20)  # lo conversado antes en el chat (para seguir el hilo)


@router.post("/cerebro/preguntar")
def preguntar_al_cerebro(body: Pregunta, user: User = Depends(asigna), db: Session = Depends(get_db)):
    """Chat con GOMO IA para ventas y el centro de control: responde con los datos del sistema."""
    from .. import cerebro_chat
    return cerebro_chat.responder(db, user, body.texto, [h.model_dump() for h in body.historial])


@router.post("/cerebro/consultar")
def consultar_cerebro_ceo(body: Pregunta, user: User = Depends(con_llave), db: Session = Depends(get_db)):
    """Chat del CEO en GOMO IA: además de lo de ventas, analiza cada departamento («¿cómo va finanzas hasta hoy?»)."""
    from .. import cerebro_chat
    return cerebro_chat.responder_ceo(db, user, body.texto, [h.model_dump() for h in body.historial])


@router.get("/cerebro/motor")
def motor_del_cerebro(user: User = Depends(asigna), db: Session = Depends(get_db)):
    """Si GOMO IA está conectado a Claude (la llave está en AHASERVER) o responde en modo básico."""
    from .. import cerebro_chat
    return cerebro_chat.estado_motor(db)


@router.get("/cerebro/supervision")
def supervision_departamentos(periodo: str = "", user: User = Depends(con_llave), db: Session = Depends(get_db)):
    """Semáforo de todos los departamentos: qué va bien, qué requiere atención y qué va mal."""
    from .. import supervision
    return supervision.revisar(db, None, periodo)


@router.get("/cerebro/consultas")
def consultas_al_cerebro(user: User = Depends(con_llave), db: Session = Depends(get_db)):
    """El CEO ve qué le preguntan a GOMO IA y qué no supo responder (para enseñarle)."""
    from ..models import ConsultaCerebro
    filas = db.scalars(select(ConsultaCerebro).order_by(ConsultaCerebro.id.desc()).limit(100)).all()
    return [{"pregunta": c.pregunta, "respuesta": c.respuesta, "entendida": c.entendida, "quien": (db.get(User, c.user_id).nombre if c.user_id and db.get(User, c.user_id) else ""),
             "creado": c.creado.isoformat() + "Z"} for c in filas]


@router.get("/dotacion/zonas")
def dotacion_zonas(dias: int = 30, user: User = Depends(asigna), db: Session = Depends(get_db)):
    """Métricas por zona y por municipio de Caracas: de dónde salen las órdenes y cuánta gente hace falta en cada una."""
    from .. import dotacion as dot
    return dot.por_zonas(db, max(7, min(365, dias)))


class Encendido(BaseModel):
    activo: bool
    motivo: str = Field(default="", max_length=200)


@router.put("/cerebro/encendido")
def encender_cerebro(body: Encendido, user: User = Depends(con_llave), db: Session = Depends(get_db)):
    """Apagado: la app sigue repartiendo con las reglas clásicas (guardia de la zona, menos trabajo, más cerca)."""
    cerebro.poner_activo(db, body.activo)
    if not body.activo:
        # Lo que esperaba aprobación se reparte ya con las reglas clásicas
        for o in db.scalars(select(Orden).where(Orden.sugerido_id.is_not(None), Orden.estado == "solicitud_enviada")).all():
            o.sugerido_id = None
            svc.asignar(db, o, user, "Cerebro apagado: asignación clásica", automatico=False)
            d = cerebro.ultima_decision(db, o.id)
            if d and d.resultado == "pendiente":
                d.resultado, d.motivo, d.resuelto_en = "anulada", "Cerebro apagado", ahora()  # no cuenta como error de GOMO IA
    for u in db.scalars(select(User).where(User.rol.in_(("supervisor", "superadmin")), User.activo.is_(True))).all():
        notificar(db, u.id, "GOMO IA " + ("encendido" if body.activo else "apagado"),
                  "GOMO IA vuelve a repartir las órdenes." if body.activo else
                  "Las órdenes se reparten con las reglas clásicas, sin IA" + (f": {body.motivo.strip()}" if body.motivo.strip() else "."), None)
    db.commit()
    return ver_cerebro(user, db)


class Modo(BaseModel):
    modo: str


@router.put("/cerebro/modo")
def cambiar_modo(body: Modo, user: User = Depends(con_llave), db: Session = Depends(get_db)):
    if body.modo not in cerebro.MODOS:
        raise HTTPException(422, "Modo inválido")
    antes = cerebro.modo(db)
    cerebro.poner_modo(db, body.modo)
    db.commit()
    return ver_cerebro(user, db)


class Pesos(BaseModel):
    tiempo: int = Field(ge=0, le=100)
    equidad: int = Field(ge=0, le=100)
    calidad: int = Field(ge=0, le=100)
    ruta: int = Field(ge=0, le=100)
    experiencia: int = Field(ge=0, le=100)
    vehiculo: int = Field(default=0, ge=0, le=100)
    dias: int = Field(default=7, ge=1, le=60)


@router.post("/cerebro/simular")
def simular_pesos(body: Pesos, user: User = Depends(con_llave), db: Session = Depends(get_db)):
    """Prueba los pesos nuevos con las órdenes de los últimos días, sin cambiar nada."""
    if not sum(body.model_dump(exclude={"dias"}).values()):
        raise HTTPException(422, "Al menos un peso debe ser mayor que cero")
    return cerebro.simular(db, body.model_dump(exclude={"dias"}), body.dias)


@router.put("/cerebro/pesos")
def cambiar_pesos(body: Pesos, user: User = Depends(con_llave), db: Session = Depends(get_db)):
    """Solo se aplican si la simulación muestra que no empeoran el resultado."""
    nuevos = body.model_dump(exclude={"dias"})
    if not sum(nuevos.values()):
        raise HTTPException(422, "Al menos un peso debe ser mayor que cero")
    sim = cerebro.simular(db, nuevos, body.dias)
    if not sim["mejora"]:
        raise HTTPException(409, {"mensaje": sim["veredicto"], "simulacion": sim})
    antes = cerebro.pesos(db)
    cerebro.poner_pesos(db, nuevos)
    db.commit()
    return {"pesos": cerebro.pesos(db), "simulacion": sim}


# ---------- Panel: asignar a mano y editar la orden ----------
def _apto_texto(t: Tecnico, o: Orden) -> str:
    """Por qué no encaja (vacío = encaja). Se puede asignar igual: lo decide la persona."""
    faltas = []
    if o.tipo_servicio != "instalacion" and not t.conduce:
        faltas.append("no es conductor")
    if o.tipo_servicio != "traslado" and not t.instala:
        faltas.append("no es instalador")
    if not t.disponible:
        faltas.append("marcado como no disponible")
    return " y ".join(faltas)


@router.get("/ordenes/{orden_id}/candidatos")
def candidatos(orden_id: int, user: User = Depends(asigna), db: Session = Depends(get_db)):
    """Profesionales (conductores e instaladores) que se pueden poner a mano en la orden, con su carga de ese día.
    Los ayudantes no se eligen: cada profesional trae los activos de su equipo («equipo», solo para mostrarlos)."""
    o = orden_controlada(db, user, orden_id)
    fecha = dt.date.fromisoformat(o.fecha)
    guardia = asignacion.grupo_de_guardia(fecha)
    tid = tienda_permitida(user, None)
    tecs = [t for t in db.scalars(select(Tecnico).join(User, User.id == Tecnico.user_id).where(Tecnico.verificado.is_(True), User.activo.is_(True)))
            if not t.retirado_en and (not tid or t.tienda_id == tid)]
    def fila(t: Tecnico) -> dict:
        dist = asignacion.distancia_km(t.lat, t.lng, o.lat, o.lng)
        falta = "" if t.es_ayudante else _apto_texto(t, o)
        return {"id": t.id, "nombre": t.user.nombre, "codigo": codigos.profesional(t), "tipo": "Ayudante" if t.es_ayudante else codigos.actividad_texto(t),
                "conduce": t.conduce, "instala": t.instala, "tienda": t.tienda.nombre if t.tienda else "", "grupo": t.grupo or "",
                "de_guardia": t.grupo in (guardia, "RETEN"), "carga": asignacion.carga(db, t.id, o.fecha) if not t.es_ayudante else None,
                "km": round(dist, 1) if dist < 9000 else None, "apto": not falta, "aviso": falta, "actual": t.id == o.tecnico_id or t in o.ayudantes, "actual_instalador": o.dividida and t.id == o.instalador_id,
                "jefe_id": t.jefe_id, "foto": t.foto_perfil or t.foto_rostro,
                "equipo": [{"id": a.id, "nombre": a.user.nombre} for a in svc.ayudantes_disponibles(t)] if not t.es_ayudante else []}
    principales = sorted((fila(t) for t in tecs if not t.es_ayudante), key=lambda x: (not x["actual"], not x["apto"], not x["de_guardia"], x["carga"] or 0, x["km"] or 9999))
    return {"orden": {"id": o.id, "codigo": o.codigo, "estado": o.estado, "fecha": o.fecha, "franja": o.franja, "tipo_servicio": o.tipo_servicio,
                      "requiere_dos": o.requiere_dos, "tecnico_id": o.tecnico_id, "ayudantes": [a.id for a in o.ayudantes],
                      "instalador_id": o.instalador_id if o.dividida else None, "puede_dividir": o.tipo_servicio == "traslado_instalacion",
                      "entregada": o.en_instalacion,
                      "se_puede": o.estado in ("solicitud_enviada", "tecnico_asignado", "cita_confirmada")},
            "grupo_de_guardia": guardia, "principales": principales}


class EditarOrden(BaseModel):
    cliente_nombre: str | None = Field(default=None, min_length=3, max_length=120)
    cliente_telefono: str | None = Field(default=None, min_length=7, max_length=30)
    direccion: str | None = Field(default=None, min_length=5, max_length=250)
    referencia: str | None = Field(default=None, max_length=250)
    tipo_inmueble: str | None = None
    piso: int | None = Field(default=None, ge=0, le=80)
    ascensor: bool | None = None
    acceso_camion: str | None = None
    retirar_residuos: bool | None = None
    motivo: str = Field(default="", max_length=200)


ETIQUETAS_EDITAR = {"cliente_nombre": "nombre del cliente", "cliente_telefono": "teléfono", "direccion": "dirección", "referencia": "referencia",
                    "tipo_inmueble": "tipo de inmueble", "piso": "piso", "ascensor": "ascensor", "acceso_camion": "acceso del camión", "retirar_residuos": "retiro del empaque"}


@router.put("/ordenes/{orden_id}/editar")
def editar_orden(orden_id: int, body: EditarOrden, user: User = Depends(asigna), db: Session = Depends(get_db)):
    """Corregir los datos de una orden abierta desde el panel. Queda en el historial de la orden quién cambió qué."""
    from ..models import TIPOS_INMUEBLE
    from .ordenes import ACCESOS
    if user.rol != "tecnico_supervisor":
        exigir_permiso(user, "editar_ordenes")
    o = orden_controlada(db, user, orden_id)
    if o.estado in ("completado", "cancelado"):
        raise HTTPException(409, "La orden ya está cerrada: no se puede editar")
    if body.cliente_telefono is not None:
        body.cliente_telefono = limpiar_tel(body.cliente_telefono)
    if body.tipo_inmueble is not None and body.tipo_inmueble not in TIPOS_INMUEBLE:
        raise HTTPException(422, "Tipo de inmueble: casa, edificio u oficina")
    if body.acceso_camion is not None and body.acceso_camion not in ACCESOS:
        raise HTTPException(422, "Acceso del camión: sí, no o con limitaciones")
    cambios = []
    for campo, etq in ETIQUETAS_EDITAR.items():
        v = getattr(body, campo)
        if v is None:
            continue
        if isinstance(v, str):
            v = " ".join(v.split()) if campo != "referencia" else v.strip()
        if campo == "direccion" and v != o.direccion:
            o.ubicacion_confirmada = False  # la dirección cambió: el pin hay que confirmarlo otra vez
        if getattr(o, campo) != v:
            setattr(o, campo, v)
            cambios.append(etq)
    if not cambios:
        return svc.vista(o, user.rol)
    cerebro.revisar_orden(o)
    svc.registrar(db, o, o.estado, user, f"Editada por {user.nombre}: {', '.join(cambios)}" + (f" · {body.motivo.strip()}" if body.motivo.strip() else ""))
    if o.tecnico:
        notificar(db, o.tecnico.user_id, f"{o.codigo} actualizada", f"Cambió: {', '.join(cambios)}.", o.id)
    db.commit()
    return svc.vista(o, user.rol)
