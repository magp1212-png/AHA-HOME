"""Diseño de la app desde el panel: colores, textos de la portada, menús de cada perfil y un aviso para todos.

El superadmin edita un BORRADOR, lo ve en la vista previa y luego lo PUBLICA. La app descarga la versión
publicada al abrir (GET /interfaz), así que los cambios llegan sin publicar una app nueva. Cada publicación
queda en el historial y se puede volver a una versión anterior."""
import copy
import datetime as dt
import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import asignacion
from ..db import get_db
from ..deps import exigir_permiso, permisos_de, require
from ..models import InterfazVersion, User, ahora

router = APIRouter(tags=["diseño"])

# Lo que se puede cambiar desde el panel, con los valores con que arranca la app
SUBTITULO_ANTERIOR = "Desde la caja de Damasco hasta tu casa, con tu compra instalada y sin cajas que botar."
DEFECTO = {
    "marca": {"nombre": "AHA HOME", "eslogan": "Hacemos todo por ti", "estilo": "glass",
              "colores": {"marino": "#21244D", "lima": "#CFD72A", "naranja": "#C8461B", "fondo": "#F4F7FB", "oscuro": "#121A2E"}},
    "portada": {"titulo": "Hacemos todo por ti", "subtitulo": "Desde la compra en tu tienda hasta tu casa, con tu compra instalada y sin cajas que botar.",
                "pasos": [{"titulo": "Retiramos tu compra", "detalle": "en la tienda"}, {"titulo": "La llevamos a tu casa", "detalle": "con seguimiento en vivo"},
                          {"titulo": "Desembalamos e instalamos", "detalle": "técnicos verificados"}, {"titulo": "Nos llevamos los desechos", "detalle": "cajas, anime y plásticos"}],
                "boton_crear": "CREAR MI CUENTA", "boton_entrar": "YA TENGO CUENTA · ENTRAR"},
    "menus": {
        "cliente": [{"id": "inicio", "texto": "Inicio", "visible": True}, {"id": "pedidos", "texto": "Mis pedidos", "visible": True},
                    {"id": "mensajes", "texto": "Mensajes", "visible": True}, {"id": "cuenta", "texto": "Mi cuenta", "visible": True}],
        "cliente_lateral": [{"id": "inicio", "texto": "Inicio", "visible": True}, {"id": "pedidos", "texto": "Mis pedidos", "visible": True},
                            {"id": "mensajes", "texto": "Mensajes", "visible": True}, {"id": "avisos", "texto": "Notificaciones", "visible": True},
                            {"id": "soporte", "texto": "Soporte AHA HOME", "visible": True}, {"id": "cuenta", "texto": "Mi cuenta", "visible": True}],
        "tecnico": [{"id": "inicio", "texto": "Inicio", "visible": True}, {"id": "ordenes", "texto": "Órdenes", "visible": True},
                    {"id": "mapa", "texto": "Mapa", "visible": True}, {"id": "perfil", "texto": "Perfil", "visible": True}],
    },
    "aviso": {"activo": False, "texto": "", "tono": "info", "para": ["cliente", "tecnico", "agente"]},
    # Pantallas de inicio: textos y qué secciones se muestran
    "inicio": {
        "cliente": {"saludo": "Bienvenido a AHA HOME", "banners": True, "aliados": True, "titulo_aliados": "Alianzas y beneficios"},
        "tecnico": {"banners": True, "titulo_banners": "Novedades de AHA HOME"},
    },
    # Temas de temporada: se activan solos entre sus fechas (o cada año en esas fechas) y cambian colores, estilo,
    # decoración y saludo en la app del cliente, del profesional o de ambos
    "temas": [],
    # Notificaciones push: textos de los avisos automáticos (vacío = el de fábrica) y horario silencioso de las campañas
    "push": {"avisos": {}, "silencio": {"activo": True, "desde": "21:00", "hasta": "08:00"}, "sonido": True},
}
HORA = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
DECORACIONES = ("ninguna", "navidad", "ano_nuevo", "carnaval", "san_valentin", "madres", "padres", "patria", "halloween", "black_friday", "aniversario", "fiesta")
FECHA = re.compile(r"^\d{4}-\d{2}-\d{2}$")
MENUS_FIJOS = {"cliente": "inicio", "cliente_lateral": "inicio", "tecnico": "inicio"}  # siempre visibles: sin ellos nadie vuelve al inicio
HEX = re.compile(r"^#[0-9A-Fa-f]{6}$")


