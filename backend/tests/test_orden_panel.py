"""Panel: asignar a mano un técnico o conductor (con sus ayudantes) y editar los datos de una orden."""
from conftest import login
from test_flujo import nueva


def test_asignar_a_mano_y_editar_la_orden(client):
    agente = login(client, "agente@ahahome.test")
    ceo = login(client, "ceo@ahahome.test")
    o = nueva(client, agente)
    c = client.get(f"/supervisor/ordenes/{o['id']}/candidatos", headers=ceo).json()
    assert c["orden"]["se_puede"] and c["principales"] and c["ayudantes"]
    assert all({"conduce", "instala", "carga", "apto", "de_guardia"} <= set(x) for x in c["principales"])
    actual = o["tecnico"]["id"] if o["tecnico"] else None
    otro = next(x for x in c["principales"] if x["id"] != actual and x["apto"])
    ayu = c["ayudantes"][0]["id"]
    r = client.post(f"/supervisor/ordenes/{o['id']}/reasignar", json={"tecnico_id": otro["id"], "ayudantes": [ayu], "motivo": "Lo pidió el cliente"}, headers=ceo)
    assert r.status_code == 200, r.text
    v = r.json()
    assert v["tecnico"]["id"] == otro["id"] and [a["id"] for a in v["ayudantes"]] == [ayu]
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
