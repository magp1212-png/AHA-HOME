"""1.3.9: Diseño de la app con aprobación, publicación programada, calendario de campañas y plantillas."""
import datetime as dt

from conftest import login


def _marketing(client, ceo):
    d = client.post("/ceo/usuarios", json={"nombre": "Paula Marketing", "email": "mk2@aha-go.com", "rol": "marketing"}, headers=ceo).json()
    tok = client.post("/auth/login", json={"usuario": "mk2@aha-go.com", "password": d["clave"]}).json()["token"]
    return {"Authorization": "Bearer " + tok}


def test_marketing_prepara_y_el_ceo_aprueba(client):
    ceo = login(client, "ceo@ahahome.test")
    mk = _marketing(client, ceo)
    v = client.get("/admin/interfaz", headers=mk).json()
    assert v["puede_aprobar"] is False and client.get("/admin/interfaz", headers=ceo).json()["puede_aprobar"] is True
    datos = v["borrador"]; datos["portada"]["titulo"] = "Todo instalado, sin cajas"
    client.put("/admin/interfaz/borrador", json={"datos": datos}, headers=mk)
    assert client.post("/admin/interfaz/publicar", json={"nota": "x"}, headers=mk).status_code == 403
    r = client.post("/admin/interfaz/enviar", json={"nota": "Portada nueva"}, headers=mk).json()
    assert r["revision"]["estado"] == "pendiente" and r["revision"]["enviado_por"] == "Paula Marketing"
    assert any(n["titulo"] == "Diseño de la app por aprobar" for n in client.get("/notificaciones", headers=ceo).json())
    # rechazar pide motivo y vuelve al borrador
    assert client.post("/admin/interfaz/rechazar", json={}, headers=ceo).status_code == 422
    r = client.post("/admin/interfaz/rechazar", json={"motivo": "El título es muy largo"}, headers=ceo).json()
    assert r["revision"]["estado"] == "" and r["revision"]["motivo"] == "El título es muy largo"
    client.post("/admin/interfaz/enviar", json={"nota": "Portada nueva"}, headers=mk)
    assert client.post("/admin/interfaz/aprobar", json={}, headers=mk).status_code == 403
    r = client.post("/admin/interfaz/aprobar", json={}, headers=ceo).json()
    assert r["publicada"]["portada"]["titulo"] == "Todo instalado, sin cajas" and not r["hay_cambios"]
    assert client.get("/notificaciones", headers=mk).json()[0]["titulo"] == "Diseño aprobado"


def test_publicacion_programada(client):
    from app.db import SessionLocal
    from app.models import InterfazVersion
    from app.routers.interfaz import publicar_programados
    ceo = login(client, "ceo@ahahome.test")
    datos = client.get("/admin/interfaz", headers=ceo).json()["borrador"]; datos["portada"]["titulo"] = "Programado"
    client.put("/admin/interfaz/borrador", json={"datos": datos}, headers=ceo)
    manana = (dt.datetime.utcnow() - dt.timedelta(hours=4) + dt.timedelta(days=1)).strftime("%Y-%m-%dT09:00")
    r = client.post("/admin/interfaz/publicar", json={"nota": "Para mañana", "cuando": manana}, headers=ceo).json()
    assert r["revision"]["estado"] == "aprobada" and r["publicada"]["portada"]["titulo"] != "Programado"
    with SessionLocal() as db:
        assert publicar_programados(db) == 0
        v = db.query(InterfazVersion).filter(InterfazVersion.estado == "borrador").one()
        v.programada_para = dt.datetime.utcnow() - dt.timedelta(minutes=1); db.commit()
        assert publicar_programados(db) == 1
    assert client.get("/interfaz").json()["portada"]["titulo"] == "Programado"


def test_plantilla_y_calendario(client):
    ceo = login(client, "ceo@ahahome.test")
    mk = _marketing(client, ceo)
    ps = client.get("/admin/plantillas", headers=mk).json()
    assert {p["clave"] for p in ps} >= {"black_friday", "navidad", "aniversario"}
    r = client.post("/admin/plantillas/aplicar", json={"clave": "black_friday", "desde": "2027-11-26", "hasta": "2027-11-29"}, headers=mk).json()
    assert r["tema"] == "black_friday-2027"
    v = client.get("/admin/interfaz", headers=mk).json()
    assert any(t["id"] == "black_friday-2027" for t in v["borrador"]["temas"])
    push = client.get("/admin/push", headers=ceo).json()["campanas"]
    c = next(x for x in push if x["id"] == r["push_id"])
    assert c["estado"] == "por_aprobar"
    cal = client.get("/admin/calendario?mes=2027-11", headers=mk).json()
    tipos = {x["tipo"] for x in cal["items"]}
    assert {"tema", "banner", "push"} <= tipos
    assert next(x for x in cal["items"] if x["tipo"] == "banner")["estado"] == "borrador"
    # la notificación por aprobar: Marketing no puede, el CEO sí
    assert client.post(f"/admin/push/campanas/{c['id']}/aprobar", headers=mk).status_code == 403
    r2 = client.post(f"/admin/push/campanas/{c['id']}/aprobar", headers=ceo).json()
    assert next(x for x in r2["campanas"] if x["id"] == c["id"])["estado"] == "programada"


def test_push_de_marketing_queda_por_aprobar(client):
    ceo = login(client, "ceo@ahahome.test")
    mk = _marketing(client, ceo)
    r = client.post("/admin/push/campanas", json={"tipo": "aha", "titulo": "Hola", "texto": "Prueba de campaña", "para": "cliente", "destino": "avisos"}, headers=mk).json()
    c = r["campanas"][0]
    assert c["estado"] == "por_aprobar" and c["personas"] == 0
    r = client.post(f"/admin/push/campanas/{c['id']}/rechazar", json={"motivo": "Cambia el texto"}, headers=ceo).json()
    assert r["campanas"][0]["estado"] == "rechazada"
