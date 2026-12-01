"""Perfil de cada empresa aliada (tienda) en el panel."""
from sqlalchemy import select

from app.db import SessionLocal
from app.models import Tienda, User
from conftest import login


def _tienda_id():
    with SessionLocal() as db:
        return db.scalar(select(Tienda.id).order_by(Tienda.id))


def test_perfil_de_empresa_con_actividad_personal_y_dinero(client):
    from test_flujo import ORDEN
    ceo = login(client, "ceo@ahahome.test")
    o = client.post("/ordenes", json=ORDEN, headers=login(client, "agente@ahahome.test")).json()
    tid = _tienda_id()
    e = client.get(f"/panel-api/empresas/{tid}", headers=ceo)
    assert e.status_code == 200, e.text
    e = e.json()
    assert e["codigo"] == f"EMP-{tid:06d}" and e["resumen"]["ordenes"] >= 1 and len(e["por_mes"]) == 6
    assert any(x["codigo"] == o["codigo"] for x in e["ordenes"])
    assert any(p["rol"] == "Operador de caja" for p in e["personal"])
    assert e["dinero"] is not None and e["puede_editar"] is True
    # La tabla de empresas lleva al perfil y el buscador también
    fila = client.get("/panel-api/tabla/empresas", headers=ceo).json()["filas"][0]
    assert "perfil_empresa" in fila["_acciones"] and fila["codigo"].startswith("EMP-")
    rs = client.get(f"/panel-api/buscar?q={e['nombre']}", headers=ceo).json()
    assert any(x["ir"] == f"empresa-{tid}" for x in rs)
    assert client.get("/panel-api/empresas/999999", headers=ceo).status_code == 404


def test_perfil_de_empresa_sin_finanzas_no_muestra_dinero(client):
    with SessionLocal() as db:
        db.scalar(select(User).where(User.email == "supervisor@ahahome.test")).permisos = ["ver_empresas"]
        db.commit()
    sup = login(client, "supervisor@ahahome.test")
    e = client.get(f"/panel-api/empresas/{_tienda_id()}", headers=sup).json()
    assert e["dinero"] is None and e["cierres"] is None and e["puede_editar"] is False
    with SessionLocal() as db:
        db.scalar(select(User).where(User.email == "supervisor@ahahome.test")).permisos = ["ver_ordenes"]
        db.commit()
    assert client.get(f"/panel-api/empresas/{_tienda_id()}", headers=login(client, "supervisor@ahahome.test")).status_code == 403
