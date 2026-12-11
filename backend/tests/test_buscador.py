"""Buscador global del panel: encuentra personas, órdenes, pagos por referencia, movimientos, precios, QR y banners,
y solo muestra lo que el usuario tiene permiso de ver."""
import datetime as dt

from app.db import SessionLocal
from app.models import MovimientoFinanciero
from conftest import login


def _mov(**k):
    with SessionLocal() as db:
        db.add(MovimientoFinanciero(fecha=str(dt.date.today()), tipo="gasto", categoria="materiales", monto_centavos=1250, monto_usd_centavos=1250, **k))
        db.commit()


def test_buscador_encuentra_movimientos_por_referencia_y_precios(client):
    ceo = login(client, "ceo@ahahome.test")
    _mov(referencia="REF-ÑANDU-7781", descripcion="Tornillería", beneficiario="Ferretería El Clavo")
    rs = client.get("/panel-api/buscar?q=nandu 7781", headers=ceo).json()  # sin acento y en minúsculas
    mov = [x for x in rs if x["tabla"] == "movimientos"]
    assert mov and mov[0]["ir"] == "contabilidad" and mov[0]["fin"] == "movimientos" and mov[0]["q"] == "REF-ÑANDU-7781"
    precio = client.get("/precios", headers=ceo).json()["items"][0]["nombre"]
    rs = client.get(f"/panel-api/buscar?q={precio}", headers=ceo).json()
    assert any(x["tabla"] == "precios" and x["ir"] == "precios" for x in rs)
    # Las órdenes abren la ficha financiera para quien ve Finanzas
    from test_flujo import ORDEN
    nueva = client.post("/ordenes", json=ORDEN, headers=login(client, "agente@ahahome.test")).json()
    o = next(x for x in client.get(f"/panel-api/buscar?q={nueva['codigo']}", headers=ceo).json() if x["tipo"] == "Orden")
    assert o["ir"] == f"orden-{nueva['id']}"
    # Muy corto: no busca
    assert client.get("/panel-api/buscar?q=a", headers=ceo).json() == []


def test_buscador_respeta_los_permisos(client):
    ceo = login(client, "ceo@ahahome.test")
    _mov(referencia="SECRETO-555")
    assert any(x["tabla"] == "movimientos" for x in client.get("/panel-api/buscar?q=SECRETO-555", headers=ceo).json())
    from sqlalchemy import select
    from app.models import User
    with SessionLocal() as db:  # un usuario del centro de control al que el CEO le dejó solo «ver órdenes»
        db.scalar(select(User).where(User.email == "supervisor@ahahome.test")).permisos = ["ver_ordenes"]
        db.commit()
    control = login(client, "supervisor@ahahome.test")
    rs = client.get("/panel-api/buscar?q=SECRETO-555", headers=control)
    assert rs.status_code == 200 and not any(x["tabla"] in ("movimientos", "transacciones", "liquidaciones", "reclamos") for x in rs.json())
