"""Calendario de campañas y plantillas (Diseño de la app, 1.3.9).

- Calendario: en una sola línea de tiempo, los temas de temporada, los banners con fechas, las notificaciones push y el
  diseño programado, para ver qué sale en la app cada día y que nada se pise.
- Plantillas: Black Friday, Navidad, Aniversario y Día de las madres crean de una vez el tema, el banner y la notificación
  push. Todo queda por aprobar: el tema en el borrador, el banner apagado y la notificación «por aprobar»."""
import calendar
import datetime as dt

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import asignacion
from ..db import get_db
from ..models import Banner, CampanaPush, InterfazVersion, User
from .interfaz import Borrador, _ultima, disenador, guardar_borrador, limpiar, puede_aprobar

router = APIRouter(tags=["diseño"])
CARACAS = dt.timedelta(hours=-4)


def _nesimo(y: int, m: int, dia_semana: int, n: int) -> dt.date:
    """n-ésimo día de la semana del mes (0 = lunes … 6 = domingo)."""
    d = dt.date(y, m, 1)
    return d + dt.timedelta(days=(dia_semana - d.weekday()) % 7 + 7 * (n - 1))


def _proximo(hoy: dt.date, fn) -> dt.date:
    f = fn(hoy.year)
    return f if f >= hoy else fn(hoy.year + 1)


PLANTILLAS = {
    "black_friday": {
        "nombre": "Black Friday", "icono": "🏷️",
        "fechas": lambda hoy: (lambda d: (d, d + dt.timedelta(days=3)))(_proximo(hoy, lambda y: _nesimo(y, 11, 4, 4))),
        "tema": {"colores": {"marino": "#111111", "lima": "#F5D90A", "naranja": "#E63946", "fondo": "#F4F4F4", "oscuro": "#000000"},
                 "decoracion": "black_friday", "saludo": "Black Friday: tu instalación con precio especial"},
        "banner": {"etiqueta": "BLACK FRIDAY", "titulo": "Instalación con precio especial", "texto": "Solo este fin de semana, en tu tienda aliada", "boton": "Ver más", "color": "marino"},
        "push": {"titulo": "🏷️ Black Friday en AHA HOME", "texto": "Pide la instalación de tu compra con precio especial. Solo hasta el lunes.", "hora": "09:00"},
    },
    "navidad": {
        "nombre": "Navidad", "icono": "🎄",
        "fechas": lambda hoy: (_proximo(hoy, lambda y: dt.date(y, 12, 15)), _proximo(hoy, lambda y: dt.date(y, 12, 15)) + dt.timedelta(days=11)),
        "tema": {"colores": {"marino": "#0F3D2E", "lima": "#E8C547", "naranja": "#C8102E", "fondo": "#F6F3EC", "oscuro": "#0A2A20"},
                 "decoracion": "navidad", "saludo": "¡Feliz Navidad! Gracias por confiar en AHA HOME"},
        "banner": {"etiqueta": "NAVIDAD", "titulo": "Tus regalos, instalados antes del 24", "texto": "Agenda hoy y estrena en Nochebuena", "boton": "Agendar", "color": "verde"},
        "push": {"titulo": "🎄 Estrena tus regalos instalados", "texto": "Agenda la instalación de tu compra y tenla lista para Navidad.", "hora": "10:00"},
    },
    "aniversario": {
        "nombre": "Aniversario AHA HOME", "icono": "🎂",
        "fechas": lambda hoy: (hoy + dt.timedelta(days=7), hoy + dt.timedelta(days=9)),
        "tema": {"colores": {}, "decoracion": "aniversario", "saludo": "¡Celebramos un año más contigo!"},
        "banner": {"etiqueta": "ANIVERSARIO", "titulo": "¡Cumplimos un año más!", "texto": "Gracias por dejarnos entrar a tu casa", "boton": "Celebrar", "color": "lima"},
        "push": {"titulo": "🎂 AHA HOME está de aniversario", "texto": "Gracias por confiar en nosotros. Tenemos una sorpresa para ti en la app.", "hora": "10:00"},
    },
    "madres": {
        "nombre": "Día de las madres", "icono": "💐",
        "fechas": lambda hoy: (lambda d: (d - dt.timedelta(days=6), d))(_proximo(hoy, lambda y: _nesimo(y, 5, 6, 2))),
        "tema": {"colores": {"marino": "#5B2A55", "lima": "#F4B6C2", "naranja": "#D94F70", "fondo": "#FBF5F8", "oscuro": "#3B1837"},
                 "decoracion": "madres", "saludo": "¡Feliz Día de las Madres!"},
        "banner": {"etiqueta": "DÍA DE LAS MADRES", "titulo": "Regálale su equipo ya instalado", "texto": "Nosotros lo llevamos y lo dejamos funcionando", "boton": "Regalar", "color": "naranja"},
        "push": {"titulo": "💐 El mejor regalo, ya instalado", "texto": "Regálale a mamá su equipo nuevo listo para usar. Pide AHA HOME en la caja.", "hora": "09:00"},
    },
}


