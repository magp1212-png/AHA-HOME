"""Agregar, editar y eliminar (archivar) clientes, empresas aliadas, conductores y técnicos desde el panel,
solo con el permiso que autoriza el CEO."""
from sqlalchemy import select

from app.db import SessionLocal
from app.models import Tecnico, Tienda, User
from conftest import login


def _permisos(email, permisos):
    with SessionLocal() as db:
        db.scalar(select(User).where(User.email == email)).permisos = permisos
        db.commit()


def test_cliente_se_agrega_y_se_elimina_con_motivo_y_codigo(client):
    ceo = login(client, "ceo@ahahome.test")
    r = client.post("/panel-api/registros/clientes", json={"nombre": "Ana  Prueba", "telefono": "0414-555 1234", "cedula": "12345678"}, headers=ceo)
    assert r.status_code == 200, r.text
    cid, cod = r.json()["id"], r.json()["codigo"]
    assert r.json()["ir"] == f"cliente-{cid}"
    assert client.get(f"/clientes/{cid}", headers=ceo).json()["cedula"] == "V-12.345.678"
    # Teléfono repetido y datos inválidos
    assert client.post("/panel-api/registros/clientes", json={"nombre": "Otra", "telefono": "04145551234"}, headers=ceo).status_code == 409
    assert client.post("/panel-api/registros/clientes", json={"nombre": "Otra", "telefono": "0414-1", "email": "malo"}, headers=ceo).status_code == 422
    # Eliminar: exige escribir el código y un motivo
    assert client.post(f"/panel-api/registros/clientes/{cid}/eliminar", json={"motivo": "Se registró dos veces", "confirmacion": "CLI-000000"}, headers=ceo).status_code == 422
    assert client.post(f"/panel-api/registros/clientes/{cid}/eliminar", json={"motivo": "x", "confirmacion": cod}, headers=ceo).status_code == 422
    assert client.post(f"/panel-api/registros/clientes/{cid}/eliminar", json={"motivo": "Se registró dos veces", "confirmacion": cod.lower()}, headers=ceo).status_code == 200
    # Ya no aparece ni abre su perfil, y queda archivado con el motivo
    assert all(f["id"] != cid for f in client.get("/panel-api/tabla/clientes?q=Ana Prueba", headers=ceo).json()["filas"])
    assert client.get(f"/clientes/{cid}", headers=ceo).status_code == 404
    with SessionLocal() as db:
        u = db.get(User, cid)
        assert u.eliminado_en and not u.activo and u.eliminado_motivo == "Se registró dos veces"


def test_empresa_y_profesional_se_agregan_editan_y_eliminan(client):
    ceo = login(client, "ceo@ahahome.test")
    e = client.post("/panel-api/registros/empresas", json={"nombre": "Damasco Los Ruices", "zona": "Este", "direccion": "Los Ruices", "lat": 10.49, "lng": -66.83}, headers=ceo)
    assert e.status_code == 200, e.text
    tid = e.json()["id"]
    assert client.put(f"/panel-api/registros/empresas/{tid}", json={"nombre": "Damasco Los Ruices", "zona": "Este", "direccion": "Av. Principal", "lat": 10.49, "lng": -66.83}, headers=ceo).status_code == 200
    assert client.post("/panel-api/registros/empresas", json={"nombre": "Lejos", "zona": "Este", "lat": 40.4, "lng": -3.7}, headers=ceo).status_code == 422
    p = client.post("/panel-api/registros/profesionales", json={"nombre": "Luis Nuevo", "cedula": "V-20111222", "telefono": "0412-1112233", "tienda_id": tid, "actividad": "conductor"}, headers=ceo)
    assert p.status_code == 200, p.text
    tec = p.json()["tecnico_id"]
    f = client.get(f"/profesionales/{tec}", headers=ceo).json()
    assert f["conduce"] and not f["instala"] and f["puede_eliminar"]
    assert any(x["tecnico_id"] == tec for x in client.get("/panel-api/tabla/transportistas?q=Luis Nuevo", headers=ceo).json()["filas"])
    # La empresa no se puede eliminar mientras tenga personas activas
    cod_e = e.json()["codigo"]
    r = client.post(f"/panel-api/registros/empresas/{tid}/eliminar", json={"motivo": "La tienda cerró", "confirmacion": cod_e}, headers=ceo)
    assert r.status_code == 409 and "activas" in r.json()["detail"]
    assert client.post(f"/panel-api/registros/profesionales/{tec}/eliminar", json={"motivo": "No siguió el proceso", "confirmacion": p.json()["codigo"]}, headers=ceo).status_code == 200
    assert client.get(f"/profesionales/{tec}", headers=ceo).status_code == 404
    assert client.post(f"/panel-api/registros/empresas/{tid}/eliminar", json={"motivo": "La tienda cerró", "confirmacion": cod_e}, headers=ceo).status_code == 200
    assert client.get(f"/panel-api/empresas/{tid}", headers=ceo).status_code == 404
    assert all(t["id"] != tid for t in client.get("/admin/tiendas", headers=ceo).json())
    with SessionLocal() as db:
        assert db.get(Tienda, tid).eliminada_en and db.get(Tecnico, tec).user.eliminado_en


