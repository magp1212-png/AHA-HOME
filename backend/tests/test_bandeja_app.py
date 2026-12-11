"""Bandeja de notificaciones de la app (1.3.9): tipo de cada aviso, avisos destacados, código de la orden y archivar."""
from sqlalchemy import select

from app.db import SessionLocal
from app.models import Notificacion, Orden, User
from app.notificar import clasificar, destacar, notificar
from conftest import login

CEO = "ceo@ahahome.test"


def _yo(correo):
    with SessionLocal() as db:
        return db.scalar(select(User).where(User.email == correo)).id


def test_clasificar_por_titulo():
    assert clasificar("Cambiaste tu contraseña", "Si no fuiste tú…") == "cuenta"
    assert clasificar("¡Recibiste una propina!", "USD 5,00") == "pago"
    assert clasificar("Presupuesto por aprobar", "ORD-1 · USD 38") == "alerta"
    assert clasificar("¡Listo para instalar!", "ya puedes retirar") == "alerta"
    assert clasificar("ORD-1: sales con Pedro", "") == "equipo"
    assert clasificar("Tu código de cierre", "ORD-1: tu código es 4821") == "orden"
    assert clasificar("Cita confirmada", "te visitamos el lunes") == "orden"
    assert clasificar("Algo nuevo", "") == "orden"


def test_destacar():
    assert destacar("Tu código de cierre", "ORD-1: tu código es 4821. Dáselo al técnico") == (True, "4821")
    assert destacar("¡Listo para instalar!", "ORD-1: ya puedes retirar e instalar.") == (True, "")
    assert destacar("Cita confirmada", "te visitamos") == (False, "")


def test_bandeja_tipo_codigo_y_archivar(client):
    h = login(client, CEO)
    uid = _yo(CEO)
    with SessionLocal() as db:
        orden = db.scalars(select(Orden)).first()
        notificar(db, uid, "¡Recibiste una propina!", "Te dejaron USD 5,00.", orden.id if orden else None)
        notificar(db, uid, "Tu código de cierre", "ORD-X: tu código es 7310.")
        notificar(db, uid, "Novedad", "Texto", tipo="promo")
        db.add(Notificacion(user_id=uid, titulo="Cambiaste tu contraseña", texto="Aviso viejo sin tipo"))  # como los de antes
        db.commit()
        codigo_orden = orden.codigo if orden else None

    lista = client.get("/notificaciones", headers=h).json()
    por_titulo = {n["titulo"]: n for n in lista}
    propina = por_titulo["¡Recibiste una propina!"]
    assert propina["tipo"] == "pago" and propina["orden_codigo"] == codigo_orden and not propina["destacada"]
    cierre = por_titulo["Tu código de cierre"]
    assert cierre["destacada"] and cierre["codigo"] == "7310"
    assert por_titulo["Novedad"]["tipo"] == "promo"
    assert por_titulo["Cambiaste tu contraseña"]["tipo"] == "cuenta"  # el viejo se clasifica al leerlo

    # Archivar lo saca de la bandeja y lo marca como leído; «Deshacer» lo devuelve
    nid = propina["id"]
    assert client.post(f"/notificaciones/{nid}/archivar", json={"archivada": True}, headers=h).json() == {"ok": True}
    assert nid not in [n["id"] for n in client.get("/notificaciones", headers=h).json()]
    client.post(f"/notificaciones/{nid}/archivar", json={"archivada": False}, headers=h)
    vuelta = next(n for n in client.get("/notificaciones", headers=h).json() if n["id"] == nid)
    assert vuelta["leida"]

    # «Deshacer» después de marcar como leído
    client.post(f"/notificaciones/{nid}/no-leida", json={}, headers=h)
    assert not next(n for n in client.get("/notificaciones", headers=h).json() if n["id"] == nid)["leida"]


def test_no_se_archiva_un_aviso_ajeno(client):
    with SessionLocal() as db:
        otro = db.scalar(select(User).where(User.email != CEO))
        n = Notificacion(user_id=otro.id, titulo="Ajeno", texto="x")
        db.add(n)
        db.commit()
        nid = n.id
    r = client.post(f"/notificaciones/{nid}/archivar", json={"archivada": True}, headers=login(client, CEO))
    assert r.status_code == 404
