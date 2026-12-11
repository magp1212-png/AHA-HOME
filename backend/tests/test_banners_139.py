"""Banners 1.3.9: estados (borrador, programado, activo, vencido), público por zona/tienda/franquicia y cliente nuevo o recurrente,
destino del botón (web, WhatsApp, pantalla de la app, código), ficha del aliado, estadísticas por día, prueba A/B y aviso de vencimiento."""
import datetime as dt

from conftest import login
from test_flujo import ORDEN

from app import asignacion


def _hoy(d=0):
    return (asignacion.hoy() + dt.timedelta(days=d)).isoformat()


def _ids(client, h):
    r = client.get("/banners", headers=h).json()
    return {b["id"]: b for b in r["aha"] + r["aliados"]}


def test_estados_y_borrador(client):
    sa, cli = login(client, "superadmin@ahahome.test"), login(client, "maria@ahahome.test")
    base = {"tipo": "aliado", "titulo": "Pinturas"}
    bor = client.post("/admin/banners", json=base | {"borrador": True}, headers=sa).json()
    prog = client.post("/admin/banners", json=base | {"desde": _hoy(5)}, headers=sa).json()
    venc = client.post("/admin/banners", json=base | {"hasta": _hoy(-1)}, headers=sa).json()
    act = client.post("/admin/banners", json=base | {"hasta": _hoy(20)}, headers=sa).json()
    assert [bor["estado"], prog["estado"], venc["estado"], act["estado"]] == ["borrador", "programado", "vencido", "activo"]
    vistos = _ids(client, cli)
    assert act["id"] in vistos and not {bor["id"], prog["id"], venc["id"]} & set(vistos)
    # publicar el borrador; un PUT sin los campos nuevos (app vieja) no los borra
    client.put(f"/admin/banners/{bor['id']}", json=base | {"borrador": False, "aliado_empresa": "Pinturas CA"}, headers=sa)
    r = client.put(f"/admin/banners/{bor['id']}", json=base, headers=sa).json()
    assert r["estado"] == "activo" and r["aliado_empresa"] == "Pinturas CA"
    assert bor["id"] in _ids(client, cli)


def test_destino_del_boton(client):
    sa, cli = login(client, "superadmin@ahahome.test"), login(client, "maria@ahahome.test")
    base = {"tipo": "aliado", "titulo": "Oferta"}
    assert client.post("/admin/banners", json=base | {"destino": "whatsapp"}, headers=sa).status_code == 422
    assert client.post("/admin/banners", json=base | {"destino": "pantalla", "pantalla": "noexiste"}, headers=sa).status_code == 422
    assert client.post("/admin/banners", json=base | {"destino": "codigo"}, headers=sa).status_code == 422
    wa = client.post("/admin/banners", json=base | {"destino": "whatsapp", "whatsapp": "0412-555-1234", "whatsapp_texto": "Hola, vengo de AHA HOME"}, headers=sa).json()
    pa = client.post("/admin/banners", json=base | {"destino": "pantalla", "pantalla": "misEquipos"}, headers=sa).json()
    co = client.post("/admin/banners", json=base | {"destino": "codigo", "codigo": "AHA10"}, headers=sa).json()
    assert wa["whatsapp"] == "584125551234"
    v = _ids(client, cli)
    assert v[wa["id"]]["enlace"] == "https://wa.me/584125551234?text=Hola%2C%20vengo%20de%20AHA%20HOME"
    assert v[pa["id"]]["pantalla"] == "misEquipos" and v[pa["id"]]["enlace"] == ""
    assert v[co["id"]]["codigo"] == "AHA10"
    op = client.get("/admin/banners/opciones", headers=sa).json()
    assert "Este" in op["zonas"] and any(p["clave"] == "misEquipos" for p in op["pantallas"]) and op["tiendas"]