def test_sin_autorizacion_no_se_agrega_ni_se_elimina(client):
    _permisos("supervisor@ahahome.test", ["ver_clientes", "ver_empresas", "ver_tecnicos"])
    sup = login(client, "supervisor@ahahome.test")
    assert client.post("/panel-api/registros/clientes", json={"nombre": "Sin Permiso", "telefono": "0414-9990000"}, headers=sup).status_code == 403
    assert client.post("/panel-api/registros/empresas", json={"nombre": "X tienda", "zona": "Este", "lat": 10.5, "lng": -66.8}, headers=sup).status_code == 403
    with SessionLocal() as db:
        cli = db.scalar(select(User).where(User.email == "maria@ahahome.test"))
        cid = cli.id
    assert client.post(f"/panel-api/registros/clientes/{cid}/eliminar", json={"motivo": "prueba de permiso", "confirmacion": f"CLI-{cid:06d}"}, headers=sup).status_code == 403
    # Con permiso de agregar pero sin el de eliminar
    _permisos("supervisor@ahahome.test", ["ver_clientes", "editar_clientes"])
    sup = login(client, "supervisor@ahahome.test")
    assert client.post("/panel-api/registros/clientes", json={"nombre": "Con Permiso", "telefono": "0414-9990001"}, headers=sup).status_code == 200
    assert client.get(f"/clientes/{cid}", headers=sup).json()["puede_eliminar"] is False
    assert client.post(f"/panel-api/registros/clientes/{cid}/eliminar", json={"motivo": "prueba de permiso", "confirmacion": f"CLI-{cid:06d}"}, headers=sup).status_code == 403


def test_no_se_elimina_con_ordenes_en_curso(client):
    from test_flujo import ORDEN
    ceo = login(client, "ceo@ahahome.test")
    o = client.post("/ordenes", json=ORDEN, headers=login(client, "agente@ahahome.test")).json()
    with SessionLocal() as db:
        from app.models import Orden
        orden = db.get(Orden, o["id"])
        cli = db.scalar(select(User).where(User.telefono == orden.cliente_telefono))
        tienda = orden.tienda_id
    if cli:
        r = client.post(f"/panel-api/registros/clientes/{cli.id}/eliminar", json={"motivo": "prueba de órdenes", "confirmacion": f"CLI-{cli.id:06d}"}, headers=ceo)
        assert r.status_code == 409 and "en curso" in r.json()["detail"]
    r = client.post(f"/panel-api/registros/empresas/{tienda}/eliminar", json={"motivo": "prueba de órdenes", "confirmacion": f"EMP-{tienda:06d}"}, headers=ceo)
    assert r.status_code == 409 and "en curso" in r.json()["detail"]


