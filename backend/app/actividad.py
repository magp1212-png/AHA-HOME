"""Historial de actividad del panel: cada sesión del superadministrador y del centro de control, con sus ingresos,
intentos fallidos, pantallas consultadas, cambios y descargas. No se guardan claves ni lo que escribieron."""
import re
import secrets

from sqlalchemy.orm import Session

from .models import ActividadPanel, SesionPanel, User, ahora

ROLES = ("superadmin", "supervisor", "ventas", "sistemas", "marketing", "finanzas", "contabilidad")  # quienes usan el panel
TIPOS = {"ingreso": "Ingreso", "ingreso_fallido": "Ingreso fallido", "consulta": "Consulta", "cambio": "Cambio", "descarga": "Descarga",
         "cierre_sesion": "Cierre de sesión"}


def dispositivo(ua: str) -> str:
    ua = ua or ""
    nav = next((n for p, n in ((r"Edg/", "Edge"), (r"OPR/|Opera", "Opera"), (r"Chrome/", "Chrome"), (r"Firefox/", "Firefox"), (r"Safari/", "Safari")) if re.search(p, ua)), "Otro")
    so = next((n for p, n in ((r"Windows", "Windows"), (r"iPhone|iPad", "iOS"), (r"Android", "Android"), (r"Mac OS X|Macintosh", "Mac"), (r"Linux", "Linux")) if re.search(p, ua)), "")
    return f"{nav} · {so}" if so else nav


def abrir_sesion(db: Session, user: User, ip: str, ua: str) -> str:
    sid = secrets.token_hex(5)
    db.add(SesionPanel(id=sid, user_id=user.id, rol=user.rol, ip=ip[:64], dispositivo=dispositivo(ua)))
    db.flush()  # la sesión debe existir antes de anotar su primer ingreso
    anotar(db, sid, user, "ingreso", "Inició sesión", ip, ua)
    return sid


def anotar(db: Session, sid: str, user: User | None, tipo: str, texto: str, ip: str, ua: str, ms: int = 0) -> None:
    if user is not None and user.rol not in ROLES:
        return
    db.add(ActividadPanel(sesion_id=sid or "", user_id=user.id if user else None, rol=user.rol if user else "", tipo=tipo, texto=texto[:200],
                          ip=ip[:64], dispositivo=dispositivo(ua), duracion_ms=ms))
    s = db.get(SesionPanel, sid) if sid else None
    if s and (user is None or s.user_id == user.id):
        s.ultima, s.actividades = ahora(), s.actividades + 1
        if tipo == "cierre_sesion":
            s.cerrada = True


# ---------- Cierre de sesión por inactividad ----------
# El panel cierra la sesión a los 15 minutos sin que la persona toque nada (mouse, teclado, pantalla). Mientras la
# usa, el panel avisa su presencia como mucho una vez por minuto (/panel-api/presencia); las consultas automáticas
# del panel (campana, mapas, chats) NO cuentan como actividad. Así el Departamento de sistemas ve en tiempo real
# quién está dentro: una sesión sin actividad se cierra sola, aunque se haya cerrado el navegador sin salir.
INACTIVIDAD_MIN = 15
MARGEN_MIN = 1  # el aviso de presencia llega como mucho cada minuto: el servidor espera ese minuto de más
TEXTO_INACTIVIDAD = f"Sesión cerrada por inactividad ({INACTIVIDAD_MIN} min sin actividad)"


def vencida(s: SesionPanel) -> bool:
    import datetime as dt
    return not s.cerrada and ahora() - s.ultima > dt.timedelta(minutes=INACTIVIDAD_MIN + MARGEN_MIN)


def cerrar_por_inactividad(db: Session, s: SesionPanel) -> None:
    """Marca la sesión como cerrada y deja el cierre en el historial, con la hora de la última actividad real."""
    ultima = s.ultima
    db.add(ActividadPanel(sesion_id=s.id, user_id=s.user_id, rol=s.rol, tipo="cierre_sesion", texto=TEXTO_INACTIVIDAD,
                          ip=s.ip, dispositivo=s.dispositivo))
    s.cerrada, s.ultima = True, ultima  # la duración de la sesión queda hasta su última actividad real


def cerrar_vencidas(db: Session) -> int:
    """Cierra las sesiones abiertas que pasaron el tiempo sin actividad (por ejemplo, navegador cerrado sin salir)."""
    from sqlalchemy import select
    n = 0
    for s in db.scalars(select(SesionPanel).where(SesionPanel.cerrada.is_(False))):
        if vencida(s):
            cerrar_por_inactividad(db, s)
            n += 1
    return n


def marcar_presencia(db: Session, sid: str, user: User) -> bool:
    """La persona está usando el panel: actualiza la hora de su última actividad. False si la sesión ya no vale."""
    s = db.get(SesionPanel, sid) if sid else None
    if not s or s.user_id != user.id or s.cerrada:
        return False
    if vencida(s):
        cerrar_por_inactividad(db, s)
        return False
    s.ultima = ahora()
    return True