@router.get("/admin/plantillas")
def plantillas(user: User = Depends(disenador)):
    hoy = asignacion.hoy()
    out = []
    for k, p in PLANTILLAS.items():
        d, h = p["fechas"](hoy)
        out.append({"clave": k, "nombre": p["nombre"], "icono": p["icono"], "desde": d.isoformat(), "hasta": h.isoformat(),
                    "tema": p["tema"], "banner": p["banner"], "push": p["push"]})
    return out


class Aplicar(BaseModel):
    clave: str
    desde: str = ""  # AAAA-MM-DD; vacío = la próxima fecha de la plantilla
    hasta: str = ""
    para: str = "cliente"  # a quién va la notificación y el banner: cliente | tecnico | todos


@router.post("/admin/plantillas/aplicar")
def aplicar(body: Aplicar, user: User = Depends(disenador), db: Session = Depends(get_db)):
    """Crea de una vez el tema (en el borrador), el banner (apagado, por revisar) y la notificación push (por aprobar)."""
    p = PLANTILLAS.get(body.clave)
    if not p:
        raise HTTPException(404, "Plantilla no encontrada")
    if body.para not in ("cliente", "tecnico", "todos"):
        raise HTTPException(422, "Público no válido")
    d, h = p["fechas"](asignacion.hoy())
    try:
        desde = dt.date.fromisoformat(body.desde) if body.desde else d
        hasta = dt.date.fromisoformat(body.hasta) if body.hasta else (h if not body.desde else desde + (h - d))
    except ValueError:
        raise HTTPException(422, "Fechas no válidas")
    if hasta < desde:
        raise HTTPException(422, "La fecha final no puede ser antes de la inicial")
    # 1) tema de temporada en el borrador (si ya hay uno de la misma plantilla, se reemplaza)
    bor = _ultima(db, "borrador") or _ultima(db, "publicada")
    datos = limpiar(bor.datos if bor else None)
    tid = f"{body.clave}-{desde.year}"
    tema = {"id": tid, "nombre": p["nombre"], "activo": True, "desde": desde.isoformat(), "hasta": hasta.isoformat(), "cada_ano": False,
            "usar_colores": bool(p["tema"]["colores"]), "colores": p["tema"]["colores"], "estilo": "", "decoracion": p["tema"]["decoracion"],
            "saludo": p["tema"]["saludo"], "para": ["cliente", "tecnico"]}
    datos["temas"] = [t for t in datos.get("temas", []) if t.get("id") != tid] + [tema]
    guardar_borrador(Borrador(datos=datos), user, db)
    # 2) banner con las mismas fechas, apagado hasta que Marketing lo revise y lo active
    b = Banner(tipo="aha", etiqueta=p["banner"]["etiqueta"], titulo=p["banner"]["titulo"], texto=p["banner"]["texto"], boton=p["banner"]["boton"],
               color=p["banner"]["color"], para=body.para, activo=False, desde=desde.isoformat(), hasta=hasta.isoformat(), orden=-1)
    db.add(b)
    # 3) notificación push el primer día a su hora, por aprobar
    hh, mm = (int(x) for x in p["push"]["hora"].split(":"))
    cuando = dt.datetime.combine(desde, dt.time(hh, mm)) - CARACAS
    c = CampanaPush(tipo="aha", titulo=p["push"]["titulo"][:60], texto=p["push"]["texto"][:180], para=body.para, destino="inicio",
                    programada_para=cuando, estado="por_aprobar", creado_por=user.id, nota=f"Plantilla {p['nombre']}")
    db.add(c)
    db.commit()
    return {"tema": tid, "banner_id": b.id, "push_id": c.id, "desde": desde.isoformat(), "hasta": hasta.isoformat(),
            "pendiente": "El tema quedó en el borrador, el banner apagado en Banners y aliados y la notificación por aprobar."}


def _rango_tema(t: dict, y: int) -> tuple[dt.date, dt.date] | None:
    try:
        a, b = dt.date.fromisoformat(t["desde"]), dt.date.fromisoformat(t["hasta"])
    except (KeyError, ValueError):
        return None
    if not t.get("cada_ano"):
        return a, b
    try:
        a2 = a.replace(year=y)
        b2 = b.replace(year=y if b.strftime("%m%d") >= a.strftime("%m%d") else y + 1)
    except ValueError:  # 29 de febrero
        return None
    return a2, b2


