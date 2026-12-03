"""GOMO IA con Claude: responde cualquier pregunta del equipo consultando los datos del sistema.

- La llave de Anthropic vive solo en AHASERVER (archivo backend/.claude-api-key.txt o variable ANTHROPIC_API_KEY);
  nunca en el repositorio ni en un chat. Sin llave, GOMO IA sigue respondiendo por palabras clave (cerebro_chat).
- Claude solo CONSULTA: cada herramienta es de lectura y no cambia nada. Las del CEO (departamentos) solo las tiene el CEO.
- A Claude no se le envían teléfonos, cédulas, direcciones exactas ni montos de clientes: solo el nombre de pila del
  cliente, la zona y el estado de cada orden.
- Si Claude falla o se pasa el tope diario, responde el modo básico de siempre.
"""
import datetime as dt
import json
import logging
import os
import re

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import asignacion, config, llegada
from .models import CARACAS, ConsultaCerebro, ESTADO_TEXTO, Orden, Tienda, User, ahora

log = logging.getLogger("ahahome.gomo")
MODELO = os.environ.get("AHAHOME_CLAUDE_MODELO", "claude-opus-5-5")
TOPE_DIA = int(os.environ.get("AHAHOME_CLAUDE_TOPE_DIA", "300"))  # preguntas a Claude por día, entre todo el equipo
VUELTAS = 8  # consultas a las herramientas por pregunta, como máximo
_ARCHIVO_LLAVE = config.BASE_DIR / ".claude-api-key.txt"
TIPO_TEXTO = {"traslado": "Traslado", "instalacion": "Instalación", "traslado_instalacion": "Traslado e instalación"}

SISTEMA = """Eres GOMO IA, el asistente del equipo de AHA HOME (Onyxa LLC), un servicio en Caracas que retira la compra del cliente en la tienda aliada, la lleva a su casa, la instala y se lleva los desechos.
Te escribe una persona del equipo desde el panel principal (ventas, centro de control o el CEO).

Cómo respondes:
- Siempre en español de Venezuela, claro y breve, como un compañero de trabajo. Sin tecnicismos.
- Usa SOLO los datos que te dan las herramientas. Nunca inventes números, nombres, fechas ni estados. Si no hay una herramienta para lo que te piden, dilo y sugiere a quién preguntar o en qué módulo del panel buscarlo.
- Consulta las herramientas que hagan falta antes de responder; si la pregunta es ambigua, responde lo más útil y di qué supusiste.
- Solo consultas: no puedes crear, cambiar, aprobar ni enviar nada. Si te piden una acción, explica dónde se hace en el panel.
- Texto plano: sin Markdown, sin asteriscos ni almohadillas. Para listas usa líneas que empiecen con «• ». Máximo unas 12 líneas.
- Fechas como 05/12/2026 y horas como 2:30 p. m. Montos en USD con dos decimales.
- No repitas datos personales que no hagan falta."""


def llave() -> str:
    k = os.environ.get("ANTHROPIC_API_KEY", "").strip()
    if not k and _ARCHIVO_LLAVE.exists():
        k = _ARCHIVO_LLAVE.read_text(encoding="utf-8-sig").strip()
    return k


def conectado() -> bool:
    return os.environ.get("AHAHOME_CLAUDE", "1") == "1" and bool(llave())


def cliente():
    """El cliente de Anthropic (las pruebas lo reemplazan por uno falso)."""
    import anthropic
    return anthropic.Anthropic(api_key=llave(), timeout=120.0, max_retries=2)


# ---------- Herramientas (todas de solo lectura) ----------
def _txt(db: Session, frase: str) -> str:
    from .cerebro_chat import _n, _responder
    return _responder(db, _n(frase))


def _orden_corta(o: Orden) -> dict:
    return {"codigo": o.codigo, "estado": ESTADO_TEXTO.get(o.estado, o.estado), "fecha": o.fecha, "franja": o.franja,
            "servicio": TIPO_TEXTO.get(o.tipo_servicio, o.tipo_servicio), "zona": o.zona,
            "profesional": o.tecnico.user.nombre if o.tecnico else None}


def t_buscar_orden(db: Session, codigo: str) -> dict:
    m = re.search(r"(\d{3,7})", codigo or "")
    o = db.scalar(select(Orden).where(Orden.codigo == f"WO-{m.group(1)}")) if m else None
    if not o:
        return {"error": f"No existe la orden {codigo}."}
    lv = llegada.vista(o) or {}
    t = db.get(Tienda, o.tienda_id)
    return {**_orden_corta(o), "tienda": t.nombre if t else None, "cliente": (o.cliente_nombre or "").split(" ")[0],
            "ayudantes": [a.user.nombre for a in o.ayudantes], "requiere_inspeccion": o.requiere_inspeccion,
            "llegada_estimada": lv.get("eta_texto"), "alarma": lv.get("texto") if lv.get("nivel") in ("alerta", "atencion") else None,
            "completada_en": (o.completado_en + CARACAS).strftime("%d/%m/%Y %H:%M") if o.completado_en else None}


