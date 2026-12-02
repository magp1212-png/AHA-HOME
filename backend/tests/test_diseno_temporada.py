"""Diseño de la app desde el panel: banners para el cliente o el profesional, textos de inicio y temas de temporada."""
import datetime as dt

from app.routers.interfaz import con_tema, limpiar, tema_de_hoy
from tests.conftest import login, login_pin

NAVIDAD = {"id": "navidad", "nombre": "Navidad", "desde": "2026-12-15", "hasta": "2026-12-26", "cada_ano": True, "usar_colores": True,
           "colores": {"marino": "#0F3D2E", "lima": "#E8C547", "naranja": "#C8102E"}, "decoracion": "navidad", "saludo": "¡Feliz Navidad!",
           "para": ["cliente", "tecnico"]}


def test_tema_se_activa_solo_en_sus_fechas_y_cada_ano():
    d = limpiar({"temas": [NAVIDAD]})
    assert tema_de_hoy(d, dt.date(2026, 12, 20))["id"] == "navidad"
    assert tema_de_hoy(d, dt.date(2027, 12, 20))["id"] == "navidad"  # se repite cada año
    assert tema_de_hoy(d, dt.date(2026, 12, 27)) is None
    v = con_tema(d, dt.date(2026, 12, 24))
    assert v["marca"]["colores"]["marino"] == "#0F3D2E" and v["marca"]["colores"]["fondo"] == "#F4F7FB"  # solo cambia lo que el tema trae
    assert v["tema"]["saludo"] == "¡Feliz Navidad!" and "temas" not in v
    assert con_tema(d, dt.date(2026, 11, 1))["tema"] is None


def test_tema_de_fin_de_ano_cruza_el_ano_y_gana_el_mas_corto():
    d = limpiar({"temas": [{**NAVIDAD, "id": "fiestas", "desde": "2026-12-20", "hasta": "2027-01-06", "decoracion": "fiesta"},
                           {**NAVIDAD, "id": "nuevo", "desde": "2026-12-31", "hasta": "2027-01-01", "decoracion": "ano_nuevo"}]})
    assert tema_de_hoy(d, dt.date(2028, 1, 3))["id"] == "fiestas"
    assert tema_de_hoy(d, dt.date(2027, 12, 31))["id"] == "nuevo"


def test_temas_invalidos_se_descartan():
    d = limpiar({"temas": [{**NAVIDAD, "hasta": "2026-12-01"}, {**NAVIDAD, "desde": "mañana"}, {**NAVIDAD, "decoracion": "<script>", "colores": {"marino": "rojo"}}]})
    assert len(d["temas"]) == 1 and d["temas"][0]["decoracion"] == "ninguna" and d["temas"][0]["usar_colores"] is False


def test_textos_de_inicio():
    d = limpiar({"inicio": {"cliente": {"saludo": "Felices fiestas", "aliados": False}}})
    assert d["inicio"]["cliente"]["saludo"] == "Felices fiestas" and d["inicio"]["cliente"]["aliados"] is False
    assert d["inicio"]["cliente"]["banners"] is True and d["inicio"]["tecnico"]["titulo_banners"]


def test_banners_por_perfil(client):
    sa = login(client, "superadmin@ahahome.test")
    cliente = login(client, "maria@ahahome.test")
    tecnico = login_pin(client, "04242000001")
    base = {"tipo": "aha", "titulo": "Bono navideño", "texto": "Para los profesionales", "fondo": "/archivos/arte.png"}
    pro = client.post("/admin/banners", json=base | {"para": "tecnico"}, headers=sa).json()
    todos = client.post("/admin/banners", json=base | {"titulo": "Feliz Navidad", "para": "todos"}, headers=sa).json()
    ver = lambda h: [b["titulo"] for b in client.get("/banners", headers=h).json()["aha"]]
    assert "Bono navideño" in ver(tecnico) and "Bono navideño" not in ver(cliente)
    assert "Feliz Navidad" in ver(tecnico) and "Feliz Navidad" in ver(cliente)
    assert all(t not in ver(tecnico) for t in ("Califica a tu técnico",))  # los de fábrica son del cliente
    # la app de versiones anteriores edita sin enviar «para» ni «fondo»: se conservan
    viejo = {k: v for k, v in pro.items() if k not in ("para", "fondo")}
    r = client.put(f"/admin/banners/{pro['id']}", json=viejo | {"titulo": "Bono de fin de año"}, headers=sa).json()
    assert r["para"] == "tecnico" and r["fondo"] == "/archivos/arte.png"
    assert client.post("/admin/banners", json=base | {"para": "nadie"}, headers=sa).status_code == 422
    assert client.post("/admin/banners", json=base | {"desde": "24/12/2026"}, headers=sa).status_code == 422
    assert todos["para"] == "todos"


def test_interfaz_publica_trae_el_tema(client):
    sa = login(client, "superadmin@ahahome.test")
    hoy = client.get("/admin/interfaz", headers=sa).json()["hoy"]
    tema = {**NAVIDAD, "desde": hoy, "hasta": hoy, "cada_ano": False}
    client.put("/admin/interfaz/borrador", json={"datos": {"temas": [tema]}}, headers=sa)
    assert client.get("/interfaz").json()["tema"] is None  # el borrador no llega a la app
    client.post("/admin/interfaz/publicar", json={"nota": "Navidad"}, headers=sa)
    i = client.get("/interfaz").json()
    assert i["tema"]["decoracion"] == "navidad" and i["marca"]["colores"]["lima"] == "#E8C547"
