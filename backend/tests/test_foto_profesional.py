"""1.3.9: el profesional toma o sube su foto de perfil desde la app; queda pendiente hasta que la oficina la apruebe."""
import base64

from conftest import login, login_pin

PNG = "data:image/png;base64," + base64.b64encode(bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082")).decode()


def test_foto_del_profesional_con_aprobacion(client):
    tec = login_pin(client, "04242000000")
    antes = client.get("/yo", headers=tec).json()["tecnico"]
    r = client.post("/yo/foto", json={"data": PNG, "tipo": "image/png"}, headers=tec)
    assert r.status_code == 200
    t = r.json()["tecnico"]
    assert t["foto_pendiente"] and t["foto_perfil"] == antes["foto_perfil"]  # mientras, se ve la anterior
    sup = login(client, "supervisor@ahahome.test")
    assert any(n["titulo"] == "Foto de perfil por aprobar" for n in client.get("/notificaciones", headers=sup).json())
    tid = client.get("/yo", headers=tec).json()["tecnico"]["id"] if "id" in t else None
    from app.db import SessionLocal
    from app.models import User
    with SessionLocal() as db:
        tid = db.query(User).filter(User.telefono == "04242000000").one().tecnico.id
    p = client.get(f"/profesionales/{tid}", headers=sup).json()
    assert p["foto_pendiente"] == t["foto_pendiente"]
    # rechazar pide motivo
    assert client.post(f"/profesionales/{tid}/foto-pendiente", json={"aprobar": False}, headers=sup).status_code == 422
    r = client.post(f"/profesionales/{tid}/foto-pendiente", json={"aprobar": True}, headers=sup).json()
    assert r["foto_perfil"] == t["foto_pendiente"]
    yo = client.get("/yo", headers=tec).json()["tecnico"]
    assert yo["foto_perfil"] == t["foto_pendiente"] and yo["foto_pendiente"] is None
    assert client.get("/notificaciones", headers=tec).json()[0]["titulo"] == "Tu foto de perfil fue aprobada"
    assert client.post(f"/profesionales/{tid}/foto-pendiente", json={"aprobar": True}, headers=sup).status_code == 409
