"""Órdenes › Gestionar: conductor y técnico por separado en «traslado e instalación».
Cada uno hace su parte (el conductor retira y entrega; el técnico llega después, instala y cierra) y cada uno cobra lo suyo."""
from app.db import SessionLocal
from app.models import Orden, ahora

from conftest import login, login_pin
from test_finanzas_orden import _completar, _orden_con_precio
from test_flujo import INSTALACION, firmar_acta, nueva, tel_de, titulos


def para_hoy(oid):
    """La cita es hoy: así aparece en «Mi día» del profesional."""
    from app import asignacion
    with SessionLocal() as db:
        db.get(Orden, oid).fecha = asignacion.hoy().isoformat()
        db.commit()


def dividir(client, sup, o):
    """Desde el panel: deja al conductor que ya tiene y le suma un técnico instalador."""
    c = client.get(f"/supervisor/ordenes/{o['id']}/candidatos", headers=sup).json()
    assert c["orden"]["puede_dividir"] and c["orden"]["instalador_id"] is None
    inst = next(x for x in c["principales"] if x["instala"] and x["id"] != o["tecnico"]["id"])
    r = client.post(f"/supervisor/ordenes/{o['id']}/reasignar", json={"tecnico_id": o["tecnico"]["id"], "instalador_id": inst["id"]}, headers=sup)
    assert r.status_code == 200, r.text
    return r.json(), inst


def test_cada_uno_hace_su_parte(client):
    agente = login(client, "agente@ahahome.test")
    sup = login(client, "supervisor@ahahome.test")
    cliente = login(client, "maria@ahahome.test")
    o = nueva(client, agente)
    para_hoy(o["id"])
    v, inst = dividir(client, sup, o)
    assert v["division"]["fase"] == "traslado" and v["instalador"]["id"] == inst["id"]
    assert client.get(f"/supervisor/ordenes/{o['id']}/candidatos", headers=sup).json()["orden"]["instalador_id"] == inst["id"]
    conductor = login_pin(client, tel_de(o["tecnico"]["id"]))
    tecnico = login_pin(client, tel_de(inst["id"]))
    assert f"Nueva instalación {o['codigo']}" in titulos(client, tecnico)

    # El técnico ve la orden, pero espera la entrega: no puede salir ni confirmar
    h = client.get("/tecnico/hoy", headers=tecnico).json()
    mia = next(x for x in [h["orden_activa"], *h["pendientes"]] if x and x["id"] == o["id"])
    assert mia["mi_parte"] == "instalacion" and not mia["mi_turno"] and "entregue" in mia["espera"]
    assert client.post(f"/tecnico/ordenes/{o['id']}/salir", headers=tecnico).status_code == 409
    assert client.post(f"/tecnico/ordenes/{o['id']}/confirmar", headers=tecnico).status_code == 409

    # El conductor: confirma, retira con el QR, llega y entrega (no cierra el servicio)
    client.post(f"/tecnico/ordenes/{o['id']}/confirmar", headers=conductor)
    r = client.post("/tecnico/retiro", json={"qr": o["qr"]}, headers=conductor)
    assert r.json()["estado"] == "en_ruta" and r.json()["mi_parte"] == "traslado"
    r = client.post(f"/tecnico/ordenes/{o['id']}/llegada", headers=conductor).json()
    assert r["checklist_requerido"] == ["entrega_en_empaque_original", "ubicado_en_sitio"] and r["fotos_requeridas"] == ["entrega"]
    r = client.post(f"/tecnico/ordenes/{o['id']}/completar", json={"token": "123456"}, headers=conductor)
    assert r.status_code == 409 and "Cerrar mi entrega" in r.json()["detail"]
    r = client.post(f"/tecnico/ordenes/{o['id']}/entregar", headers=conductor)
    assert r.status_code == 422 and "foto_entrega" in r.json()["detail"]["faltan"]
    client.put(f"/tecnico/ordenes/{o['id']}/checklist", json={"items": {"entrega_en_empaque_original": True, "ubicado_en_sitio": True}}, headers=conductor)
    client.put(f"/tecnico/ordenes/{o['id']}/fotos", json={"fotos": {"entrega": "/archivos/e.jpg"}}, headers=conductor)
    # el conductor también cierra con el código del cliente: primero el cliente confirma el acta de la entrega
    r = client.post(f"/tecnico/ordenes/{o['id']}/entregar", json={"token": "000000"}, headers=conductor)
    assert r.status_code == 409 and "acta" in r.json()["detail"]
    v = client.get(f"/ordenes/{o['id']}", headers=cliente).json()
    assert [p["id"] for p in v["acta"]["puntos"]] == ["completo", "sin_danos"]  # acta de la entrega
    codigo = firmar_acta(client, o["id"], cliente)["cierre"]["token"]
    assert codigo and len(codigo) == 6
    r = client.post(f"/tecnico/ordenes/{o['id']}/entregar", json={"token": "999999" if codigo != "999999" else "111111"}, headers=conductor)
    assert r.status_code == 422 and "incorrecto" in r.json()["detail"]
    r = client.post(f"/tecnico/ordenes/{o['id']}/entregar", json={"token": codigo}, headers=conductor)
    assert r.status_code == 200, r.text
    assert r.json()["estado"] == "cita_confirmada" and r.json()["parte_hecha"] and r.json()["division"]["fase"] == "instalacion"
    # su parte ya terminó: sale de su día y no puede seguir
    h = client.get("/tecnico/hoy", headers=conductor).json()
    assert o["id"] not in [x["id"] for x in [h["orden_activa"], *h["pendientes"]] if x] and h["completadas"] == 1
    assert client.post(f"/tecnico/ordenes/{o['id']}/llegada", headers=conductor).status_code == 409
    assert f"{o['codigo']}: ya puedes salir a instalar" in titulos(client, tecnico)
    assert "Tu equipo fue entregado" in titulos(client, cliente)
    c = client.get(f"/ordenes/{o['id']}", headers=cliente).json()
    assert c["tecnico"]["nombre"] == inst["nombre"] and c["ayudantes"] == []
    assert all(a["estado"].startswith("Entregado") for a in c["articulos"])

    # El técnico: sale directo (sin QR), llega, instala y cierra con el código del cliente
    h = client.get("/tecnico/hoy", headers=tecnico).json()
    assert h["orden_activa"]["id"] == o["id"] and h["orden_activa"]["mi_turno"]
    assert client.post(f"/tecnico/ordenes/{o['id']}/salir", headers=tecnico).json()["estado"] == "en_ruta"
    r = client.post(f"/tecnico/ordenes/{o['id']}/llegada", headers=tecnico).json()
    assert r["estado"] == "en_progreso" and "foto_espacio_limpio" in r["faltantes_cierre"] and "foto_entrega" not in r["faltantes_cierre"]
    client.put(f"/tecnico/ordenes/{o['id']}/checklist", json={"items": INSTALACION}, headers=tecnico)
    client.put(f"/tecnico/ordenes/{o['id']}/fotos", json={"fotos": {"instalacion": "/archivos/a.jpg", "espacio_limpio": "/archivos/b.jpg"}}, headers=tecnico)
    # el cliente confirma el acta de la instalación y vuelve a ver el MISMO código de la entrega
    v = client.get(f"/ordenes/{o['id']}", headers=cliente).json()
    assert not v["acta"]["confirmada"] and "funciona" in [p["id"] for p in v["acta"]["puntos"]]
    assert client.post(f"/tecnico/ordenes/{o['id']}/completar", json={"token": codigo}, headers=tecnico).status_code == 409  # falta el acta
    assert firmar_acta(client, o["id"], cliente)["cierre"]["token"] == codigo
    r = client.post(f"/tecnico/ordenes/{o['id']}/completar", json={"token": codigo}, headers=tecnico)
    assert r.status_code == 200, r.text
    assert r.json()["estado"] == "completado"
    notas = [e["nota"] for e in client.get(f"/ordenes/{o['id']}", headers=sup).json()["eventos"]]
    assert any(n.startswith("Entrega hecha por") for n in notas) and any("Salida a instalar" in n for n in notas)


