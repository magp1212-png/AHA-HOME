"""Notificaciones push desde el panel: campañas (ahora o programadas), horario silencioso y textos de los avisos automáticos."""
import datetime as dt

from app.avisos_push import CATALOGO, rellenar, textos
from app.db import SessionLocal
from app.models import CARACAS, CampanaPush, Notificacion, User, ahora
from app.routers.interfaz import limpiar
from app.routers.push import enviar_pendientes, fuera_de_silencio
from tests.conftest import login, login_pin

SIN_SILENCIO = {"push": {"silencio": {"activo": False}}}


def publicar(client, sa, datos):
    client.put("/admin/interfaz/borrador", json={"datos": datos}, headers=sa)
    client.post("/admin/interfaz/publicar", json={"nota": "push"}, headers=sa)


def bandeja(client, h):
    return [n["titulo"] for n in client.get("/notificaciones", headers=h).json()]


def test_campana_llega_a_la_bandeja_de_quien_corresponde(client):
    sa = login(client, "superadmin@ahahome.test")
    cliente, tecnico = login(client, "maria@ahahome.test"), login_pin(client, "04242000001")
    publicar(client, sa, SIN_SILENCIO)
    r = client.post("/admin/push/campanas", json={"titulo": "Feliz Navidad", "texto": "AHA HOME te desea felices fiestas", "para": "cliente"}, headers=sa)
    assert r.status_code == 200, r.text
    c = r.json()["campanas"][0]
    assert c["estado"] == "enviada" and c["personas"] >= 1
    assert "Feliz Navidad" in bandeja(client, cliente) and "Feliz Navidad" not in bandeja(client, tecnico)
    client.post("/admin/push/campanas", json={"titulo": "Bono", "texto": "Para todos", "para": "todos"}, headers=sa)
    assert "Bono" in bandeja(client, cliente) and "Bono" in bandeja(client, tecnico)


def test_campana_programada_y_cancelada(client):
    sa = login(client, "superadmin@ahahome.test")
    publicar(client, sa, SIN_SILENCIO)
    luego = (ahora() + CARACAS + dt.timedelta(hours=2)).strftime("%Y-%m-%dT%H:%M")
    r = client.post("/admin/push/campanas", json={"titulo": "Mañana", "texto": "Promo", "para": "cliente", "cuando": luego}, headers=sa).json()
    c = r["campanas"][0]
    assert c["estado"] == "programada"
    with SessionLocal() as db:
        assert enviar_pendientes(db) == 0  # todavía no es la hora
        x = db.get(CampanaPush, c["id"])
        x.programada_para = ahora() - dt.timedelta(minutes=1)
        db.commit()
        assert enviar_pendientes(db) == 1
        assert db.get(CampanaPush, c["id"]).estado == "enviada"
    assert client.post(f"/admin/push/campanas/{c['id']}/cancelar", json={}, headers=sa).status_code == 409
    otra = client.post("/admin/push/campanas", json={"titulo": "Otra", "texto": "x", "cuando": luego}, headers=sa).json()["campanas"][0]
    assert client.post(f"/admin/push/campanas/{otra['id']}/cancelar", json={}, headers=sa).json()["campanas"][0]["estado"] == "cancelada"


def test_validaciones_y_permisos(client):
    sa, cliente = login(client, "superadmin@ahahome.test"), login(client, "maria@ahahome.test")
    base = {"titulo": "Hola", "texto": "x"}
    assert client.post("/admin/push/campanas", json=base, headers=cliente).status_code == 403
    assert client.post("/admin/push/campanas", json=base | {"para": "nadie"}, headers=sa).status_code == 422
    assert client.post("/admin/push/campanas", json=base | {"destino": "enlace", "enlace": "javascript:alert(1)"}, headers=sa).status_code == 422
    assert client.post("/admin/push/campanas", json=base | {"cuando": "2020-01-01T08:00"}, headers=sa).status_code == 422
    assert client.post("/admin/push/prueba", json=base, headers=sa).status_code == 409  # el superadmin no tiene teléfono registrado
    assert client.post("/admin/push/prueba", json=base | {"cedula": "V00000000"}, headers=sa).status_code == 404
    al = client.get("/admin/push", headers=sa).json()["alcance"]
    assert al["todos"]["personas"] >= al["cliente"]["personas"] >= 1


def test_horario_silencioso():
    s = {"activo": True, "desde": "21:00", "hasta": "08:00"}
    noche = dt.datetime(2026, 12, 24, 23, 30) - CARACAS  # 11:30 p. m. en Caracas
    assert fuera_de_silencio(noche, s) + CARACAS == dt.datetime(2026, 12, 25, 8, 0)
    madrugada = dt.datetime(2026, 12, 25, 6, 0) - CARACAS
    assert fuera_de_silencio(madrugada, s) + CARACAS == dt.datetime(2026, 12, 25, 8, 0)
    tarde = dt.datetime(2026, 12, 24, 15, 0) - CARACAS
    assert fuera_de_silencio(tarde, s) == tarde
    assert fuera_de_silencio(noche, {**s, "activo": False}) == noche


