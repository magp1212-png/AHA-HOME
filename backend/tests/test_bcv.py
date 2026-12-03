"""Tasa BCV automática: lee la portada del BCV, la guarda con su fecha valor y pide confirmar los saltos grandes."""
import datetime as dt

import pytest

from app import bcv
from app.db import SessionLocal
from app.routers.tasa import tasa_vigente
from conftest import login

# Recorte de la portada del BCV con la misma estructura que publica (recuadro del dólar y «Fecha Valor»)
PAGINA = """<html><body>
<div id="euro" class="col-sm-12 col-xs-12 "><div class="field-content"><div class="row recuadrotsmc">
<div class="col-sm-6 col-xs-6"><span> EUR </span></div><div class="col-sm-6 col-xs-6 centrado"><strong> 541,20330000 </strong></div></div></div></div>
<div id="dolar" class="col-sm-12 col-xs-12 "><div class="field-content"><div class="row recuadrotsmc">
<div class="col-sm-6 col-xs-6"><img src="/sites/default/files/usd.png"> <span> USD </span></div>
<div class="col-sm-6 col-xs-6 centrado"><strong> {tasa} </strong> </div></div></div></div>
<div class="pull-right dinpro center"> Fecha Valor: <span class="date-display-single" property="dc:date" datatype="xsd:dateTime"
 content="{fecha}T00:00:00-04:00">Viernes, 04 Diciembre  2026</span></div>
</body></html>"""


def pagina(tasa="489,55120000", fecha="2026-12-04"):
    return PAGINA.replace("{tasa}", tasa).replace("{fecha}", fecha)


def test_lee_la_portada_del_bcv():
    assert bcv.leer_pagina(pagina()) == (489.5512, "2026-12-04")
    assert bcv.leer_pagina(pagina("1.234,50000000")) == (1234.5, "2026-12-04")
    with pytest.raises(ValueError):
        bcv.leer_pagina("<html>en mantenimiento</html>")


def test_trae_la_tasa_y_no_la_repite(client):
    h = login(client, "ceo@ahahome.test")
    client.put("/admin/tasa", json={"bs_por_usd": 487.12}, headers=h)
    with SessionLocal() as db:
        r = bcv.traer(db, html=pagina())
        assert r["resultado"] == "cargada"
        t = tasa_vigente(db)
        assert (t.bs_por_usd, t.fecha, t.fuente, t.creado_por) == (489.5512, "2026-12-04", "BCV automático", None)
        assert bcv.traer(db, html=pagina())["resultado"] == "igual"
    e = client.get("/admin/tasa/automatica", headers=h).json()
    assert e["ok"] and e["ultima_fecha"] == "2026-12-04" and e["vigente"]["bs_por_usd"] == "489.55"
    hist = client.get("/admin/tasas", headers=h).json()
    assert hist[0]["por"] == "Automática" and hist[1]["por"] != "Automática"
    assert client.get("/tasa", headers=h).json()["fuente"] == "BCV automático"


def test_un_salto_grande_queda_por_confirmar(client):
    h = login(client, "ceo@ahahome.test")
    client.put("/admin/tasa", json={"bs_por_usd": 487.12}, headers=h)
    with SessionLocal() as db:
        r = bcv.traer(db, html=pagina("600,00000000"))
        assert r["resultado"] == "por_confirmar"
        assert tasa_vigente(db).bs_por_usd == 487.12  # la caja sigue con la anterior
    e = client.get("/admin/tasa/automatica", headers=h).json()
    assert e["por_confirmar"]["bs_por_usd"] == "600.00"
    assert any("Tasa BCV por confirmar" in n["titulo"] for n in client.get("/notificaciones", headers=h).json())
    assert client.post(f"/admin/tasa/{r['id']}/confirmar", headers=h).status_code == 200
    assert client.get("/tasa", headers=h).json()["bs_por_usd"] == "600.00"
    assert client.post(f"/admin/tasa/{r['id']}/descartar", headers=h).status_code == 404


def test_si_falla_no_cambia_nada_y_se_ve_el_error(client):
    h = login(client, "ceo@ahahome.test")
    client.put("/admin/tasa", json={"bs_por_usd": 487.12}, headers=h)
    with SessionLocal() as db:
        r = bcv.traer(db, html="<html>Sitio en mantenimiento</html>")
        assert not r["ok"] and "dólar" in r["texto"]
        assert tasa_vigente(db).bs_por_usd == 487.12
    e = client.get("/admin/tasa/automatica", headers=h).json()
    assert e["ok"] is False and e["error"]
    # se puede apagar y volver a encender
    assert client.put("/admin/tasa/automatica", json={"activa": False}, headers=h).json()["activa"] is False


def test_horas_de_busqueda():
    hoy = dt.datetime(2026, 12, 3)
    assert not bcv._toca(hoy.replace(hour=7, minute=59), {})
    assert bcv._toca(hoy.replace(hour=8, minute=1), {})
    assert not bcv._toca(hoy.replace(hour=9), {"rondas": ["2026-12-03 08:00"]})
    assert bcv._toca(hoy.replace(hour=16, minute=31), {"rondas": ["2026-12-03 08:00"]})


def test_la_caja_no_puede_traer_la_tasa(client):
    h = login(client, "agente@ahahome.test")
    assert client.post("/admin/tasa/traer", headers=h).status_code == 403