def test_publico_por_zona_tienda_y_tipo_de_cliente(client):
    sa, cli, agente = login(client, "superadmin@ahahome.test"), login(client, "maria@ahahome.test"), login(client, "agente@ahahome.test")
    base = {"tipo": "aliado", "titulo": "Segmentado"}
    nuevos = client.post("/admin/banners", json=base | {"clientes": "nuevos"}, headers=sa).json()
    recur = client.post("/admin/banners", json=base | {"clientes": "recurrentes"}, headers=sa).json()
    este = client.post("/admin/banners", json=base | {"zonas": ["Este"]}, headers=sa).json()
    assert client.post("/admin/banners", json=base | {"zonas": ["Marte"]}, headers=sa).status_code == 422
    v = _ids(client, cli)
    assert nuevos["id"] in v and recur["id"] not in v and este["id"] not in v
    # con un pedido en la zona Central sigue sin ver el del Este
    o = client.post("/ordenes", json=ORDEN, headers=agente).json()
    tienda = o["tienda"]["id"] if isinstance(o.get("tienda"), dict) else o.get("tienda_id")
    central = client.post("/admin/banners", json=base | {"zonas": ["Central"]}, headers=sa).json()
    v = _ids(client, cli)
    assert central["id"] in v and este["id"] not in v
    if tienda:
        otra = client.post("/admin/banners", json=base | {"tiendas": [tienda + 999]}, headers=sa).json()
        suya = client.post("/admin/banners", json=base | {"tiendas": [tienda]}, headers=sa).json()
        v = _ids(client, cli)
        assert suya["id"] in v and otra["id"] not in v


def test_estadisticas_y_prueba_ab(client):
    sa, cli = login(client, "superadmin@ahahome.test"), login(client, "maria@ahahome.test")
    b = client.post("/admin/banners", json={"tipo": "aliado", "titulo": "Versión A", "ab": True, "titulo_b": "Versión B"}, headers=sa).json()
    visto = _ids(client, cli)[b["id"]]
    assert visto["titulo"] == ("Versión B" if visto["variante"] == "B" else "Versión A")
    assert _ids(client, cli)[b["id"]]["variante"] == visto["variante"]  # siempre la misma para la misma persona
    for _ in range(3):
        client.post("/banners/vistas", json={"items": [{"id": b["id"], "variante": visto["variante"]}, {"id": 999999}]}, headers=cli)
    client.post(f"/banners/{b['id']}/clic", json={"variante": visto["variante"]}, headers=cli)
    client.post(f"/banners/{b['id']}/clic", headers=cli)  # la app de versiones anteriores no manda nada: cuenta como A
    e = client.get(f"/admin/banners/{b['id']}/estadisticas?dias=7", headers=sa).json()
    assert len(e["dias"]) == 7 and e["dias"][-1]["dia"] == _hoy()
    assert e["total"]["vistas"] == 3 and e["total"]["clics"] == 2 and e["clics_historicos"] == 2
    assert e["ab"][visto["variante"]]["vistas"] == 3 and e["ganador"] is None  # muy pocas vistas para decidir
    assert client.get(f"/admin/banners/{b['id']}/estadisticas", headers=cli).status_code == 403


def test_aviso_de_banner_por_vencer(client):
    from app.db import SessionLocal
    from app.routers.banners import revisar_vencimientos
    sa = login(client, "superadmin@ahahome.test")
    b = client.post("/admin/banners", json={"tipo": "aliado", "titulo": "Por vencer", "aliado_empresa": "Pinturas CA", "hasta": _hoy(2)}, headers=sa).json()
    with SessionLocal() as db:
        assert revisar_vencimientos(db) >= 1
        assert revisar_vencimientos(db) == 0  # una sola vez por fecha
    avisos = client.get("/notificaciones", headers=sa).json()
    avisos = avisos.get("items", avisos) if isinstance(avisos, dict) else avisos
    assert any("Por vencer" in n["texto"] and n["titulo"] == "Banner por vencer" for n in avisos)
    # al extender la fecha se vuelve a avisar cuando corresponda
    r = client.put(f"/admin/banners/{b['id']}", json={"tipo": "aliado", "titulo": "Por vencer", "hasta": _hoy(1)}, headers=sa)
    assert r.status_code == 200
    with SessionLocal() as db:
        assert revisar_vencimientos(db) == 1
