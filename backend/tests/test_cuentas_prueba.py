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
