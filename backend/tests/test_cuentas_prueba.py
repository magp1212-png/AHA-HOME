"""Cuentas de prueba: con el modo equipo activo, solo los clientes y profesionales que el CEO pone en la lista
pueden registrarse y entrar (pruebas reales del piloto con teléfonos); el equipo entra siempre."""
from sqlalchemy import select

from app import config
from app.db import SessionLocal
from app.models import Tecnico, User
from conftest import login


def _tel_tecnico():
    with SessionLocal() as db:
        t = db.scalar(select(Tecnico).where(Tecnico.es_ayudante.is_(False)))
        return db.get(User, t.user_id).telefono


def test_modo_equipo_deja_entrar_solo_a_las_cuentas_de_prueba(client, monkeypatch):
    ceo = login(client, "ceo@ahahome.test")
    monkeypatch.setattr(config, "SOLO_EQUIPO", True)
    tel = _tel_tecnico()
    # Sin lista: el cliente y el profesional no entran; el equipo sí
    assert client.post("/auth/login", json={"usuario": "maria@ahahome.test", "password": "aha12345"}).status_code == 403
    assert client.post("/auth/login-pin", json={"telefono": tel, "pin": "1234"}).status_code == 403
    assert client.post("/auth/login", json={"usuario": "agente@ahahome.test", "password": "aha12345"}).status_code == 200
    # El CEO agrega a la clienta por correo y al profesional por teléfono (con otro formato)
    r = client.put("/ceo/cuentas-prueba", json={"lista": ["MARIA@ahahome.test", "+58 " + tel[1:], ""]}, headers=ceo)
    assert r.status_code == 200, r.text
    assert r.json()["lista"] == ["maria@ahahome.test", ("+58 " + tel[1:]).lower()] and r.json()["modo_equipo"] is True
    assert client.post("/auth/login", json={"usuario": "maria@ahahome.test", "password": "aha12345"}).status_code == 200
    assert client.post("/auth/login-pin", json={"telefono": tel, "pin": "1234"}).status_code == 200
    # Validaciones y permisos
    assert client.put("/ceo/cuentas-prueba", json={"lista": ["123"]}, headers=ceo).status_code == 422
    assert client.put("/ceo/cuentas-prueba", json={"lista": ["correo@malo"]}, headers=ceo).status_code == 422
    assert client.get("/ceo/cuentas-prueba", headers=login(client, "superadmin@ahahome.test")).status_code == 403
    # Al vaciar la lista vuelven a quedar fuera
    client.put("/ceo/cuentas-prueba", json={"lista": []}, headers=ceo)
    assert client.post("/auth/login", json={"usuario": "maria@ahahome.test", "password": "aha12345"}).status_code == 403


def test_sin_modo_equipo_la_lista_no_cambia_nada(client, monkeypatch):
    monkeypatch.setattr(config, "SOLO_EQUIPO", False)
    assert client.post("/auth/login", json={"usuario": "maria@ahahome.test", "password": "aha12345"}).status_code == 200


def test_orden_de_un_cliente_de_prueba_no_cuenta_en_finanzas(client):
    from app.models import dia_caracas
    from test_flujo import ORDEN
    ceo = login(client, "ceo@ahahome.test")
    item = client.get("/precios", headers=ceo).json()["items"][0]
    client.put(f"/admin/precios/{item['id']}", json={"traslado": 20, "instalacion": 38}, headers=ceo)
    client.put("/ceo/cuentas-prueba", json={"lista": ["0414-777 0000"]}, headers=ceo)
    agente = login(client, "agente@ahahome.test")
    art = [{"tipo": item.get("tipo_equipo") or "otro", "precio_id": item["id"], "instalar": True}]
    real = client.post("/ordenes", json=ORDEN | {"articulos": art}, headers=agente).json()
    prueba = client.post("/ordenes", json=ORDEN | {"articulos": art, "cliente_telefono": "0414-7770000"}, headers=agente).json()
    hoy = dia_caracas()
    lista = {x["orden"] for x in client.get(f"/finanzas/lista-ordenes?desde={hoy}&hasta={hoy}", headers=ceo).json()["filas"]}
    assert real["codigo"] in lista and prueba["codigo"] not in lista
    f = client.get(f"/finanzas/ordenes/{prueba['id']}/ficha", headers=ceo).json()
    assert f["es_prueba"] is True  # la ficha se sigue viendo, marcada como prueba
    # Se puede quitar la marca a mano, y entonces sí cuenta
    assert client.put(f"/finanzas/ordenes/{prueba['id']}/prueba", json={"es_prueba": False}, headers=ceo).json()["es_prueba"] is False
    lista = {x["orden"] for x in client.get(f"/finanzas/lista-ordenes?desde={hoy}&hasta={hoy}", headers=ceo).json()["filas"]}
    assert prueba["codigo"] in lista


def test_llave_de_correo_con_marca_bom(tmp_path, monkeypatch):
    from app import correo
    k = tmp_path / "correo.key"
    k.write_bytes(b"\xef\xbb\xbf" + b'{"api_key": "x", "from": "AHA HOME <no-responder@aha-go.com>"}\r\n')
    monkeypatch.setattr(correo, "KEY", k)
    monkeypatch.setattr(correo, "ENABLED", True)
    assert correo._settings()["from"].startswith("AHA HOME")
