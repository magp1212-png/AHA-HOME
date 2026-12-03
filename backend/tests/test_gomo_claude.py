"""GOMO IA con Claude: usa un cliente falso (nunca llama a Anthropic). Revisa el ciclo de herramientas, los permisos del CEO,
el modo básico cuando no hay llave o Claude falla, y que a Claude no le lleguen teléfonos ni cédulas."""
import json
from types import SimpleNamespace as NS

import pytest

from app import gomo_claude as g
from app.db import SessionLocal
from app.models import ConsultaCerebro
from tests.conftest import login


class Falso:
    """Imita client.beta.messages.create: devuelve las respuestas en orden y guarda lo que recibió."""
    def __init__(self, respuestas):
        self.respuestas, self.llamadas = list(respuestas), []
        self.beta = NS(messages=NS(create=self._create))

    def _create(self, **kw):
        self.llamadas.append(json.loads(json.dumps(kw, default=lambda o: o.__dict__)))
        return self.respuestas.pop(0)


def uso(nombre, entrada, i="t1"):
    return NS(stop_reason="tool_use", usage=NS(input_tokens=100, output_tokens=20),
              content=[NS(type="text", text="Reviso…"), NS(type="tool_use", id=i, name=nombre, input=entrada)])


def fin(texto):
    return NS(stop_reason="end_turn", usage=NS(input_tokens=150, output_tokens=40), content=[NS(type="text", text=texto)])


@pytest.fixture()
def con_llave(monkeypatch):
    monkeypatch.setenv("AHAHOME_CLAUDE", "1")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "clave-de-prueba")


def test_sin_llave_responde_el_modo_basico(client):
    sa = login(client, "superadmin@ahahome.test")
    r = client.post("/supervisor/cerebro/preguntar", json={"texto": "¿Quién está de guardia hoy?"}, headers=sa).json()
    assert r["motor"] == "basico" and r["respuesta"]
    assert client.get("/supervisor/cerebro/motor", headers=sa).json()["claude"] is False


def nueva_orden(client) -> tuple[str, str]:
    from tests.test_flujo import ORDEN
    o = client.post("/ordenes", json=ORDEN, headers=login(client, "agente@ahahome.test")).json()
    return o["codigo"], ORDEN["cliente_telefono"]


def test_claude_consulta_una_orden_y_responde(client, con_llave, monkeypatch):
    sa = login(client, "superadmin@ahahome.test")
    codigo, telefono = nueva_orden(client)
    falso = Falso([uso("buscar_orden", {"codigo": codigo}), fin(f"La orden {codigo} va bien.")])
    monkeypatch.setattr(g, "cliente", lambda: falso)
    r = client.post("/supervisor/cerebro/preguntar", json={"texto": f"¿Cómo va la {codigo}?",
                    "historial": [{"de": "yo", "t": "hola"}, {"de": "cerebro", "t": "Hola, ¿en qué te ayudo?"}]}, headers=sa).json()
    assert r == {"respuesta": f"La orden {codigo} va bien.", "motor": "claude", "sugerencias": r["sugerencias"]}
    primera, segunda = falso.llamadas
    assert primera["model"] == "claude-opus-5-5" and primera["fallbacks"] == "default"
    assert [m["role"] for m in primera["messages"]] == ["user", "assistant", "user"]  # siguió el hilo del chat
    assert "revisar_departamentos" not in {t["name"] for t in primera["tools"]}  # ventas no ve los departamentos
    resultado = segunda["messages"][-1]["content"][0]
    assert resultado["type"] == "tool_result" and codigo in resultado["content"]
    assert telefono not in json.dumps(segunda)  # el teléfono del cliente no sale del servidor
    assert client.get("/supervisor/cerebro/motor", headers=sa).json()["usadas_hoy"] == 1
    with SessionLocal() as db:
        c = db.query(ConsultaCerebro).order_by(ConsultaCerebro.id.desc()).first()
        assert c.motor == "claude" and c.tokens == 310


def test_el_ceo_tiene_los_departamentos_y_los_errores_vuelven_a_claude(client, con_llave, monkeypatch):
    from tests.test_flujo import _ceo
    _ceo()
    ceo = login(client, "superadmin@ahahome.test")
    ceo = ceo | {"X-Cerebro": client.post("/supervisor/cerebro/clave", json={"clave": "cerebro2026"}, headers=ceo).json()["llave"]}
    falso = Falso([uso("revisar_departamentos", {"departamento": "finanzas", "periodo": "este mes"}),
                   uso("herramienta_que_no_existe", {}, "t2"), fin("Finanzas va bien.")])
    monkeypatch.setattr(g, "cliente", lambda: falso)
    r = client.post("/supervisor/cerebro/consultar", json={"texto": "¿Cómo va finanzas?"}, headers=ceo)
    assert r.status_code == 200, r.text
    assert r.json()["respuesta"] == "Finanzas va bien."
    assert "revisar_departamentos" in {t["name"] for t in falso.llamadas[0]["tools"]}
    error = falso.llamadas[2]["messages"][-1]["content"][0]
    assert error["is_error"] is True


def test_si_claude_falla_responde_el_modo_basico(client, con_llave, monkeypatch):
    sa = login(client, "superadmin@ahahome.test")
    def roto():
        raise RuntimeError("sin conexión")
    monkeypatch.setattr(g, "cliente", roto)
    r = client.post("/supervisor/cerebro/preguntar", json={"texto": "¿Hay alarmas?"}, headers=sa).json()
    assert r["motor"] == "basico" and r["respuesta"]


def test_tope_diario(client, con_llave, monkeypatch):
    sa = login(client, "superadmin@ahahome.test")
    monkeypatch.setattr(g, "TOPE_DIA", 0)
    monkeypatch.setattr(g, "cliente", lambda: pytest.fail("no debe llamar a Claude pasado el tope"))
    assert client.post("/supervisor/cerebro/preguntar", json={"texto": "hola"}, headers=sa).json()["motor"] == "basico"


def test_herramienta_de_ordenes(client):
    nueva_orden(client)
    with SessionLocal() as db:
        r = g.t_ordenes(db, desde="2000-01-01", hasta="2100-01-01")
        assert r["total"] >= 1 and sum(r["por_estado"].values()) == r["total"]
        assert all("telefono" not in json.dumps(o) for o in r["primeras_30"])
        assert "error" in g.t_buscar_orden(db, "WO-000000")
