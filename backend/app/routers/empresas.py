"""Perfil de cada empresa aliada (tienda): sus datos, su actividad con AHA HOME, su personal de caja,
sus profesionales, sus QR, los retiros en su caja, sus cierres de caja y, para quien ve Finanzas, lo cobrado."""
import datetime as dt
from collections import Counter

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import codigos
from .. import ordenes as svc
from ..db import get_db
from ..deps import ROLES_OFICINA, exigir_permiso, permisos_de, require
from ..models import (Franquicia, ESTADO_CANCELADO, ESTADO_FALLIDA, ESTADO_TEXTO, METODO_PAGO_TEXTO, TIPO_SERVICIO_TEXTO, CierreCaja, Incidencia, Orden,
                      Tecnico, Tienda, TiendaQR, User, VisitaRetiro, ahora, dia_caracas)

router = APIRouter(prefix="/panel-api", tags=["panel"])
panel = require(*ROLES_OFICINA)
CERRADOS = ("completado", ESTADO_CANCELADO, ESTADO_FALLIDA)
ROL = {"agente": "Operador de caja", "tecnico_supervisor": "Técnico supervisor"}


def _iso(x):
    return x.isoformat() + "Z" if x else None


def _cobrado(o: Orden) -> int:
    """Lo que la caja de la tienda cobró por la orden (instalación + inspección), en centavos de USD."""
    return (o.monto_instalacion_centavos or 0) + (o.inspeccion_centavos or 0) if o.pagado_en else 0


