"""App del profesional: historial de órdenes con lo que ganó; y al registrarse en la app carga sus datos financieros desde la app."""
from conftest import login
from test_flujo import nueva


def test_historial_con_ganancias(client):
    import datetime as dt
    from app.db import SessionLocal
    from app.models import Orden
    agente = login(client, "agente@ahahome.test")
    o = nueva(client, agente)
    tec_id = o["tecnico"]["id"]
    db = SessionLocal()
    ob = db.get(Orden, o["id"]); ob.estado = "completado"; ob.calificacion = 5
    uid = ob.tecnico.user_id; db.commit(); db.close()
    from app.security import make_token
    h = {"Authorization": "Bearer " + make_token(uid)}
    de, ha = (dt.date.today() - dt.timedelta(days=30)).isoformat(), (dt.date.today() + dt.timedelta(days=60)).isoformat()
    r = client.get(f"/tecnico/historial?desde={de}&hasta={ha}", headers=h)
    assert r.status_code == 200, r.text
    d = r.json()
    f = next(x for x in d["ordenes"] if x["id"] == o["id"])
    assert f["ganancia"] and f["ganancia"]["estado"] == "Por pagar"
    assert float(f["ganancia"]["total"]) >= 0 and set(f["ganancia"]) >= {"servicio", "inspeccion", "materiales", "propina", "pagada"}
    assert d["resumen"]["completadas"] >= 1 and float(d["resumen"]["por_pagar"]) >= float(f["ganancia"]["total"])
    assert d["resumen"]["calificacion"] == 5.0
    hoy = dt.date.today().isoformat()
    assert client.get(f"/tecnico/historial?desde={hoy}&hasta=2020-13-01", headers=h).status_code == 422
    # el cliente no puede
    assert client.get("/tecnico/historial", headers=agente).status_code == 403
    assert tec_id


def test_registro_desde_la_app_carga_sus_datos(client):
    r = client.post("/tecnico/registro", json={"nombre": "Pedro Conductor", "cedula": "V-30111222", "telefono": "04249876501", "email": "pedro.cond@ejemplo.com",
                                               "tienda_id": 1, "conduce": True, "instala": False, "municipio": "Libertador", "parroquia": "El Recreo"})
    assert r.status_code == 200, r.text
    h = {"Authorization": "Bearer " + r.json()["token"]}
    c = client.get("/tecnico/cuenta-bancaria", headers=h)
    if c.status_code == 200:
        assert c.json()["desde_app"] is True
    from app.db import SessionLocal
    from app.models import Tecnico, User
    db = SessionLocal(); t = db.query(Tecnico).join(User, User.id == Tecnico.user_id).filter(User.email == "pedro.cond@ejemplo.com").one()
    assert t.cuenta_desde_app is True; db.close()
