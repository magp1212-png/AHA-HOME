"""Alta del profesional desde el panel: fotos de identidad en el Expediente, verificación en persona
y alta aunque falten requisitos (solo con el permiso que da el CEO, con motivo y queda anotado)."""
from sqlalchemy import select

from app.db import SessionLocal
from app.models import PerfilCambio, Tecnico, User
from conftest import login


def _nuevo(client, h, n):
    r = client.post("/panel-api/registros/profesionales", json={"nombre": f"Prueba Alta {n}", "cedula": f"V-2{n}55444", "telefono": f"0414-{n}112233",
                                                                 "tienda_id": 1, "actividad": "instalador"}, headers=h)
    assert r.status_code == 200, r.text
    return r.json()["tecnico_id"]


def test_fotos_de_identidad_y_verificacion_en_persona(client):
    ceo = login(client, "ceo@ahahome.test")
    tid = _nuevo(client, ceo, 1)
    p = client.get(f"/profesionales/{tid}", headers=ceo).json()
    assert "selfie_cedula" in p["catalogo"]["tipos_documento"]
    claves = [r["clave"] for r in p["requisitos_alta"]]
    assert {"selfie_cedula", "verificacion_facial", "huella", "cuenta"} <= set(claves)
    # Subir la foto con la cédula desde el Expediente la pone en la verificación de identidad
    r = client.post(f"/supervisor/tecnicos/{tid}/documentos", json={"tipo": "selfie_cedula", "url": "/archivos/selfie.jpg"}, headers=ceo)
    assert r.status_code == 200 and r.json()["identidad"]
    p = client.get(f"/profesionales/{tid}", headers=ceo).json()
    assert p["identidad"]["selfie_cedula"] == "/archivos/selfie.jpg" and "selfie_cedula" not in [r["clave"] for r in p["requisitos_alta"]]
    # Verificarlo en persona reemplaza el escaneo y la huella de la app
    assert client.post(f"/profesionales/{tid}/verificacion-oficina", json={"nota": "cédula original revisada"}, headers=ceo).status_code == 200
    p = client.get(f"/profesionales/{tid}", headers=ceo).json()
    claves = [r["clave"] for r in p["requisitos_alta"]]
    assert "verificacion_facial" not in claves and "huella" not in claves and p["identidad"]["resultado"] == "oficina"


def test_alta_aunque_falten_requisitos_solo_con_permiso_y_motivo(client):
    ceo = login(client, "ceo@ahahome.test")
    tid = _nuevo(client, ceo, 2)
    r = client.post(f"/supervisor/tecnicos/{tid}/alta", json={"grupo": "A"}, headers=ceo)
    d = r.json()["detail"]
    assert r.status_code == 422 and d["faltan"] and "cuenta" in d["faltan_claves"] and d["puede_forzar"] is True
    assert client.post(f"/supervisor/tecnicos/{tid}/alta", json={"grupo": "A", "forzar": True, "motivo": "x"}, headers=ceo).status_code == 422
    # El supervisor da altas pero no tiene el permiso de saltarse requisitos
    sup = login(client, "supervisor@ahahome.test")
    r = client.post(f"/supervisor/tecnicos/{tid}/alta", json={"grupo": "A"}, headers=sup)
    assert r.status_code == 422 and r.json()["detail"]["puede_forzar"] is False
    assert client.post(f"/supervisor/tecnicos/{tid}/alta", json={"grupo": "A", "forzar": True, "motivo": "prueba del piloto"}, headers=sup).status_code == 403
    r = client.post(f"/supervisor/tecnicos/{tid}/alta", json={"grupo": "A", "forzar": True, "motivo": "prueba del piloto"}, headers=ceo)
    assert r.status_code == 200, r.text and r.json().get("clave")
    p = client.get(f"/profesionales/{tid}", headers=ceo).json()
    assert p["verificado"] and p["alta_excepciones"] and p["requisitos_alta"] == []
    with SessionLocal() as db:
        assert db.scalar(select(PerfilCambio).where(PerfilCambio.tecnico_id == tid, PerfilCambio.texto.like("le dio el alta aunque faltaba%")))


def test_el_expediente_acepta_pdf_reales(client):
    ceo = login(client, "ceo@ahahome.test")
    ok = client.post("/archivos", files={"archivo": ("titulo.pdf", b"%PDF-1.4\n%prueba\n", "application/pdf")}, headers=ceo)
    assert ok.status_code == 200 and ok.json()["url"].endswith(".pdf")
    assert client.get(ok.json()["url"]).headers["content-type"].startswith("application/pdf")
    falso = client.post("/archivos", files={"archivo": ("virus.pdf", b"MZ no soy un pdf", "application/pdf")}, headers=ceo)
    assert falso.status_code == 415
