"""Marketing › Trazabilidad: el recorrido de cada cliente hasta AHA HOME y el embudo de cada canal."""
from app.db import SessionLocal
from app.models import Orden

from conftest import login
from test_flujo import ORDEN, nueva
from test_marketing import registrar


def test_recorrido_de_un_cliente_que_llego_por_instagram(client):
    assert registrar(client, 7, "instagram").status_code == 200   # teléfono 04145550007
    assert registrar(client, 8, "tiktok").status_code == 200      # se registra y no compra
    agente = login(client, "agente@ahahome.test")
    o = nueva(client, agente, cliente_nombre="Cliente 7", cliente_telefono="0414-555-0007")
    nueva(client, agente, cliente_nombre="Solo Caja", cliente_telefono="0412-999-8877")  # sin cuenta en la app
    with SessionLocal() as db:  # el servicio se completó y lo calificó
        x = db.get(Orden, o["id"])
        x.estado, x.completado_en, x.calificacion = "completado", x.creado, 5
        db.commit()
    h = login(client, "ceo@ahahome.test")
    r = client.get("/marketing/trazabilidad?dias=30", headers=h)
    assert r.status_code == 200, r.text
    t = r.json()
    por_nombre = {c["nombre"]: c for c in t["clientes"]}
    c7 = por_nombre["Cliente 7"]
    assert c7["canal"] == "instagram" and c7["origen"] == "app" and c7["cuenta_app"]
    assert c7["etapa"] == 3 and c7["etapa_texto"] == "Calificó" and c7["calificacion"] == 5 and c7["tienda"]
    assert c7["telefono"] == "…0007"  # Marketing no ve el teléfono completo
    assert por_nombre["Cliente 8"]["etapa"] == 0
    caja = por_nombre["Solo Caja"]
    assert caja["canal"] == "sin_cuenta" and caja["origen"] == "caja" and caja["etapa"] == 1
    # el embudo por canal
    ig = next(c for c in t["canales"] if c["canal"] == "instagram")
    assert ig["clientes"] == 1 and ig["completado"] == 1 and ig["pct_primera"] == 100
    # filtros: canal, etapa y buscador
    assert [c["nombre"] for c in client.get("/marketing/trazabilidad?canal=tiktok", headers=h).json()["clientes"]] == ["Cliente 8"]
    assert all(c["etapa"] == 1 for c in client.get("/marketing/trazabilidad?etapa=1", headers=h).json()["clientes"])
    assert [c["nombre"] for c in client.get("/marketing/trazabilidad?q=solo caja", headers=h).json()["clientes"]] == ["Solo Caja"]
    # la línea de tiempo del cliente
    d = client.get(f"/marketing/trazabilidad/{c7['clave']}", headers=h).json()
    tipos = [e["tipo"] for e in d["eventos"]]
    assert tipos[0] == "registro" and "instagram".capitalize() in d["eventos"][0]["detalle"]
    assert {"orden", "completado", "calificacion"} <= set(tipos)
    assert client.get("/marketing/trazabilidad/u999999", headers=h).status_code == 404


def test_la_caja_no_ve_la_trazabilidad(client):
    assert client.get("/marketing/trazabilidad", headers=login(client, "agente@ahahome.test")).status_code == 403
