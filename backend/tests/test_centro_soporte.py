"""Centro de soporte (1.3.9): vista de reportes con seguimiento, vista de reseñas y avisos a quienes tienen el módulo."""
from sqlalchemy import select

from app.db import SessionLocal
from app.models import Notificacion, Orden, Tecnico, Tienda, User
from app.security import hash_password

from conftest import login, login_pin


def _avisos(correo, palabra):
    with SessionLocal() as db:
        uid = db.scalar(select(User.id).where(User.email == correo))
        return [n for n in db.scalars(select(Notificacion).where(Notificacion.user_id == uid)) if palabra in n.titulo]


def _ventas(permisos):
    with SessionLocal() as db:
        db.add(User(nombre="Ventas Soporte", email="vsop@ahahome.test", telefono="04140000077", password_hash=hash_password("aha12345"),
                    rol="ventas", permisos=permisos))
        db.commit()


def test_mensaje_avisa_a_quien_tiene_el_modulo(client):
    _ventas(["ver_soporte"])
    maria = login(client, "maria@ahahome.test")
    client.post("/soporte", json={"texto": "La nevera llegó golpeada", "tema": "reclamo"}, headers=maria)
    assert _avisos("vsop@ahahome.test", "")  # tiene el módulo: le llega el aviso
    assert _avisos("ceo@ahahome.test", "")


def test_sin_permiso_no_ve_ni_recibe(client):
    _ventas([])
    maria = login(client, "maria@ahahome.test")
    client.post("/soporte", json={"texto": "Hola", "tema": "pedido"}, headers=maria)
    assert not _avisos("vsop@ahahome.test", "")
    v = login(client, "vsop@ahahome.test")
    assert client.get("/panel-api/soporte/reportes", headers=v).status_code == 403
    assert client.get("/panel-api/soporte/resenas", headers=v).status_code == 403
    assert client.get("/panel-api/soporte/reportes", headers=maria).status_code == 403


def test_reportes_y_su_seguimiento(client):
    ceo = login(client, "ceo@ahahome.test")
    maria = login(client, "maria@ahahome.test")
    client.post("/soporte", json={"texto": "Se escucha un ruido en la lavadora", "tema": "reclamo"}, headers=maria)
    client.post("/soporte", json={"texto": "Solo una duda", "tema": "pedido"}, headers=maria)  # no es un reporte
    with SessionLocal() as db:
        tel = db.scalars(select(Tecnico).where(Tecnico.es_ayudante.is_(False))).first().user.telefono
    tec = login_pin(client, tel)
    assert client.post("/tecnico/incidencias", json={"texto": "El cliente no estaba en casa"}, headers=tec).status_code == 200

    r = client.get("/panel-api/soporte/reportes", headers=ceo).json()
    tipos = {x["tipo"] for x in r["items"]}
    assert tipos == {"reclamo", "incidencia"} and r["kpis"]["abiertos"] == 2
    inc = next(x for x in r["items"] if x["tipo"] == "incidencia")
    assert inc["estado"] == "recibido" and inc["quien_rol"] == "Profesional"

    # resolver pide la nota; en proceso no
    assert client.post(f"/panel-api/soporte/reportes/{inc['id']}/estado", json={"estado": "resuelto"}, headers=ceo).status_code == 422
    assert client.post(f"/panel-api/soporte/reportes/{inc['id']}/estado", json={"estado": "en_proceso"}, headers=ceo).status_code == 200
    assert client.post(f"/panel-api/soporte/reportes/{inc['id']}/estado", json={"estado": "resuelto", "nota": "Se reprogramó"},
                       headers=ceo).status_code == 200
    r = client.get("/panel-api/soporte/reportes", headers=ceo).json()
    inc = next(x for x in r["items"] if x["id"] == inc["id"])
    assert inc["estado"] == "resuelto" and inc["nota"] == "Se reprogramó" and inc["atendido_por"]
    assert r["kpis"]["abiertos"] == 1 and r["kpis"]["resueltos_30"] == 1
    assert client.post("/panel-api/soporte/reportes/x9/estado", json={"estado": "resuelto", "nota": "x"}, headers=ceo).status_code == 404


def test_resenas_indicadores_y_seguimiento(client):
    ceo = login(client, "ceo@ahahome.test")
    with SessionLocal() as db:
        tienda = db.scalar(select(Tienda.id))
        ords = [Orden(codigo=f"ORD-T-{i}", cliente_nombre="Cliente Prueba", cliente_telefono="04120000000", direccion="Calle 1", zona="este",
                      fecha="2026-12-01", franja="08:00-10:00", tienda_id=tienda, qr_token=f"qr-resena-{i}", estado="completado",
                      calificacion=n, comentario=c) for i, (n, c) in enumerate([(5, "Excelente"), (4, ""), (2, "Llegaron tarde")])]
        db.add_all(ords)
        db.commit()
        baja = ords[2].id
    r = client.get("/panel-api/soporte/resenas?dias=3650", headers=ceo).json()
    k = r["kpis"]
    assert k["total"] == 3 and k["promedio"] == 3.67 and k["bajas"] == 1 and k["por_atender"] == 1 and k["con_comentario"] == 2
    assert {e["estrellas"]: e["n"] for e in r["estrellas"]} == {5: 1, 4: 1, 3: 0, 2: 1, 1: 0}
    assert client.post(f"/panel-api/soporte/resenas/{baja}/seguimiento", json={"nota": "Llamamos al cliente y se disculpó"}, headers=ceo).status_code == 200
    r = client.get("/panel-api/soporte/resenas?dias=3650", headers=ceo).json()
    assert r["kpis"]["por_atender"] == 0
    assert next(x for x in r["lista"] if x["orden_id"] == baja)["atendida"]