def t_ordenes(db: Session, desde: str = "", hasta: str = "", estado: str = "", zona: str = "", tienda: str = "") -> dict:
    hoy = asignacion.hoy().isoformat()
    desde, hasta = (desde or hoy)[:10], (hasta or desde or hoy)[:10]
    q = select(Orden).where(Orden.fecha >= desde, Orden.fecha <= hasta)
    ords = db.scalars(q.order_by(Orden.fecha, Orden.franja)).all()
    if estado:
        e = estado.lower()
        ords = [o for o in ords if e in o.estado or e in ESTADO_TEXTO.get(o.estado, "").lower()]
    if zona:
        ords = [o for o in ords if zona.lower() in (o.zona or "").lower()]
    tiendas = {t.id: t.nombre for t in db.scalars(select(Tienda))}
    if tienda:
        ords = [o for o in ords if tienda.lower() in tiendas.get(o.tienda_id, "").lower()]
    contar = lambda f: dict(sorted(((k, sum(1 for o in ords if f(o) == k)) for k in {f(o) for o in ords}), key=lambda x: -x[1]))
    return {"desde": desde, "hasta": hasta, "total": len(ords), "por_estado": contar(lambda o: ESTADO_TEXTO.get(o.estado, o.estado)),
            "por_servicio": contar(lambda o: TIPO_TEXTO.get(o.tipo_servicio, o.tipo_servicio)), "por_zona": contar(lambda o: o.zona or "—"),
            "por_tienda": contar(lambda o: tiendas.get(o.tienda_id, "—")),
            "primeras_30": [_orden_corta(o) for o in ords[:30]]}


def t_revisar_departamentos(db: Session, departamento: str = "", periodo: str = "") -> str:
    from . import supervision
    dep = departamento if departamento in supervision.DEPARTAMENTOS else None
    return supervision.informe_texto(supervision.revisar(db, dep, periodo or "hasta hoy"))


_S = lambda props=None, req=None: {"type": "object", "properties": props or {}, "required": req or [], "additionalProperties": False}
HERRAMIENTAS = [
    ("buscar_orden", "Detalle de una orden por su código (WO-4921): estado, fecha, franja, servicio, tienda, profesional, ayudantes, llegada estimada y alarma.",
     _S({"codigo": {"type": "string", "description": "Código de la orden, p. ej. WO-4921"}}, ["codigo"]), lambda db, a: t_buscar_orden(db, a["codigo"])),
    ("ordenes", "Órdenes entre dos fechas (AAAA-MM-DD, hora de Caracas; sin fechas = hoy), con filtros opcionales. Devuelve totales por estado, servicio, zona y tienda, y las primeras 30.",
     _S({"desde": {"type": "string"}, "hasta": {"type": "string"}, "estado": {"type": "string", "description": "Parte del estado, p. ej. «completado», «en_ruta», «cancelado»"},
         "zona": {"type": "string", "description": "Oeste, Central o Este"}, "tienda": {"type": "string", "description": "Parte del nombre de la tienda"}}),
     lambda db, a: t_ordenes(db, **a)),
    ("guardia_de_hoy", "Quién está de guardia hoy (grupo y profesionales disponibles).", _S(), lambda db, a: _txt(db, "guardia")),
    ("alarmas", "Alarmas de las órdenes de hoy (retrasos, plan B sugerido).", _S(), lambda db, a: _txt(db, "alarmas")),
    ("por_aprobar", "Cuántas asignaciones esperan aprobación.", _S(), lambda db, a: _txt(db, "por aprobar")),
    ("donde_esta", "Dónde está un profesional (ubicación en vivo o su base) y qué está haciendo.",
     _S({"nombre": {"type": "string", "description": "Nombre o nombre y apellido"}}, ["nombre"]), lambda db, a: _txt(db, f"donde esta {a['nombre']}")),
    ("libres_cerca", "Profesionales de guardia y libres más cerca de un lugar de Caracas (parroquia, sector o municipio).",
     _S({"lugar": {"type": "string"}}, ["lugar"]), lambda db, a: _txt(db, f"quien esta libre cerca de {a['lugar']}")),
    ("personal_necesario", "Cuánta gente hace falta de guardia y en total para una zona o municipio (o para todo, sin lugar).",
     _S({"lugar": {"type": "string"}}), lambda db, a: _txt(db, f"cuanta gente necesito {a.get('lugar', '')}")),
    ("ordenes_por_zona", "Reparto de las órdenes de los últimos 30 días por zona y municipio.", _S(), lambda db, a: _txt(db, "ordenes por zona")),
    ("tiempos", "Cuánto dura normalmente cada tipo de servicio y qué porcentaje de viajes llega a tiempo.", _S(), lambda db, a: _txt(db, "cuanto tarda")),
    ("equilibrio", "Simula un día normal sin crear nada y dice si el reparto entre profesionales está equilibrado.", _S(), lambda db, a: _txt(db, "equilibrio")),
]
SOLO_CEO = [
    ("revisar_departamentos", "Solo CEO. Análisis con semáforo de un departamento (finanzas, ventas, profesionales, control, caja, sistemas) o de todos, en un periodo («hoy», «esta semana», «este mes», «hasta hoy»).",
     _S({"departamento": {"type": "string", "enum": ["", "finanzas", "ventas", "profesionales", "control", "caja", "sistemas"]},
         "periodo": {"type": "string"}}), lambda db, a: t_revisar_departamentos(db, a.get("departamento", ""), a.get("periodo", ""))),
]