def test_contrasena_temporal_para_entrar_a_la_app(client):
    from app import config
    ceo = login(client, "ceo@ahahome.test")
    cid = client.post("/panel-api/registros/clientes", json={"nombre": "Cliente Piloto", "telefono": "0414-6667788"}, headers=ceo).json()["id"]
    # Creado desde el panel: no tiene contraseña y no puede entrar
    assert client.post("/auth/login", json={"usuario": "04146667788", "password": "loquesea1"}).status_code == 401
    r = client.post(f"/panel-api/registros/clientes/{cid}/clave-temporal", json={}, headers=ceo).json()
    entra = client.post("/auth/login", json={"usuario": "0414-6667788", "password": r["clave"]})
    assert entra.status_code == 200 and entra.json()["usuario"]["clave_temporal"] is True and entra.json()["usuario"]["rol"] == "cliente"
    tok = {"Authorization": "Bearer " + entra.json()["token"]}
    assert client.post("/yo/contrasena", json={"actual": r["clave"], "nueva": "MiClave2026", "repetir": "MiClave2026"}, headers=tok).status_code == 200
    assert client.post("/auth/login", json={"usuario": "04146667788", "password": "MiClave2026"}).json()["usuario"]["clave_temporal"] is False
    # El profesional también entra con teléfono y contraseña (además de su clave de 6 dígitos)
    tid = client.post("/panel-api/registros/profesionales", json={"nombre": "Pro Piloto", "cedula": "V-22333444", "telefono": "0424-1110000",
                                                                  "tienda_id": 1, "actividad": "instalador"}, headers=ceo).json()["tecnico_id"]
    r = client.post(f"/panel-api/registros/profesionales/{tid}/clave-temporal", json={}, headers=ceo).json()
    e = client.post("/auth/login", json={"usuario": "04241110000", "password": r["clave"]})
    assert e.status_code == 200 and e.json()["usuario"]["rol"] == "tecnico"
    # Sin permiso no se puede
    _permisos("supervisor@ahahome.test", ["ver_clientes"])
    assert client.post(f"/panel-api/registros/clientes/{cid}/clave-temporal", json={}, headers=login(client, "supervisor@ahahome.test")).status_code == 403


def test_verificacion_de_identidad_del_cliente(client):
    ceo = login(client, "ceo@ahahome.test")
    cid = client.post("/panel-api/registros/clientes", json={"nombre": "Cliente Identidad", "telefono": "0414-6660011", "cedula": "15111222"}, headers=ceo).json()["id"]
    p = client.get(f"/clientes/{cid}", headers=ceo).json()
    assert p["identidad"]["resultado"] == "" and p["cuenta"]["con_clave"] is False
    assert client.post(f"/panel-api/registros/clientes/{cid}/foto", json={"tipo": "foto_cedula", "url": "/archivos/ced.jpg"}, headers=ceo).status_code == 200
    assert client.post(f"/panel-api/registros/clientes/{cid}/foto", json={"tipo": "otra", "url": "/archivos/x.jpg"}, headers=ceo).status_code == 422
    assert client.post(f"/panel-api/registros/clientes/{cid}/verificacion-oficina", json={"nota": "cédula original"}, headers=ceo).status_code == 200
    client.post(f"/panel-api/registros/clientes/{cid}/clave-temporal", json={}, headers=ceo)
    p = client.get(f"/clientes/{cid}", headers=ceo).json()
    assert p["identidad"]["foto_cedula"] == "/archivos/ced.jpg" and p["identidad"]["resultado"] == "oficina" and p["identidad"]["nota"] == "cédula original"
    assert p["identidad"]["verificado_por"] and p["cuenta"]["clave_temporal"] is True and p["cedula"] == "V-15.111.222"
    # Reiniciar: la contraseña anterior deja de servir
    vieja = client.post(f"/panel-api/registros/clientes/{cid}/clave-temporal", json={}, headers=ceo).json()["clave"]
    nueva = client.post(f"/panel-api/registros/clientes/{cid}/clave-temporal", json={}, headers=ceo).json()["clave"]
    assert client.post("/auth/login", json={"usuario": "04146660011", "password": vieja}).status_code == 401
    assert client.post("/auth/login", json={"usuario": "04146660011", "password": nueva}).status_code == 200
