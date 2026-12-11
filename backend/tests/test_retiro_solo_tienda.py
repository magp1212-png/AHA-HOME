"""Desde la 1.3.9 el profesional retira solo con el QR de la tienda y el OK de la caja.
El QR de retiro de cada orden queda en papelera (apagado, no borrado)."""
from app import config
from conftest import login, login_pin
from test_flujo import nueva, tel_de, titulos


def test_sin_retiro_directo_con_el_qr_de_la_orden(client, monkeypatch):
    monkeypatch.setattr(config, "RETIRO_QR_ORDEN", False)  # como en el servidor
    agente, sa = login(client, "agente@ahahome.test"), login(client, "superadmin@ahahome.test")
    tienda = client.get("/admin/tiendas-qr", headers=sa).json()[0]
    qr = client.post(f"/admin/tiendas/{tienda['id']}/qr", headers=sa).json()["qr"]
    o = nueva(client, agente, pago=None, articulos=[{"tipo": "nevera", "instalar": False}])
    # la caja ya no ve el QR de retiro de la orden, solo el de la tienda
    assert "qr" not in o and o["qr_cliente"]["contenido"] == qr
    assert client.get(f"/ordenes/{o['id']}/qr.png", headers=agente).status_code == 404
    tecnico = login_pin(client, tel_de(o["tecnico"]["id"]))
    from app.db import SessionLocal
    from app.models import Orden
    with SessionLocal() as db:
        token = db.get(Orden, o["id"]).qr_token  # el código sigue guardado (papelera)
    assert token
    r = client.post("/tecnico/retiro", json={"qr": f"AHAHOME:{token}"}, headers=tecnico)
    assert r.status_code == 409 and "QR de la tienda" in r.json()["detail"]
    assert client.get(f"/ordenes/{o['id']}", headers=agente).json()["estado"] != "en_ruta"
    # con el QR de la tienda y el OK de la caja sí sale
    v = client.post("/tecnico/tienda/escanear", json={"qr": qr}, headers=tecnico).json()
    assert "Técnico en caja para retirar" in titulos(client, agente)
    assert client.post(f"/caja/visitas/{v['id']}/autorizar", headers=agente).json()["estado"] == "autorizada"
    assert client.get(f"/ordenes/{o['id']}", headers=agente).json()["estado"] == "en_ruta"
