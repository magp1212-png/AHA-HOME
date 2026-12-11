"""1.3.9: departamentos aprobados por el CEO. Centro de control sin dinero ni marketing; Ventas sin Marketing;
Marketing, Finanzas y Contabilidad son cuentas propias con lo suyo."""
from app.db import SessionLocal
from app.deps import PERMISOS_POR_ROL
from app.migrar_permisos import CLAVE_DEPARTAMENTOS, migrar_departamentos
from app.models import Ajuste, User

from conftest import login


def _nueva(client, ceo, correo, rol):
    r = client.post("/ceo/usuarios", json={"nombre": "Prueba " + rol, "email": correo, "rol": rol}, headers=ceo)
    assert r.status_code == 200, r.text
    d = r.json()
    tok = client.post("/auth/login", json={"usuario": correo, "password": d["clave"]}).json()["token"]
    return d, {"Authorization": "Bearer " + tok}


def test_permisos_de_cada_departamento():
    sup = set(PERMISOS_POR_ROL["supervisor"])
    assert not sup & {"ver_finanzas", "ver_contabilidad", "ver_marketing", "ver_mercadeo", "ver_ventas", "diseno", "banners", "ver_tasa"}
    assert {"ver_tablero", "ver_clientes", "ver_empresas", "ver_tecnicos", "ver_ordenes", "ver_soporte"} <= sup
    assert "ver_marketing" not in PERMISOS_POR_ROL["ventas"] and "editar_ordenes" not in PERMISOS_POR_ROL["ventas"]


def test_marketing_finanzas_y_contabilidad(client):
    ceo = login(client, "ceo@ahahome.test")
    _, mk = _nueva(client, ceo, "mkt@aha-go.com", "marketing")
    assert client.get("/marketing/resumen", headers=mk).status_code == 200
    assert client.get("/admin/interfaz", headers=mk).status_code == 200
    assert client.get("/admin/banners", headers=mk).status_code == 200
    assert client.get("/panel-api/soporte/resenas", headers=mk).status_code == 200
    assert client.get("/panel-api/soporte/reportes", headers=mk).status_code == 403
    assert client.get("/finanzas/resumen", headers=mk).status_code == 403

    _, fi = _nueva(client, ceo, "fin@aha-go.com", "finanzas")
    assert client.get("/finanzas/resumen", headers=fi).status_code == 200
    assert client.get("/finanzas/cierres", headers=fi).status_code == 403  # es de Contabilidad
    assert client.put("/admin/tasa", json={"bs_por_usd": 310}, headers=fi).status_code == 200
    assert client.get("/marketing/resumen", headers=fi).status_code == 403

    _, co = _nueva(client, ceo, "conta@aha-go.com", "contabilidad")
    assert client.get("/finanzas/cierres", headers=co).status_code == 200
    assert client.get("/finanzas/resumen", headers=co).status_code == 403
    assert client.get("/admin/tasas", headers=co).status_code == 200


def test_centro_de_control_sin_dinero(client):
    sup = login(client, "supervisor@ahahome.test")
    r = client.get("/panel-api/resumen", headers=sup).json()
    assert r["cobrado_en_caja"] is None and r["tasa"] is None and r["inspecciones"]["cobradas_usd"] is None
    assert client.get("/marketing/resumen", headers=sup).status_code == 403
    assert client.put("/admin/tasa", json={"bs_por_usd": 310}, headers=sup).status_code == 403
    ceo = login(client, "ceo@ahahome.test")
    assert client.get("/panel-api/resumen", headers=ceo).json()["cobrado_en_caja"] is not None


def test_ventas_ve_registros_y_ordenes(client):
    ceo = login(client, "ceo@ahahome.test")
    _, ve = _nueva(client, ceo, "ven2@aha-go.com", "ventas")
    for t in ("clientes", "empresas", "ordenes"):
        assert client.get(f"/panel-api/tabla/{t}", headers=ve).status_code == 200
    assert client.get("/panel-api/tabla/transacciones", headers=ve).status_code == 403
    assert client.get("/marketing/trazabilidad", headers=ve).status_code == 403


def test_migracion_de_cuentas_con_permisos_propios(client):
    with SessionLocal() as db:
        db.query(Ajuste).filter(Ajuste.clave == CLAVE_DEPARTAMENTOS).delete()
        s = User(nombre="Sup viejo", email="supv@ahahome.test", telefono="04140000777", password_hash="x", rol="supervisor",
                 permisos=["ver_tablero", "ver_finanzas", "ver_marketing", "ver_soporte"])
        v = User(nombre="Ven viejo", email="venv@ahahome.test", telefono="04140000778", password_hash="x", rol="ventas",
                 permisos=["ver_ventas", "ver_marketing"])
        db.add_all([s, v]); db.commit()
        assert migrar_departamentos(db) >= 2
        db.refresh(s); db.refresh(v)
        assert s.permisos == ["ver_tablero", "ver_soporte", "ver_resenas"]
        assert v.permisos == ["ver_ventas"]
        assert migrar_departamentos(db) == 0
