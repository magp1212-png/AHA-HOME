"""Marketing y mercadeo: el canal «¿Cómo nos conociste?» y el resumen con sus cinco secciones."""
from app.db import SessionLocal
from app.models import Orden, User
from conftest import login

FOTO = "data:image/jpeg;base64," + "A" * 40


def registrar(client, n, canal):
    return client.post("/auth/registro", json={"nombre": f"Cliente {n}", "cedula": f"2000000{n}", "telefono": f"0414555000{n}",
                                               "email": f"c{n}@correo.test", "password": "clave123", "foto": FOTO, "como_nos_conocio": canal})


def test_el_registro_guarda_como_nos_conocio(client):
    assert registrar(client, 1, "instagram").status_code == 200
    assert registrar(client, 2, "inventado").status_code == 200  # un valor desconocido se guarda vacío
    with SessionLocal() as db:
        canales = {u.telefono[-1]: u.como_nos_conocio for u in db.query(User).filter(User.email.like("c%@correo.test"))}
    assert canales == {"1": "instagram", "2": ""}


def test_resumen_de_marketing(client):
    registrar(client, 3, "tiktok")
    h = login(client, "ceo@ahahome.test")
    r = client.get("/marketing/resumen?dias=30", headers=h)
    assert r.status_code == 200, r.text
    m = r.json()
    assert set(m) >= {"captacion", "ventas", "campanas", "satisfaccion", "franquicias", "opciones"}
    assert m["captacion"]["nuevos"] >= 1
    assert any(c["clave"] == "tiktok" for c in m["captacion"]["canales"])
    assert m["captacion"]["embudo"][0]["paso"] == "Registro"
    assert len(m["ventas"]["por_dia_semana"]) == 7 and len(m["ventas"]["por_hora"]) == 24
    assert "nps" in m["satisfaccion"]["nps"]
    # los filtros funcionan
    with SessionLocal() as db:
        tid = db.query(Orden).first().tienda_id if db.query(Orden).count() else m["opciones"]["tiendas"][0]["id"]
    assert client.get(f"/marketing/resumen?dias=90&tienda_id={tid}&zona=Este", headers=h).status_code == 200


def test_la_caja_no_ve_marketing(client):
    h = login(client, "agente@ahahome.test")
    assert client.get("/marketing/resumen", headers=h).status_code == 403