@router.get("/admin/calendario")
def calendario(mes: str = "", user: User = Depends(disenador), db: Session = Depends(get_db)):
    """Todo lo que sale en la app en un mes (con una semana antes y después), en una línea de tiempo."""
    hoy = asignacion.hoy()
    try:
        y, m = (int(x) for x in (mes or hoy.strftime("%Y-%m")).split("-"))
        ini = dt.date(y, m, 1)
    except ValueError:
        raise HTTPException(422, "Mes no válido (AAAA-MM)")
    fin = dt.date(y, m, calendar.monthrange(y, m)[1])
    items = []
    def entra(a: dt.date, b: dt.date) -> bool:
        return a <= fin and b >= ini
    pub = limpiar((_ultima(db, "publicada") or InterfazVersion(datos={})).datos)
    bor = _ultima(db, "borrador")
    datos_bor = limpiar(bor.datos) if bor else pub
    ids_pub = {t["id"] for t in pub.get("temas", [])}
    for t in datos_bor.get("temas", []):
        r = _rango_tema(t, y)
        if r and entra(*r):
            estado = "pausado" if not t["activo"] else "publicado" if t["id"] in ids_pub else "borrador"
            items.append({"tipo": "tema", "titulo": t["nombre"], "desde": r[0].isoformat(), "hasta": r[1].isoformat(), "estado": estado, "ref": t["id"]})
    for b in db.scalars(select(Banner).where(Banner.desde != "", Banner.hasta != "")):
        try:
            a, z = dt.date.fromisoformat(b.desde), dt.date.fromisoformat(b.hasta)
        except ValueError:
            continue
        if entra(a, z):
            estado = "vencido" if z < hoy else ("activo" if a <= hoy else "programado") if b.activo else "borrador"
            items.append({"tipo": "banner", "titulo": b.titulo, "desde": a.isoformat(), "hasta": z.isoformat(), "estado": estado, "ref": b.id,
                          "aliado": b.tipo == "aliado"})
    desde_utc = dt.datetime.combine(ini, dt.time()) - CARACAS
    hasta_utc = dt.datetime.combine(fin + dt.timedelta(days=1), dt.time()) - CARACAS
    for c in db.scalars(select(CampanaPush).where(CampanaPush.programada_para >= desde_utc, CampanaPush.programada_para < hasta_utc,
                                                 CampanaPush.estado != "cancelada")):
        local = c.programada_para + CARACAS
        items.append({"tipo": "push", "titulo": c.titulo, "desde": local.date().isoformat(), "hasta": local.date().isoformat(),
                      "hora": local.strftime("%H:%M"), "estado": c.estado, "ref": c.id})
    if bor and bor.programada_para and bor.revision in ("pendiente", "aprobada"):
        local = bor.programada_para + CARACAS
        if ini <= local.date() <= fin:
            items.append({"tipo": "diseno", "titulo": bor.nota or "Diseño de la app", "desde": local.date().isoformat(), "hasta": local.date().isoformat(),
                          "hora": local.strftime("%H:%M"), "estado": "aprobado" if bor.revision == "aprobada" else "por aprobar", "ref": bor.id})
    orden = {"tema": 0, "banner": 1, "push": 2, "diseno": 3}
    items.sort(key=lambda x: (x["desde"], orden[x["tipo"]]))
    # Choques: dos temas el mismo día (gana uno solo) o más de una notificación push el mismo día al mismo público
    avisos = []
    temas = [x for x in items if x["tipo"] == "tema" and x["estado"] != "pausado"]
    for i, a in enumerate(temas):
        for b in temas[i + 1:]:
            if a["desde"] <= b["hasta"] and b["desde"] <= a["hasta"]:
                avisos.append(f"Los temas «{a['titulo']}» y «{b['titulo']}» coinciden: la app muestra solo el más corto.")
    por_dia: dict = {}
    for x in items:
        if x["tipo"] == "push" and x["estado"] in ("programada", "por_aprobar"):
            por_dia.setdefault(x["desde"], []).append(x["titulo"])
    avisos += [f"El {d[8:]}/{d[5:7]} hay {len(v)} notificaciones push: demasiadas el mismo día cansan a los clientes." for d, v in por_dia.items() if len(v) > 1]
    return {"mes": f"{y:04d}-{m:02d}", "desde": ini.isoformat(), "hasta": fin.isoformat(), "hoy": hoy.isoformat(), "items": items, "avisos": avisos,
            "puede_aprobar": puede_aprobar(user)}
