"""La solicitud le llega al profesional que puede hacerla: ubicación encendida (órdenes de hoy), vehículo para la carga y cercanía a la tienda."""
import datetime as dt

from conftest import login
from test_flujo import LUNES, SOLO_TRASLADO, nueva


def _pros(**filtro):
    from app.db import SessionLocal
    from app.models import Tecnico
    db = SessionLocal()
    return db, [t for t in db.query(Tecnico).all() if not t.es_ayudante and t.verificado and all(getattr(t, k) == v for k, v in filtro.items())]


def test_orden_de_hoy_solo_a_quien_tiene_la_ubicacion_encendida(client, monkeypatch):
    from app import asignacion
    monkeypatch.setattr(asignacion, "EXIGIR_UBICACION", True)
    agente = login(client, "agente@ahahome.test")
    hoy = asignacion.hoy().isoformat()
    o = nueva(client, agente, fecha=hoy, franja="06:00-23:59", **SOLO_TRASLADO)
    assert o["tecnico"] is None  # nadie tiene la ubicación encendida
    db, pros = _pros(conduce=True, grupo=asignacion.grupo_de_guardia(asignacion.hoy()))
    elegido = pros[-1]
    elegido.comparte_ubicacion, elegido.ubicacion_en = True, asignacion.ahora_utc()
    elegido.lat_actual, elegido.lng_actual = elegido.tienda.lat, elegido.tienda.lng
    eid = elegido.id; db.commit(); db.close()
    r = client.post(f"/supervisor/ordenes/{o['id']}/reasignar", json={}, headers=login(client, "supervisor@ahahome.test"))
    assert r.status_code == 200, r.text
    assert r.json()["tecnico"]["id"] == eid


def test_carga_grande_solo_en_vehiculo_que_la_lleva(client):
    db, pros = _pros(conduce=True, grupo="A")
    assert len(pros) >= 2
    for t in pros:
        t.vehiculo_tipo = "Camioneta"
    pros[-1].vehiculo_tipo = "NPR (camión 3/4)"
    npr = pros[-1].id; db.commit(); db.close()
    o = nueva(client, login(client, "agente@ahahome.test"), fecha=LUNES, **SOLO_TRASLADO)  # nevera y comedor: carga grande
    assert o["tecnico"]["id"] == npr


def test_por_defecto_la_solicitud_le_llega_al_profesional(client, monkeypatch):
    monkeypatch.delenv("AHAHOME_CEREBRO_MODO", raising=False)
    from app import cerebro
    from app.db import SessionLocal
    with SessionLocal() as db:
        assert cerebro.modo(db) == "revision"
    o = nueva(client, login(client, "agente@ahahome.test"), fecha=LUNES, **SOLO_TRASLADO)
    assert o["estado"] == "tecnico_asignado" and o["tecnico"] and o["cerebro"]["oferta_vence"]  # tiene un plazo para aceptar o rechazar


def test_la_cercania_se_mide_hasta_la_tienda_cuando_retira_ahi():
    from types import SimpleNamespace as N
    from app import cerebro
    tienda = N(lat=10.50, lng=-66.90)
    cerca_tienda = N(lat=10.50, lng=-66.90, tienda=tienda, lat_actual=10.50, lng_actual=-66.90)
    lejos = N(lat=10.40, lng=-66.80, tienda=tienda, lat_actual=10.40, lng_actual=-66.80)
    cliente = (10.40, -66.80)
    f1 = cerebro.factores(cerca_tienda, *cliente, 0, 0, None, 0, True, salida=(tienda.lat, tienda.lng))
    f2 = cerebro.factores(lejos, *cliente, 0, 0, None, 0, True, salida=(tienda.lat, tienda.lng))
    assert f1["tiempo"] > f2["tiempo"]  # quien está junto a la tienda llega antes a retirar
    assert dt


def test_vehiculo_escrito_a_mano():
    from app.asignacion import clase_vehiculo
    assert clase_vehiculo("Camión 350") == "camion" and clase_vehiculo("NPR (camión 3/4)") == "camion"
    assert clase_vehiculo("Pick-up de batea larga") == "pickup" and clase_vehiculo("Camioneta") == "camioneta"
    assert clase_vehiculo("") == "" and clase_vehiculo("Moto") == "otro"