def _texto(v, defecto: str, largo: int) -> str:
    v = str(v if v is not None else defecto).strip()
    return (v or defecto)[:largo]


def limpiar(datos: dict | None) -> dict:
    """Une lo enviado con los valores por defecto y descarta lo que no se puede cambiar."""
    d, out = datos or {}, copy.deepcopy(DEFECTO)
    m = d.get("marca") or {}
    out["marca"]["nombre"] = _texto(m.get("nombre"), DEFECTO["marca"]["nombre"], 30)
    out["marca"]["eslogan"] = _texto(m.get("eslogan"), DEFECTO["marca"]["eslogan"], 60)
    out["marca"]["estilo"] = m.get("estilo") if m.get("estilo") in ("clasico", "glass") else DEFECTO["marca"]["estilo"]  # glass desde la 1.2.6
    for k, v in (m.get("colores") or {}).items():
        if k in out["marca"]["colores"] and isinstance(v, str) and HEX.match(v):
            out["marca"]["colores"][k] = v.upper()
    p = dict(d.get("portada") or {})
    if p.get("subtitulo") == SUBTITULO_ANTERIOR:  # el texto de antes, guardado en diseños ya publicados, pasa al nuevo
        p["subtitulo"] = DEFECTO["portada"]["subtitulo"]
    for k, largo in (("titulo", 60), ("subtitulo", 180), ("boton_crear", 30), ("boton_entrar", 34)):
        out["portada"][k] = _texto(p.get(k), DEFECTO["portada"][k], largo)
    for i, paso in enumerate((p.get("pasos") or [])[:4]):
        out["portada"]["pasos"][i] = {"titulo": _texto(paso.get("titulo"), DEFECTO["portada"]["pasos"][i]["titulo"], 40),
                                      "detalle": _texto(paso.get("detalle"), DEFECTO["portada"]["pasos"][i]["detalle"], 50)}
    for menu, base in DEFECTO["menus"].items():
        enviados = {x.get("id"): x for x in ((d.get("menus") or {}).get(menu) or []) if isinstance(x, dict)}
        orden = [x.get("id") for x in ((d.get("menus") or {}).get(menu) or []) if isinstance(x, dict) and x.get("id") in {b["id"] for b in base}]
        orden += [b["id"] for b in base if b["id"] not in orden]
        por_id = {b["id"]: b for b in base}
        if (enviados.get("avisos") or {}).get("texto") == "Avisos":  # el nombre de antes, guardado en diseños ya publicados, pasa al nuevo
            enviados["avisos"] = {**enviados["avisos"], "texto": "Notificaciones"}
        out["menus"][menu] = [{"id": i, "texto": _texto(enviados.get(i, {}).get("texto"), por_id[i]["texto"], 22),
                               "visible": True if i == MENUS_FIJOS[menu] else bool(enviados.get(i, por_id[i]).get("visible", True))} for i in orden]
    a = d.get("aviso") or {}
    out["aviso"] = {"activo": bool(a.get("activo")) and bool(str(a.get("texto") or "").strip()), "texto": _texto(a.get("texto"), "", 160),
                    "tono": a.get("tono") if a.get("tono") in ("info", "ok", "alerta") else "info",
                    "para": [x for x in (a.get("para") or DEFECTO["aviso"]["para"]) if x in ("cliente", "tecnico", "agente")]}
    ini = d.get("inicio") or {}
    ic, it = ini.get("cliente") or {}, ini.get("tecnico") or {}
    dc, dtc = DEFECTO["inicio"]["cliente"], DEFECTO["inicio"]["tecnico"]
    out["inicio"] = {
        "cliente": {"saludo": _texto(ic.get("saludo"), dc["saludo"], 50), "banners": bool(ic.get("banners", True)), "aliados": bool(ic.get("aliados", True)),
                    "titulo_aliados": _texto(ic.get("titulo_aliados"), dc["titulo_aliados"], 40)},
        "tecnico": {"banners": bool(it.get("banners", True)), "titulo_banners": _texto(it.get("titulo_banners"), dtc["titulo_banners"], 40)},
    }
    out["temas"] = [t for t in (_tema(x) for x in (d.get("temas") or [])[:30] if isinstance(x, dict)) if t]
    out["push"] = _push(d.get("push") or {})
    return out


