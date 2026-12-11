"""Centro de soporte del panel (1.3.9): reportes con seguimiento y reseñas con indicadores.

Reportes = incidencias que mandan los profesionales desde la app + reclamos y emergencias que llegan por
«Mensajes directos con soporte». Cada uno pasa por recibido → en proceso → resuelto, con la nota de quien lo atendió.
Reseñas = calificaciones de los clientes; las de 1 a 3 estrellas piden seguimiento (contactar al cliente)."""
import datetime as dt
from collections import Counter, defaultdict

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from .soporte import equipo_resenas, equipo_soporte as equipo
from ..models import Incidencia, Orden, SoporteMensaje, Tecnico, Tienda, User, ahora

router = APIRouter(prefix="/panel-api/soporte", tags=["soporte"])
ESTADOS = {"recibido": "Recibido", "en_proceso": "En proceso", "resuelto": "Resuelto"}
def _iso(t: dt.datetime | None) -> str | None:
    return t.isoformat() + "Z" if t else None


def _estado_inc(i: Incidencia) -> str:
    return i.estado or ("recibido" if i.abierta else "resuelto")


@router.get("/reportes")
def reportes(user: User = Depends(equipo), db: Session = Depends(get_db)):
    nombres = dict(db.execute(select(User.id, User.nombre)).all())
    tecs = {t.id: t for t in db.scalars(select(Tecnico))}
    ords = dict(db.execute(select(Orden.id, Orden.codigo)).all())
    items = []
    for i in db.scalars(select(Incidencia)):
        t = tecs.get(i.tecnico_id)
        items.append({"id": f"i{i.id}", "tipo": "incidencia", "tipo_texto": "Incidencia", "orden": ords.get(i.orden_id), "orden_id": i.orden_id,
                      "quien": nombres.get(t.user_id) if t else "—", "quien_rol": "Profesional", "quien_id": t.id if t else None, "perfil": "profesional",
                      "texto": i.texto, "creado": _iso(i.creado), "estado": _estado_inc(i), "nota": i.nota, "atendido_por": nombres.get(i.atendido_por_id),
                      "atendido_en": _iso(i.atendido_en)})
    for m in db.scalars(select(SoporteMensaje).where(SoporteMensaje.tema.in_(("reclamo", "emergencia")), SoporteMensaje.autor_id == SoporteMensaje.hilo_id)):
        u = db.get(User, m.hilo_id)
        items.append({"id": f"s{m.id}", "tipo": m.tema, "tipo_texto": "Emergencia" if m.tema == "emergencia" else "Reclamo", "orden": None, "orden_id": None,
                      "quien": u.nombre if u else "—", "quien_rol": "Cliente" if u and u.rol == "cliente" else "Profesional", "hilo_id": m.hilo_id,
                      "texto": m.texto or "📷 foto", "creado": _iso(m.creado), "estado": m.estado or "recibido", "nota": m.nota,
                      "atendido_por": nombres.get(m.atendido_por_id), "atendido_en": _iso(m.atendido_en)})
    items.sort(key=lambda x: x["creado"] or "", reverse=True)
    resueltos = [x for x in items if x["estado"] == "resuelto" and x["atendido_en"]]
    horas = [(dt.datetime.fromisoformat(x["atendido_en"][:-1]) - dt.datetime.fromisoformat(x["creado"][:-1])).total_seconds() / 3600 for x in resueltos]
    hace30 = (ahora() - dt.timedelta(days=30)).isoformat()
    return {
        "kpis": {"abiertos": sum(1 for x in items if x["estado"] != "resuelto"),
                 "emergencias": sum(1 for x in items if x["tipo"] == "emergencia" and x["estado"] != "resuelto"),
                 "en_proceso": sum(1 for x in items if x["estado"] == "en_proceso"),
                 "resueltos_30": sum(1 for x in resueltos if x["atendido_en"] >= hace30),
                 "horas_resolver": round(sum(horas) / len(horas), 1) if horas else None, "total": len(items)},
        "por_tipo": [{"tipo": t, "n": n} for t, n in Counter(x["tipo_texto"] for x in items).most_common()],
        "estados": ESTADOS, "items": items,
    }


class CambioEstado(BaseModel):
    estado: str
    nota: str = Field(default="", max_length=300)


