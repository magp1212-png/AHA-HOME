"""Panel: asignar a mano un técnico o conductor (con sus ayudantes) y editar los datos de una orden."""
from conftest import login
from test_flujo import nueva


def test_asignar_a_mano_y_editar_la_orden(client):
    agente = login(client, "agente@ahahome.test")
    ceo = login(client, "ceo@ahahome.test")
    o = nueva(client, agente)
    c = client.get(f"/supervisor/ordenes/{o['id']}/candidatos", headers=ceo).json()
    assert c["orden"]["se_puede"] and c["principales"] and "ayudantes" not in c  # los ayudantes no se eligen
    assert all({"conduce", "instala", "carga", "apto", "de_guardia", "equipo"} <= set(x) for x in c["principales"])
    actual = o["tecnico"]["id"] if o["tecnico"] else None
    otro = next(x for x in c["principales"] if x["id"] != actual and x["apto"] and x["equipo"])
    ajeno = next(a["id"] for x in c["principales"] if x["id"] != otro["id"] for a in x["equipo"])
    # aunque alguien mande ayudantes, salen solos los activos del equipo del profesional
    r = client.post(f"/supervisor/ordenes/{o['id']}/reasignar", json={"tecnico_id": otro["id"], "ayudantes": [ajeno], "motivo": "Lo pidió el cliente"}, headers=ceo)
    assert r.status_code == 200, r.text
    v = r.json()
    assert v["tecnico"]["id"] == otro["id"] and [a["id"] for a in v["ayudantes"]] == [a["id"] for a in otro["equipo"]]
    assert any("Asignada por" in e["nota"] and "Lo pidió el cliente" in e["nota"] for e in v["eventos"])
    # Editar datos: queda en el historial y la dirección nueva pide confirmar el pin
    r = client.put(f"/supervisor/ordenes/{o['id']}/editar", json={"direccion": "Av. Principal de Los Ruices, edif. Sol, piso 4",
                                                                    "piso": 4, "ascensor": True, "cliente_telefono": "0414-555.12.34", "motivo": "Corrección del cliente"}, headers=ceo)
    assert r.status_code == 200, r.text
    v = r.json()
    assert v["cliente"]["direccion"].startswith("Av. Principal de Los Ruices") and v["cliente"]["piso"] == 4
    assert v["cliente"]["ubicacion_confirmada"] is False
    assert any(e["nota"].startswith("Editada por") and "dirección" in e["nota"] for e in v["eventos"])
    assert client.put(f"/supervisor/ordenes/{o['id']}/editar", json={"tipo_inmueble": "castillo"}, headers=ceo).status_code == 422
    # La caja no puede
    assert client.put(f"/supervisor/ordenes/{o['id']}/editar", json={"piso": 2}, headers=agente).status_code == 403
    # Cerrada: no se edita
    client.post(f"/ordenes/{o['id']}/cancelar", json={"motivo": "Prueba"}, headers=ceo)
    assert client.put(f"/supervisor/ordenes/{o['id']}/editar", json={"piso": 2}, headers=ceo).status_code == 409


def test_ayudantes_salen_solos_con_su_equipo(client):
    """Los ayudantes de la orden son los activos del equipo del profesional; si se pausa uno, deja de salir."""
    agente = login(client, "agente@ahahome.test")
    ceo = login(client, "ceo@ahahome.test")
    o = nueva(client, agente)
    c = client.get(f"/supervisor/ordenes/{o['id']}/candidatos", headers=ceo).json()
    pro = next(x for x in c["principales"] if x["apto"] and x["equipo"])
    v = client.post(f"/supervisor/ordenes/{o['id']}/reasignar", json={"tecnico_id": pro["id"]}, headers=ceo).json()
    ayu = pro["equipo"][0]["id"]
    assert ayu in [a["id"] for a in v["ayudantes"]]
    # el técnico ya no elige ayudantes en la orden
    assert client.put(f"/tecnico/ordenes/{o['id']}/ayudantes", json={"ayudantes": []}, headers=ceo).status_code in (404, 405)
    # la oficina lo pausa: sale de la orden por salir; lo activa: vuelve
    assert client.put(f"/profesionales/{ayu}", json={"disponible": False}, headers=ceo).status_code == 200
    v = client.get(f"/supervisor/ordenes/{o['id']}/candidatos", headers=ceo).json()
    assert ayu not in v["orden"]["ayudantes"]
    assert client.put(f"/profesionales/{ayu}", json={"disponible": True}, headers=ceo).status_code == 200
    v = client.get(f"/supervisor/ordenes/{o['id']}/candidatos", headers=ceo).json()
    assert ayu in v["orden"]["ayudantes"]
