from fastapi import Depends, Header, HTTPException
from sqlalchemy.orm import Session

from .db import get_db
from .models import User, ahora
from .security import emitido_en, read_token


SIN_APP_AYUDANTE = "Los ayudantes no usan la app: forman parte del equipo de su profesional. Si quieres trabajar por tu cuenta, regístrate como profesional."


def current_user(authorization: str = Header(default=""), x_sesion: str = Header(default=""), db: Session = Depends(get_db)) -> User:
    token = authorization.removeprefix("Bearer ").strip()
    uid = read_token(token) if token else None
    user = db.get(User, uid) if uid else None
    if not user or not user.activo:
        raise HTTPException(401, "Inicia sesión de nuevo")
    if user.rol == "ayudante":
        raise HTTPException(403, SIN_APP_AYUDANTE)
    if user.sesiones_desde:
        emitido = emitido_en(token)
        if not emitido or emitido < user.sesiones_desde:
            raise HTTPException(401, "Tu sesión se cerró. Inicia sesión de nuevo.")
    if x_sesion:
        _sesion_panel_vigente(db, x_sesion[:12], user)
    if not user.email_verificado and user.verificacion_vence and user.verificacion_vence < ahora():
        raise HTTPException(401, "No verificaste tu correo en 24 horas y tu registro venció. Regístrate de nuevo.")
    return user


def _sesion_panel_vigente(db: Session, sid: str, user: User) -> None:
    """Sesión del panel (cabecera X-Sesion): si se cerró o pasó el tiempo sin actividad, hay que entrar de nuevo."""
    from .actividad import ROLES, cerrar_por_inactividad, vencida
    from .models import SesionPanel
    if user.rol not in ROLES:
        return
    s = db.get(SesionPanel, sid)
    if not s or s.user_id != user.id:
        return
    if s.cerrada:
        raise HTTPException(401, "Tu sesión se cerró. Inicia sesión de nuevo.")
    if vencida(s):
        cerrar_por_inactividad(db, s)
        db.commit()
        raise HTTPException(401, "Tu sesión se cerró por inactividad. Inicia sesión de nuevo.")


def require(*roles: str):
    """Dependencia que deja pasar solo a ciertos roles (el superadmin pasa siempre)."""
    def dep(user: User = Depends(current_user)) -> User:
        if user.rol not in roles and user.rol != "superadmin":
            raise HTTPException(403, "No tienes permiso para esto")
        return user
    return dep


