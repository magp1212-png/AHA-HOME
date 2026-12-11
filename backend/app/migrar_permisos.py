"""Migración de permisos de la 1.3.9 (se aplica una sola vez, al arrancar).

Marketing y Mercadeo, y Finanzas y Contabilidad, pasaron a ser módulos separados con su propio permiso. Para que
nadie pierda lo que ya veía, a quien el CEO le había dado una lista propia de permisos se le suma el permiso nuevo
que corresponde: ver_marketing → ver_mercadeo, ver_finanzas → ver_contabilidad y finanzas → contabilidad.
Después, el CEO quita lo que no le toca a cada persona desde «Usuarios y permisos»."""
from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import Ajuste, User

CLAVE = "permisos_139"
EQUIVALENTES = {"ver_marketing": "ver_mercadeo", "ver_finanzas": "ver_contabilidad", "finanzas": "contabilidad"}


def migrar(db: Session) -> int:
    if db.get(Ajuste, CLAVE):
        return 0
    n = 0
    for u in db.scalars(select(User).where(User.permisos.is_not(None))):
        lista = list(u.permisos or [])
        nuevos = [EQUIVALENTES[p] for p in lista if p in EQUIVALENTES and EQUIVALENTES[p] not in lista]
        if nuevos:
            u.permisos = lista + nuevos
            n += 1
    db.add(Ajuste(clave=CLAVE, valor=f"{n} cuentas"))
    db.commit()
    return n


# ---- Segunda parte: departamentos (aprobado por el CEO) ----
# El centro de control deja de ver dinero y marketing; Ventas deja de ver Marketing. Las Reseñas y la Tasa BCV
# tienen permiso propio: quien veía el soporte conserva las Reseñas, y quien veía Finanzas o cargaba la tasa conserva la Tasa BCV.
CLAVE_DEPARTAMENTOS = "permisos_139_departamentos"
QUITAR = {"supervisor": {"ver_finanzas", "ver_contabilidad", "finanzas", "contabilidad", "ver_marketing", "ver_mercadeo", "ver_ventas",
                         "ver_personal", "diseno", "banners"},
          "ventas": {"ver_marketing"}}


def migrar_departamentos(db: Session) -> int:
    if db.get(Ajuste, CLAVE_DEPARTAMENTOS):
        return 0
    n = 0
    for u in db.scalars(select(User).where(User.permisos.is_not(None))):
        lista = [p for p in (u.permisos or []) if p not in QUITAR.get(u.rol, set())]
        if "ver_soporte" in lista and "ver_resenas" not in lista:
            lista.append("ver_resenas")
        if ({"ver_finanzas", "ver_contabilidad", "tasa"} & set(lista) or (u.rol == "superadmin" and "ver_tablero" in lista)) and "ver_tasa" not in lista:
            lista.append("ver_tasa")
        if lista != list(u.permisos or []):
            u.permisos = lista
            n += 1
    db.add(Ajuste(clave=CLAVE_DEPARTAMENTOS, valor=f"{n} cuentas"))
    db.commit()
    return n