def _push(p: dict) -> dict:
    from ..avisos_push import CATALOGO
    avisos = {}
    for k, v in (p.get("avisos") or {}).items():
        if k not in CATALOGO or not isinstance(v, dict):
            continue
        t, x = str(v.get("titulo") or "").strip()[:60], str(v.get("texto") or "").strip()[:180]
        t, x = ("" if t == CATALOGO[k]["titulo"] else t), ("" if x == CATALOGO[k]["texto"] else x)  # igual al de fábrica: no se guarda
        if t or x:
            avisos[k] = {"titulo": t, "texto": x}
    s, ds = p.get("silencio") or {}, DEFECTO["push"]["silencio"]
    return {"avisos": avisos, "sonido": bool(p.get("sonido", True)),
            "silencio": {"activo": bool(s.get("activo", ds["activo"])),
                         "desde": s.get("desde") if HORA.match(str(s.get("desde") or "")) else ds["desde"],
                         "hasta": s.get("hasta") if HORA.match(str(s.get("hasta") or "")) else ds["hasta"]}}


def _tema(t: dict) -> dict | None:
    desde, hasta = str(t.get("desde") or ""), str(t.get("hasta") or "")
    if not FECHA.match(desde) or not FECHA.match(hasta) or hasta < desde:
        return None
    colores = {}
    for k in DEFECTO["marca"]["colores"]:
        v = (t.get("colores") or {}).get(k)
        if isinstance(v, str) and HEX.match(v):
            colores[k] = v.upper()
    return {"id": _texto(t.get("id"), "tema", 40), "nombre": _texto(t.get("nombre"), "Tema", 40), "activo": bool(t.get("activo", True)),
            "desde": desde, "hasta": hasta, "cada_ano": bool(t.get("cada_ano")),
            "usar_colores": bool(t.get("usar_colores")) and bool(colores), "colores": colores,
            "estilo": t.get("estilo") if t.get("estilo") in ("clasico", "glass") else "",
            "decoracion": t.get("decoracion") if t.get("decoracion") in DECORACIONES else "ninguna",
            "saludo": _texto(t.get("saludo"), "", 80), "para": [x for x in (t.get("para") or ["cliente", "tecnico"]) if x in ("cliente", "tecnico")]}


def tema_de_hoy(datos: dict, hoy: dt.date | None = None) -> dict | None:
    """El tema de temporada que toca hoy (hora de Caracas). Si dos coinciden, gana el de menos días (el más específico)."""
    hoy = hoy or asignacion.hoy()
    f, md = hoy.isoformat(), hoy.isoformat()[5:]
    def toca(t):
        if not t["activo"]:
            return False
        if not t["cada_ano"]:
            return t["desde"] <= f <= t["hasta"]
        a, b = t["desde"][5:], t["hasta"][5:]
        return a <= md <= b if a <= b else (md >= a or md <= b)  # p. ej. 24-dic al 06-ene
    dias = lambda t: (dt.date.fromisoformat(t["hasta"]) - dt.date.fromisoformat(t["desde"])).days
    candidatos = sorted((t for t in datos.get("temas", []) if toca(t)), key=dias)
    return candidatos[0] if candidatos else None