# ---------- Permisos del personal (los fija el CEO desde el centro de mando) ----------
PERMISOS = [
    ("ver_tablero", "Ver", "Panel principal e indicadores"),
    ("ver_clientes", "Ver", "Clientes"),
    ("ver_empresas", "Ver", "Empresas aliadas"),
    ("ver_tecnicos", "Ver", "Técnicos y verificaciones"),
    ("ver_ordenes", "Ver", "Órdenes"),
    ("ver_finanzas", "Ver", "Finanzas: resumen, pagos recibidos, reclamos, por cobrar y pagar, transacciones y liquidaciones"),
    ("ver_contabilidad", "Ver", "Contabilidad: movimientos, gastos, cierre de caja, bancos y cuentas, y tipos de pago"),
    ("ver_soporte", "Ver", "Mensajería, reportes y reseñas"),
    ("ver_personal", "Ver", "Personal interno"),
    ("ver_ventas", "Ver", "Ventas: servicios nuevos, cancelados y reprogramados"),
    ("ver_marketing", "Ver", "Marketing: captación, campañas, satisfacción, CAC y ROI, y trazabilidad"),
    ("ver_mercadeo", "Ver", "Mercadeo: ventas por servicio, artículo y horario, y franquicias y tiendas"),
    ("ver_resenas", "Ver", "Reseñas de los clientes (sin la mensajería ni los reportes)"),
    ("ver_tasa", "Ver", "Tasa BCV"),
    ("tasa", "Editar", "Cargar la tasa BCV"),
    ("precios", "Editar", "Tabulación de precios e inspección"),
    ("qr_tiendas", "Editar", "Generar el QR de las tiendas"),
    ("banners", "Editar", "Banners y aliados"),
    ("aprobar_presupuestos", "Editar", "Aprobar presupuestos"),
    ("pagar_materiales", "Editar", "Pagar materiales a los técnicos"),
    ("altas_tecnicos", "Editar", "Expedientes y altas de técnicos"),
    ("activar_cuentas", "Editar", "Activar o desactivar cuentas"),
    ("finanzas", "Editar", "Finanzas: ingresos, reclamos, cobros y pagos pendientes, facturas y liquidaciones"),
    ("contabilidad", "Editar", "Contabilidad: gastos, conciliación, cierre de caja, bancos y tipos de pago"),
    ("diseno", "Editar", "Diseño de la app: colores, textos, menús y avisos"),
    ("aprobar_diseno", "Editar", "Aprobar y publicar el diseño de la app y las notificaciones push que prepara Marketing"),
    ("editar_profesionales", "Editar", "Agregar y editar técnicos, conductores y ayudantes"),
    ("editar_clientes", "Editar", "Agregar y editar clientes"),
    ("editar_ordenes", "Editar", "Editar órdenes y asignar a mano técnicos y conductores"),
    ("editar_empresas", "Editar", "Agregar y editar empresas aliadas"),
    ("alta_sin_requisitos", "Editar", "Dar el alta a un profesional aunque le falten requisitos (pruebas o casos especiales)"),
    ("eliminar_registros", "Editar", "Eliminar clientes, empresas aliadas, conductores y técnicos (quedan archivados con su historial)"),
]
CLAVES_PERMISO = [p[0] for p in PERMISOS]
TEXTO_PERMISO = {p[0]: p[2] for p in PERMISOS}
_VER = [p[0] for p in PERMISOS if p[1] == "Ver"]
# Departamentos (1.3.9): cada uno ve lo suyo. El centro de control ya no ve dinero ni marketing;
# Ventas no ve Marketing; Marketing, Finanzas y Contabilidad son cuentas propias.
PERMISOS_POR_ROL = {
    "superadmin": CLAVES_PERMISO,
    "supervisor": ["ver_tablero", "ver_clientes", "ver_empresas", "ver_tecnicos", "ver_ordenes", "ver_soporte", "ver_resenas",
                   "altas_tecnicos", "editar_profesionales", "editar_clientes", "editar_ordenes"],  # el centro de control también es el soporte
    "tecnico_supervisor": ["ver_tecnicos", "ver_ordenes", "altas_tecnicos"],
    "agente": [],
    "ventas": ["ver_ventas", "ver_mercadeo", "ver_clientes", "ver_empresas", "ver_ordenes"],  # Órdenes solo para ver
    "marketing": ["ver_marketing", "diseno", "banners", "ver_resenas"],
    "finanzas": ["ver_finanzas", "finanzas", "ver_tasa", "tasa"],
    "contabilidad": ["ver_contabilidad", "contabilidad", "ver_tasa", "tasa"],
    "sistemas": [],  # el Departamento de sistemas no ve dinero ni clientes: solo su módulo
}
# Quienes entran al panel web (el superadmin pasa siempre). Lo que ve cada uno lo deciden sus permisos.
ROLES_OFICINA = ("supervisor", "ventas", "marketing", "finanzas", "contabilidad", "sistemas")
ROLES_NUEVOS = ("marketing", "finanzas", "contabilidad")


def permisos_de(u: User) -> list[str]:
    if u.rol == "superadmin" and u.es_ceo:
        return list(CLAVES_PERMISO)
    base = PERMISOS_POR_ROL.get(u.rol, [])
    return [p for p in (u.permisos if u.permisos is not None else base) if p in CLAVES_PERMISO]


def exigir_permiso(u: User, clave: str) -> None:
    if u.rol in ("cliente", "tecnico", "ayudante"):
        return
    if clave not in permisos_de(u):
        raise HTTPException(403, f"No tienes permiso para: {TEXTO_PERMISO.get(clave, clave)}. Pídeselo al CEO.")