def test_cada_uno_cobra_lo_suyo(client):
    o, ceo = _orden_con_precio(client)  # combo de $58 (traslado $20 + instalación $38) más la inspección
    sup = login(client, "supervisor@ahahome.test")
    para_hoy(o["id"])
    dividir(client, sup, o)
    f = client.get(f"/finanzas/ordenes/{o['id']}/ficha", headers=ceo).json()
    por_tipo = {x["tipo"]: x for x in f["lineas"]}
    assert por_tipo["traslado"]["total"] == "20.00" and por_tipo["traslado"]["para"] == "conductor"
    assert por_tipo["instalacion"]["total"] == "38.00" and por_tipo["inspeccion"]["para"] == "instalador"
    assert f["totales"]["profesional"] == "48.62"  # la orden completa no cambia
    cond, inst = f["liquidaciones"]
    # traslado: base 17,24 − 20 % = 13,79 · instalación: base 32,76 − 20 % = 26,21 + inspección 8,62 = 34,83
    assert (cond["para"], cond["monto"], inst["para"], inst["monto"]) == ("conductor", "13.79", "instalador", "34.83")
    _completar(o["id"])
    zelle = next(m for m in client.get("/finanzas/medios", headers=ceo).json() if m["clave_caja"] == "zelle")
    pago = {"medio_id": zelle["id"], "referencia": "ZL-1", "banco": "Zelle de Onyxa", "moneda": "USD"}
    assert client.post(f"/finanzas/ordenes/{o['id']}/liquidar", json=pago, headers=ceo).status_code == 422  # ¿a quién?
    r = client.post(f"/finanzas/ordenes/{o['id']}/liquidar", json=pago | {"para": "conductor"}, headers=ceo).json()
    assert [x["estado"] for x in r["liquidaciones"]] == ["pagada", "por pagar"] and r["liquidaciones"][0]["monto"] == "13.79"
    assert client.post(f"/finanzas/ordenes/{o['id']}/liquidar", json=pago | {"para": "conductor"}, headers=ceo).status_code == 409
    r = client.post(f"/finanzas/ordenes/{o['id']}/liquidar", json=pago | {"para": "instalador", "referencia": "ZL-2"}, headers=ceo).json()
    assert r["liquidaciones"][1]["estado"] == "pagada" and r["liquidaciones"][1]["referencia"] == "ZL-2"
    gastos = [m for m in client.get("/finanzas/movimientos?tipo=gasto", headers=ceo).json() if m["orden"] == o["codigo"]]
    assert sorted(round(float(m["monto_usd"]), 2) for m in gastos) == [13.79, 34.83]
    filas = [x for x in client.get("/finanzas/liquidaciones-servicio", headers=ceo).json()["filas"] if x["orden"] == o["codigo"]]
    assert [(x["para"], x["neto_profesional"]) for x in filas] == [("conductor", 13.79), ("instalador", 34.83)]
    # el historial de cada profesional muestra solo su parte
    with SessionLocal() as db:
        x = db.get(Orden, o["id"])
        tels = (x.tecnico.user.telefono, x.instalador.user.telefono)
    for tel, monto in zip(tels, ("13.79", "34.83")):
        hist = client.get("/tecnico/historial?dias=365", headers=login_pin(client, tel)).json()
        fila = next(f for f in hist["ordenes"] if f["id"] == o["id"])
        assert fila["ganancia"]["total"] == monto and fila["ganancia"]["pagada"]


