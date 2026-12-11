import os
import sys
import tempfile
import pathlib

_tmp = tempfile.mkdtemp()
os.environ["AHAHOME_DATABASE_URL"] = f"sqlite:///{_tmp}/test.db"
os.environ["AHAHOME_UPLOADS_DIR"] = f"{_tmp}/uploads"
os.environ["AHAHOME_PUSH"] = "0"
os.environ["AHAHOME_EMAIL"] = "0"
os.environ["AHAHOME_PURGA"] = "0"
os.environ["AHAHOME_MONITOR"] = "0"
os.environ["AHAHOME_RESUMEN_CACHE_SEG"] = "0"  # en las pruebas los indicadores siempre se recalculan
os.environ["AHAHOME_PBKDF2_ITER"] = "1000"
os.environ["AHAHOME_CEREBRO_MODO"] = "automatico"  # las pruebas de siempre: el cerebro asigna solo
os.environ["AHAHOME_GEOCODIFICAR"] = "0"
os.environ["AHAHOME_OFERTAS"] = "0"
os.environ["AHAHOME_EXIGIR_UBICACION"] = "0"  # las pruebas de siempre: sin GPS; la regla se prueba aparte
os.environ["AHAHOME_RETIRO_QR_ORDEN"] = "1"  # las pruebas de siempre retiran con el QR de la orden (en papelera); la regla nueva se prueba aparte
os.environ["AHAHOME_CAMPANAS"] = "0"
os.environ["AHAHOME_BCV"] = "0"
os.environ["AHAHOME_CLAUDE"] = "0"  # las pruebas nunca llaman a Claude de verdad (usan un cliente falso)  # las pruebas envían las programadas a mano
os.environ["AHAHOME_RUTAS"] = "0"  # las pruebas no consultan el servidor de rutas
os.environ["AHAHOME_SOLO_EQUIPO"] = "0"  # las pruebas nunca corren en modo «solo equipo», aunque la PC lo tenga activado
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.db import Base, engine  # noqa: E402
from app.main import app  # noqa: E402
from app import config as _config  # noqa: E402
_config.SOLO_EQUIPO = False  # también si existe el archivo backend/.solo-equipo en esta computadora
import seed  # noqa: E402


@pytest.fixture()
def client():
    Base.metadata.drop_all(engine)
    seed.run()
    with TestClient(app) as c:
        yield c


def login(c, usuario, password="aha12345"):
    r = c.post("/auth/login", json={"usuario": usuario, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": "Bearer " + r.json()["token"]}


def login_pin(c, telefono, pin="1234"):
    r = c.post("/auth/login-pin", json={"telefono": telefono, "pin": pin})
    assert r.status_code == 200, r.text
    return {"Authorization": "Bearer " + r.json()["token"]}
