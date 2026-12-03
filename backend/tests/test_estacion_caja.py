"""Estación de trabajo de la caja (computadora): resumen del día, clientes de la tienda y cierre de caja a ciegas."""
from tests.conftest import login
from tests.test_flujo import nueva


def con_precio(client, agente, sa, usd=10):
    """Pone precio al traslado de la nevera y crea una orden cobrada en efectivo en dólares."""
    nevera = {p["clave"]: p for p in client.get("/caja/precios", headers=agente).json()["items"]}["nevera"]["id"]
    client.put(f"/admin/precios/{nevera}", json={"traslado": usd}, headers=sa)
    return nueva(client, agente, articulos=[{"precio_id": nevera}], pago={"metodo": "efectivo_usd", "referencia": ""})


def test_resumen_del_dia(client):
    agente, sa = login(client, "agente@ahahome.test"), login(client, "superadmin@ahahome.test")
    antes = client.get("/caja/resumen", headers=agente).json()
    o = con_precio(client, agente, sa)
    r = client.get("/caja/resumen", headers=agente).json()
    assert r["tienda"] and r["ordenes_hoy"] == antes["ordenes_hoy"] + 1
    assert r["cobrado_hoy"]["cobros"] == antes["cobrado_hoy"]["cobros"] + 1
    assert float(r["cobrado_hoy"]["usd"]) == float(antes["cobrado_hoy"]["usd"]) + 10
    assert r["ultimas"][0]["codigo"] == o["codigo"] and r["cierre"]["cerrado"] is False
    client.post(f"/ordenes/{o['id']}/habilitar-cliente", headers=agente)
    r = client.get("/caja/resumen", headers=agente).json()
    assert [x["codigo"] for x in r["esperando_escaneo"]] == [o["codigo"]] and r["esperando_escaneo"][0]["vence"]
    # el superadmin pasa el permiso pero no tiene tienda; el cliente no entra
    assert client.get("/caja/resumen", headers=sa).status_code == 409
    assert client.get("/caja/resumen", headers=login(client, "maria@ahahome.test")).status_code == 403


def test_buscar_clientes_de_la_tienda(client):
    agente = login(client, "agente@ahahome.test")
    nueva(client, agente, cliente_nombre="José Ramírez", cliente_telefono="0412-777-6655", cliente_documento="V20111222")
    nueva(client, agente, cliente_nombre="José Ramírez", cliente_telefono="0412-777-6655", cliente_documento="V20111222")
    for q in ("jose", "RAMÍREZ", "7776655", "20111222"):
        r = client.get("/caja/clientes", params={"q": q}, headers=agente).json()
        assert len(r) == 1 and r[0]["total"] == 2 and r[0]["documento"] == "V20111222", q
    assert client.get("/caja/clientes", params={"q": "nadie-se-llama-asi"}, headers=agente).json() == []
    assert len(client.get("/caja/clientes", headers=agente).json()) >= 1


def test_cierre_a_ciegas(client):
    agente, sa = login(client, "agente@ahahome.test"), login(client, "superadmin@ahahome.test")
    con_precio(client, agente, sa)
    c = client.get("/caja/cierre", headers=agente).json()
    assert c["cerrado"] is None and len(c["metodos"]) == 5
    assert next(m for m in c["metodos"] if m["metodo"] == "efectivo_usd")["cobros"] >= 1
    assert all("sistema" not in m for m in c["metodos"])  # no se ve lo esperado antes de contar
    # contar de más no se guarda sin nota
    mal = {m["metodo"]: 9999 for m in c["metodos"]}
    assert client.post("/caja/cierre", json={"contado": mal}, headers=agente).status_code == 422
    assert client.post("/caja/cierre", json={"contado": {"efectivo_usd": -1}}, headers=agente).status_code == 422
    ok = client.post("/caja/cierre", json={"contado": mal, "nota": "Prueba de sobrante"}, headers=agente)
    assert ok.status_code == 200 and ok.json()["cuadra"] is False and ok.json()["diferencias"]
    assert client.get("/caja/cierre", headers=agente).json()["cerrado"]["id"] == ok.json()["id"]
    assert client.post("/caja/cierre", json={"contado": mal, "nota": "otra vez"}, headers=agente).status_code == 409
    # Finanzas lo ve en su lista de cierres
    assert any(x["id"] == ok.json()["id"] for x in client.get("/finanzas/cierres", headers=sa).json())