def test_reglas_al_asignar(client):
    agente = login(client, "agente@ahahome.test")
    sup = login(client, "supervisor@ahahome.test")
    o = nueva(client, agente)
    c = client.get(f"/supervisor/ordenes/{o['id']}/candidatos", headers=sup).json()
    ayudante = next(a for x in c["principales"] for a in x["equipo"])
    r = client.post(f"/supervisor/ordenes/{o['id']}/reasignar", json={"tecnico_id": o["tecnico"]["id"], "instalador_id": ayudante["id"]}, headers=sup)
    assert r.status_code == 422 and "instalador" in r.json()["detail"]
    # una orden de solo traslado no se divide
    t = nueva(client, agente, articulos=[{"tipo": "nevera", "marca": "Samsung"}], pago=None)
    inst = next(x for x in c["principales"] if x["instala"] and x["id"] != t["tecnico"]["id"])
    r = client.post(f"/supervisor/ordenes/{t['id']}/reasignar", json={"tecnico_id": t["tecnico"]["id"], "instalador_id": inst["id"]}, headers=sup)
    assert r.status_code == 422 and "traslado e instalación" in r.json()["detail"]
    # entregada: solo se cambia quién instala y el conductor sigue igual
    v, inst = dividir(client, sup, o)
    with SessionLocal() as db:
        x = db.get(Orden, o["id"])
        x.estado, x.entrega_en = "cita_confirmada", ahora()
        db.commit()
    otro = next(x for x in c["principales"] if x["instala"] and x["id"] not in (o["tecnico"]["id"], inst["id"]))
    assert client.post(f"/supervisor/ordenes/{o['id']}/reasignar", json={}, headers=sup).status_code == 422
    r = client.post(f"/supervisor/ordenes/{o['id']}/reasignar", json={"instalador_id": otro["id"]}, headers=sup)
    assert r.status_code == 200, r.text
    assert r.json()["instalador"]["id"] == otro["id"] and r.json()["tecnico"]["id"] == o["tecnico"]["id"]
    assert f"{o['codigo']} reasignada" in titulos(client, login_pin(client, tel_de(inst["id"])))
    # quitar el técnico aparte: la misma cuadrilla vuelve a hacer todo
    o2 = nueva(client, agente)
    dividir(client, sup, o2)
    r = client.post(f"/supervisor/ordenes/{o2['id']}/reasignar", json={"tecnico_id": o2["tecnico"]["id"]}, headers=sup).json()
    assert r["division"] is None and r["instalador"] is None


def test_cobro_sin_detalle_tambien_se_reparte(client):
    """Órdenes sin precio por artículo: el cobro único de «traslado e instalación» también se reparte (sin tabulación, mitad y mitad)."""
    agente = login(client, "agente@ahahome.test")
    sup = login(client, "supervisor@ahahome.test")
    o = nueva(client, agente)
    dividir(client, sup, o)
    with SessionLocal() as db:
        x = db.get(Orden, o["id"])
        for a in x.articulos:
            a.precio_instalacion_centavos, a.precio_item_id = 0, None
        x.monto_instalacion_centavos = 6000
        db.commit()
    f = client.get(f"/finanzas/ordenes/{o['id']}/ficha", headers=login(client, "ceo@ahahome.test")).json()
    assert sorted((x["tipo"], x["total"], x["para"]) for x in f["lineas"]) == [("instalacion", "30.00", "instalador"), ("traslado", "30.00", "conductor")]
    assert all(float(L["monto"]) > 0 for L in f["liquidaciones"])
