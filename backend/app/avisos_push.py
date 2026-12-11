"""Avisos automáticos con texto editable desde el panel (Diseño de la app › Notificaciones push › Avisos automáticos).

Cada aviso tiene su texto de fábrica aquí; el panel puede cambiar el título y el texto, usando las variables entre
llaves ({codigo}, {fecha}…). Los avisos de seguridad (códigos de cierre, contraseñas, cuentas) no se editan."""
import re

from sqlalchemy.orm import Session

from .notificar import notificar

# clave: (quién lo recibe, nombre en el panel, cuándo llega, título, texto, variables)
CATALOGO: dict[str, dict] = {
    "tecnico_asignado": {"para": "cliente", "nombre": "Técnico asignado", "cuando": "Cuando la orden ya tiene cuadrilla",
                         "titulo": "Técnico asignado", "texto": "Tu servicio {codigo} ya tiene técnico asignado.", "vars": ["codigo"]},
    "cita_confirmada": {"para": "cliente", "nombre": "Cita confirmada", "cuando": "Cuando el profesional confirma la visita",
                        "titulo": "Cita confirmada", "texto": "{codigo}: te visitamos el {fecha} entre {franja}.", "vars": ["codigo", "fecha", "franja"]},
    "en_camino": {"para": "cliente", "nombre": "Va en camino", "cuando": "Cuando la cuadrilla sale hacia la casa",
                  "titulo": "Tu servicio va en camino", "texto": "{equipo} va hacia tu casa. Abre la app para ver su foto.", "vars": ["equipo", "codigo"]},
    "llegamos": {"para": "cliente", "nombre": "Llegamos", "cuando": "Cuando la cuadrilla llega y empieza el servicio",
                 "titulo": "Llegamos", "texto": "{codigo}: comenzó el servicio.", "vars": ["codigo"]},
    "presupuesto_listo": {"para": "cliente", "nombre": "Presupuesto listo", "cuando": "Cuando el profesional envía un presupuesto",
                          "titulo": "Tu presupuesto está listo", "texto": "{codigo}: total USD {total}. Ábrelo en la app para aceptarlo.", "vars": ["codigo", "total"]},
    "servicio_completado": {"para": "cliente", "nombre": "Servicio completado", "cuando": "Al cerrar el servicio con el código del cliente",
                            "titulo": "¡Servicio completado!", "texto": "{codigo}: cuéntanos cómo te fue y califica el servicio.", "vars": ["codigo"]},
    "nueva_orden": {"para": "tecnico", "nombre": "Nueva orden", "cuando": "Cuando se le asigna una orden al profesional",
                    "titulo": "Nueva orden {codigo}", "texto": "{detalle}", "vars": ["codigo", "detalle"]},
    "listo_instalar": {"para": "tecnico", "nombre": "Listo para instalar", "cuando": "Cuando se confirma el pago del cliente",
                       "titulo": "¡Listo para instalar!", "texto": "{codigo}: ya puedes retirar e instalar.", "vars": ["codigo"]},
    "bienvenida_profesional": {"para": "tecnico", "nombre": "Bienvenida", "cuando": "Cuando la oficina le da el alta al profesional",
                               "titulo": "¡Bienvenido a AHA HOME!", "texto": "Tu alta está lista: {tienda}, {grupo}. Entra a la app con tu teléfono y la clave que te entregaron en la oficina.",
                               "vars": ["tienda", "grupo"]},
}
EJEMPLOS = {"codigo": "ORD-2612-000123", "fecha": "2026-12-05", "franja": "8:00 a 12:00", "equipo": "Carlos y Luis", "total": "85,00",
            "detalle": "Instalación · Aire 12.000 BTU · 2026-12-05 8:00 a 12:00 · Av. Urdaneta", "tienda": "Damasco San Martín", "grupo": "Grupo A"}
# Tipo de cada aviso en la bandeja de la app (el título se puede editar, así que no se deduce de él)
TIPO = {"presupuesto_listo": "alerta", "listo_instalar": "alerta", "bienvenida_profesional": "cuenta"}
VAR = re.compile(r"\{(\w+)\}")


def rellenar(plantilla: str, v: dict) -> str:
    """Cambia {variable} por su valor; lo que no es una variable conocida queda tal cual."""
    return VAR.sub(lambda m: str(v[m[1]]) if m[1] in v else m[0], plantilla)


def textos(db: Session, clave: str) -> tuple[str, str]:
    """Título y texto vigentes (los publicados en el panel, o los de fábrica)."""
    from .routers.interfaz import publicada
    base = CATALOGO[clave]
    try:
        p = (publicada(db).get("push") or {}).get("avisos", {}).get(clave) or {}
    except Exception:  # si el diseño no se puede leer, el aviso sale igual con el texto de fábrica
        p = {}
    return p.get("titulo") or base["titulo"], p.get("texto") or base["texto"]


def aviso(db: Session, user_id: int | None, clave: str, orden_id: int | None = None, **v) -> None:
    if not user_id:
        return
    titulo, texto = textos(db, clave)
    notificar(db, user_id, rellenar(titulo, v)[:120], rellenar(texto, v)[:400], orden_id, tipo=TIPO.get(clave, "orden"))
