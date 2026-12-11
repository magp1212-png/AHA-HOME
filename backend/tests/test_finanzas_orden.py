"""Ficha financiera de la orden: factura al cliente con IVA incluido, comisión de AHA HOME (20 %, menos la inspección),
descuentos a cargo de AHA HOME, liquidación al profesional con referencia y banco, e informes (liquidaciones, lista y Odoo)."""
from app.db import SessionLocal
from app.models import Orden, ahora, dia_caracas
from conftest import login
from test_flujo import ORDEN


def _orden_con_precio(client):
    ceo = login(client, "ceo@ahahome.test")
    item = client.get("/precios", headers=ceo).json()["items"][0]
    r = client.put(f"/admin/precios/{item['id']}", json={"traslado": 20, "instalacion": 38}, headers=ceo)
    assert r.status_code == 200, r.text
    agente = login(client, "agente@ahahome.test")
    cuerpo = ORDEN | {"articulos": [{"tipo": item.get("tipo_equipo") or "otro", "precio_id": item["id"], "marca": "Samsung", "instalar": True}],
                      "requiere_inspeccion": True, "cliente_documento": "v-15678901"}
    r = client.post("/ordenes", json=cuerpo, headers=agente)
    assert r.status_code == 200, r.text
    return r.json(), ceo


def _completar(oid):
    with SessionLocal() as db:
        o = db.get(Orden, oid)
        o.estado, o.completado_en = "completado", ahora()
        db.commit()


def test_ficha_desglosa_iva_comision_y_parte_del_profesional(client):
    o, ceo = _orden_con_precio(client)
    f = client.get(f"/finanzas/ordenes/{o['id']}/ficha", headers=ceo).json()
    assert f["cliente"]["documento"] == "V-15678901"  # la caja la guarda en mayúsculas y sin espacios
    servicio = next(x for x in f["lineas"] if x["tipo"] == "combo")
    inspeccion = next(x for x in f["lineas"] if x["tipo"] == "inspeccion")
    # Traslado e instalación: $58 con IVA → base $50, IVA $8, comisión 20 % = $10, profesional $40
    assert (servicio["total"], servicio["base"], servicio["iva"], servicio["comision"], servicio["profesional"]) == ("58.00", "50.00", "8.00", "10.00", "40.00")
    # La inspección es del profesional: sin comisión
    assert inspeccion["comision"] == "0.00" and inspeccion["profesional"] == inspeccion["base"] == "8.62"
    t = f["totales"]
    assert (t["total_cliente"], t["base"], t["iva"], t["comision_neta"], t["profesional"]) == ("68.00", "58.62", "9.38", "10.00", "48.62")
    assert f["liquidacion"]["estado"] == "no disponible" and "completada" in f["liquidacion"]["motivo"]
    assert f["factura"]["interno"] == f"AHA-{o['id']:06d}" and f["factura"]["numero"] == ""


def test_descuento_lo_asume_aha_home(client):
    o, ceo = _orden_con_precio(client)
    r = client.put(f"/finanzas/ordenes/{o['id']}/descuento", json={"codigo": "bienvenida10", "porcentaje": 10}, headers=ceo)
    assert r.status_code == 200, r.text
    t = r.json()["totales"]
    # 10 % de $68 = $6,80 con IVA → base $5,86 que sale de la comisión; el profesional cobra lo mismo
    assert (t["descuento"], t["total_cliente"], t["comision_neta"], t["profesional"]) == ("6.80", "61.20", "4.14", "48.62")
    assert r.json()["descuento"]["codigo"] == "BIENVENIDA10"
    # No puede superar la comisión de AHA HOME
    r = client.put(f"/finanzas/ordenes/{o['id']}/descuento", json={"porcentaje": 30}, headers=ceo)
    assert r.status_code == 422 and "comisión" in r.json()["detail"]
    # Sin permiso de finanzas no se cambia
    r = client.put(f"/finanzas/ordenes/{o['id']}/descuento", json={"porcentaje": 5}, headers=login(client, "agente@ahahome.test"))
    assert r.status_code == 403


