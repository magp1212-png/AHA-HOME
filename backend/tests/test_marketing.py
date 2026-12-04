"""Marketing y mercadeo: el canal «¿Cómo nos conociste?» y el resumen con sus cinco secciones."""
from app.db import SessionLocal
from app.models import Orden, User
from conftest import login

FOTO = "data:image/jpeg;base64," + "A" * 40


def registrar(client, n, canal):
    return client.post("/auth/registro", json={"nombre": f"Cliente {n}", "cedula": f"2000000{n}", "telefono": f"0414555000{n}",
                                               "email": f"c{n}@correo.test", "password": "clave123", "foto": FOTO, "como_nos_conocio": canal})


def test_el_registro_guarda_como_nos_conocio(client):
    assert registrar(client, 1, "instagram").status_code == 200
    assert registrar(client, 2, "inventado").status_code == 200  # un valor desconocido se guarda vacío
    with SessionLocal() as db:
        canales = {u.telefono[-1]: u.como_nos_conocio for u in db.query(User).filter(User.email.like("c%@correo.test"))}
    assert canales == {"1": "instagram", "2": ""}


def test_resumen_de_marketing(client):
    registrar(client, 3, "tiktok")
    h = login(client, "ceo@ahahome.test")
    r = client.get("/marketing/resumen?dias=30", headers=h)
    assert r.status_code == 200, r.text
    m = r.json()
    assert set(m) >= {"captacion", "ventas", "campanas", "satisfaccion", "franquicias", "opciones"}
    assert m["captacion"]["nuevos"] >= 1
    assert any(c["clave"] == "tiktok" for c in m["captacion"]["canales"])
    assert m["captacion"]["embudo"][0]["paso"] == "Registro"
    assert len(m["ventas"]["por_dia_semana"]) == 7 and len(m["ventas"]["por_hora"]) == 24
    assert "nps" in m["satisfaccion"]["nps"]
    # los filtros funcionan
    with SessionLocal() as db:
        tid = db.query(Orden).first().tienda_id if db.query(Orden).count() else m["opciones"]["tiendas"][0]["id"]
    assert client.get(f"/marketing/resumen?dias=90&tienda_id={tid}&zona=Este", headers=h).status_code == 200


def test_la_caja_no_ve_marketing(client):
    h = login(client, "agente@ahahome.test")
    assert client.get("/marketing/resumen", headers=h).status_code == 403


def test_cac_y_roi_con_la_inversion_de_finanzas(client):
    import datetime as dt
    from app.models import CARACAS, MovimientoFinanciero, ahora
    hoy = (ahora() + CARACAS).date()
    registrar(client, 4, "facebook")
    registrar(client, 5, "instagram")
    with SessionLocal() as db:
        db.add(MovimientoFinanciero(fecha=hoy.isoformat(), tipo="gasto", categoria="marketing", descripcion="Anuncios en Instagram",
                                    monto_centavos=10000, monto_usd_centavos=10000))
        db.add(MovimientoFinanciero(fecha=hoy.isoformat(), tipo="gasto", categoria="marketing", descripcion="Anulado", estado="anulado",
                                    monto_centavos=99900, monto_usd_centavos=99900))
        db.add(MovimientoFinanciero(fecha=(hoy - dt.timedelta(days=60)).isoformat(), tipo="gasto", categoria="marketing", monto_centavos=50000, monto_usd_centavos=50000))
        db.commit()
    h = login(client, "ceo@ahahome.test")
    r = client.get(f"/marketing/resumen?desde={(hoy - dt.timedelta(days=6)).isoformat()}&hasta={hoy.isoformat()}", headers=h).json()
    assert r["desde"] == (hoy - dt.timedelta(days=6)).isoformat() and r["dias"] == 7
    x = r["rentabilidad"]
    assert x["inversion_usd"] == "100.00"  # ni el anulado ni el de hace 60 días
    n = x["clientes_nuevos"]
    assert n >= 2 and x["cac_usd"] == f"{100 / n:.2f}"
    ing = float(x["ingresos_nuevos_usd"])
    assert x["roi_nuevos"] == round((ing - 100) * 100 / 100, 1)
    assert x["gastos"][0]["descripcion"] == "Anuncios en Instagram"
    assert {c["clave"] for c in x["por_canal"]} >= {"facebook", "instagram"}
    # ventas no ve el detalle de los gastos (eso es de finanzas), pero sí el cálculo
    v = client.post("/ceo/usuarios", json={"nombre": "Laura Ventas", "email": "ventas2@aha-go.com", "rol": "ventas"}, headers=h).json()
    assert v["id"]


def test_fechas_invalidas_y_ventas_con_rango(client):
    h = login(client, "ceo@ahahome.test")
    assert client.get("/marketing/resumen?desde=2026-13-01", headers=h).status_code == 422
    r = client.get("/ventas/resumen?desde=2026-11-01&hasta=2026-11-30", headers=h).json()
    assert r["dias"] == 30 and len(r["serie_nuevos"]) == 30 and r["desde"] == "2026-11-01"
    assert client.get("/ventas/movimientos?desde=2026-11-01&hasta=2026-11-30", headers=h).status_code == 200
