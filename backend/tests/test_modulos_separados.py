"""1.3.9: Marketing y Mercadeo, y Finanzas y Contabilidad, son módulos separados con su propio permiso."""
from app.db import SessionLocal
from app.migrar_permisos import CLAVE, migrar
from app.models import Ajuste, User
from app.security import hash_password

from conftest import login


def _cuenta(correo, rol, permisos):
    with SessionLocal() as db:
        db.add(User(nombre="Prueba " + correo.split("@")[0], email=correo, telefono="0414" + str(abs(hash(correo)))[:7], password_hash=hash_password("aha12345"),
                    rol=rol, permisos=permisos))
        db.commit()


def test_mercadeo_solo_ve_lo_suyo(client):
    _cuenta("merc@ahahome.test", "ventas", ["ver_ventas", "ver_mercadeo"])
    h = login(client, "merc@ahahome.test")
    r = client.get("/marketing/resumen", headers=h).json()
    assert r["ventas"] and r["franquicias"] is not None and r["modulos"] == ["ver_mercadeo"]
    assert r["captacion"] is None and r["campanas"] is None and r["satisfaccion"] is None and r["rentabilidad"] is None
    assert client.get("/marketing/trazabilidad", headers=h).status_code == 403


def test_marketing_solo_ve_lo_suyo(client):
    _cuenta("mkt@ahahome.test", "ventas", ["ver_marketing"])
    h = login(client, "mkt@ahahome.test")
    r = client.get("/marketing/resumen", headers=h).json()
    assert r["captacion"] and r["rentabilidad"] and r["ventas"] is None and r["franquicias"] is None
    assert client.get("/marketing/trazabilidad", headers=h).status_code == 200
    _cuenta("nada@ahahome.test", "ventas", ["ver_ventas"])
    assert client.get("/marketing/resumen", headers=login(client, "nada@ahahome.test")).status_code == 403


def test_finanzas_y_contabilidad(client):
    _cuenta("fin@ahahome.test", "supervisor", ["ver_finanzas", "finanzas"])
    _cuenta("conta@ahahome.test", "supervisor", ["ver_contabilidad", "contabilidad"])
    fin, conta = login(client, "fin@ahahome.test"), login(client, "conta@ahahome.test")
    # Finanzas: resumen, pagos, reclamos, por cobrar y pagar
    for ruta in ("/finanzas/tablero", "/finanzas/pagos", "/finanzas/reclamos", "/finanzas/pendientes"):
        assert client.get(ruta, headers=fin).status_code == 200, ruta
        assert client.get(ruta, headers=conta).status_code == 403, ruta
    # Contabilidad: cierre de caja; crear bancos y tipos de pago
    assert client.get("/finanzas/cierres", headers=conta).status_code == 200
    assert client.get("/finanzas/cierres", headers=fin).status_code == 403
    cuenta = {"nombre": "Banco de prueba", "categoria": "banco_nacional", "moneda": "Bs"}
    assert client.post("/finanzas/cuentas", json=cuenta, headers=fin).status_code == 403
    assert client.post("/finanzas/cuentas", json=cuenta, headers=conta).status_code in (200, 201)
    # Lo compartido: catálogo, movimientos, cuentas y tipos de pago para consultar
    for ruta in ("/finanzas/catalogo", "/finanzas/movimientos", "/finanzas/cuentas", "/finanzas/medios", "/finanzas/libro"):
        assert client.get(ruta, headers=fin).status_code == 200, ruta
        assert client.get(ruta, headers=conta).status_code == 200, ruta
    c = client.get("/finanzas/catalogo", headers=conta).json()
    assert c["puede_editar_conta"] and not c["puede_editar"]


def test_migracion_de_permisos_una_sola_vez(client):
    _cuenta("vieja@ahahome.test", "supervisor", ["ver_finanzas", "finanzas", "ver_marketing"])
    _cuenta("otra@ahahome.test", "supervisor", ["ver_tablero"])
    with SessionLocal() as db:
        a = db.get(Ajuste, CLAVE)
        if a:  # ya corrió al arrancar la app de pruebas
            db.delete(a)
            db.commit()
        assert migrar(db) == 1
        u = db.query(User).filter(User.email == "vieja@ahahome.test").one()
        assert set(u.permisos) == {"ver_finanzas", "finanzas", "ver_marketing", "ver_contabilidad", "contabilidad", "ver_mercadeo"}
        assert db.query(User).filter(User.email == "otra@ahahome.test").one().permisos == ["ver_tablero"]
        u.permisos = ["ver_finanzas"]
        db.commit()
        assert migrar(db) == 0  # no se repite
        assert db.query(User).filter(User.email == "vieja@ahahome.test").one().permisos == ["ver_finanzas"]
