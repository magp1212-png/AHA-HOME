"""Centro de soporte › Mensajería › Mensajes directos con soporte: la vista de chat del panel."""
from app.db import SessionLocal
from app.models import Tecnico, User
from app.security import hash_password

from conftest import login


def test_el_panel_ve_y_responde_los_mensajes_directos(client):
    sup = login(client, "supervisor@ahahome.test")
    maria = login(client, "maria@ahahome.test")
    agente = login(client, "agente@ahahome.test")
    client.post("/soporte", json={"texto": "¿Cuándo llega mi nevera?", "tema": "pedido"}, headers=maria)
    client.post("/soporte", json={"texto": "La impresora de la caja no imprime el QR", "tema": "app"}, headers=agente)

    lista = client.get("/supervisor/soporte", headers=sup).json()
    por_rol = {c["rol"]: c for c in lista}
    c, caja = por_rol["cliente"], por_rol["caja"]
    # cada conversación trae a qué perfil del panel lleva y cuántos mensajes tiene
    assert c["perfil"] == f"cliente-{c['hilo_id']}" and c["mensajes"] == 1 and c["no_leidos"] == 1 and not c["ultimo_de_equipo"]
    assert caja["perfil"].startswith("empresa-") and caja["detalle"]

    hilo = client.get(f"/supervisor/soporte/{c['hilo_id']}", headers=sup).json()
    assert hilo["con"]["perfil"] == c["perfil"] and hilo["con"]["telefono"] and hilo["mensajes"][0]["tema_texto"] == "Mi pedido"
    r = client.post(f"/supervisor/soporte/{c['hilo_id']}", json={"texto": "Hola María, mañana entre 8 y 12"}, headers=sup)
    assert r.status_code == 200 and r.json()["mensajes"][-1]["mio"]
    c = next(x for x in client.get("/supervisor/soporte", headers=sup).json() if x["rol"] == "cliente")
    assert c["no_leidos"] == 0 and c["ultimo_mio"] and c["ultimo_de_equipo"] and c["mensajes"] == 2
    # a María le llega la respuesta
    assert client.get("/soporte?solo_resumen=true", headers=maria).json()["no_leidos"] == 1


def test_perfil_del_profesional_y_permisos(client):
    sup = login(client, "supervisor@ahahome.test")
    with SessionLocal() as db:
        t = db.query(Tecnico).filter(Tecnico.es_ayudante.is_(False)).first()
        tid, tel = t.id, t.user.telefono
        db.add(User(nombre="Ventas Prueba", email="ventas@ahahome.test", telefono="04140000098", password_hash=hash_password("aha12345"), rol="ventas"))
        db.commit()
    r = client.post("/auth/login-pin", json={"telefono": tel, "pin": "1234"})
    tecnico = {"Authorization": "Bearer " + r.json()["token"]}
    client.post("/soporte", json={"texto": "No me llegó el pago", "tema": "pagos"}, headers=tecnico)
    prof = next(x for x in client.get("/supervisor/soporte", headers=sup).json() if x["rol"] == "técnico")
    assert prof["perfil"] == f"profesional-{tid}"
    # Ventas sin el permiso «Mensajería, reportes y reseñas» no entra; con el permiso, sí
    ventas = login(client, "ventas@ahahome.test")
    assert client.get("/supervisor/soporte", headers=ventas).status_code == 403
    with SessionLocal() as db:
        u = db.query(User).filter_by(email="ventas@ahahome.test").one()
        u.permisos = ["ver_ventas", "ver_marketing", "ver_soporte"]
        db.commit()
    assert client.get("/supervisor/soporte", headers=ventas).status_code == 200
    # un cliente nunca entra a la bandeja del equipo
    assert client.get("/supervisor/soporte", headers=login(client, "maria@ahahome.test")).status_code == 403