def test_liquidacion_exige_referencia_y_banco_y_queda_como_gasto(client):
    o, ceo = _orden_con_precio(client)
    zelle = next(m for m in client.get("/finanzas/medios", headers=ceo).json() if m["clave_caja"] == "zelle")
    pago = {"medio_id": zelle["id"], "referencia": "ZL-7781", "banco": "Zelle de Onyxa", "moneda": "USD"}
    r = client.post(f"/finanzas/ordenes/{o['id']}/liquidar", json=pago, headers=ceo)
    assert r.status_code == 409  # la orden todavía no está completada
    _completar(o["id"])
    assert client.post(f"/finanzas/ordenes/{o['id']}/liquidar", json=pago | {"banco": ""}, headers=ceo).status_code == 422
    assert client.post(f"/finanzas/ordenes/{o['id']}/liquidar", json=pago | {"referencia": ""}, headers=ceo).status_code == 422
    r = client.post(f"/finanzas/ordenes/{o['id']}/liquidar", json=pago, headers=ceo)
    assert r.status_code == 200, r.text
    L = r.json()["liquidacion"]
    assert (L["estado"], L["monto"], L["banco"], L["referencia"]) == ("pagada", "48.62", "Zelle de Onyxa", "ZL-7781")
    assert client.post(f"/finanzas/ordenes/{o['id']}/liquidar", json=pago, headers=ceo).status_code == 409  # no se paga dos veces
    gasto = next(m for m in client.get("/finanzas/movimientos?tipo=gasto", headers=ceo).json() if m["orden"] == o["codigo"])
    assert gasto["categoria"] == "pago_tecnicos" and gasto["monto_usd"] == "48.62" and gasto["referencia"] == "ZL-7781"
    # Ya pagada, el descuento no se puede cambiar
    assert client.put(f"/finanzas/ordenes/{o['id']}/descuento", json={"porcentaje": 5}, headers=ceo).status_code == 409


def test_informes_de_liquidaciones_lista_y_odoo(client):
    o, ceo = _orden_con_precio(client)
    _completar(o["id"])
    hoy = dia_caracas()
    q = f"desde={hoy}&hasta={hoy}"
    liq = client.get(f"/finanzas/liquidaciones-servicio?{q}", headers=ceo).json()["filas"]
    fila = next(x for x in liq if x["orden"] == o["codigo"])
    assert fila["estado"] == "Por pagar" and fila["neto_profesional"] == 48.62 and fila["comision_base"] == 10.0 and fila["documento"] == "V-15678901"
    assert fila["iva_profesional"] == 0.0 and fila["porcentaje_comision"] == 20  # el profesional no factura IVA
    lista = client.get(f"/finanzas/lista-ordenes?{q}", headers=ceo).json()["filas"]
    assert next(x for x in lista if x["orden"] == o["codigo"])["total"] == 68.0
    odoo = client.get(f"/finanzas/exportar-odoo?{q}", headers=ceo).json()["filas"]
    mias = [x for x in odoo if x["referencia"] == o["codigo"]]
    assert {x["producto"] for x in mias} == {"AHA-TRASLADO-INSTALACION", "AHA-INSPECCION"} and mias[0]["cliente_vat"] == "V-15678901"
    # La caja no ve finanzas
    assert client.get(f"/finanzas/ordenes/{o['id']}/ficha", headers=login(client, "agente@ahahome.test")).status_code == 403


def test_factura_valida_cedula_o_rif(client):
    o, ceo = _orden_con_precio(client)
    r = client.put(f"/finanzas/ordenes/{o['id']}/factura", json={"documento": "12345", "numero": "", "control": ""}, headers=ceo)
    assert r.status_code == 422
    r = client.put(f"/finanzas/ordenes/{o['id']}/factura", json={"documento": "j-40123456-7", "numero": "00001234", "control": "00-0099"}, headers=ceo)
    assert r.status_code == 200, r.text
    assert r.json()["factura"]["numero"] == "00001234" and r.json()["cliente"]["documento"] == "J-40123456-7"


def test_odoo_recibe_solo_ordenes_completadas(client):
    """A Odoo llegan solo y exclusivamente las órdenes completadas: ni las que siguen en proceso ni las canceladas."""
    hecha, ceo = _orden_con_precio(client)
    en_proceso, _ = _orden_con_precio(client)
    cancelada, _ = _orden_con_precio(client)
    _completar(hecha["id"])
    with SessionLocal() as db:
        db.get(Orden, en_proceso["id"]).estado = "en_progreso"
        db.get(Orden, cancelada["id"]).estado = "cancelado"
        db.commit()
    hoy = dia_caracas()
    refs = {x["referencia"] for x in client.get(f"/finanzas/exportar-odoo?desde={hoy}&hasta={hoy}", headers=ceo).json()["filas"]}
    assert hecha["codigo"] in refs and en_proceso["codigo"] not in refs and cancelada["codigo"] not in refs
