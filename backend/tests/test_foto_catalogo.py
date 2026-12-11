"""La caja ya no toma fotos al crear la orden: la foto del artículo sale del producto del catálogo, que la carga el panel."""
from conftest import login
from test_flujo import ORDEN


def test_la_foto_de_la_orden_sale_del_catalogo(client):
    ceo, agente = login(client, "ceo@ahahome.test"), login(client, "agente@ahahome.test")
    p = client.post("/admin/productos", json={"marca": "Samsung", "modelo": "FOTO-1", "nombre": "Nevera de prueba"}, headers=ceo).json()
    assert p["foto"] is None
    # la foto solo se carga desde el panel, con un archivo subido
    assert client.put(f"/admin/productos/{p['id']}/foto", json={"foto": "https://otro.sitio/x.jpg"}, headers=ceo).status_code == 422
    assert client.put(f"/admin/productos/{p['id']}/foto", json={"foto": "/archivos/nevera.jpg"}, headers=agente).status_code == 403
    assert client.put(f"/admin/productos/{p['id']}/foto", json={"foto": "/archivos/nevera.jpg"}, headers=ceo).json()["foto"] == "/archivos/nevera.jpg"
    # la caja la ve al buscar en el catálogo
    assert client.get("/caja/productos?q=FOTO-1", headers=agente).json()[0]["foto"] == "/archivos/nevera.jpg"
    # una orden con ese producto lleva su foto; la que mande una app vieja se ignora
    arts = [{"tipo": "nevera", "marca": "Samsung", "modelo": "FOTO-1", "producto_id": p["id"], "instalar": True}]
    r = client.post("/ordenes", json=ORDEN | {"articulos": arts, "foto_articulo": "/archivos/de-la-caja.jpg"}, headers=agente)
    assert r.status_code == 200, r.text
    assert r.json()["foto_articulo"] == "/archivos/nevera.jpg"
    # sin producto del catálogo no hay foto, y GOMO IA no la pide
    o = client.post("/ordenes", json=ORDEN | {"foto_articulo": "/archivos/de-la-caja.jpg"}, headers=agente).json()
    assert o["foto_articulo"] is None and "foto" not in {a["clave"] for a in o["cerebro"]["revision"]}
    # quitar la foto del producto
    assert client.put(f"/admin/productos/{p['id']}/foto", json={"foto": ""}, headers=ceo).json()["foto"] is None
