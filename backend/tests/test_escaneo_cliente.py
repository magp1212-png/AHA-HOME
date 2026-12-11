"""Compra en caja → app del cliente: el cliente escanea el QR de la caja (o su código), ve su orden y la aprueba o la rechaza. También la foto de perfil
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


def test_el_cliente_escanea_ve_su_orden_y_la_aprueba_sin_que_caja_habilite(client):
    sa, agente, maria = login(client, "superadmin@ahahome.test"), login(client, "agente@ahahome.test"), login(client, "maria@ahahome.test")
    o = nueva(client, agente)
    qr = qr_de_tienda(client, sa, o["tienda"]["id"])
    assert o["escaneo_cliente"]["habilitada"] and o["escaneo_cliente"]["vence"] and not o["escaneo_cliente"]["escaneada_en"]
    # la caja ve en la orden el QR de la caja para el cliente y, aparte, el de retiro
    v = client.get(f"/ordenes/{o['id']}", headers=agente).json()
    assert v["qr_cliente"]["contenido"] == qr and len(v["qr_cliente"]["codigo_manual"]) == 7
    assert client.get(f"/ordenes/{o['id']}", headers=maria).status_code in (200, 403)
    assert client.post("/cliente/caja/escanear", json={"qr": "https://otro.example"}, headers=maria).status_code == 422
    r = client.post("/cliente/caja/escanear", json={"qr": "AHAHOME:" + "x" * 10}, headers=maria)
    assert r.status_code == 422 and "retiro" in r.json()["detail"]
    assert client.post("/cliente/caja/escanear", json={"qr": "AHATIENDA:falso"}, headers=maria).status_code == 404
    r = client.post("/cliente/caja/escanear", json={"qr": qr}, headers=maria)
    assert r.status_code == 200, r.text
    assert [x["codigo"] for x in r.json()["ordenes"]] == [o["codigo"]]
    # ver la orden no la aprueba todavía
    assert not client.get(f"/ordenes/{o['id']}", headers=agente).json()["escaneo_cliente"]["escaneada_en"]
    r = client.post("/cliente/caja/responder", json={"qr": qr, "orden_id": o["id"], "acepta": True}, headers=maria)
    assert r.status_code == 200, r.text
    v = client.get(f"/ordenes/{o['id']}", headers=agente).json()["escaneo_cliente"]
    assert v["escaneada_en"] and not v["habilitada"]
    assert client.get(f"/ordenes/{o['id']}", headers=maria).status_code == 200
    assert client.post("/cliente/caja/escanear", json={"qr": qr}, headers=maria).status_code == 404  # ya la aprobó
    assert client.post(f"/ordenes/{o['id']}/habilitar-cliente", headers=agente).status_code == 409


def test_codigo_manual_debajo_del_qr(client):
    sa, agente, maria = login(client, "superadmin@ahahome.test"), login(client, "agente@ahahome.test"), login(client, "maria@ahahome.test")
    o = nueva(client, agente)
    qr_de_tienda(client, sa, o["tienda"]["id"])
    cod = client.get(f"/ordenes/{o['id']}", headers=agente).json()["qr_cliente"]["codigo_manual"]
    assert cod[3] == "-" and not set(cod.replace("-", "")) & set("01OIL")
    for escrito in (cod, cod.lower().replace("-", " "), cod.replace("-", "")):
        r = client.post("/cliente/caja/escanear", json={"qr": escrito}, headers=maria)
        assert r.status_code == 200, (escrito, r.text)
    assert client.post("/cliente/caja/escanear", json={"qr": "ZZZ-ZZZ" if cod != "ZZZ-ZZZ" else "YYY-YYY"}, headers=maria).status_code == 422


def test_el_cliente_rechaza_y_la_caja_lo_ve(client):
    sa, agente, maria = login(client, "superadmin@ahahome.test"), login(client, "agente@ahahome.test"), login(client, "maria@ahahome.test")
    o = nueva(client, agente)
    qr = qr_de_tienda(client, sa, o["tienda"]["id"])
    assert client.post("/cliente/caja/responder", json={"qr": qr, "orden_id": o["id"], "acepta": False}, headers=maria).status_code == 422
    r = client.post("/cliente/caja/responder", json={"qr": qr, "orden_id": o["id"], "acepta": False, "motivo": "La dirección está mal"}, headers=maria)
    assert r.status_code == 200, r.text
    v = client.get(f"/ordenes/{o['id']}", headers=agente).json()["escaneo_cliente"]
    assert v["rechazada_en"] and v["motivo_rechazo"] == "La dirección está mal" and not v["escaneada_en"]
    res = client.get("/caja/resumen", headers=agente).json()
    assert any(x["codigo"] == o["codigo"] and x["motivo"] == "La dirección está mal" for x in res["rechazadas_cliente"])
    assert o["codigo"] not in [x["codigo"] for x in res["esperando_escaneo"]]
    # después de corregir, el cliente vuelve a escanear y la aprueba
    r = client.post("/cliente/caja/responder", json={"qr": qr, "orden_id": o["id"], "acepta": True}, headers=maria)
    assert r.status_code == 200
    v = client.get(f"/ordenes/{o['id']}", headers=agente).json()["escaneo_cliente"]
    assert v["escaneada_en"] and not v["rechazada_en"]


def test_app_anterior_sigue_funcionando(client):
    sa, agente, maria = login(client, "superadmin@ahahome.test"), login(client, "agente@ahahome.test"), login(client, "maria@ahahome.test")
    o = nueva(client, agente)
    qr = qr_de_tienda(client, sa, o["tienda"]["id"])
    r = client.post("/cliente/escanear-tienda", json={"qr": qr}, headers=maria)
    assert r.status_code == 200 and r.json()["codigo"] == o["codigo"]
    assert client.get(f"/ordenes/{o['id']}", headers=agente).json()["escaneo_cliente"]["escaneada_en"]


def test_por_cedula_y_no_entrega_la_compra_de_otro(client):
    sa, agente, maria = login(client, "superadmin@ahahome.test"), login(client, "agente@ahahome.test"), login(client, "maria@ahahome.test")
    otra = nueva(client, agente, cliente_telefono="0424-999-8877", cliente_nombre="Pedro Pérez", cliente_documento="V12345678")
    qr = qr_de_tienda(client, sa, otra["tienda"]["id"])
    assert client.post("/cliente/caja/escanear", json={"qr": qr}, headers=maria).status_code == 404  # no es de María
    assert client.post("/cliente/caja/responder", json={"qr": qr, "orden_id": otra["id"], "acepta": True}, headers=maria).status_code == 404
    with SessionLocal() as db:
        db.query(User).filter(User.email == "maria@ahahome.test").one().cedula = "V-12.345.678"
        db.commit()
    r = client.post("/cliente/caja/escanear", json={"qr": qr}, headers=maria)  # su cédula sí está en la orden
    assert r.status_code == 200 and r.json()["ordenes"][0]["id"] == otra["id"]


def test_vence_a_las_48_horas_y_la_caja_puede_habilitarla_de_nuevo(client):
    sa, agente, maria = login(client, "superadmin@ahahome.test"), login(client, "agente@ahahome.test"), login(client, "maria@ahahome.test")
    o = nueva(client, agente)
    qr = qr_de_tienda(client, sa, o["tienda"]["id"])
    with SessionLocal() as db:
        db.get(Orden, o["id"]).creado -= dt.timedelta(hours=49)
        db.commit()
    assert client.post("/cliente/caja/escanear", json={"qr": qr}, headers=maria).status_code == 404
    assert client.post(f"/ordenes/{o['id']}/habilitar-cliente", headers=maria).status_code == 403
    assert client.post(f"/ordenes/{o['id']}/habilitar-cliente", headers=agente).json()["escaneo_cliente"]["habilitada"]
    assert client.post("/cliente/caja/escanear", json={"qr": qr}, headers=maria).status_code == 200
    with SessionLocal() as db:
        db.get(Orden, o["id"]).habilitada_cliente_en -= dt.timedelta(minutes=31)
        db.commit()
    assert client.post("/cliente/caja/escanear", json={"qr": qr}, headers=maria).status_code == 404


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
    assert client.post("/yo/foto", json={"data": FOTO}, headers=tecnico).json()["tecnico"]["foto_pendiente"]  # la del profesional queda por aprobar en la oficina (1.3.9)


def test_menu_dice_notificaciones():
    lat = limpiar({})["menus"]["cliente_lateral"]
    assert next(x for x in lat if x["id"] == "avisos")["texto"] == "Notificaciones"
    viejo = limpiar({"menus": {"cliente_lateral": [{"id": "avisos", "texto": "Avisos", "visible": True}]}})["menus"]["cliente_lateral"]
    assert next(x for x in viejo if x["id"] == "avisos")["texto"] == "Notificaciones"


def test_la_cuenta_de_prueba_recibe_en_su_app_la_orden_de_prueba_de_la_caja(client):
    """En modo equipo solo entran las cuentas de prueba, y sus órdenes nacen marcadas «de prueba»: la caja la crea y
    esa misma cuenta la recibe al escanear; otro cliente no ve órdenes de prueba."""
    ceo, sa, agente = login(client, "ceo@ahahome.test"), login(client, "superadmin@ahahome.test"), login(client, "agente@ahahome.test")
    maria = login(client, "maria@ahahome.test")
    client.put("/ceo/cuentas-prueba", json={"lista": ["maria@ahahome.test"]}, headers=ceo)
    try:
        o = nueva(client, agente)
        with SessionLocal() as db:
            assert db.get(Orden, o["id"]).es_prueba
        qr = qr_de_tienda(client, sa, o["tienda"]["id"])
        r = client.post("/cliente/caja/escanear", json={"qr": qr}, headers=maria)
        assert r.status_code == 200, r.text
        assert o["codigo"] in [x["codigo"] for x in r.json()["ordenes"]]
        r = client.post("/cliente/caja/responder", json={"qr": qr, "orden_id": o["id"], "acepta": True}, headers=maria)
        assert r.status_code == 200, r.text
    finally:
        client.put("/ceo/cuentas-prueba", json={"lista": []}, headers=ceo)
    # fuera de la lista, la misma orden de prueba ya no le llega a nadie por el QR
    otra = nueva(client, agente)
    with SessionLocal() as db:
        db.get(Orden, otra["id"]).es_prueba = True
        db.commit()
    assert client.post("/cliente/caja/escanear", json={"qr": qr}, headers=maria).status_code == 404