@router.get("/empresas/{tid}")
def perfil_empresa(tid: int, user: User = Depends(panel), db: Session = Depends(get_db)):
    exigir_permiso(user, "ver_empresas")
    t = db.get(Tienda, tid)
    if not t or t.eliminada_en:
        raise HTTPException(404, "Empresa no encontrada (o fue eliminada)")
    puede = set(permisos_de(user))
    ords = db.scalars(select(Orden).where(Orden.tienda_id == t.id, Orden.es_prueba.is_(False)).order_by(Orden.id.desc())).all()
    pruebas = db.scalar(select(Orden.id).where(Orden.tienda_id == t.id, Orden.es_prueba.is_(True)).limit(1)) is not None
    hace30 = ahora() - dt.timedelta(days=30)
    cuenta = Counter(o.estado for o in ords)
    califs = [o.calificacion for o in ords if o.calificacion]
    cerradas = sum(cuenta.get(k, 0) for k in CERRADOS)

    # Órdenes por mes (últimos 6 meses, hora de Caracas)
    hoy = dt.date.fromisoformat(dia_caracas())
    meses = []
    a, m = hoy.year, hoy.month
    for _ in range(6):
        meses.append(f"{a:04d}-{m:02d}")
        a, m = (a, m - 1) if m > 1 else (a - 1, 12)
    meses.reverse()
    por_mes = Counter(dia_caracas(o.creado)[:7] for o in ords if o.creado)
    servicios = Counter(TIPO_SERVICIO_TEXTO.get(o.tipo_servicio, o.tipo_servicio or "—") for o in ords)

    # Personal de la tienda en AHA HOME
    personal = [{"id": u.id, "nombre": u.nombre, "rol": ROL.get(u.rol, u.rol), "telefono": u.telefono or "", "email": u.email or "",
                 "ultimo_acceso": _iso(u.ultimo_acceso_en), "activo": u.activo}
                for u in db.scalars(select(User).where(User.tienda_id == t.id, User.rol.in_(tuple(ROL)), User.eliminado_en.is_(None)).order_by(User.rol, User.nombre))]
    tecs = db.scalars(select(Tecnico).join(User, Tecnico.user_id == User.id).where(Tecnico.tienda_id == t.id, Tecnico.retirado_en.is_(None), User.eliminado_en.is_(None))).all()
    por_tec = Counter(o.tecnico_id for o in ords if o.tecnico_id)
    cal_tec: dict[int, list[int]] = {}
    for o in ords:
        if o.tecnico_id and o.calificacion:
            cal_tec.setdefault(o.tecnico_id, []).append(o.calificacion)
    profesionales = sorted(({"tecnico_id": x.id, "codigo": codigos.profesional(x), "nombre": x.user.nombre, "ayudante": x.es_ayudante, "grupo": x.grupo or "—",
                             "estado": "Validado" if x.verificado else "Pendiente" if x.user.activo else "Suspendido", "disponible": x.disponible,
                             "ordenes": por_tec.get(x.id, 0),
                             "calificacion": round(sum(cal_tec[x.id]) / len(cal_tec[x.id]), 2) if cal_tec.get(x.id) else None} for x in tecs),
                           key=lambda p: (p["ayudante"], -p["ordenes"], p["nombre"]))

    qrs = [{"nombre": q.nombre, "principal": q.principal, "escaneos": q.escaneos, "creado": _iso(q.creado)}
           for q in db.scalars(select(TiendaQR).where(TiendaQR.tienda_id == t.id, TiendaQR.en_papelera.is_(False)).order_by(TiendaQR.principal.desc(), TiendaQR.id))]
    visitas = db.scalars(select(VisitaRetiro).where(VisitaRetiro.tienda_id == t.id).order_by(VisitaRetiro.id.desc())).all()
    cv = Counter(v.estado for v in visitas)
    retiros = {"autorizados": cv.get("autorizada", 0), "rechazados": cv.get("rechazada", 0), "pendientes": cv.get("pendiente", 0),
               "ultimos": [{"en": _iso(v.creado), "profesional": v.tecnico.user.nombre if v.tecnico else "—", "ordenes": len(v.ordenes or []),
                            "estado": {"autorizada": "Autorizado", "rechazada": "No autorizado", "pendiente": "Esperando a la caja", "cancelada": "Cancelado"}.get(v.estado, v.estado),
                            "motivo": v.motivo} for v in visitas[:6]]}
    ids = [o.id for o in ords]
    incid = db.scalars(select(Incidencia).where(Incidencia.orden_id.in_(ids), Incidencia.abierta.is_(True)).order_by(Incidencia.id.desc())).all() if ids else []
    cod = {o.id: o.codigo for o in ords}

    out = {
        "id": t.id, "codigo": codigos.empresa(t), "nombre": t.nombre, "franquicia": (db.get(Franquicia, t.franquicia_id).nombre if t.franquicia_id else ""), "zona": t.zona, "direccion": t.direccion, "lat": t.lat, "lng": t.lng,
        "puede_editar": "editar_empresas" in puede, "puede_eliminar": "eliminar_registros" in puede, "con_ordenes_de_prueba": pruebas,
        "resumen": {"ordenes": len(ords), "ultimos_30": sum(1 for o in ords if o.creado and o.creado >= hace30),
                    "completadas": cuenta.get("completado", 0), "en_curso": len(ords) - cerradas,
                    "canceladas": cuenta.get(ESTADO_CANCELADO, 0), "fallidas": cuenta.get(ESTADO_FALLIDA, 0),
                    "tasa_exito": round(100 * cuenta.get("completado", 0) / cerradas) if cerradas else None,
                    "calificacion": round(sum(califs) / len(califs), 2) if califs else None, "resenas": len(califs),
                    "desde": min((o.fecha for o in ords if o.fecha), default=None), "ultima": max((o.fecha for o in ords if o.fecha), default=None)},
        "por_mes": [{"mes": k, "n": por_mes.get(k, 0)} for k in meses],
        "servicios": [{"servicio": k, "n": n} for k, n in servicios.most_common()],
        "personal": personal, "profesionales": profesionales, "qrs": qrs, "retiros": retiros,
        "ordenes": [{"id": o.id, "codigo": o.codigo, "cliente": o.cliente_nombre, "servicio": TIPO_SERVICIO_TEXTO.get(o.tipo_servicio, ""), "fecha": o.fecha, "franja": o.franja,
                     "profesional": o.tecnico.user.nombre if o.tecnico else "Sin profesional", "estado": ESTADO_TEXTO.get(o.estado, o.estado), "clave": o.estado} for o in ords[:12]],
        "resenas": [{"orden": o.codigo, "estrellas": o.calificacion, "comentario": o.comentario, "profesional": o.tecnico.user.nombre if o.tecnico else "—", "fecha": o.fecha}
                    for o in ords if o.calificacion][:6],
        "incidencias": [{"orden": cod.get(i.orden_id, "—"), "texto": i.texto, "creado": _iso(i.creado)} for i in incid[:6]],
        "dinero": None, "cierres": None,
    }
    if "ver_finanzas" in puede:
        cob = [o for o in ords if o.pagado_en]
        total = sum(_cobrado(o) for o in cob)
        metodos = Counter()
        for o in cob:
            metodos[METODO_PAGO_TEXTO.get(o.pago_metodo or "", "Otro")] += _cobrado(o)
        out["dinero"] = {"cobrado": svc.dinero(total), "cobrado_30": svc.dinero(sum(_cobrado(o) for o in cob if o.pagado_en >= hace30)),
                         "ticket": svc.dinero(total // len(cob)) if cob else "0.00", "cobros": len(cob),
                         "metodos": [{"metodo": k, "monto": svc.dinero(v), "pct": round(100 * v / total) if total else 0} for k, v in metodos.most_common()]}
        cierres = db.scalars(select(CierreCaja).where(CierreCaja.tienda_id == t.id).order_by(CierreCaja.dia.desc()).limit(7)).all()
        out["cierres"] = [{"dia": c.dia, "cuadra": c.cuadra, "abierto": c.abierto, "nota": c.nota} for c in cierres]
    return out
