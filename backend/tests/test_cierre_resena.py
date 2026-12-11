"""Pantalla de cierre del cliente: estrellas, lo que le gustó o hay que mejorar y su reseña."""
from conftest import login
from test_finanzas_orden import _completar, _orden_con_precio

from app.db import SessionLocal
from app.models import Orden


def _de_maria(oid):
    with SessionLocal() as db:
        from app.models import User
        o = db.get(Orden, oid)
        o.cliente_id = db.query(User).filter(User.email == "maria@ahahome.test").one().id
        db.commit()


def test_resena_con_etiquetas_y_aviso_al_bajar(client):
    o, _ = _orden_con_precio(client)
    _de_maria(o["id"])
    cli = login(client, "maria@ahahome.test")
    assert client.post(f"/ordenes/{o['id']}/calificar", json={"estrellas": 5}, headers=cli).status_code == 409  # aún no se cierra
    _completar(o["id"])
    op = client.get("/calificacion/opciones", headers=cli).json()
    assert "Puntual" in op["buenas"] and "Llegó tarde" in op["mejorar"]
    # junto al código solo toca las estrellas; luego, en la pantalla de cierre, escribe su reseña
    client.post(f"/ordenes/{o['id']}/calificar", json={"estrellas": 5}, headers=cli)
    r = client.post(f"/ordenes/{o['id']}/calificar", json={"estrellas": 5, "comentario": " Muy cuidadosos ", "etiquetas": ["Puntual", "Amable", "Puntual"]}, headers=cli).json()
    assert r["calificacion"] == 5 and r["comentario"] == "Muy cuidadosos" and r["calificacion_etiquetas"] == ["Puntual", "Amable"]
    # una app vieja que manda solo estrellas no borra la reseña
    r = client.post(f"/ordenes/{o['id']}/calificar", json={"estrellas": 4}, headers=cli).json()
    assert r["comentario"] == "Muy cuidadosos" and r["calificacion_etiquetas"] == ["Puntual", "Amable"]
    assert client.post(f"/ordenes/{o['id']}/calificar", json={"estrellas": 4, "etiquetas": ["Inventada"]}, headers=cli).status_code == 422
    # si la baja a 2 ★, el Centro de soporte la ve como reseña por atender, con lo que marcó
    client.post(f"/ordenes/{o['id']}/calificar", json={"estrellas": 2, "comentario": "Llegaron tarde", "etiquetas": ["Llegó tarde"]}, headers=cli)
    res = client.get("/panel-api/soporte/resenas?dias=30", headers=login(client, "ceo@ahahome.test")).json()
    fila = next(x for x in res["lista"] if x["orden_id"] == o["id"])
    assert fila["baja"] and not fila["atendida"] and fila["etiquetas"] == ["Llegó tarde"]