def con_tema(datos: dict, hoy: dt.date | None = None) -> dict:
    """Lo que ve la app hoy: el diseño publicado con el tema de temporada aplicado encima."""
    out = copy.deepcopy(datos)
    t = tema_de_hoy(datos, hoy)
    out.pop("temas", None)
    out.pop("push", None)  # textos de avisos y horario: solo los usa el servidor
    out["tema"] = None
    if t:
        out["tema"] = {"id": t["id"], "nombre": t["nombre"], "decoracion": t["decoracion"], "saludo": t["saludo"], "para": t["para"],
                       "colores": t["colores"] if t["usar_colores"] else None, "estilo": t["estilo"] or None}
        if t["usar_colores"]:
            out["marca"]["colores"] = {**out["marca"]["colores"], **t["colores"]}
        if t["estilo"]:
            out["marca"]["estilo"] = t["estilo"]
    return out


def _ultima(db: Session, estado: str) -> InterfazVersion | None:
    return db.scalar(select(InterfazVersion).where(InterfazVersion.estado == estado).order_by(InterfazVersion.id.desc()).limit(1))


def publicada(db: Session) -> dict:
    v = _ultima(db, "publicada")
    return limpiar(v.datos if v else None)


@router.get("/interfaz")
def interfaz(db: Session = Depends(get_db)):
    """La app la pide al abrir. Pública: solo colores, textos y menús (nada privado)."""
    v = _ultima(db, "publicada")
    return {"version": v.id if v else 0, **con_tema(publicada(db))}


def disenador(user: User = Depends(require("superadmin", "marketing"))) -> User:
    exigir_permiso(user, "diseno")
    return user


def _vista(db: Session) -> dict:
    pub, bor = _ultima(db, "publicada"), _ultima(db, "borrador")
    hist = db.scalars(select(InterfazVersion).where(InterfazVersion.estado.in_(("publicada", "archivada"))).order_by(InterfazVersion.id.desc()).limit(12)).all()
    nombres = {u.id: u.nombre for u in db.scalars(select(User).where(User.id.in_({h.creado_por for h in hist if h.creado_por})))}
    datos_pub = limpiar(pub.datos if pub else None)
    datos_bor = limpiar(bor.datos) if bor else datos_pub
    return {"publicada": datos_pub, "borrador": datos_bor, "hay_cambios": datos_bor != datos_pub, "defecto": DEFECTO,
            "version": pub.id if pub else 0, "hoy": asignacion.hoy().isoformat(), "tema_hoy": tema_de_hoy(datos_pub), "decoraciones": list(DECORACIONES),
            "avisos_push": _catalogo(), "revision": _revision(db, bor), "puede_aprobar": None,
            "historial": [{"id": h.id, "estado": h.estado, "nota": h.nota, "en": h.creado.isoformat() + "Z", "por": nombres.get(h.creado_por, "—")} for h in hist]}


def _catalogo() -> list[dict]:
    from ..avisos_push import CATALOGO, EJEMPLOS
    return [{"clave": k, **{c: v[c] for c in ("para", "nombre", "cuando", "titulo", "texto", "vars")}, "ejemplos": {x: EJEMPLOS[x] for x in v["vars"]}}
            for k, v in CATALOGO.items()]


@router.get("/admin/interfaz")
def ver(user: User = Depends(disenador), db: Session = Depends(get_db)):
    return _vista_de(db, user)


def puede_aprobar(user: User) -> bool:
    return "aprobar_diseno" in permisos_de(user)


def _vista_de(db: Session, user: User) -> dict:
    v = _vista(db)
    v["puede_aprobar"] = puede_aprobar(user)
    return v