@router.post("/reportes/{rid}/estado")
def cambiar_estado(rid: str, body: CambioEstado, user: User = Depends(equipo), db: Session = Depends(get_db)):
    if body.estado not in ESTADOS:
        raise HTTPException(422, "Estado no válido")
    if body.estado == "resuelto" and not body.nota.strip():
        raise HTTPException(422, "Escribe cómo se resolvió")
    obj = None
    if rid[:1] == "i" and rid[1:].isdigit():
        obj = db.get(Incidencia, int(rid[1:]))
        if obj:
            obj.abierta = body.estado != "resuelto"
    elif rid[:1] == "s" and rid[1:].isdigit():
        obj = db.get(SoporteMensaje, int(rid[1:]))
        if obj and obj.tema not in ("reclamo", "emergencia"):
            obj = None
    if not obj:
        raise HTTPException(404, "Reporte no encontrado")
    obj.estado = body.estado
    if body.nota.strip():
        obj.nota = body.nota.strip()
    obj.atendido_por_id, obj.atendido_en = user.id, ahora()
    db.commit()
    return {"ok": True}


@router.get("/resenas")
def resenas(dias: int = 90, user: User = Depends(equipo_resenas), db: Session = Depends(get_db)):
    desde = ahora() - dt.timedelta(days=max(1, min(dias, 3650)))
    tiendas = dict(db.execute(select(Tienda.id, Tienda.nombre)).all())
    tecs = {t.id: t for t in db.scalars(select(Tecnico))}
    nombres = dict(db.execute(select(User.id, User.nombre)).all())
    ords = db.scalars(select(Orden).where(Orden.calificacion.is_not(None), Orden.es_prueba.is_(False))).all()
    ords = [o for o in ords if (o.completado_en or o.creado) >= desde]
    lista = []
    for o in sorted(ords, key=lambda o: o.completado_en or o.creado, reverse=True):
        t = tecs.get(o.tecnico_id)
        lista.append({"orden_id": o.id, "orden": o.codigo, "fecha": _iso(o.completado_en or o.creado), "cliente": o.cliente_nombre, "cliente_id": o.cliente_id,
                      "tecnico": nombres.get(t.user_id) if t else "—", "tecnico_id": t.id if t else None, "tienda": tiendas.get(o.tienda_id, "—"),
                      "estrellas": o.calificacion, "comentario": o.comentario or "", "etiquetas": o.calificacion_etiquetas or [], "baja": o.calificacion <= 3,
                      "atendida": o.resena_atendida, "nota": o.resena_nota})
    notas = [x["estrellas"] for x in lista]
    por = defaultdict(list)
    por_tienda = defaultdict(list)
    for x in lista:
        if x["tecnico_id"]:
            por[(x["tecnico_id"], x["tecnico"])].append(x["estrellas"])
        por_tienda[x["tienda"]].append(x["estrellas"])
    prom = lambda xs: round(sum(xs) / len(xs), 2) if xs else None  # noqa: E731
    return {
        "dias": dias,
        "kpis": {"total": len(lista), "promedio": prom(notas), "cinco": round(100 * sum(1 for n in notas if n == 5) / len(notas)) if notas else None,
                 "con_comentario": sum(1 for x in lista if x["comentario"]), "bajas": sum(1 for x in lista if x["baja"]),
                 "por_atender": sum(1 for x in lista if x["baja"] and not x["atendida"])},
        "estrellas": [{"estrellas": s, "n": sum(1 for n in notas if n == s)} for s in (5, 4, 3, 2, 1)],
        "por_tecnico": sorted([{"id": k[0], "nombre": k[1], "promedio": prom(v), "n": len(v)} for k, v in por.items()], key=lambda r: (-r["promedio"], -r["n"])),
        "por_tienda": sorted([{"nombre": k, "promedio": prom(v), "n": len(v)} for k, v in por_tienda.items()], key=lambda r: -r["n"]),
        "lista": lista,
    }


class Seguimiento(BaseModel):
    nota: str = Field(min_length=3, max_length=300)


@router.post("/resenas/{orden_id}/seguimiento")
def seguimiento(orden_id: int, body: Seguimiento, user: User = Depends(equipo_resenas), db: Session = Depends(get_db)):
    o = db.get(Orden, orden_id)
    if not o or o.calificacion is None:
        raise HTTPException(404, "Reseña no encontrada")
    o.resena_atendida, o.resena_nota = True, f"{body.nota.strip()} · {user.nombre}"[:300]
    db.commit()
    return {"ok": True}
