"""Cierre de sesión del panel por inactividad (15 minutos): «quién está dentro» en tiempo real."""
import datetime as dt

from app.db import SessionLocal
from app.models import ActividadPanel, SesionPanel

from conftest import login


def entrar(client, usuario):
    r = client.post("/auth/login", json={"usuario": usuario, "password": "aha12345"})
    assert r.status_code == 200, r.text
    j = r.json()
    assert j["sesion"]
    return {"Authorization": "Bearer " + j["token"], "X-Sesion": j["sesion"]}, j["sesion"]


def quieto(sid, minutos):
    """Simula que la persona no tocó el panel en esos minutos."""
    with SessionLocal() as db:
        s = db.get(SesionPanel, sid)
        s.ultima = s.ultima - dt.timedelta(minutes=minutos)
        db.commit()


def test_las_consultas_automaticas_no_mantienen_viva_la_sesion(client):
    sa, sid = entrar(client, "superadmin@ahahome.test")
    assert client.get("/yo", headers=sa).status_code == 200
    quieto(sid, 17)
    # la campana, los mapas y los chats consultan solos: eso no es actividad y la sesión ya venció
    r = client.get("/yo", headers=sa)
    assert r.status_code == 401
    assert "inactividad" in r.json()["detail"]
    with SessionLocal() as db:
        assert db.get(SesionPanel, sid).cerrada
        assert db.query(ActividadPanel).filter_by(sesion_id=sid, tipo="cierre_sesion").one().texto.startswith("Sesión cerrada por inactividad")
    # no se puede revivir con un aviso de presencia
    assert client.post("/panel-api/presencia", json={}, headers=sa).status_code == 401


def test_la_presencia_mantiene_la_sesion_y_quien_esta_dentro_es_en_tiempo_real(client):
    sa, sid = entrar(client, "superadmin@ahahome.test")
    ceo = login(client, "ceo@ahahome.test")
    quieto(sid, 10)
    assert client.post("/panel-api/presencia", json={}, headers=sa).json()["inactividad_min"] == 15  # movió el mouse
    quieto(sid, 10)
    assert client.get("/yo", headers=sa).status_code == 200  # 10 minutos desde su última actividad: sigue dentro
    dentro = {d["sesion"] for d in client.get("/sistemas/accesos", headers=ceo).json()["dentro"]}
    assert sid in dentro
    # cerró el navegador sin salir: a los 15 minutos (más el minuto de margen) ya no aparece dentro
    quieto(sid, 7)
    acc = client.get("/sistemas/accesos", headers=ceo).json()
    assert sid not in {d["sesion"] for d in acc["dentro"]}
    with SessionLocal() as db:
        assert db.get(SesionPanel, sid).cerrada
    estados = {s["id"]: s["estado"] for s in client.get("/ceo/sesiones", headers=ceo).json()}
    assert estados[sid] == "cerrada"


def test_cerrar_sesion_a_mano_y_otros_roles(client):
    sa, sid = entrar(client, "superadmin@ahahome.test")
    client.post("/panel-api/actividad", json={"tipo": "cierre_sesion", "texto": "Cerró sesión"}, headers=sa)
    assert client.get("/yo", headers=sa).status_code == 401  # la sesión cerrada ya no sirve
    # la app (cliente, caja, profesionales) no usa sesiones del panel: no le afecta
    maria = login(client, "maria@ahahome.test")
    assert client.post("/panel-api/presencia", json={}, headers=maria).status_code == 200
    assert client.get("/yo", headers={**maria, "X-Sesion": sid}).status_code == 200


def test_quien_esta_dentro_incluye_la_caja_y_cuadra_con_en_linea(client):
    ceo = login(client, "ceo@ahahome.test")
    agente = login(client, "agente@ahahome.test")
    client.get("/yo", headers=agente)  # la caja está usando la app
    acc = client.get("/sistemas/accesos", headers=ceo).json()
    caja = [d for d in acc["dentro"] if d["sesion"] is None]
    assert caja and caja[0]["dispositivo"] == "App AHA HOME"
    # el número «En línea ahora» es la cantidad de personas de la tabla
    assert acc["en_linea"] == len({d["user_id"] for d in acc["dentro"]})