def _revision(db: Session, bor: InterfazVersion | None) -> dict | None:
    """Estado del borrador en el flujo de aprobación (lo muestra el panel arriba del editor)."""
    if not bor:
        return None
    quien = lambda uid: (db.get(User, uid).nombre if uid and db.get(User, uid) else "")
    return {"estado": bor.revision or "", "programada_para": bor.programada_para.isoformat() + "Z" if bor.programada_para else None,
            "nota": bor.nota, "enviado_por": quien(bor.enviado_por), "enviado_en": bor.enviado_en.isoformat() + "Z" if bor.enviado_en else None,
            "revisado_por": quien(bor.revisado_por), "motivo": bor.motivo}


def aprobadores(db: Session) -> list[User]:
    """El CEO y quien tenga «Aprobar y publicar el diseño de la app» (lo designa el CEO en Usuarios y permisos)."""
    return [u for u in db.scalars(select(User).where(User.activo.is_(True), User.rol.in_(("superadmin", "marketing")))) if puede_aprobar(u)]


def _hora_caracas(cuando: str) -> dt.datetime | None:
    """«AAAA-MM-DDTHH:MM» en hora de Caracas → UTC. Vacío = ahora (al aprobar)."""
    if not cuando:
        return None
    try:
        utc = dt.datetime.fromisoformat(cuando) + dt.timedelta(hours=4)
    except ValueError:
        raise HTTPException(422, "Fecha y hora no válidas")
    if utc < ahora() - dt.timedelta(minutes=2):
        raise HTTPException(422, "Esa hora ya pasó")
    return utc


class Borrador(BaseModel):
    datos: dict


@router.put("/admin/interfaz/borrador")
def guardar_borrador(body: Borrador, user: User = Depends(disenador), db: Session = Depends(get_db)):
    """Guarda los cambios sin que la app los vea todavía."""
    bor = _ultima(db, "borrador")
    if not bor:
        bor = InterfazVersion(estado="borrador", creado_por=user.id)
        db.add(bor)
    nuevos = limpiar(body.datos)
    if bor.revision and nuevos != limpiar(bor.datos):  # si cambia lo que se envió a aprobar, hay que volver a enviarlo
        bor.revision, bor.programada_para = "", None
    bor.datos, bor.creado, bor.creado_por = nuevos, ahora(), user.id
    db.commit()
    return _vista_de(db, user)


class Publicar(BaseModel):
    nota: str = Field(default="", max_length=120)
    cuando: str = ""  # AAAA-MM-DDTHH:MM en hora de Caracas; vacío = ahora


def _publicar(db: Session, bor: InterfazVersion, nota: str, por: int | None) -> None:
    pub = _ultima(db, "publicada")
    if pub:
        pub.estado = "archivada"
    bor.estado, bor.nota, bor.creado = "publicada", nota or bor.nota or "Cambios de diseño", ahora()
    bor.creado_por = por or bor.creado_por
    bor.revision, bor.programada_para = "", None


@router.post("/admin/interfaz/publicar")
def publicar(body: Publicar, user: User = Depends(disenador), db: Session = Depends(get_db)):
    """Publicar (o programar) directamente: solo quien aprueba. Marketing lo envía a aprobación."""
    if not puede_aprobar(user):
        raise HTTPException(403, "Envíalo a aprobación: lo publica el CEO o la persona que él designe")
    bor = _ultima(db, "borrador")
    if not bor:
        raise HTTPException(409, "No hay cambios en el borrador")
    cuando = _hora_caracas(body.cuando)
    if cuando and cuando > ahora():
        bor.revision, bor.programada_para, bor.revisado_por, bor.nota = "aprobada", cuando, user.id, body.nota.strip() or "Cambios de diseño"
    else:
        _publicar(db, bor, body.nota.strip(), user.id)
    db.commit()
    return _vista_de(db, user)


