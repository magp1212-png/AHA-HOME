"""Optimización del panel: índices, compresión, archivos guardados en el navegador y filas por página."""
from sqlalchemy import inspect

from app.db import engine
from conftest import login


def test_indices_de_las_ordenes(client):
    nombres = {i["name"] for i in inspect(engine).get_indexes("ordenes")}
    assert {"ix_ordenes_tienda", "ix_ordenes_tecnico", "ix_ordenes_cliente", "ix_ordenes_estado", "ix_ordenes_creado"} <= nombres


def test_panel_comprimido_y_guardado_en_el_navegador(client):
    html = client.get("/panel/").text
    import re
    v = re.search(r"/panel/panel\.js\?v=(\w+)", html).group(1)
    r = client.get(f"/panel/panel.js?v={v}", headers={"Accept-Encoding": "gzip"})
    assert r.headers.get("content-encoding") == "gzip" and "immutable" in r.headers["cache-control"]
    # La portada nunca se guarda: así cada publicación llega a todos
    assert "no-store" in client.get("/panel/").headers["cache-control"]


def test_filas_por_pagina(client):
    ceo = login(client, "ceo@ahahome.test")
    for n in (25, 50, 100):
        r = client.get(f"/panel-api/tabla/tecnicos?por_pagina={n}", headers=ceo).json()
        assert len(r["filas"]) == min(n, r["total"]) and r["paginas"] == max(1, -(-r["total"] // n))
    assert len(client.get("/panel-api/tabla/tecnicos?por_pagina=500", headers=ceo).json()["filas"]) <= 100
