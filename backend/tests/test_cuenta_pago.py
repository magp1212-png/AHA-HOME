"""Cuenta de pago del profesional: forma de pago, bancos con su código y carga desde la app con permiso de la oficina."""
from sqlalchemy import select

from app.db import SessionLocal
from app.models import Tecnico, User
from conftest import login


def _pro(client, h, n):
    r = client.post("/panel-api/registros/profesionales", json={"nombre": f"Pago Prueba {n}", "cedula": f"V-3{n}222111", "telefono": f"0416-{n}223344",
                                                                 "tienda_id": 1, "actividad": "instalador"}, headers=h).json()
    return r["tecnico_id"]


def test_bancos_forma_de_pago_y_validaciones(client):
    ceo = login(client, "ceo@ahahome.test")
    tid = _pro(client, ceo, 1)
    p = client.get(f"/profesionales/{tid}", headers=ceo).json()
    assert {"codigo": "0134", "nombre": "Banesco"} in p["catalogo"]["bancos"]
    # Solo pago móvil: con teléfono y banco queda registrada aunque no tenga cuenta
    r = client.put(f"/profesionales/{tid}", json={"cuenta": {"modalidad": "pago_movil", "pago_movil_telefono": "04141234567", "pago_movil_banco": "0102", "cedula": "V-31222111"}}, headers=ceo)
    assert r.status_code == 200, r.text
    c = r.json()["cuenta"]
    assert c["registrada"] and c["modalidad"] == "pago_movil" and c["pago_movil_banco_texto"] == "0102 · Banco de Venezuela" and c["pago_movil_telefono"] == "04141234567"
    # La cuenta debe empezar por el código del banco elegido
    mal = client.put(f"/profesionales/{tid}", json={"cuenta": {"modalidad": "cuenta", "banco": "0105", "numero": "01340000000000000001"}}, headers=ceo)
    assert mal.status_code == 422 and "0134" in mal.json()["detail"]
    # Sin elegir banco, se deduce de los 4 primeros dígitos
    r = client.put(f"/profesionales/{tid}", json={"cuenta": {"modalidad": "cuenta", "banco": "", "numero": "0134 0000 00 0000000001", "titular": "Pago Prueba"}}, headers=ceo).json()
    assert r["cuenta"]["banco"] == "0134" and r["cuenta"]["banco_texto"] == "0134 · Banesco"
    assert client.put(f"/profesionales/{tid}", json={"cuenta": {"pago_movil_telefono": "123"}}, headers=ceo).status_code == 422
    assert client.put(f"/profesionales/{tid}", json={"cuenta": {"banco": "Banco Inventado"}}, headers=ceo).status_code == 422


def test_el_profesional_carga_su_cuenta_desde_la_app_solo_con_permiso(client):
    ceo = login(client, "ceo@ahahome.test")
    tid = _pro(client, ceo, 2)
    clave = client.post(f"/panel-api/registros/profesionales/{tid}/clave-temporal", json={}, headers=ceo).json()["clave"]
    pro = {"Authorization": "Bearer " + client.post("/auth/login", json={"usuario": "04162223344", "password": clave}).json()["token"]}
    datos = {"modalidad": "pago_movil", "pago_movil_telefono": "0424-5556677", "pago_movil_banco": "0191", "cedula": "V-32222111"}
    assert client.get("/tecnico/cuenta-bancaria", headers=pro).json()["bancos"][0]["codigo"] == "0102"
    assert client.put("/tecnico/cuenta-bancaria", json=datos, headers=pro).status_code == 403  # sin permiso de la oficina
    client.put(f"/profesionales/{tid}", json={"cuenta": {"desde_app": True}}, headers=ceo)
    r = client.put("/tecnico/cuenta-bancaria", json=datos, headers=pro)
    assert r.status_code == 200 and r.json()["registrada"] and r.json()["pago_movil_banco_texto"].startswith("0191")
    cambios = client.get(f"/profesionales/{tid}", headers=ceo).json()["cambios"]
    assert any("desde la app" in x["texto"] for x in cambios)