def test_caja_sin_tienda_fija_elige_al_entrar(client):
    from app.db import SessionLocal
    from app.models import User
    ceo = login(client, "ceo@ahahome.test")
    ts = client.get("/admin/tiendas", headers=ceo).json()
    assert ts[0]["franquicia"]  # las tiendas viejas quedan en una franquicia
    r = client.post("/ceo/usuarios", json={"nombre": "Caja Rotativa", "email": "rotativa@aha-go.com", "rol": "agente", "clave": "Rotar2026x"}, headers=ceo)
    assert r.status_code == 200, r.text
    with SessionLocal() as db:
        db.query(User).filter(User.email == "rotativa@aha-go.com").one().clave_temporal = False
        db.commit()
    h = login(client, "rotativa@aha-go.com", "Rotar2026x")
    yo = client.get("/yo", headers=h).json()
    assert yo["caja"] == {"tienda_fija": False, "tienda": None, "elegida_en": None}
    assert client.get("/caja/resumen", headers=h).status_code == 409  # primero elige
    fs = client.get("/caja/tiendas", headers=h).json()
    t = fs[0]["tiendas"][0]
    assert client.post("/caja/turno", json={"tienda_id": t["id"]}, headers=h).json()["franquicia"] == fs[0]["nombre"]
    yo = client.get("/yo", headers=h).json()["caja"]
    assert yo["tienda"]["id"] == t["id"] and yo["tienda_fija"] is False and yo["elegida_en"]
    assert client.get("/caja/resumen", headers=h).status_code == 200
    # el panel le asigna la tienda: entra directo y ya no la cambia él
    uid = client.get("/yo", headers=h).json()["id"]
    assert client.put(f"/ceo/usuarios/{uid}", json={"tienda_id": t["id"]}, headers=ceo).status_code == 200
    assert client.get("/yo", headers=h).json()["caja"]["tienda_fija"] is True
    assert client.post("/caja/turno", json={"tienda_id": t["id"]}, headers=h).status_code == 409
    # y se le puede volver a quitar
    client.put(f"/ceo/usuarios/{uid}", json={"sin_tienda": True}, headers=ceo)
    assert client.get("/yo", headers=h).json()["caja"]["tienda"] is None
    # la agente de siempre (con tienda del panel) entra directo
    assert client.get("/yo", headers=login(client, "agente@ahahome.test")).json()["caja"]["tienda_fija"] is True


def test_catalogo_de_productos(client):
    agente, sa = login(client, "agente@ahahome.test"), login(client, "superadmin@ahahome.test")
    base = client.get("/caja/productos", params={"q": "nevera samsung"}, headers=agente).json()
    assert base and all(p["marca"] == "Samsung" for p in base) and base[0]["precio_id"]
    # el panel carga la lista pegada desde Excel (tabuladores)
    texto = "Categoría\tMarca\tModelo\tDescripción\tArtículo\nRefrigeración\tSamsung\tRT38K5932SL\tNevera 2 puertas 14 pies\tNevera\nCocina\tMabe\tEM7640\tCocina 76 cm\tNo existe\n\tLG\t\tSin modelo\t\n"
    r = client.post("/admin/productos/importar", json={"texto": texto}, headers=sa).json()
    assert r["nuevos"] == 2 and r["con_errores"] == 2
    p = client.get("/caja/productos", params={"q": "rt38k"}, headers=agente).json()
    assert len(p) == 1 and p[0]["nombre"] == "Nevera 2 puertas 14 pies" and p[0]["precio_nombre"] == "Nevera"
    r = client.post("/admin/productos/importar", json={"texto": "marca;modelo;descripcion\nSamsung;RT38K5932SL;Nevera 14 pies\n"}, headers=sa).json()
    assert r == {"nuevos": 0, "actualizados": 1, "errores": [], "con_errores": 0}
    assert client.post("/admin/productos/importar", json={"texto": "a,b\n1,2"}, headers=sa).status_code == 422
    assert client.get("/admin/productos", headers=agente).status_code == 403
    # lo que la caja escribe a mano queda propuesto; el panel lo aprueba
    nueva(client, agente, articulos=[{"tipo": "otro", "descripcion": "Nevera ejecutiva", "marca": "Frigilux", "modelo": "RF-90X"}])
    prop = client.get("/admin/productos", params={"estado": "propuestos"}, headers=sa).json()
    x = next(p for p in prop["productos"] if p["modelo"] == "RF-90X")
    assert x["propuesto_por"] and not client.get("/caja/productos", params={"q": "rf-90x"}, headers=agente).json()
    client.post(f"/admin/productos/{x['id']}/aprobar", headers=sa)
    assert client.get("/caja/productos", params={"q": "rf-90x"}, headers=agente).json()[0]["marca"] == "Frigilux"
    cats = client.get("/caja/productos/categorias", headers=agente).json()
    assert any(c["categoria"] == "Refrigeración" for c in cats)


def test_codigo_de_orden_ord_aamm_numero(client):
    import re
    from app.db import SessionLocal
    from app.ordenes import buscar_por_codigo
    from app.models import dia_caracas
    agente = login(client, "agente@ahahome.test")
    o = nueva(client, agente)
    aamm = dia_caracas()[2:7].replace("-", "")
    assert re.fullmatch(rf"ORD-{aamm}-\d{{6,}}", o["codigo"]), o["codigo"]
    assert int(o["codigo"].rsplit("-", 1)[1]) == o["id"]
    with SessionLocal() as db:
        for texto in (o["codigo"], o["codigo"].lower(), f"ord {o['id']:06d}", f"¿cómo va la {o['codigo']}?"):
            assert buscar_por_codigo(db, texto).id == o["id"], texto
        assert buscar_por_codigo(db, "ORD-2612-999999") is None