@router.post("/admin/interfaz/enviar")
def enviar_a_aprobacion(body: Publicar, user: User = Depends(disenador), db: Session = Depends(get_db)):
    """Marketing prepara el borrador y lo envía: al aprobarlo se publica (o espera la fecha y hora que pidió)."""
    from ..notificar import notificar
    bor = _ultima(db, "borrador")
    if not bor:
        raise HTTPException(409, "No hay cambios en el borrador")
    bor.revision, bor.programada_para, bor.nota = "pendiente", _hora_caracas(body.cuando), body.nota.strip() or "Cambios de diseño"
    bor.enviado_por, bor.enviado_en, bor.motivo = user.id, ahora(), ""
    for a in aprobadores(db):
        if a.id != user.id:
            notificar(db, a.id, "Diseño de la app por aprobar", f"{user.nombre} envió: {bor.nota}", tipo="alerta")
    db.commit()
    return _vista_de(db, user)


class Revision(BaseModel):
    motivo: str = Field(default="", max_length=200)


@router.post("/admin/interfaz/aprobar")
def aprobar(body: Revision, user: User = Depends(disenador), db: Session = Depends(get_db)):
    from ..notificar import notificar
    if not puede_aprobar(user):
        raise HTTPException(403, "No tienes permiso para: Aprobar y publicar el diseño de la app. Pídeselo al CEO.")
    bor = _ultima(db, "borrador")
    if not bor or bor.revision != "pendiente":
        raise HTTPException(409, "No hay un diseño esperando aprobación")
    bor.revisado_por = user.id
    if bor.programada_para and bor.programada_para > ahora():
        bor.revision = "aprobada"
        texto = f"Se publica el {(bor.programada_para - dt.timedelta(hours=4)):%d/%m a las %H:%M}."
    else:
        _publicar(db, bor, "", None)
        texto = "Ya está en la app."
    if bor.enviado_por and bor.enviado_por != user.id:
        notificar(db, bor.enviado_por, "Diseño aprobado", f"{user.nombre} aprobó «{bor.nota}». {texto}", tipo="cuenta")
    db.commit()
    return _vista_de(db, user)


@router.post("/admin/interfaz/rechazar")
def rechazar(body: Revision, user: User = Depends(disenador), db: Session = Depends(get_db)):
    from ..notificar import notificar
    if not puede_aprobar(user):
        raise HTTPException(403, "No tienes permiso para: Aprobar y publicar el diseño de la app. Pídeselo al CEO.")
    bor = _ultima(db, "borrador")
    if not bor or bor.revision not in ("pendiente", "aprobada"):
        raise HTTPException(409, "No hay un diseño esperando aprobación")
    if not body.motivo.strip():
        raise HTTPException(422, "Escribe qué hay que cambiar")
    bor.revision, bor.programada_para, bor.revisado_por, bor.motivo = "", None, user.id, body.motivo.strip()
    if bor.enviado_por and bor.enviado_por != user.id:
        notificar(db, bor.enviado_por, "Diseño devuelto con cambios", f"{user.nombre}: {bor.motivo}", tipo="alerta")
    db.commit()
    return _vista_de(db, user)


def publicar_programados(db: Session) -> int:
    """Lo llama el servidor cada 30 segundos: publica el diseño aprobado cuando llega su fecha y hora."""
    bor = _ultima(db, "borrador")
    if bor and bor.revision == "aprobada" and bor.programada_para and bor.programada_para <= ahora():
        _publicar(db, bor, "", None)
        db.commit()
        return 1
    return 0


@router.post("/admin/interfaz/descartar")
def descartar(user: User = Depends(disenador), db: Session = Depends(get_db)):
    bor = _ultima(db, "borrador")
    if bor:
        db.delete(bor)
        db.commit()
    return _vista_de(db, user)


@router.post("/admin/interfaz/restaurar/{vid}")
def restaurar(vid: int, user: User = Depends(disenador), db: Session = Depends(get_db)):
    """Copia una versión anterior al borrador, para revisarla y volver a publicarla."""
    v = db.get(InterfazVersion, vid)
    if not v or v.estado == "borrador":
        raise HTTPException(404, "Versión no encontrada")
    return guardar_borrador(Borrador(datos=v.datos), user, db)