def _herramientas(es_ceo: bool):
    lista = HERRAMIENTAS + (SOLO_CEO if es_ceo else [])
    defs = [{"name": n, "description": d, "input_schema": s, "strict": True} for n, d, s, _ in lista]
    return defs, {n: f for n, _, _, f in lista}


def usadas_hoy(db: Session) -> int:
    inicio = dt.datetime.combine(asignacion.hoy(), dt.time()) - CARACAS
    return db.scalar(select(func.count(ConsultaCerebro.id)).where(ConsultaCerebro.motor == "claude", ConsultaCerebro.creado >= inicio)) or 0


def preguntar(db: Session, user: User, texto: str, historial: list[dict], es_ceo: bool) -> tuple[str, int]:
    """Devuelve (respuesta, tokens usados). Lanza excepción si Claude no responde: quien llama usa el modo básico."""
    defs, funciones = _herramientas(es_ceo)
    hoy = asignacion.hoy()
    msgs = []
    for h in historial[-10:]:  # la conversación del chat, para preguntas de seguimiento («¿y ayer?»)
        rol = "user" if h.get("de") == "yo" else "assistant"
        t = str(h.get("t") or "").strip()[:1500]
        if t and (not msgs or msgs[-1]["role"] != rol):
            msgs.append({"role": rol, "content": t})
    while msgs and msgs[0]["role"] != "user":
        msgs.pop(0)
    if msgs and msgs[-1]["role"] == "user":
        msgs.pop()
    quien = f"{user.nombre} ({'CEO' if es_ceo else user.rol})"
    msgs.append({"role": "user", "content": f"[Hoy es {hoy.strftime('%d/%m/%Y')} ({hoy.isoformat()}), hora de Caracas {(ahora() + CARACAS):%H:%M}. Pregunta de {quien}]\n{texto}"})
    c, tokens = cliente(), 0
    for _ in range(VUELTAS):
        r = c.beta.messages.create(model=MODELO, max_tokens=16000, system=SISTEMA, tools=defs, messages=msgs,
                                   output_config={"effort": "medium"}, betas=["server-side-fallback-2026-07-01"], fallbacks="default")
        tokens += (r.usage.input_tokens or 0) + (r.usage.output_tokens or 0)
        if r.stop_reason == "refusal":
            return "No puedo responder esa pregunta. Intenta preguntarla de otra forma.", tokens
        if r.stop_reason == "pause_turn":
            msgs.append({"role": "assistant", "content": r.content})
            continue
        usos = [b for b in r.content if b.type == "tool_use"]
        if r.stop_reason != "tool_use" or not usos:
            texto_r = "\n".join(b.text for b in r.content if b.type == "text").strip()
            return (texto_r or "No encontré una respuesta."), tokens
        msgs.append({"role": "assistant", "content": r.content})
        resultados = []
        for u in usos:
            try:
                f = funciones.get(u.name)
                if not f:
                    raise ValueError(f"Herramienta desconocida: {u.name}")
                out = f(db, dict(u.input or {}))
                resultados.append({"type": "tool_result", "tool_use_id": u.id, "content": out if isinstance(out, str) else json.dumps(out, ensure_ascii=False, default=str)})
            except Exception as e:  # el error vuelve a Claude para que lo explique o pruebe otra cosa
                db.rollback()
                resultados.append({"type": "tool_result", "tool_use_id": u.id, "content": f"Error: {e}", "is_error": True})
        msgs.append({"role": "user", "content": resultados})
    return "La pregunta necesitó demasiadas consultas. Hazla más concreta, por ejemplo con una fecha o una zona.", tokens
