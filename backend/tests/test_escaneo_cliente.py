"""Compra en caja → app del cliente: caja habilita la orden y el cliente escanea el QR de la caja. También la foto de perfil
del cliente y el nombre «Notificaciones» del menú."""
import base64
import datetime as dt

from app.db import SessionLocal
from app.models import Orden, User
from app.routers.interfaz import limpiar
from tests.conftest import login, login_pin
from tests.test_flujo import ORDEN, nueva

FOTO = base64.b64encode(b"\xff\xd8\xff\xe0" + b"0" * 200).decode()


def qr_de_tienda(client, sa, tienda_id):
    return client.post(f"/admin/tiendas/{tienda_id}/qr", headers=sa).json()["qr"]


def test_caja_habilita_y_el_cliente_escanea(client):
    sa, agente, maria = login(client, "superadmin@ahahome.test"), login(client, "agente@ahahome.test"), login(client, "maria@ahahome.test")
    o = nueva(client, agente)
    qr = qr_de_tienda(client, sa, o["tienda"]["id"])
    assert o["escaneo_cliente"] == {"habilitada": False, "vence": None, "escaneada_en": None}
    # sin habilitar no se entrega
    assert client.post("/cliente/escanear-tienda", json={"qr": qr}, headers=maria).status_code == 404
    assert client.post(f"/ordenes/{o['id']}/habilitar-cliente", headers=maria).status_code == 403
    h = client.post(f"/ordenes/{o['id']}/habilitar-cliente", headers=agente).json()
    assert h["escaneo_cliente"]["habilitada"] and h["escaneo_cliente"]["vence"]
    assert client.post("/cliente/escanear-tienda", json={"qr": "https://otro.example"}, headers=maria).status_code == 422
    assert client.post("/cliente/escanear-tienda", json={"qr": "AHATIENDA:falso"}, headers=maria).status_code == 404
    r = client.post("/cliente/escanear-tienda", json={"qr": qr}, headers=maria)
    assert r.status_code == 200, r.text
    assert r.json()["codigo"] == o["codigo"]
    v = client.get(f"/ordenes/{o['id']}", headers=agente).json()["escaneo_cliente"]
    assert v["escaneada_en"] and not v["habilitada"]
    assert client.post("/cliente/escanear-tienda", json={"qr": qr}, headers=maria).status_code == 404  # ya la recibió
    assert client.post(f"/ordenes/{o['id']}/habilitar-cliente", headers=agente).status_code == 409


def test_por_cedula_y_no_entrega_la_compra_de_otro(client):
    sa, agente, maria = login(client, "superadmin@ahahome.test"), login(client, "agente@ahahome.test"), login(client, "maria@ahahome.test")
    otra = nueva(client, agente, cliente_telefono="0424-999-8877", cliente_nombre="Pedro Pérez", cliente_documento="V12345678")
    qr = qr_de_tienda(client, sa, otra["tienda"]["id"])
    client.post(f"/ordenes/{otra['id']}/habilitar-cliente", headers=agente)
    assert client.post("/cliente/escanear-tienda", json={"qr": qr}, headers=maria).status_code == 404  # no es de María
    with SessionLocal() as db:
        db.query(User).filter(User.email == "maria@ahahome.test").one().cedula = "V-12.345.678"
        db.commit()
    r = client.post("/cliente/escanear-tienda", json={"qr": qr}, headers=maria)  # su cédula sí está en la orden
    assert r.status_code == 200 and r.json()["id"] == otra["id"]
    assert client.get(f"/ordenes/{otra['id']}", headers=maria).status_code == 200


def test_la_habilitacion_vence(client):
    sa, agente, maria = login(client, "superadmin@ahahome.test"), login(client, "agente@ahahome.test"), login(client, "maria@ahahome.test")
    o = nueva(client, agente)
    qr = qr_de_tienda(client, sa, o["tienda"]["id"])
    client.post(f"/ordenes/{o['id']}/habilitar-cliente", headers=agente)
    with SessionLocal() as db:
        x = db.get(Orden, o["id"])
        x.habilitada_cliente_en -= dt.timedelta(minutes=31)
        db.commit()
    assert client.post("/cliente/escanear-tienda", json={"qr": qr}, headers=maria).status_code == 404


def test_foto_de_perfil_del_cliente(client):
    maria = login(client, "maria@ahahome.test")
    with SessionLocal() as db:
        db.query(User).filter(User.email == "maria@ahahome.test").one().foto = "/archivos/selfie-registro.jpg"
        db.commit()
    r = client.post("/yo/foto", json={"data": FOTO}, headers=maria)
    assert r.status_code == 200, r.text
    assert r.json()["foto"].startswith("/archivos/") and r.json()["foto"] != "/archivos/selfie-registro.jpg"
    client.post("/yo/foto", json={"data": FOTO}, headers=maria)
    with SessionLocal() as db:
        assert db.query(User).filter(User.email == "maria@ahahome.test").one().foto_registro == "/archivos/selfie-registro.jpg"
    assert client.post("/yo/foto", json={"data": "no-es-base64!!" * 3}, headers=maria).status_code == 422
    tecnico = login_pin(client, "04242000001")
    assert client.post("/yo/foto", json={"data": FOTO}, headers=tecnico).status_code == 403  # la del profesional es su identidad


def test_menu_dice_notificaciones():
    lat = limpiar({})["menus"]["cliente_lateral"]
    assert next(x for x in lat if x["id"] == "avisos")["texto"] == "Notificaciones"
    viejo = limpiar({"menus": {"cliente_lateral": [{"id": "avisos", "texto": "Avisos", "visible": True}]}})["menus"]["cliente_lateral"]
    assert next(x for x in viejo if x["id"] == "avisos")["texto"] == "Notificaciones"