def test_campana_de_noche_se_mueve(client):
    sa = login(client, "superadmin@ahahome.test")
    manana = (ahora() + CARACAS + dt.timedelta(days=1)).date()
    r = client.post("/admin/push/campanas", json={"titulo": "Noche", "texto": "x", "cuando": f"{manana}T22:30"}, headers=sa).json()["campanas"][0]
    assert r["estado"] == "programada" and "08:00" in r["nota"]
    assert r["programada_para"].startswith(f"{manana + dt.timedelta(days=1)}T12:00")  # 8:00 en Caracas = 12:00 UTC


def test_textos_de_avisos_automaticos(client):
    d = limpiar({"push": {"avisos": {"llegamos": {"titulo": "¡Ya llegamos! 🚚", "texto": CATALOGO["llegamos"]["texto"]}, "inventado": {"titulo": "x"}},
                          "silencio": {"desde": "25:00"}}})
    assert d["push"]["avisos"] == {"llegamos": {"titulo": "¡Ya llegamos! 🚚", "texto": ""}}  # igual al de fábrica no se guarda
    assert d["push"]["silencio"]["desde"] == "21:00"
    assert rellenar("{codigo}: hola {nombre}", {"codigo": "WO-1"}) == "WO-1: hola {nombre}"
    sa = login(client, "superadmin@ahahome.test")
    publicar(client, sa, {"push": {"avisos": {"llegamos": {"titulo": "¡Ya llegamos! 🚚", "texto": "{codigo}: tu cuadrilla está en la puerta."}}}})
    with SessionLocal() as db:
        assert textos(db, "llegamos") == ("¡Ya llegamos! 🚚", "{codigo}: tu cuadrilla está en la puerta.")
        assert textos(db, "en_camino")[0] == "Tu servicio va en camino"
        from app.avisos_push import aviso
        maria = db.query(User).filter(User.email == "maria@ahahome.test").one()
        aviso(db, maria.id, "llegamos", codigo="WO-77")
        db.commit()
        n = db.query(Notificacion).filter(Notificacion.user_id == maria.id).order_by(Notificacion.id.desc()).first()
        assert (n.titulo, n.texto) == ("¡Ya llegamos! 🚚", "WO-77: tu cuadrilla está en la puerta.")
    assert "push" not in client.get("/interfaz").json()  # la app no recibe esto
    cat = client.get("/admin/interfaz", headers=sa).json()["avisos_push"]
    assert {a["clave"] for a in cat} == set(CATALOGO)


def test_publicidad_de_aliado_y_codigo_promocional(client):
    sa, cliente = login(client, "superadmin@ahahome.test"), login(client, "maria@ahahome.test")
    publicar(client, sa, SIN_SILENCIO)
    ali = client.post("/admin/banners", json={"tipo": "aliado", "titulo": "Ferretería Centro", "enlace": "https://ferreteria.example"}, headers=sa).json()
    base = {"titulo": "Promo", "texto": "20% en tu próxima compra."}
    assert client.post("/admin/push/campanas", json=base | {"tipo": "aliado"}, headers=sa).status_code == 422  # falta el aliado
    r = client.post("/admin/push/campanas", json=base | {"tipo": "aliado", "aliado_id": ali["id"], "destino": "enlace", "enlace": ali["enlace"]}, headers=sa).json()
    assert r["campanas"][0]["aliado"] == "Ferretería Centro"
    assert client.post("/admin/push/campanas", json=base | {"tipo": "promo"}, headers=sa).status_code == 422  # falta el código
    r = client.post("/admin/push/campanas", json=base | {"tipo": "promo", "codigo": "navidad20", "vence": "2026-12-31"}, headers=sa).json()["campanas"][0]
    assert r["codigo"] == "NAVIDAD20" and r["cuerpo"].endswith("Código: NAVIDAD20 (válido hasta el 31/12/2026).")
    textos_ = [n["texto"] for n in client.get("/notificaciones", headers=cliente).json()]
    assert any("NAVIDAD20" in t for t in textos_)
    assert client.post("/admin/push/campanas", json=base | {"tipo": "spam"}, headers=sa).status_code == 422
    client.post(f"/notificaciones/campana/{r['id']}/abierta", json={}, headers=cliente)
    assert client.get("/admin/push", headers=sa).json()["campanas"][0]["abiertas"] == 1
