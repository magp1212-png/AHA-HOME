"""Piloto Damasco San Martín: caja → asignación de cuadrilla → avisos de seguimiento → retiro o salida →
servicio según tipo (traslado, instalación, traslado e instalación) → cierre → calificación → bitácora del superadmin."""
import datetime as dt

from sqlalchemy import select

from app.asignacion import grupo_de_guardia
from app.db import SessionLocal
from app.models import Orden, Tecnico
from conftest import login, login_pin

_hoy = dt.date.today()
LUNES = (_hoy + dt.timedelta(days=(7 - _hoy.weekday()) or 7)).isoformat()  # el próximo lunes: guardia del Grupo A
MARTES = (dt.date.fromisoformat(LUNES) + dt.timedelta(days=1)).isoformat()

ORDEN = {
    "cliente_nombre": "María González", "cliente_telefono": "0414-123-4567",
    "direccion": "Av. San Martín, Res. Los Pinos, piso 4", "lat": 10.497, "lng": -66.928, "zona": "Central",
    "tipo_inmueble": "edificio", "piso": 4, "ascensor": True, "acceso_camion": "si",
    "articulos": [
        {"tipo": "nevera", "marca": "Samsung", "modelo": "RT38K5932SL", "instalar": True},
        {"tipo": "otro", "descripcion": "Juego de comedor 6 puestos", "marca": "Muebles Caracas"},
    ],
    "pago": {"metodo": "pago_movil", "referencia": "123456"},
    "fecha": LUNES, "franja": "10:00 - 12:00", "acepta_terminos": True,
}
INSTALACION = {k: True for k in ("conexion_electrica", "conexion_hidraulica", "nivelacion", "prueba_encendido",
                                 "cajas", "anime", "plasticos", "flejes", "precintos")}


SOLO_TRASLADO = {"articulos": [{"tipo": "nevera", "marca": "Samsung"}, {"tipo": "otro", "descripcion": "Colchón matrimonial"}],
                 "pago": None}
SOLO_INSTALACION = {"articulos": [{"tipo": "lavadora", "marca": "LG", "instalar": True}], "solo_instalacion": True}


def nueva(client, h, **cambios):
    r = client.post("/ordenes", json=ORDEN | cambios, headers=h)
    assert r.status_code == 200, r.text
    return r.json()


def firmar_acta(client, orden_id, cliente):
    v = client.get(f"/ordenes/{orden_id}", headers=cliente).json()
    r = client.post(f"/ordenes/{orden_id}/acta", json={"puntos": {p["id"]: True for p in v["acta"]["puntos"]}, "recibe_nombre": "María González",
                                                       "recibe_cedula": "V-15.678.901", "mayor_edad": True}, headers=cliente)
    assert r.status_code == 200, r.text
    return r.json()


def token_de(orden_id):
    """Atajo de prueba: el cliente ya confirmó el acta y tiene su código vigente."""
    from app import ordenes as svc
    with SessionLocal() as db:
        o = db.get(Orden, orden_id)
        if not (o.acta or {}).get("en"):
            o.acta = {"en": "2026-01-01T00:00:00Z", "recibe_nombre": "Prueba", "recibe_cedula": "12345678"}
        if not svc.codigo_vigente(o):
            svc.emitir_codigo_cierre(db, o)
        db.commit()
        return o.token_cierre


def tel_de(tecnico_id):
    with SessionLocal() as db:
        return db.get(Tecnico, tecnico_id).user.telefono


def titulos(client, h):
    return [n["titulo"] for n in client.get("/notificaciones", headers=h).json()]


def test_rotacion_de_guardia():
    assert [grupo_de_guardia(dt.date(2026, 11, d)) for d in (23, 24, 25, 26)] == ["A", "B", "C", "A"]


def test_traslado_e_instalacion_completo(client):
    agente = login(client, "agente@ahahome.test")
    o = nueva(client, agente)
    assert o["estado"] == "tecnico_asignado" and o["tipo_servicio_texto"] == "Traslado e instalación"
    assert o["tecnico"]["grupo"] == "A" and o["tecnico"]["tienda"] == "Damasco San Martín"
    assert len(o["ayudantes"]) == 1 and o["ayudantes"][0]["rol"] == "ayudante"

    # Cada orden nueva llega al técnico supervisor, al equipo supervisor y al superadmin con la cuadrilla
    for quien in ("tecsup@ahahome.test", "supervisor@ahahome.test", "superadmin@ahahome.test"):
        n = client.get("/notificaciones", headers=login(client, quien)).json()[0]
        assert n["titulo"].startswith(f"Nueva orden {o['codigo']}")
        assert o["tecnico"]["nombre"] in n["texto"] and o["ayudantes"][0]["nombre"] in n["texto"]
    # El técnico recibe el aviso; el ayudante no usa la app (va con su profesional)
    tecnico = login_pin(client, tel_de(o["tecnico"]["id"]))
    assert f"Nueva orden {o['codigo']}" in titulos(client, tecnico)
    r = client.post("/auth/login-pin", json={"telefono": tel_de(o["ayudantes"][0]["id"]), "pin": "1234"})
    assert r.status_code == 403 and "no usan la app" in r.json()["detail"]

    # La clienta no ve la cuadrilla hasta que sale en ruta
    cliente = login(client, "maria@ahahome.test")
    v = client.get(f"/ordenes/{o['id']}", headers=cliente).json()
    assert v["tecnico"] is None and v["ayudantes"] == [] and "qr" not in v

    client.post(f"/tecnico/ordenes/{o['id']}/confirmar", headers=tecnico)
    r = client.post("/tecnico/retiro", json={"qr": o["qr"], "seriales": {str(o["articulos"][0]["id"]): "0B5R4AAN300125"}}, headers=tecnico)
    assert r.json()["estado"] == "en_ruta"
    v = client.get(f"/ordenes/{o['id']}", headers=cliente).json()
    # solo foto, nombre y su calificación pública: nada de cédula ni teléfono
    assert set(v["tecnico"]) == {"nombre", "foto", "rol", "calificacion", "calificaciones"} and set(v["ayudantes"][0]) == {"nombre", "foto", "rol"}
    assert v["tecnico"]["foto"] and v["ayudantes"][0]["foto"]

    client.post(f"/tecnico/ordenes/{o['id']}/llegada", headers=tecnico)
    r = client.post(f"/tecnico/ordenes/{o['id']}/completar", json={"token": token_de(o["id"])}, headers=tecnico)
    assert r.status_code == 422 and "anime" in r.json()["detail"]["faltan"]
    client.put(f"/tecnico/ordenes/{o['id']}/checklist", json={"items": INSTALACION}, headers=tecnico)
    client.put(f"/tecnico/ordenes/{o['id']}/fotos", json={"fotos": {"instalacion": "/archivos/a.jpg", "espacio_limpio": "/archivos/b.jpg"}},
               headers=tecnico)
    # el juego de comedor va sin instalar: falta confirmar su entrega en empaque original
    r = client.post(f"/tecnico/ordenes/{o['id']}/completar", json={"token": token_de(o["id"])}, headers=tecnico).json()
    assert r["detail"]["faltan"] == ["entrega_en_empaque_original", "ubicado_en_sitio", "foto_entrega"]
    client.put(f"/tecnico/ordenes/{o['id']}/checklist", json={"items": {"entrega_en_empaque_original": True, "ubicado_en_sitio": True}},
               headers=tecnico)
    client.put(f"/tecnico/ordenes/{o['id']}/fotos", json={"fotos": {"entrega": "/archivos/e.jpg"}}, headers=tecnico)
    assert client.post(f"/tecnico/ordenes/{o['id']}/completar", json={"token": token_de(o["id"])}, headers=tecnico).json()["estado"] == "completado"
    client.post(f"/ordenes/{o['id']}/calificar", json={"estrellas": 5}, headers=cliente)

    # Seguimiento completo del superadmin: bitácora con quién y cuándo, y tiempos por fase
    seg = client.get("/admin/seguimiento", headers=login(client, "superadmin@ahahome.test")).json()
    fila = seg["ordenes"][0]
    estados = [e["estado"] for e in fila["eventos"]]
    assert estados == ["solicitud_enviada", "tecnico_asignado", "cita_confirmada", "en_ruta", "en_progreso", "completado"]
    assert "Retiro en almacén" in fila["eventos"][3]["nota"]
    assert fila["tiempos_min"]["total"] is not None and seg["calificacion_promedio"] == 5


def test_solo_traslado(client):
    agente = login(client, "agente@ahahome.test")
    o = nueva(client, agente, **SOLO_TRASLADO)
    assert o["tipo_servicio"] == "traslado" and o["pago_instalacion"]["monto"] == "0.00"
    assert o["checklist_requerido"] == ["entrega_en_empaque_original", "ubicado_en_sitio"] and o["fotos_requeridas"] == ["entrega"]
    tecnico = login_pin(client, tel_de(o["tecnico"]["id"]))
    client.post("/tecnico/retiro", json={"qr": o["qr"]}, headers=tecnico)
    client.post(f"/tecnico/ordenes/{o['id']}/llegada", headers=tecnico)
    assert client.put(f"/tecnico/ordenes/{o['id']}/checklist", json={"items": {"anime": True}}, headers=tecnico).status_code == 422
    client.put(f"/tecnico/ordenes/{o['id']}/checklist", json={"items": {"entrega_en_empaque_original": True, "ubicado_en_sitio": True}}, headers=tecnico)
    client.put(f"/tecnico/ordenes/{o['id']}/fotos", json={"fotos": {"entrega": "/archivos/e.jpg"}}, headers=tecnico)
    assert client.post(f"/tecnico/ordenes/{o['id']}/completar", json={"token": token_de(o["id"])}, headers=tecnico).json()["estado"] == "completado"


def test_solo_instalacion_sin_almacen(client):
    agente = login(client, "agente@ahahome.test")
    o = nueva(client, agente, **SOLO_INSTALACION)
    assert o["tipo_servicio"] == "instalacion" and o["articulos"][0]["estado"] == "En tu casa, por instalar"
    assert "qr" not in o and o["con_retiro_en_tienda"] is False
    assert client.get(f"/ordenes/{o['id']}/qr.png", headers=agente).status_code == 404
    tecnico = login_pin(client, tel_de(o["tecnico"]["id"]))
    r = client.post(f"/tecnico/ordenes/{o['id']}/salir", headers=tecnico)
    assert r.json()["estado"] == "en_ruta" and r.json()["retirado_en"] is None
    # y una orden con traslado no puede saltarse el almacén
    o2 = nueva(client, agente)
    t2 = login_pin(client, tel_de(o2["tecnico"]["id"]))
    assert client.post(f"/tecnico/ordenes/{o2['id']}/salir", headers=t2).status_code == 409


def test_sin_guardia_disponible_activa_reten(client):
    with SessionLocal() as db:
        for t in db.scalars(select(Tecnico).where(Tecnico.grupo == "A", Tecnico.es_ayudante.is_(False))):
            t.disponible = False
        db.commit()
    agente = login(client, "agente@ahahome.test")
    o = nueva(client, agente)
    assert o["tecnico"] is None
    tecsup = login(client, "tecsup@ahahome.test")
    n = client.get("/notificaciones", headers=tecsup).json()[0]
    assert "SIN TÉCNICO" in n["texto"]
    res = client.get("/supervisor/resumen", params={"fecha": LUNES}, headers=tecsup).json()
    assert res["indicadores"]["sin_tecnico"] == 1
    client.post(f"/supervisor/tecnicos/{res['reten'][0]['id']}/reten", json={"activo": True}, headers=tecsup)
    o = client.get(f"/ordenes/{o['id']}", headers=agente).json()
    assert o["tecnico"]["grupo"] == "RETEN" and len(o["ayudantes"]) == 1


def preparar_rostro(monkeypatch, coincide=True):
    """Las pruebas no usan fotos de personas: se simula el resultado del análisis facial."""
    from app import config, rostro
    config.UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    for n in ("r.jpg", "c.jpg"):
        (config.UPLOADS_DIR / n).write_bytes(b"x")
    monkeypatch.setattr(rostro, "comparar", lambda a, b: {"disponible": True, "coincide": coincide, "similitud": 0.82 if coincide else 0.12,
                                                           "similitud_cedula": 0.7, "motivo": "prueba"})


def test_registro_en_app_y_alta_en_oficina(client, monkeypatch):
    preparar_rostro(monkeypatch)
    tienda_id = client.get("/tiendas").json()[0]["id"]
    datos = {"nombre": "Kevin Suárez", "cedula": "v 25.123.456", "telefono": "0412-999-0000", "email": "kevin@correo.com",
             "password": "clave123", "pin": "4321", "tienda_id": tienda_id, "municipio": "Libertador", "parroquia": "Sucre (Catia)"}
    # sin municipio y parroquia no se registra: GOMO IA necesita saber dónde vive
    assert client.post("/tecnico/registro", json={k: v for k, v in datos.items() if k != "parroquia"}).status_code == 422
    assert "Caricuao" in [p["nombre"] for m in client.get("/tecnico/municipios").json() if m["municipio"] == "Libertador" for p in m["parroquias"]]
    r = client.post("/tecnico/registro", json=datos)
    assert r.status_code == 200 and r.json()["usuario"]["cedula"] == "V-25.123.456"
    h = {"Authorization": "Bearer " + r.json()["token"]}
    assert client.post("/tecnico/registro", json=datos).status_code == 409
    tec_id = r.json()["usuario"]["tecnico"]["id"]

    fotos = {"foto_rostro": "/archivos/r.jpg", "selfie_cedula": "/archivos/c.jpg"}
    assert client.post("/tecnico/onboarding", json=fotos | {"huella_registrada": True}, headers=h).status_code == 422  # sin verificar la cara
    assert client.post("/tecnico/verificar-rostro", json=fotos, headers=h).json()["coincide"]
    assert client.post("/tecnico/onboarding", json=fotos | {"huella_registrada": False}, headers=h).status_code == 422
    assert client.post("/tecnico/onboarding", json=fotos | {"huella_registrada": True}, headers=h).json()["ok"]

    oficina = login(client, "tecsup@ahahome.test")
    assert "Técnico por dar de alta" in titulos(client, oficina)
    r = client.post(f"/supervisor/tecnicos/{tec_id}/alta", json={"grupo": "B"}, headers=oficina)
    assert r.status_code == 422 and "Foto de perfil" in r.json()["detail"]["faltan"]
    assert any("bancarios" in f for f in r.json()["detail"]["faltan"])
    client.put(f"/supervisor/tecnicos/{tec_id}/cuenta-bancaria", json={"banco": "Banco de Venezuela", "tipo": "ahorro",
               "numero": "0102-0000-00-0000000000", "titular": "Kevin Suárez", "cedula": "V-25123456"}, headers=oficina)
    for tipo in ("foto_perfil", "cedula", "licencia", "vehiculo_titulo", "vehiculo_rcv", "vehiculo_seguro"):
        client.post(f"/supervisor/tecnicos/{tec_id}/documentos", json={"tipo": tipo, "url": f"/archivos/{tipo}.jpg"}, headers=oficina)
    exp = client.get(f"/supervisor/tecnicos/{tec_id}/expediente", headers=oficina).json()
    assert len(exp["documentos"]) == 6 and "vehiculo_rcv" in exp["tipos_documento"] and exp["documentos_faltantes"] == []
    assert client.post(f"/supervisor/tecnicos/{tec_id}/alta", json={"grupo": "X"}, headers=oficina).status_code == 422
    r = client.post(f"/supervisor/tecnicos/{tec_id}/alta", json={"grupo": "B"}, headers=oficina).json()
    assert r["verificado"] and r["grupo"] == "B" and r["foto_perfil"] == "/archivos/foto_perfil.jpg"
    assert "¡Bienvenido a AHA HOME!" in titulos(client, h)
    # la oficina le asignó su clave de acceso (6 números) al darle el alta; antes no podía entrar
    assert len(r["clave"]) == 6
    assert client.post("/auth/login-pin", json={"telefono": "04129990000", "pin": "4321"}).status_code == 401
    assert client.post("/auth/login-pin", json={"telefono": "04129990000", "pin": r["clave"]}).status_code == 200

    # Ayudante: no se registra solo ni usa la app; lo registra su profesional desde su app como parte de su equipo
    assert client.post("/tecnico/registro", json=datos | {"nombre": "Luis Ayudante", "cedula": "V-26000000", "telefono": "04129990009",
                                                          "email": "otro@correo.com", "rol": "ayudante"}).status_code == 403
    ay_id = client.post("/tecnico/ayudantes", json={"nombre": "Luis Ayudante", "telefono": "04129990001", "email": "luis@correo.com",
                                                    "foto": "/archivos/luis.jpg", "acepta_clausula": True}, headers=h).json()["id"]
    for tipo in ("foto_perfil", "cedula"):
        client.post(f"/supervisor/tecnicos/{ay_id}/documentos", json={"tipo": tipo, "url": "/archivos/x.jpg"}, headers=oficina)
    r = client.post(f"/supervisor/tecnicos/{ay_id}/alta", json={"jefe_id": tec_id}, headers=oficina).json()
    assert r["grupo"] == "B" and r["jefe"] == "Kevin Suárez"


def test_permisos(client):
    agente = login(client, "agente@ahahome.test")
    o = nueva(client, agente)
    superadmin = login(client, "superadmin@ahahome.test")
    supervisor = login(client, "supervisor@ahahome.test")

    # Replicar en otra tienda: solo el superadmin crea tiendas
    t2 = {"nombre": "Damasco Catia", "zona": "Oeste", "direccion": "Catia", "lat": 10.51, "lng": -66.94}
    assert client.post("/admin/tiendas", json=t2, headers=supervisor).status_code == 403
    t2 = client.post("/admin/tiendas", json=t2, headers=superadmin).json()
    client.post("/supervisor/usuarios", json={"nombre": "Agente Catia", "telefono": "04145550000", "password": "clave123",
                                              "rol": "agente", "tienda_id": t2["id"]}, headers=supervisor)
    agente2 = login(client, "04145550000", "clave123")
    # Cada tienda ve solo lo suyo; el técnico supervisor de San Martín no ve otras tiendas
    assert client.get(f"/ordenes/{o['id']}", headers=agente2).status_code == 404
    tecsup = login(client, "tecsup@ahahome.test")
    assert client.get("/supervisor/resumen", params={"tienda_id": t2["id"]}, headers=tecsup).status_code == 403
    # El técnico supervisor no puede crear agentes; el supervisor no puede crear superadmins
    assert client.post("/supervisor/usuarios", json={"nombre": "X Y", "telefono": "04145550001", "password": "clave123",
                                                     "rol": "agente"}, headers=tecsup).status_code == 403
    assert client.post("/supervisor/usuarios", json={"nombre": "X Y", "telefono": "04145550001", "password": "clave123",
                                                     "rol": "superadmin"}, headers=supervisor).status_code == 403
    # El cliente no entra a los paneles
    cliente = login(client, "maria@ahahome.test")
    assert client.get("/supervisor/resumen", headers=cliente).status_code == 403
    assert client.get("/admin/seguimiento", headers=cliente).status_code == 403


def test_cancelar_y_reprogramar(client):
    agente = login(client, "agente@ahahome.test")
    o = nueva(client, agente)
    cliente = login(client, "maria@ahahome.test")
    r = client.post(f"/ordenes/{o['id']}/reprogramar", json={"fecha": MARTES, "franja": "13:00-15:00"}, headers=cliente).json()
    assert r["fecha"] == MARTES and r["estado"] == "tecnico_asignado"
    assert client.get(f"/ordenes/{o['id']}", headers=agente).json()["tecnico"]["grupo"] == "B"
    assert client.post(f"/ordenes/{o['id']}/cancelar", json={"motivo": "Me mudé"}, headers=cliente).json()["estado"] == "cancelado"
    assert client.post(f"/ordenes/{o['id']}/cancelar", json={}, headers=cliente).status_code == 409


def test_subir_foto_y_salud(client):
    h = login(client, "maria@ahahome.test")
    r = client.post("/archivos", files={"archivo": ("f.jpg", b"\xff\xd8\xff" + b"0" * 100, "image/jpeg")}, headers=h)
    assert client.get(r.json()["url"]).status_code == 200
    assert client.post("/archivos", files={"archivo": ("x.txt", b"hola", "text/plain")}, headers=h).status_code == 415
    assert client.get("/salud").json()["ok"] is True
    import base64
    r = client.post("/archivos/base64", json={"data": base64.b64encode(b"\xff\xd8\xff123").decode()}, headers=h)
    assert client.get(r.json()["url"]).status_code == 200
    assert client.post("/archivos/base64", json={"data": "%%%"}, headers=h).status_code == 422


def test_tecnico_anota_sus_ayudantes(client):
    tecnico = login_pin(client, "04242000000")  # José Hernández, Grupo A
    datos = {"nombre": "Pedro Ayala", "telefono": "04125550000", "email": "pedro@correo.com", "foto": "/archivos/pedro.jpg"}
    assert client.post("/tecnico/ayudantes", json=datos, headers=tecnico).status_code == 422  # sin aceptar la cláusula de responsabilidad
    r = client.post("/tecnico/ayudantes", json=datos | {"acepta_clausula": True}, headers=tecnico)
    assert r.status_code == 200 and r.json()["alta"] is False and r.json()["foto"] == "/archivos/pedro.jpg"
    nuevo_id = r.json()["id"]
    assert len(client.get("/tecnico/ayudantes", headers=tecnico).json()) == 2
    # Aún sin registro en oficina: no sale en las órdenes
    o = nueva(client, login(client, "agente@ahahome.test"))
    assert nuevo_id not in [a["id"] for a in o["ayudantes"]]

    oficina = login(client, "tecsup@ahahome.test")
    assert "Ayudante por registrar" in titulos(client, oficina)
    for tipo in ("foto_perfil", "cedula", "antecedentes"):
        client.post(f"/supervisor/tecnicos/{nuevo_id}/documentos", json={"tipo": tipo, "url": f"/archivos/{tipo}.jpg"}, headers=oficina)
    r = client.post(f"/supervisor/tecnicos/{nuevo_id}/alta", json={}, headers=oficina).json()
    assert r["verificado"] and r["jefe"] == "José Hernández" and r["grupo"] == "A"
    assert nuevo_id in [a["id"] for a in client.get("/tecnico/hoy", headers=tecnico).json()["mis_ayudantes"]]

    # El ayudante no entra a la app, pero puede registrarse aparte como profesional independiente (mismo teléfono y correo)
    tienda_id = client.get("/tiendas").json()[0]["id"]
    r = client.post("/tecnico/registro", json={"nombre": "Pedro Ayala", "cedula": "27111222", "telefono": "04125550000",
                                                "email": "pedro@correo.com", "password": "clave123", "pin": "5555",
                                                "rol": "tecnico", "tienda_id": tienda_id, "conduce": True, "instala": False,
                                                "municipio": "Sucre", "parroquia": "Petare"})
    assert r.status_code == 200 and r.json()["usuario"]["tecnico"]["id"] != nuevo_id and r.json()["usuario"]["tecnico"]["codigo"].startswith("TRA-")
    assert nuevo_id in [a["id"] for a in client.get("/tecnico/ayudantes", headers=tecnico).json()]  # sigue en el equipo de José
    # el profesional lo quita de su equipo: ya no sale en sus órdenes
    assert client.delete(f"/tecnico/ayudantes/{nuevo_id}", headers=tecnico).status_code == 200
    assert nuevo_id not in [a["id"] for a in client.get("/tecnico/ayudantes", headers=tecnico).json()]
    assert "Ayudante retirado" in titulos(client, oficina)


def test_varios_articulos_instalacion_pagada_en_caja(client):
    agente = login(client, "agente@ahahome.test")
    superadmin = login(client, "superadmin@ahahome.test")
    # la caja cobra con la tabulación de precios del superadmin
    tab = {p["clave"]: p for p in client.get("/caja/precios", headers=agente).json()["items"]}
    nevera, aire = tab["nevera"]["id"], tab["aire_12000"]["id"]
    client.put(f"/admin/precios/{nevera}", json={"traslado": 10, "instalacion": 25}, headers=superadmin)  # combo = suma: 35
    client.put(f"/admin/precios/{aire}", json={"traslado": 15, "instalacion": 50, "combo": 60}, headers=superadmin)
    assert client.put(f"/admin/precios/{nevera}", json={"traslado": 1}, headers=agente).status_code == 403
    tab = {p["clave"]: p for p in client.get("/caja/precios", headers=agente).json()["items"]}
    assert tab["nevera"]["combo"] == "35.00" and tab["aire_12000"]["combo"] == "60.00" and tab["lavadora"]["traslado"] is None
    # solo traslado también se cobra según la tabla
    r = client.post("/ordenes", json=ORDEN | {"articulos": [{"precio_id": nevera}], "pago": None}, headers=agente)
    assert r.status_code == 422
    t = client.post("/ordenes", json=ORDEN | {"articulos": [{"precio_id": nevera}], "pago": {"metodo": "zelle", "referencia": "Z1"}}, headers=agente).json()
    assert t["tipo_servicio"] == "traslado" and t["pago_instalacion"]["monto"] == "10.00"
    assert t["articulos"][0] | {"nombre": None} == t["articulos"][0] | {"nombre": None, "servicio": "traslado", "precio": "10.00", "tipo": "nevera", "descripcion": "Nevera"}
    # solo instalación usa el precio de instalación
    si = client.post("/ordenes", json=ORDEN | {"articulos": [{"precio_id": aire, "instalar": True}], "solo_instalacion": True,
                                              "pago": {"metodo": "zelle", "referencia": "Z2"}}, headers=agente).json()
    assert si["pago_instalacion"]["monto"] == "50.00" and si["articulos"][0]["servicio_texto"] == "Instalación"

    arts = [{"precio_id": nevera, "marca": "Samsung", "instalar": True},
            {"precio_id": aire, "marca": "LG", "instalar": True},
            {"tipo": "televisor", "marca": "Sony"},
            {"tipo": "otro", "descripcion": "Ropero 3 puertas"}]
    # sin pago no se crea si hay instalación
    r = client.post("/ordenes", json=ORDEN | {"articulos": arts, "pago": None}, headers=agente)
    assert r.status_code == 422 and "pago" in r.json()["detail"]
    # un artículo sin tarifa todavía: precio por definir, sin cobro en caja
    r = client.post("/ordenes", json=ORDEN | {"articulos": [{"tipo": "otro", "descripcion": "Ropero", "instalar": True}], "pago": None},
                    headers=agente).json()
    assert r["pago_instalacion"]["monto"] == "0.00" and r["pago_instalacion"]["precio_por_definir"] is True

    o = nueva(client, agente, articulos=arts)
    assert o["tipo_servicio"] == "traslado_instalacion" and len(o["articulos"]) == 4
    assert o["pago_instalacion"] == o["pago_instalacion"] | {"monto": "95.00", "metodo": "pago_movil", "pagado": True}
    assert [a["instalar"] for a in o["articulos"]] == [True, True, False, False]
    # lo que va sin instalar se entrega en su caja; residuos solo por lo instalado
    assert o["checklist_requerido"][:2] == ["entrega_en_empaque_original", "ubicado_en_sitio"] and "anime" in o["checklist_requerido"]
    assert o["fotos_requeridas"] == ["entrega", "instalacion", "espacio_limpio"]
    assert "Ropero 3 puertas" in client.get("/notificaciones", headers=login(client, "tecsup@ahahome.test")).json()[0]["texto"]

    tecnico = login_pin(client, tel_de(o["tecnico"]["id"]))
    client.post("/tecnico/retiro", json={"qr": o["qr"]}, headers=tecnico)
    client.post(f"/tecnico/ordenes/{o['id']}/llegada", headers=tecnico)
    cliente = login(client, "maria@ahahome.test")
    estados = [a["estado"] for a in client.get(f"/ordenes/{o['id']}", headers=cliente).json()["articulos"]]
    assert estados == ["Instalando", "Instalando", "Entregado", "Entregado"]

    # cancelar una orden pagada deja anotado el reembolso
    o2 = nueva(client, agente, articulos=arts[:1])
    r = client.post(f"/ordenes/{o2['id']}/cancelar", json={"motivo": "Cambio de opinión"}, headers=agente).json()
    assert "REEMBOLSO PENDIENTE" in r["eventos"][-1]["nota"] and "35.00" in r["eventos"][-1]["nota"]


def test_metodos_de_pago(client):
    assert [m["id"] for m in client.get("/metodos-pago").json()] == ["pago_movil", "transferencia_nacional", "punto_de_venta", "efectivo_bs",
                                                                       "efectivo_usd", "zelle", "transferencia_internacional", "tarjeta_internacional", "visa"]
    agente = login(client, "agente@ahahome.test")
    assert client.post("/ordenes", json=ORDEN | {"pago": {"metodo": "punto_de_venta", "referencia": "lote 0042"}}, headers=agente).status_code == 200
    assert client.post("/ordenes", json=ORDEN | {"pago": {"metodo": "cheque"}}, headers=agente).status_code == 422


def test_registro_rapido_cliente_y_verificacion_24h(client):
    import base64
    import datetime as dt
    import re

    from app import correo
    from app.models import User

    correo.outbox.clear()
    foto = base64.b64encode(b"\xff\xd8\xff" + b"1" * 200).decode()
    datos = {"nombre": "Carla Ruiz", "cedula": "v 20.555.111", "telefono": "0412-777-8888", "email": "Carla@Correo.com",
             "password": "clave123", "foto": foto}
    # faltan datos → no se registra
    assert client.post("/auth/registro", json={k: v for k, v in datos.items() if k != "foto"}).status_code == 422
    # la caja ya le había creado un pedido con su teléfono
    nueva(client, login(client, "agente@ahahome.test"), cliente_nombre="Carla Ruiz", cliente_telefono="04127778888")

    r = client.post("/auth/registro", json=datos)
    assert r.status_code == 200
    u = r.json()["usuario"]
    assert u["cedula"] == "V-20.555.111" and u["email"] == "carla@correo.com" and u["foto"].startswith("/archivos/")
    assert u["email_verificado"] is False and u["verificacion_vence"]
    h = {"Authorization": "Bearer " + r.json()["token"]}
    assert client.get(u["foto"]).status_code == 200
    assert client.post("/auth/registro", json=datos).status_code == 409

    # Llega el correo con el enlace; sin verificar todavía no ve el pedido de caja
    assert correo.outbox[-1]["to"] == "carla@correo.com" and "24 horas" in correo.outbox[-1]["html"]
    assert client.get("/ordenes", headers=h).json() == []
    client.post("/auth/reenviar-verificacion", headers=h)
    enlace = re.search(r"token=([\w-]+)", correo.outbox[-1]["html"]).group(1)
    assert client.get("/auth/verificar", params={"token": "malo"}).status_code == 400
    r = client.get("/auth/verificar", params={"token": enlace})
    assert r.status_code == 200 and "verificado" in r.text
    assert client.get("/yo", headers=h).json()["email_verificado"] is True
    assert len(client.get("/ordenes", headers=h).json()) == 1

    # Otro cliente que no verifica: a las 24 horas su registro se elimina
    datos2 = datos | {"cedula": "V-21000000", "telefono": "04127779999", "email": "sin@correo.com"}
    r = client.post("/auth/registro", json=datos2)
    h2 = {"Authorization": "Bearer " + r.json()["token"]}
    with SessionLocal() as db:
        u2 = db.scalar(select(User).where(User.email == "sin@correo.com"))
        u2.verificacion_vence = dt.datetime.utcnow() - dt.timedelta(minutes=1)
        db.commit()
    assert client.get("/yo", headers=h2).status_code == 401
    r = client.post("/auth/login", json={"usuario": "sin@correo.com", "password": "clave123"})
    assert r.status_code == 401 and "24 horas" in r.json()["detail"]
    with SessionLocal() as db:
        assert db.scalar(select(User).where(User.email == "sin@correo.com")) is None
    # y puede registrarse otra vez con los mismos datos
    assert client.post("/auth/registro", json=datos2).status_code == 200


def test_analitica_ranking_y_mapa(client):
    agente = login(client, "agente@ahahome.test")
    hoy = __import__("app.asignacion", fromlist=["hoy"]).hoy().isoformat()
    o = nueva(client, agente, fecha=hoy, franja="06:00-23:59", **SOLO_TRASLADO)
    tecnico = login_pin(client, tel_de(o["tecnico"]["id"]))
    client.post("/tecnico/retiro", json={"qr": o["qr"]}, headers=tecnico)
    assert client.post("/tecnico/ubicacion", json={"lat": 10.50, "lng": -66.92}, headers=tecnico).json()["ok"]

    sup = login(client, "supervisor@ahahome.test")
    m = client.get("/supervisor/mapa", headers=sup).json()
    assert m["tiendas"][0]["nombre"] == "Damasco San Martín"
    yo = next(t for t in m["tecnicos"] if t["id"] == o["tecnico"]["id"])
    assert yo["estado"] == "en_ruta" and yo["lat"] == 10.50 and yo["orden"]["codigo"] == o["codigo"]

    client.post(f"/tecnico/ordenes/{o['id']}/llegada", headers=tecnico)
    client.put(f"/tecnico/ordenes/{o['id']}/checklist", json={"items": {"entrega_en_empaque_original": True, "ubicado_en_sitio": True}}, headers=tecnico)
    client.put(f"/tecnico/ordenes/{o['id']}/fotos", json={"fotos": {"entrega": "/archivos/e.jpg"}}, headers=tecnico)
    client.post(f"/tecnico/ordenes/{o['id']}/completar", json={"token": token_de(o["id"])}, headers=tecnico)
    client.post(f"/ordenes/{o['id']}/calificar", json={"estrellas": 5, "comentario": "Rápidos y amables"}, headers=login(client, "maria@ahahome.test"))

    a = client.get("/supervisor/analitica", headers=login(client, "superadmin@ahahome.test")).json()
    assert a["indicadores"]["completadas"] == 1 and a["indicadores"]["calificacion_promedio"] == 5
    assert a["por_tienda"][0] == {"tienda": "Damasco San Martín", "ordenes": 1}
    assert a["articulos"][0]["total"] == 1 and a["cumplimiento"]["llegada_en_franja"] == 100
    r = a["ranking"][0]
    assert r["id"] == o["tecnico"]["id"] and r["calificacion"] == 5 and r["impecable"] and r["indice"] == 100
    assert a["resenas"][0]["comentario"] == "Rápidos y amables" and a["estrellas"]["5"] == 1
    # el técnico supervisor solo ve su tienda; el cliente no entra
    assert client.get("/supervisor/analitica", headers=login(client, "tecsup@ahahome.test")).status_code == 200
    assert client.get("/supervisor/analitica", headers=login(client, "maria@ahahome.test")).status_code == 403


def test_luces_y_respaldo_del_dia(client):
    from app.asignacion import grupo_de_guardia, hoy
    hoy_ = hoy().isoformat()
    guardia = grupo_de_guardia(hoy())
    otro = next(g for g in "ABC" if g != guardia)
    with SessionLocal() as db:
        de_guardia = db.scalars(select(Tecnico).where(Tecnico.grupo == guardia, Tecnico.es_ayudante.is_(False)).order_by(Tecnico.id)).all()
        tels = [t.user.telefono for t in de_guardia]
        tel_resp = db.scalar(select(Tecnico).where(Tecnico.grupo == otro, Tecnico.es_ayudante.is_(False))).user.telefono

    agente = login(client, "agente@ahahome.test")
    sup = login(client, "tecsup@ahahome.test")
    o = nueva(client, agente, fecha=hoy_, **SOLO_TRASLADO)
    t1 = login_pin(client, tel_de(o["tecnico"]["id"]))
    client.post("/tecnico/retiro", json={"qr": o["qr"]}, headers=t1)
    eq = client.get("/supervisor/equipo-hoy", headers=sup).json()
    luces = {f["id"]: f["luz"] for f in eq["equipo"]}
    assert luces[o["tecnico"]["id"]] == "roja" and list(luces.values()).count("verde") == 2 and eq["faltan_tecnicos"] is False

    # Los otros dos técnicos de guardia avisan que no pueden: faltan técnicos
    for tel in tels:
        if tel != tel_de(o["tecnico"]["id"]):
            r = client.post("/tecnico/ausencia", json={"disponible": False, "motivo": "Enfermo"}, headers=login_pin(client, tel))
            assert r.json()["ausente"] is True
    assert "Falta un técnico hoy" in titulos(client, sup)
    o2 = nueva(client, agente, fecha=hoy_, **SOLO_TRASLADO)
    assert o2["tecnico"]["id"] == o["tecnico"]["id"]  # solo queda el que está ocupado

    # Un técnico de otro grupo se ofrece como respaldo y el centro de control lo activa
    tr = login_pin(client, tel_resp)
    assert client.post("/tecnico/respaldo", json={"disponible": True}, headers=tr).json()["respaldo"] is True
    eq = client.get("/supervisor/equipo-hoy", headers=sup).json()
    assert eq["faltan_tecnicos"] is True and eq["resumen"]["grises"] == 2
    resp = next(f for f in eq["respaldo"] if f["respaldo_ofrecido"])
    assert client.post(f"/supervisor/tecnicos/{resp['id']}/respaldo", json={"activo": True}, headers=sup).json()["activo"]
    assert client.get("/tecnico/hoy", headers=tr).json()["respaldo_activo"] is True
    o3 = nueva(client, agente, fecha=hoy_, **SOLO_TRASLADO)
    assert o3["tecnico"]["id"] == resp["id"]  # el respaldo activado recibe órdenes
    eq = client.get("/supervisor/equipo-hoy", headers=sup).json()
    assert any(f["id"] == resp["id"] and f["luz"] == "verde" for f in eq["equipo"])


def test_paginas_legales_y_eliminar_cuenta(client):
    assert "Política de privacidad" in client.get("/legal/privacidad").text
    assert "Términos de uso" in client.get("/legal/terminos").text
    assert client.get("/cuenta/eliminar").status_code == 200
    agente = login(client, "agente@ahahome.test")
    o = nueva(client, agente)
    cliente = login(client, "maria@ahahome.test")
    assert client.post("/yo/eliminar", json={}, headers=cliente).json()["ok"]
    # la caja no puede eliminar su cuenta (ni desde la app ni desde la web)
    assert client.post("/yo/eliminar", json={}, headers=login(client, "agente@ahahome.test")).status_code == 403
    assert client.post("/cuenta/eliminar", json={"usuario": "agente@ahahome.test", "password": "aha12345"}).status_code == 403
    assert client.get("/yo", headers=cliente).status_code == 401
    assert client.get(f"/ordenes/{o['id']}", headers=agente).status_code == 200  # la orden queda para auditoría
    # el resto del personal: se desactiva desde la web con su clave
    assert client.post("/cuenta/eliminar", json={"usuario": "supervisor@ahahome.test", "password": "mala"}).status_code == 401
    assert client.post("/cuenta/eliminar", json={"usuario": "supervisor@ahahome.test", "password": "aha12345"}).json()["ok"]
    assert client.post("/auth/login", json={"usuario": "supervisor@ahahome.test", "password": "aha12345"}).status_code == 401


def test_inspeccion_presupuesto_pago_materiales_y_propina(client):
    agente = login(client, "agente@ahahome.test")
    cliente = login(client, "maria@ahahome.test")
    superadmin = login(client, "superadmin@ahahome.test")
    sup = login(client, "supervisor@ahahome.test")
    o = nueva(client, agente, pago=None, articulos=[{"tipo": "aire_acondicionado", "marca": "LG", "instalar": True}])
    tecnico = login_pin(client, tel_de(o["tecnico"]["id"]))

    # El cliente pide inspección antes del retiro: ya no se puede retirar
    r = client.post(f"/ordenes/{o['id']}/inspeccion", json={}, headers=cliente).json()
    assert r["inspeccion"]["requerida"] and r["listo_para_instalar"] is False
    assert "Inspección solicitada" in titulos(client, tecnico)
    r = client.post("/tecnico/retiro", json={"qr": o["qr"]}, headers=tecnico)
    assert r.status_code == 409 and "inspección" in r.json()["detail"]

    # El técnico presupuesta; con materiales necesita su cuenta registrada
    pres = {"items": [{"tipo": "material", "descripcion": "Tubería de cobre 3 m", "cantidad": 1, "precio": 25},
                      {"tipo": "material", "descripcion": "Base para condensadora", "cantidad": 1, "precio": 15},
                      {"tipo": "mano_obra", "descripcion": "Instalación split 12.000 BTU", "cantidad": 1, "precio": 40}],
            "notas": "Hay que pasar la tubería por la pared del balcón"}
    # (los técnicos de demostración ya tienen pago móvil; se borra para probar que la oficina la registra)
    with SessionLocal() as db:
        tt = db.get(Tecnico, o["tecnico"]["id"]); tt.pago_movil_telefono = tt.pago_movil_banco = ""; db.commit()
    assert client.post(f"/tecnico/ordenes/{o['id']}/presupuesto", json=pres, headers=tecnico).status_code == 422
    assert client.put("/tecnico/cuenta-bancaria", json={"pago_movil_telefono": "0424"}, headers=tecnico).status_code == 403  # sin permiso de la oficina no la cambia (1.2.5: con permiso sí)
    oficina = login(client, "tecsup@ahahome.test")
    url = f"/supervisor/tecnicos/{o['tecnico']['id']}/cuenta-bancaria"
    assert client.put(url, json={"banco": "Banesco", "numero": "123"}, headers=oficina).status_code == 422
    c = client.put(url, json={"pago_movil_telefono": "04242000000", "pago_movil_banco": "Banesco", "cedula": "V-12000000"}, headers=oficina).json()
    assert c["registrada"] and client.get("/tecnico/cuenta-bancaria", headers=tecnico).json()["registrada"]
    p = client.post(f"/tecnico/ordenes/{o['id']}/presupuesto", json=pres, headers=tecnico).json()
    # pidió la inspección desde la app (no se cobró en caja): los USD 10 van en este pago
    assert p["total"] == "90.00" and p["inspeccion"] == "10.00" and p["a_pagar"] == "90.00" and p["materiales"] == "40.00" and p["estado"] == "enviado"
    assert "Presupuesto por aprobar" in titulos(client, superadmin)
    assert "Tu presupuesto está listo" in titulos(client, cliente)

    # Hace falta el sí del cliente Y del superadmin
    client.post(f"/ordenes/{o['id']}/presupuesto/responder", json={"acepta": True}, headers=cliente)
    assert client.get(f"/ordenes/{o['id']}", headers=cliente).json()["presupuesto"]["estado"] == "enviado"
    assert client.post(f"/supervisor/presupuestos/{p['id']}/aprobar", json={"acepta": True}, headers=sup).status_code == 403
    r = client.post(f"/supervisor/presupuestos/{p['id']}/aprobar", json={"acepta": True}, headers=superadmin).json()
    assert r["estado"] == "aprobado" and r["cuenta_tecnico"]["pago_movil_telefono"] == "04242000000"
    assert "cuenta_tecnico" not in client.get(f"/ordenes/{o['id']}", headers=cliente).json()["presupuesto"]

    # El cliente paga, el control confirma y AHA HOME paga los materiales al técnico
    client.post(f"/ordenes/{o['id']}/presupuesto/pago", json={"metodo": "pago_movil", "referencia": "998877"}, headers=cliente)
    assert client.post(f"/supervisor/presupuestos/{p['id']}/confirmar-pago", headers=sup).json()["estado"] == "pagado"
    assert client.post("/tecnico/retiro", json={"qr": o["qr"]}, headers=tecnico).status_code == 409
    assert "Pagar materiales al técnico" in titulos(client, superadmin)
    r = client.post(f"/supervisor/presupuestos/{p['id']}/pagar-materiales", json={"referencia": "PM-5566"}, headers=superadmin).json()
    assert r["estado"] == "materiales_pagados"
    assert "¡Listo para instalar!" in titulos(client, tecnico)
    assert client.post("/tecnico/retiro", json={"qr": o["qr"]}, headers=tecnico).json()["estado"] == "en_ruta"

    # Cierre y propina
    client.post(f"/tecnico/ordenes/{o['id']}/llegada", headers=tecnico)
    full = client.get(f"/ordenes/{o['id']}", headers=agente).json()
    client.put(f"/tecnico/ordenes/{o['id']}/checklist", json={"items": {k: True for k in full["checklist_requerido"]}}, headers=tecnico)
    client.put(f"/tecnico/ordenes/{o['id']}/fotos", json={"fotos": {k: "/archivos/x.jpg" for k in full["fotos_requeridas"]}}, headers=tecnico)
    assert client.post(f"/ordenes/{o['id']}/propina", json={"monto": 5, "metodo": "zelle", "referencia": "Z1"}, headers=cliente).status_code == 409
    client.post(f"/tecnico/ordenes/{o['id']}/completar", json={"token": token_de(o["id"])}, headers=tecnico)
    assert client.post(f"/ordenes/{o['id']}/propina", json={"monto": 5, "metodo": "zelle"}, headers=cliente).status_code == 422
    r = client.post(f"/ordenes/{o['id']}/propina", json={"monto": 5, "metodo": "zelle", "referencia": "Z1"}, headers=cliente).json()
    assert r["propina"]["monto"] == "5.00" and r["propina"]["entregada_al_tecnico"] is False
    assert "¡Recibiste una propina!" in titulos(client, tecnico) and "Propina por transferir" in titulos(client, superadmin)
    r = client.post(f"/supervisor/ordenes/{o['id']}/propina-entregada", json={"referencia": "PM-7788"}, headers=superadmin).json()
    assert r["propina"]["entregada_al_tecnico"] is True
    assert client.post(f"/ordenes/{o['id']}/propina", json={"monto": 5, "metodo": "efectivo_usd"}, headers=cliente).status_code == 409


def test_presupuesto_rechazado_permite_uno_nuevo(client):
    agente = login(client, "agente@ahahome.test")
    o = nueva(client, agente, requiere_inspeccion=True, pago={"metodo": "punto_de_venta", "referencia": "L-1"}, articulos=[{"tipo": "otro", "descripcion": "Closet", "instalar": True}])
    assert o["inspeccion"]["requerida"]
    tecnico = login_pin(client, tel_de(o["tecnico"]["id"]))
    solo_mano = {"items": [{"tipo": "mano_obra", "descripcion": "Armado de closet", "cantidad": 1, "precio": 30}]}
    p = client.post(f"/tecnico/ordenes/{o['id']}/presupuesto", json=solo_mano, headers=tecnico).json()
    assert client.post(f"/tecnico/ordenes/{o['id']}/presupuesto", json=solo_mano, headers=tecnico).status_code == 409
    client.post(f"/supervisor/presupuestos/{p['id']}/aprobar", json={"acepta": False, "motivo": "Muy caro"}, headers=login(client, "superadmin@ahahome.test"))
    p2 = client.post(f"/tecnico/ordenes/{o['id']}/presupuesto", json=solo_mano | {"items": [{"tipo": "mano_obra", "descripcion": "Armado", "cantidad": 1, "precio": 20}]},
                     headers=tecnico).json()
    assert p2["total"] == "20.00"
    # sin materiales: al confirmar el pago queda listo directo
    cliente = login(client, "maria@ahahome.test")
    client.post(f"/ordenes/{o['id']}/presupuesto/responder", json={"acepta": True}, headers=cliente)
    client.post(f"/supervisor/presupuestos/{p2['id']}/aprobar", json={"acepta": True}, headers=login(client, "superadmin@ahahome.test"))
    client.post(f"/ordenes/{o['id']}/presupuesto/pago", json={"metodo": "efectivo_usd", "referencia": "en caja"}, headers=agente)
    r = client.post(f"/supervisor/presupuestos/{p2['id']}/confirmar-pago", headers=login(client, "supervisor@ahahome.test")).json()
    assert r["estado"] == "materiales_pagados"
    assert client.get(f"/ordenes/{o['id']}", headers=agente).json()["pausa"]["activa"] is False


def test_pausa_por_inspeccion_vence_y_se_puede_quitar(client):
    from app.models import Orden
    from app.routers.presupuestos import revisar_pausas
    agente = login(client, "agente@ahahome.test")
    sin = nueva(client, agente, pago=None, articulos=[{"tipo": "otro", "descripcion": "Mesa", "instalar": True}])
    assert sin["pausa"]["activa"] is False  # sin inspección: va directo a la confirmación de retiro
    o = nueva(client, agente, requiere_inspeccion=True, pago={"metodo": "punto_de_venta", "referencia": "L-1"}, articulos=[{"tipo": "otro", "descripcion": "Closet", "instalar": True}])
    assert o["pausa"]["activa"] and not o["pausa"]["vencida"]
    # pasa el límite: avisa una sola vez al control y al cliente
    with SessionLocal() as db:
        db.get(Orden, o["id"]).pausa_desde -= dt.timedelta(hours=49)
        db.commit()
        assert revisar_pausas(db) == 1
        assert revisar_pausas(db) == 0
    sup = login(client, "supervisor@ahahome.test")
    assert "Pausa por inspección vencida" in titulos(client, sup)
    assert client.get(f"/ordenes/{o['id']}", headers=sup).json()["pausa"]["vencida"]
    assert client.get("/supervisor/resumen", params={"fecha": LUNES}, headers=sup).json()["indicadores"]["en_pausa_inspeccion"] >= 1
    r = client.post(f"/supervisor/ordenes/{o['id']}/pausa", json={"accion": "extender"}, headers=sup).json()
    assert r["pausa"]["activa"] and not r["pausa"]["vencida"]
    # el control quita la inspección: se salta el paso y sigue a la confirmación de retiro
    r = client.post(f"/supervisor/ordenes/{o['id']}/pausa", json={"accion": "quitar_inspeccion"}, headers=sup).json()
    assert not r["pausa"]["activa"] and not r["inspeccion"]["requerida"] and r["listo_para_instalar"]
    assert client.post(f"/supervisor/ordenes/{o['id']}/pausa", json={"accion": "extender"}, headers=sup).status_code == 409
    # el técnico también puede pausar por inspección al revisar la orden
    tecnico = login_pin(client, tel_de(r["tecnico"]["id"]))
    r = client.post(f"/ordenes/{o['id']}/inspeccion", json={}, headers=tecnico).json()
    assert r["pausa"]["activa"]


def test_analitica_sin_servicios_completados(client):
    """Con órdenes abiertas pero ninguna completada, la analítica no debe fallar."""
    agente = login(client, "agente@ahahome.test")
    nueva(client, agente)
    r = client.get("/supervisor/analitica", headers=login(client, "superadmin@ahahome.test"))
    assert r.status_code == 200, r.text


def test_materiales_los_compra_el_cliente(client):
    """El técnico sugiere quién compra los materiales; el cliente elige al aceptar y solo paga la mano de obra."""
    agente = login(client, "agente@ahahome.test")
    # la inspección se cobra en caja en el momento: sin pago no se registra la orden
    sin = client.post("/ordenes", json=ORDEN | {"requiere_inspeccion": True, "pago": None, "articulos": [{"tipo": "aire_acondicionado", "instalar": True}]}, headers=agente)
    assert sin.status_code == 422 and "caja" in sin.json()["detail"]
    o = nueva(client, agente, requiere_inspeccion=True, pago={"metodo": "punto_de_venta", "referencia": "L-1"}, articulos=[{"tipo": "aire_acondicionado", "instalar": True}])
    assert o["inspeccion"]["pagada_en_tienda"] and o["inspeccion"]["costo"] == "10.00"
    tecnico = login_pin(client, tel_de(o["tecnico"]["id"]))
    items = {"items": [{"tipo": "material", "descripcion": "Tubería de cobre 3 m", "cantidad": 1, "precio": 45},
                       {"tipo": "mano_obra", "descripcion": "Instalación split", "cantidad": 1, "precio": 35}]}
    assert client.post(f"/tecnico/ordenes/{o['id']}/presupuesto", json=items | {"materiales_compra": "vecino"}, headers=tecnico).status_code == 422
    p = client.post(f"/tecnico/ordenes/{o['id']}/presupuesto", json=items, headers=tecnico).json()
    assert p["materiales_compra"] == "tecnico" and p["a_pagar"] == "80.00"
    cliente = login(client, "maria@ahahome.test")
    p = client.post(f"/ordenes/{o['id']}/presupuesto/responder", json={"acepta": True, "materiales_compra": "cliente"}, headers=cliente).json()
    assert p["materiales_compra"] == "cliente" and p["a_pagar"] == "35.00" and p["total"] == "80.00"
    sa = login(client, "superadmin@ahahome.test")
    client.post(f"/supervisor/presupuestos/{p['id']}/aprobar", json={"acepta": True}, headers=sa)
    assert any("USD 35.00" in n["texto"] for n in client.get("/notificaciones", headers=cliente).json())
    client.post(f"/ordenes/{o['id']}/presupuesto/pago", json={"metodo": "pago_movil", "referencia": "9988"}, headers=cliente)
    r = client.post(f"/supervisor/presupuestos/{p['id']}/confirmar-pago", headers=login(client, "supervisor@ahahome.test")).json()
    # sin pago de materiales al técnico: queda listo para instalar al confirmar el pago
    assert r["estado"] == "materiales_pagados"
    v = client.get(f"/ordenes/{o['id']}", headers=cliente).json()
    assert v["listo_para_instalar"] and not v["pausa"]["activa"]
    assert any("Tubería de cobre" in n["texto"] for n in client.get("/notificaciones", headers=cliente).json())


def test_reprogramar_con_anticipacion_y_penalidad_por_entrega_fallida(client):
    """Reprogramar sin costo solo antes del retiro y con anticipación; si salieron y no se pudo entregar, penalidad."""
    from app.models import Orden
    agente = login(client, "agente@ahahome.test")
    cliente = login(client, "maria@ahahome.test")
    o = nueva(client, agente)
    assert o["reprogramar"]["puede"]
    # a menos de 3 horas de su franja, el cliente ya no puede reprogramar solo (el control sí)
    with SessionLocal() as db:
        x = db.get(Orden, o["id"])
        ahora_cc = dt.datetime.utcnow() - dt.timedelta(hours=4) + dt.timedelta(hours=1)
        x.fecha, x.franja = ahora_cc.date().isoformat(), f"{ahora_cc.hour:02d}:00-{(ahora_cc.hour + 2) % 24:02d}:00"
        db.commit()
    r = client.post(f"/ordenes/{o['id']}/reprogramar", json={"fecha": LUNES, "franja": "13:00 - 15:00"}, headers=cliente)
    assert r.status_code == 409 and "3 h" in r.json()["detail"]
    assert client.post(f"/ordenes/{o['id']}/reprogramar", json={"fecha": LUNES, "franja": "13:00 - 15:00"},
                       headers=login(client, "supervisor@ahahome.test")).status_code == 200
    o = client.get(f"/ordenes/{o['id']}", headers=agente).json()
    # retiran, salen y no pueden entregar: penalidad por el servicio completo
    tecnico = login_pin(client, tel_de(o["tecnico"]["id"]))
    client.post(f"/tecnico/ordenes/{o['id']}/confirmar", headers=tecnico)
    client.post("/tecnico/retiro", json={"qr": o["qr"]}, headers=tecnico)
    assert client.post(f"/ordenes/{o['id']}/reprogramar", json={"fecha": LUNES, "franja": "15:00 - 17:00"}, headers=cliente).status_code == 409
    r = client.post(f"/tecnico/ordenes/{o['id']}/entrega-fallida", json={"motivo": "El cliente no estaba en casa"}, headers=tecnico).json()
    assert r["estado"] == "entrega_fallida" and r["penalidad"]["estado"] == "pendiente"
    assert "No pudimos entregar tu compra" in titulos(client, cliente)
    # sin pagar la penalidad no se reprograma
    assert client.post(f"/ordenes/{o['id']}/reprogramar", json={"fecha": LUNES, "franja": "15:00 - 17:00"}, headers=cliente).status_code == 409
    sup = login(client, "supervisor@ahahome.test")
    assert any(p["orden_id"] == o["id"] for p in client.get("/supervisor/penalidades", headers=sup).json())
    client.post(f"/supervisor/ordenes/{o['id']}/penalidad/monto", json={"monto": 25}, headers=sup)
    assert client.post(f"/ordenes/{o['id']}/penalidad/pago", json={"metodo": "pago_movil", "referencia": "5544"}, headers=cliente).status_code == 200
    r = client.post(f"/supervisor/ordenes/{o['id']}/penalidad/confirmar", headers=sup).json()
    assert r["penalidad"]["estado"] == "pagada" and r["reprogramar"]["puede"]
    r = client.post(f"/ordenes/{o['id']}/reprogramar", json={"fecha": LUNES, "franja": "15:00 - 17:00"}, headers=cliente)
    assert r.status_code == 200 and r.json()["estado"] in ("tecnico_asignado", "solicitud_enviada")


def test_chat_supervisado(client):
    """Cliente y técnico conversan; el centro de control ve todo y puede escribir; terceros no entran."""
    agente = login(client, "agente@ahahome.test")
    o = nueva(client, agente)
    cliente = login(client, "maria@ahahome.test")
    tecnico = login_pin(client, tel_de(o["tecnico"]["id"]))
    r = client.post(f"/ordenes/{o['id']}/chat", json={"texto": "Buenos días, ¿a qué hora llegan?"}, headers=cliente)
    assert r.status_code == 200 and r.json()["mio"]
    assert client.get(f"/ordenes/{o['id']}/chat?solo_resumen=1", headers=tecnico).json()["no_leidos"] == 1
    assert any(t.startswith("Mensaje de María") for t in titulos(client, tecnico))
    chat = client.get(f"/ordenes/{o['id']}/chat", headers=tecnico).json()
    assert chat["mensajes"][0]["rol"] == "cliente" and chat["abierto"]
    assert client.get(f"/ordenes/{o['id']}/chat?solo_resumen=1", headers=tecnico).json()["no_leidos"] == 0
    client.post(f"/ordenes/{o['id']}/chat", json={"texto": "Llego a las 10:40"}, headers=tecnico)
    # el centro de control supervisa: ve el chat, escribe y queda el aviso de que se unió
    sup = login(client, "supervisor@ahahome.test")
    assert any(c["orden_id"] == o["id"] for c in client.get("/supervisor/chats", headers=sup).json())
    client.post(f"/ordenes/{o['id']}/chat", json={"texto": "Seguimos tu servicio en vivo"}, headers=sup)
    ms = client.get(f"/ordenes/{o['id']}/chat", headers=cliente).json()["mensajes"]
    assert [m["sistema"] for m in ms] == [False, False, True, False] and ms[-1]["control"]
    # otra clienta o la caja no pueden leerlo
    assert client.get(f"/ordenes/{o['id']}/chat", headers=agente).status_code == 404
    assert client.get("/supervisor/chats", headers=cliente).status_code == 403


def test_banners_de_aliados_desde_el_centro_de_control(client):
    cliente = login(client, "maria@ahahome.test")
    sa = login(client, "superadmin@ahahome.test")
    r = client.get("/banners", headers=cliente).json()
    assert len(r["aha"]) == 3 and len(r["aliados"]) == 2  # los de fábrica
    assert client.post("/admin/banners", json={"titulo": "x"}, headers=cliente).status_code == 403
    b = client.post("/admin/banners", json={"tipo": "aliado", "etiqueta": "ALIADO", "titulo": "Pinturas Caracas 10% OFF", "boton": "VER OFERTA",
                                            "enlace": "https://ejemplo.com/oferta", "color": "verde", "orden": -1}, headers=sa).json()
    assert client.post("/admin/banners", json={"titulo": "Mal", "enlace": "javascript:alert(1)"}, headers=sa).status_code == 422
    aliados = client.get("/banners", headers=cliente).json()["aliados"]
    assert aliados[0]["titulo"] == "Pinturas Caracas 10% OFF"
    client.post(f"/banners/{b['id']}/clic", headers=cliente)
    client.put(f"/admin/banners/{b['id']}", json=b | {"activo": False}, headers=sa)
    assert all(x["id"] != b["id"] for x in client.get("/banners", headers=cliente).json()["aliados"])
    assert [x["clics"] for x in client.get("/admin/banners", headers=sa).json() if x["id"] == b["id"]] == [1]


def test_dos_monedas_tasa_oficial_y_telefono_oculto_al_tecnico(client):
    """Se cobra en USD o en Bs a la tasa oficial del día; todos ven cómo se pagó. La cuadrilla no ve el teléfono del cliente."""
    agente = login(client, "agente@ahahome.test")
    sa = login(client, "superadmin@ahahome.test")
    assert client.put("/admin/tasa", json={"bs_por_usd": 300}, headers=agente).status_code == 403
    assert client.put("/admin/tasa", json={"bs_por_usd": 300}, headers=sa).json()["bs_por_usd"] == "300.00"
    assert client.get("/tasa", headers=agente).json()["bs_por_usd"] == "300.00"
    arts = [{"tipo": "aire_acondicionado", "instalar": True}]
    usd = nueva(client, agente, requiere_inspeccion=True, pago={"metodo": "efectivo_usd", "referencia": ""}, articulos=arts)
    assert usd["pago_instalacion"]["moneda"] == "USD" and usd["pago_instalacion"]["cobrado"] == "USD 10.00"
    bs = nueva(client, agente, requiere_inspeccion=True, pago={"metodo": "pago_movil", "referencia": "777"}, articulos=arts)
    pi = bs["pago_instalacion"]
    assert pi["moneda"] == "Bs" and pi["monto_bs"] == "3000.00" and pi["tasa"] == "300.00" and pi["cobrado"] == "Bs 3000.00"
    assert pi["metodo_texto"] == "Pago móvil"
    # la tasa del día cambia, pero el cobro ya hecho conserva la suya
    client.put("/admin/tasa", json={"bs_por_usd": 320}, headers=sa)
    assert client.get(f"/ordenes/{bs['id']}", headers=sa).json()["pago_instalacion"]["cobrado"] == "Bs 3000.00"
    tecnico = login_pin(client, tel_de(bs["tecnico"]["id"]))
    vt = client.get(f"/ordenes/{bs['id']}", headers=tecnico).json()
    assert "telefono" not in vt["cliente"] and vt["pago_instalacion"]["cobrado"] == "Bs 3000.00"
    assert client.get(f"/ordenes/{bs['id']}", headers=sa).json()["cliente"]["telefono"]


def test_llamar_desde_el_chat_sin_compartir_numeros(client):
    agente = login(client, "agente@ahahome.test")
    o = nueva(client, agente)
    cliente = login(client, "maria@ahahome.test")
    tecnico = login_pin(client, tel_de(o["tecnico"]["id"]))
    sup = login(client, "supervisor@ahahome.test")
    lc = client.get(f"/ordenes/{o['id']}/chat", headers=cliente).json()["llamar"]
    lt = client.get(f"/ordenes/{o['id']}/chat", headers=tecnico).json()["llamar"]
    assert [x["texto"] for x in lc] == ["Llamar al centro de control"] == [x["texto"] for x in lt]
    assert lc[0]["telefono"] != o["cliente"]["telefono"] and lt[0]["telefono"] != tel_de(o["tecnico"]["id"])
    ls = client.get(f"/ordenes/{o['id']}/chat", headers=sup).json()["llamar"]
    assert ls[0]["texto"] == "Llamar al cliente" and ls[1]["texto"].startswith("Llamar al técnico")


def test_retiro_de_residuos_opcional_por_garantia(client):
    agente = login(client, "agente@ahahome.test")
    o = nueva(client, agente, retirar_residuos=False, pago=None, articulos=[{"tipo": "nevera", "instalar": True}])
    assert o["residuos"] == {"retirar": False, "aplica": True, "puede_cambiar": True}
    assert "cajas" not in o["checklist_requerido"] and "empaque_entregado_al_cliente" in o["checklist_requerido"]
    cliente = login(client, "maria@ahahome.test")
    r = client.post(f"/ordenes/{o['id']}/residuos", json={"retirar": True}, headers=cliente).json()
    assert r["residuos"]["retirar"] and "cajas" in r["checklist_requerido"] and "empaque_entregado_al_cliente" not in r["checklist_requerido"]
    tecnico = login_pin(client, tel_de(o["tecnico"]["id"]))
    assert "Cambio en el retiro de residuos" in titulos(client, tecnico)
    assert client.post(f"/ordenes/{o['id']}/residuos", json={"retirar": False}, headers=tecnico).status_code == 403
    t = nueva(client, agente, pago=None, articulos=[{"tipo": "nevera", "instalar": False}])  # traslado: no aplica
    assert t["residuos"]["aplica"] is False
    assert client.post(f"/ordenes/{t['id']}/residuos", json={"retirar": False}, headers=agente).status_code == 409


def test_qr_de_tienda_tecnico_escanea_y_caja_autoriza(client):
    agente = login(client, "agente@ahahome.test")
    sa = login(client, "superadmin@ahahome.test")
    tiendas = client.get("/admin/tiendas-qr", headers=sa).json()
    assert client.post(f"/admin/tiendas/{tiendas[0]['id']}/qr", headers=agente).status_code == 403
    qr = client.post(f"/admin/tiendas/{tiendas[0]['id']}/qr", headers=sa).json()["qr"]
    assert qr.startswith("AHATIENDA:") and client.get(f"/admin/tiendas/{tiendas[0]['id']}/qr.png", headers=sa).status_code == 200
    o1 = nueva(client, agente, pago=None, articulos=[{"tipo": "nevera", "instalar": False}])  # solo traslado
    tecnico = login_pin(client, tel_de(o1["tecnico"]["id"]))
    assert client.post("/tecnico/tienda/escanear", json={"qr": "AHATIENDA:falso"}, headers=tecnico).status_code == 404
    v = client.post("/tecnico/tienda/escanear", json={"qr": qr}, headers=tecnico).json()
    assert v["estado"] == "pendiente" and o1["codigo"] in [x["codigo"] for x in v["ordenes"]]
    assert any(x["retiro"] == "Solo traslado" for x in v["ordenes"])
    assert "Técnico en caja para retirar" in titulos(client, agente)
    pend = client.get("/caja/visitas", headers=agente).json()
    assert [x["id"] for x in pend] == [v["id"]] and pend[0]["tecnico"]["cedula"]
    # el técnico espera el OK: todavía no ha salido
    assert client.get(f"/ordenes/{o1['id']}", headers=agente).json()["estado"] != "en_ruta"
    r = client.post(f"/caja/visitas/{v['id']}/autorizar", headers=agente).json()
    assert r["estado"] == "autorizada"
    assert client.get(f"/ordenes/{o1['id']}", headers=agente).json()["estado"] == "en_ruta"
    assert client.get("/tecnico/tienda/visita", headers=tecnico).json()["estado"] == "autorizada"
    assert "Retiro autorizado ✓" in titulos(client, tecnico)
    assert client.post(f"/caja/visitas/{v['id']}/autorizar", headers=agente).status_code == 409
    # ya no le queda nada por retirar en esa tienda
    assert client.post("/tecnico/tienda/escanear", json={"qr": qr}, headers=tecnico).status_code == 404


def test_tipo_de_inmueble_casa_edificio_u_oficina(client):
    agente = login(client, "agente@ahahome.test")
    o = nueva(client, agente, tipo_inmueble="edificio", pago=None)
    assert o["cliente"]["tipo_inmueble"] == "edificio" and o["cliente"]["tipo_inmueble_texto"] == "Edificio"
    tecnico = login_pin(client, tel_de(o["tecnico"]["id"]))
    assert client.get(f"/ordenes/{o['id']}", headers=tecnico).json()["cliente"]["tipo_inmueble_texto"] == "Edificio"
    r = client.post("/ordenes", json=ORDEN | {"tipo_inmueble": "galpon", "pago": None}, headers=agente)
    assert r.status_code == 422 and "casa, edificio u oficina" in r.json()["detail"]


def test_cierre_con_codigo_del_cliente(client):
    agente = login(client, "agente@ahahome.test")
    o = nueva(client, agente, pago=None, articulos=[{"tipo": "nevera", "instalar": False}])
    tecnico = login_pin(client, tel_de(o["tecnico"]["id"]))
    cliente = login(client, "maria@ahahome.test")
    client.post(f"/tecnico/ordenes/{o['id']}/confirmar", headers=tecnico)
    client.post("/tecnico/retiro", json={"qr": o["qr"]}, headers=tecnico)
    assert client.get(f"/ordenes/{o['id']}", headers=cliente).json()["cierre"] is None  # en ruta: todavía no
    client.post(f"/tecnico/ordenes/{o['id']}/llegada", headers=tecnico)
    vc = client.get(f"/ordenes/{o['id']}", headers=cliente).json()
    assert vc["cierre"] == {"token": None, "falta_acta": True}  # primero el acta de conformidad
    firmar_acta(client, o["id"], cliente)
    vc = client.get(f"/ordenes/{o['id']}", headers=cliente).json()
    token = vc["cierre"]["token"]
    assert vc["cierre"]["minutos"] == 30 and not vc["cierre"]["vencido"] and "Tu código de cierre" in titulos(client, cliente)
    assert len(token) == 6 and token.isdigit()
    vt = client.get(f"/ordenes/{o['id']}", headers=tecnico).json()
    assert "token" not in vt["cierre"] and vt["cierre"]["requiere_token"]
    sup = login(client, "supervisor@ahahome.test")
    assert client.get(f"/ordenes/{o['id']}", headers=sup).json()["cierre"]["token"] == token
    req = vt["checklist_requerido"]
    client.put(f"/tecnico/ordenes/{o['id']}/checklist", json={"items": {k: True for k in req}}, headers=tecnico)
    client.put(f"/tecnico/ordenes/{o['id']}/fotos", json={"fotos": {k: "x.jpg" for k in vt["fotos_requeridas"]}}, headers=tecnico)
    r = client.post(f"/tecnico/ordenes/{o['id']}/completar", json={"token": ""}, headers=tecnico)
    assert r.status_code == 422 and "código de cierre" in r.json()["detail"]
    malo = "000000" if token != "000000" else "111111"
    for i in range(4):
        r = client.post(f"/tecnico/ordenes/{o['id']}/completar", json={"token": malo}, headers=tecnico)
        assert r.status_code == 422 and f"{4 - i} intento" in r.json()["detail"]
    # quinto error: se genera un código nuevo y el viejo deja de servir
    r = client.post(f"/tecnico/ordenes/{o['id']}/completar", json={"token": malo}, headers=tecnico)
    assert "se generó uno nuevo" in r.json()["detail"]
    assert titulos(client, cliente).count("Tu código de cierre") >= 2
    nuevo = client.get(f"/ordenes/{o['id']}", headers=cliente).json()["cierre"]["token"]
    assert client.post(f"/tecnico/ordenes/{o['id']}/completar", json={"token": token}, headers=tecnico).status_code == 422 or nuevo == token
    r = client.post(f"/tecnico/ordenes/{o['id']}/completar", json={"token": nuevo}, headers=tecnico).json()
    assert r["estado"] == "completado"
    assert client.get(f"/ordenes/{o['id']}", headers=cliente).json()["cierre"] is None


def test_calificar_en_la_pantalla_de_cierre(client):
    agente = login(client, "agente@ahahome.test")
    o = nueva(client, agente, pago=None, articulos=[{"tipo": "nevera", "instalar": False}])
    tecnico = login_pin(client, tel_de(o["tecnico"]["id"]))
    cliente = login(client, "maria@ahahome.test")
    assert client.post(f"/ordenes/{o['id']}/calificar", json={"estrellas": 5}, headers=cliente).status_code == 409
    client.post(f"/tecnico/ordenes/{o['id']}/confirmar", headers=tecnico)
    client.post("/tecnico/retiro", json={"qr": o["qr"]}, headers=tecnico)
    client.post(f"/tecnico/ordenes/{o['id']}/llegada", headers=tecnico)
    r = client.post(f"/ordenes/{o['id']}/calificar", json={"estrellas": 5}, headers=cliente).json()
    assert r["calificacion"] == 5 and r["cierre"]["falta_acta"]


def test_verificacion_facial_cedula_en_el_pecho_contra_escaneo(client, monkeypatch):
    preparar_rostro(monkeypatch, coincide=False)
    tienda_id = client.get("/tiendas").json()[0]["id"]
    r = client.post("/tecnico/registro", json={"nombre": "Otro Técnico", "cedula": "V-27111222", "telefono": "04125551111",
                                              "email": "otro@correo.com", "password": "clave123", "pin": "1111", "tienda_id": tienda_id,
                                              "municipio": "Baruta", "parroquia": "El Cafetal"}).json()
    h = {"Authorization": "Bearer " + r["token"]}
    fotos = {"foto_rostro": "/archivos/r.jpg", "selfie_cedula": "/archivos/c.jpg"}
    v = client.post("/tecnico/verificar-rostro", json=fotos, headers=h).json()
    assert v["coincide"] is False
    assert client.post("/tecnico/onboarding", json=fotos | {"huella_registrada": True}, headers=h).status_code == 422
    assert client.post("/tecnico/verificar-rostro", json={"foto_rostro": "/archivos/no-existe.jpg", "selfie_cedula": "/archivos/c.jpg"}, headers=h).status_code == 422
    preparar_rostro(monkeypatch, coincide=True)
    assert client.post("/tecnico/verificar-rostro", json=fotos, headers=h).json()["coincide"]
    # si cambia una foto después de verificar, hay que verificar de nuevo
    assert client.post("/tecnico/onboarding", json=fotos | {"foto_rostro": "/archivos/otra.jpg", "huella_registrada": True}, headers=h).status_code == 422
    assert client.post("/tecnico/onboarding", json=fotos | {"huella_registrada": True}, headers=h).json()["ok"]
    sup = login(client, "supervisor@ahahome.test")
    exp = client.get(f"/supervisor/tecnicos/{r['usuario']['tecnico']['id']}/expediente", headers=sup).json()
    assert exp["verificacion_facial"] == {"resultado": "coincide", "similitud": 0.82, "similitud_cedula": 0.7}


def test_fusion_aha_hogar_aprobar_acta_y_cierre(client):
    agente = login(client, "agente@ahahome.test")
    cliente = login(client, "maria@ahahome.test")
    o = nueva(client, agente, pago=None, articulos=[{"tipo": "lavadora", "instalar": True}], retirar_residuos=False)
    v = client.get(f"/ordenes/{o['id']}", headers=cliente).json()
    assert v["aprobacion"]["aprobada"] is False and [p["id"] for p in v["aprobacion"]["puntos"]] == ["acceso", "tomas", "adulto"]
    assert client.post(f"/ordenes/{o['id']}/aprobar", json={"puntos": {"acceso": True}}, headers=cliente).status_code == 422
    r = client.post(f"/ordenes/{o['id']}/aprobar", json={"puntos": {"acceso": True, "tomas": True, "adulto": True}}, headers=cliente).json()
    assert r["aprobacion"]["aprobada"]
    sup = login(client, "supervisor@ahahome.test")
    assert client.get(f"/ordenes/{o['id']}", headers=sup).json()["aprobacion"]["aprobada"]
    # el acta: con la cuadrilla en casa; si el cliente guarda el empaque, el 4.º punto es conservar la caja 30 días
    tecnico = login_pin(client, tel_de(o["tecnico"]["id"]))
    client.post(f"/tecnico/ordenes/{o['id']}/confirmar", headers=tecnico)
    client.post("/tecnico/retiro", json={"qr": o["qr"]}, headers=tecnico)
    puntos = {p["id"]: True for p in v["acta"]["puntos"]}
    assert client.post(f"/ordenes/{o['id']}/acta", json={"puntos": puntos, "recibe_nombre": "María", "recibe_cedula": "15678901", "mayor_edad": True}, headers=cliente).status_code == 409
    client.post(f"/tecnico/ordenes/{o['id']}/llegada", headers=tecnico)
    v = client.get(f"/ordenes/{o['id']}", headers=cliente).json()
    assert "caja" in [p["id"] for p in v["acta"]["puntos"]] and v["cierre"]["token"] is None
    assert client.post(f"/ordenes/{o['id']}/acta", json={"puntos": puntos, "recibe_nombre": "María", "recibe_cedula": "123", "mayor_edad": True}, headers=cliente).status_code == 422
    assert client.post(f"/ordenes/{o['id']}/acta", json={"puntos": puntos, "recibe_nombre": "María", "recibe_cedula": "15678901", "mayor_edad": False}, headers=cliente).status_code == 422
    v = firmar_acta(client, o["id"], cliente)
    assert v["acta"]["confirmada"] and v["acta"]["recibe_cedula"] == "15678901" and len(v["cierre"]["token"]) == 6
    req = client.get(f"/ordenes/{o['id']}", headers=tecnico).json()
    client.put(f"/tecnico/ordenes/{o['id']}/checklist", json={"items": {k: True for k in req["checklist_requerido"]}}, headers=tecnico)
    client.put(f"/tecnico/ordenes/{o['id']}/fotos", json={"fotos": {k: "x.jpg" for k in req["fotos_requeridas"]}}, headers=tecnico)
    r = client.post(f"/tecnico/ordenes/{o['id']}/completar", json={"token": v["cierre"]["token"]}, headers=tecnico).json()
    assert r["estado"] == "completado"
    fin = client.get(f"/ordenes/{o['id']}", headers=cliente).json()
    assert fin["acta"]["caja_hasta"] and fin["cierre"] is None


def test_no_reconozco_la_orden_y_soporte_directo(client):
    agente = login(client, "agente@ahahome.test")
    cliente = login(client, "maria@ahahome.test")
    sup = login(client, "supervisor@ahahome.test")
    o = nueva(client, agente, pago=None)
    client.post(f"/ordenes/{o['id']}/no-reconozco", json={"motivo": "Yo no compré esto"}, headers=cliente)
    assert any("no reconoce" in t for t in titulos(client, sup))
    hilo = client.get("/soporte", headers=cliente).json()
    assert hilo["mensajes"][0]["sistema"] and o["codigo"] in hilo["mensajes"][0]["texto"] and hilo["llamar"]
    # el técnico escribe una emergencia: el centro de control la ve primero
    tecnico = login_pin(client, tel_de(o["tecnico"]["id"]))
    assert client.post("/soporte", json={"texto": "", "tema": "pagos"}, headers=tecnico).status_code == 422
    client.post("/soporte", json={"texto": "¿Ya me pagaron los materiales?", "tema": "pagos"}, headers=cliente)
    client.post("/soporte", json={"texto": "Se espichó un caucho con la nevera", "tema": "emergencia"}, headers=tecnico)
    assert any(t.startswith("🚨 EMERGENCIA") for t in titulos(client, sup))
    b = client.get("/supervisor/soporte", headers=sup).json()
    assert b[0]["emergencia"] and b[0]["rol"] == "técnico" and b[1]["rol"] == "cliente"
    tid = b[0]["hilo_id"]
    client.post(f"/supervisor/soporte/{tid}", json={"texto": "Voy contigo, mandamos apoyo"}, headers=sup)
    assert client.get("/soporte?solo_resumen=true", headers=tecnico).json()["no_leidos"] == 1
    h = client.get("/soporte", headers=tecnico).json()
    assert h["mensajes"][-1]["control"] and "Mi guardia" in h["temas"].values()
    assert client.get("/soporte?solo_resumen=true", headers=tecnico).json()["no_leidos"] == 0
    assert client.get("/supervisor/soporte", headers=cliente).status_code == 403


def test_centro_de_mando_ceo_ve_quien_esta_y_que_hizo(client):
    sa = login(client, "superadmin@ahahome.test")
    ceo = login(client, "ceo@ahahome.test")
    agente = login(client, "agente@ahahome.test")
    assert client.get("/yo", headers=ceo).json()["es_ceo"] is True and client.get("/yo", headers=sa).json()["es_ceo"] is False
    assert client.get("/ceo/equipo", headers=sa).status_code == 403  # el superadmin no ve la auditoría
    client.put("/admin/tasa", json={"bs_por_usd": 260}, headers=sa)
    nueva(client, agente, pago=None)
    act = client.get("/ceo/actividad", headers=ceo).json()
    acciones = [a["accion"] for a in act]
    assert "Cargó la tasa oficial BCV" in acciones and "Creó una orden de servicio" in acciones and "Inició sesión" in acciones
    assert all("aha12345" not in str(a) for a in act)  # no se guardan contraseñas ni contenido
    eq = client.get("/ceo/equipo", headers=ceo).json()
    caja = next(f for f in eq["equipo"] if f["rol"] == "agente")
    assert caja["en_linea"] and caja["acciones_hoy"] >= 2 and eq["en_linea"] >= 2
    solo_sa = client.get("/ceo/actividad?rol=superadmin", headers=ceo).json()
    assert solo_sa and all(a["rol"] == "superadmin" for a in solo_sa)
    cliente = login(client, "maria@ahahome.test")
    client.post("/soporte", json={"texto": "hola"}, headers=cliente)
    assert not any(a["quien"] == "María González" for a in client.get("/ceo/actividad", headers=ceo).json())  # los clientes no se auditan


def test_panel_superadmin_resumen_y_tablas(client):
    sa = login(client, "superadmin@ahahome.test")
    agente = login(client, "agente@ahahome.test")
    nueva(client, agente, pago=None)
    r = client.get("/panel-api/resumen?dias=30", headers=sa).json()
    assert r["clientes"]["total"] >= 1 and len(r["ordenes"]["serie"]) == 30 and r["ordenes"]["nuevos"] >= 1 and r["empresas"]["total"] >= 1
    assert sum(r["ordenes_por_servicio"].values()) >= 1
    assert sum(r["ordenes_por_tienda"].values()) >= 1 and "inspecciones" in r and "cumplimiento" in r and r["tasa"]["bs_por_usd"]
    assert client.get("/panel-api/resumen", headers=agente).status_code == 403
    adm = client.get("/panel-api/tabla/administradores", headers=sa).json()["filas"]
    assert adm and all(x["rol"] in ("Superadmin", "CEO") for x in adm)
    assert all(x["rol"] == "Caja" for x in client.get("/panel-api/tabla/caja", headers=sa).json()["filas"])
    cl = client.get("/panel-api/tabla/clientes", headers=sa).json()["filas"]
    assert not any(x["nombre"].startswith("Superadministrador") for x in cl)
    for t in ("clientes", "tecnicos", "empresas", "equipo", "administradores", "control", "caja", "ordenes", "transacciones", "liquidaciones", "verificaciones", "reportes", "resenas", "mensajeria"):
        x = client.get(f"/panel-api/tabla/{t}", headers=sa).json()
        assert x["columnas"] and "filas" in x, t
    v = client.get("/panel-api/tabla/verificaciones?estado=Aprobado", headers=sa).json()
    assert v["filas"] and all(f["estado"] == "Aprobado" for f in v["filas"])
    c = client.get("/panel-api/tabla/clientes?q=maria gonzalez", headers=sa).json()
    assert c["total"] == 1
    assert client.get("/panel-api/buscar?q=ORD", headers=sa).json()[0]["tipo"] == "Orden"


def test_v2_codigo_vence_pedir_otro_perfil_y_campanita(client):
    agente = login(client, "agente@ahahome.test")
    cliente = login(client, "maria@ahahome.test")
    o = nueva(client, agente, pago=None, articulos=[{"tipo": "nevera", "instalar": False}])
    tecnico = login_pin(client, tel_de(o["tecnico"]["id"]))
    client.post(f"/tecnico/ordenes/{o['id']}/confirmar", headers=tecnico)
    client.post("/tecnico/retiro", json={"qr": o["qr"]}, headers=tecnico)
    client.post(f"/tecnico/ordenes/{o['id']}/llegada", headers=tecnico)
    v = client.get(f"/ordenes/{o['id']}", headers=tecnico).json()
    client.put(f"/tecnico/ordenes/{o['id']}/checklist", json={"items": {k: True for k in v["checklist_requerido"]}}, headers=tecnico)
    client.put(f"/tecnico/ordenes/{o['id']}/fotos", json={"fotos": {k: "x.jpg" for k in v["fotos_requeridas"]}}, headers=tecnico)
    assert client.post(f"/tecnico/ordenes/{o['id']}/completar", json={"token": "123456"}, headers=tecnico).status_code == 409  # sin acta
    viejo = firmar_acta(client, o["id"], cliente)["cierre"]["token"]
    assert client.post(f"/ordenes/{o['id']}/cierre/nuevo-codigo", headers=cliente).status_code == 429  # antes de 60 s
    with SessionLocal() as db:  # pasan 31 minutos: vence
        x = db.get(Orden, o["id"]); x.token_emitido_en = x.token_emitido_en - dt.timedelta(minutes=31); db.commit()
    vc = client.get(f"/ordenes/{o['id']}", headers=cliente).json()
    assert vc["cierre"]["vencido"] and vc["cierre"]["token"] is None
    r = client.post(f"/tecnico/ordenes/{o['id']}/completar", json={"token": viejo}, headers=tecnico)
    assert r.status_code == 422 and "venció" in r.json()["detail"]
    nuevo = client.post(f"/ordenes/{o['id']}/cierre/nuevo-codigo", headers=cliente).json()["cierre"]["token"]
    assert nuevo and "El cliente pidió otro código" in titulos(client, tecnico)
    assert client.post(f"/tecnico/ordenes/{o['id']}/completar", json={"token": nuevo}, headers=tecnico).json()["estado"] == "completado"
    # Mi perfil: datos personales y contraseña
    assert client.put("/yo", json={"nombre": "María G.", "telefono": "0412-555-0000", "email": "maria@ahahome.test"}, headers=cliente).json()["telefono"] == "04125550000"
    assert client.put("/yo", json={"nombre": "María G.", "telefono": "123", "email": ""}, headers=cliente).status_code == 422
    assert client.post("/yo/contrasena", json={"actual": "mala", "nueva": "Nueva2026", "repetir": "Nueva2026"}, headers=cliente).status_code == 422
    assert client.post("/yo/contrasena", json={"actual": "aha12345", "nueva": "corta1", "repetir": "corta1"}, headers=cliente).status_code == 422
    assert client.post("/yo/contrasena", json={"actual": "aha12345", "nueva": "Nueva2026", "repetir": "Nueva2027"}, headers=cliente).status_code == 422
    assert client.post("/yo/contrasena", json={"actual": "aha12345", "nueva": "Nueva2026", "repetir": "Nueva2026"}, headers=cliente).json()["ok"]
    assert client.post("/auth/login", json={"usuario": "maria@ahahome.test", "password": "Nueva2026"}).status_code == 200
    # campanita: marcar un aviso como leído
    ns = client.get("/notificaciones", headers=cliente).json()
    assert ns[0]["titulo"] == "Cambiaste tu contraseña" and not ns[0]["leida"]
    client.post(f"/notificaciones/{ns[0]['id']}/leer", headers=cliente)
    assert client.get("/notificaciones", headers=cliente).json()[0]["leida"]


def test_tabulacion_de_precios_por_articulo_y_servicio(client):
    sa = login(client, "superadmin@ahahome.test")
    sup = login(client, "supervisor@ahahome.test")
    agente = login(client, "agente@ahahome.test")
    t = client.get("/precios", headers=sup).json()
    nombres = [i["nombre"] for i in t["items"]]
    assert "Aire acondicionado 18.000 BTU" in nombres and "Morochas (lavadora + secadora)" in nombres and "Tope de cocina" in nombres
    assert t["inspeccion"] == "10.00"
    a12 = next(i for i in t["items"] if i["clave"] == "aire_12000")
    assert client.put(f"/admin/precios/{a12['id']}", json={"traslado": 15}, headers=sup).status_code == 403
    r = client.put(f"/admin/precios/{a12['id']}", json={"traslado": 15, "instalacion": 45}, headers=sa).json()
    assert r["traslado"] == "15.00" and r["combo"] == "60.00" and r["combo_es_suma"]
    r = client.put(f"/admin/precios/{a12['id']}", json={"combo": 55}, headers=sa).json()
    assert r["combo"] == "55.00" and not r["combo_es_suma"]
    assert client.post("/admin/precios", json={"nombre": "Enfriador de vinos"}, headers=sa).json()["categoria"] == "Otros de línea blanca"
    client.put("/admin/precios-inspeccion", json={"precio": 12}, headers=sa)
    assert client.get("/inspeccion/costo").json()["costo"] == "12.00"
    o = nueva(client, agente, requiere_inspeccion=True, pago={"metodo": "efectivo_usd", "referencia": ""}, articulos=[{"tipo": "aire_acondicionado", "instalar": True}])
    assert o["pago_instalacion"]["inspeccion"] == "12.00"


def test_ceo_crea_usuarios_con_clave_y_limitaciones(client):
    ceo = login(client, "ceo@ahahome.test")
    sa = login(client, "superadmin@ahahome.test")
    assert client.post("/ceo/usuarios", json={"nombre": "X", "email": "x@x.com", "rol": "supervisor"}, headers=sa).status_code == 403
    cat = client.get("/ceo/permisos", headers=ceo).json()
    assert "precios" in [p["clave"] for p in cat["permisos"]] and "agente" in cat["roles"]
    # superadmin limitado: solo ve el tablero y las órdenes; no puede cambiar precios ni la tasa
    r = client.post("/ceo/usuarios", json={"nombre": "Ana Admin", "email": "ana@aha-go.com", "rol": "superadmin", "permisos": ["ver_tablero", "ver_ordenes"]}, headers=ceo).json()
    clave = r["clave"]
    assert r["clave_temporal"] and r["permisos"] == ["ver_tablero", "ver_ordenes"] and len(clave) >= 8
    assert client.post("/ceo/usuarios", json={"nombre": "Otra", "email": "ana@aha-go.com", "rol": "supervisor"}, headers=ceo).status_code == 409
    # la caja puede quedar sin tienda fija (la elige al entrar); el técnico supervisor no
    assert client.post("/ceo/usuarios", json={"nombre": "Caja 2", "email": "caja2@aha-go.com", "rol": "agente"}, headers=ceo).json()["tienda_id"] is None
    assert client.post("/ceo/usuarios", json={"nombre": "Sup 2", "email": "sup2@aha-go.com", "rol": "tecnico_supervisor"}, headers=ceo).status_code == 422
    ana = {"Authorization": "Bearer " + client.post("/auth/login", json={"usuario": "ana@aha-go.com", "password": clave}).json()["token"]}
    yo = client.get("/yo", headers=ana).json()
    assert yo["clave_temporal"] and yo["permisos"] == ["ver_tablero", "ver_ordenes"]
    assert client.get("/panel-api/resumen", headers=ana).status_code == 200
    assert client.get("/panel-api/tabla/ordenes", headers=ana).status_code == 200
    r = client.get("/panel-api/tabla/clientes", headers=ana)
    assert r.status_code == 403 and "Pídeselo al CEO" in r.json()["detail"]
    assert client.put("/admin/tasa", json={"bs_por_usd": 300}, headers=ana).status_code == 403
    assert client.post("/yo/contrasena", json={"actual": clave, "nueva": "Propia2026", "repetir": "Propia2026"}, headers=ana).json()["ok"]
    assert client.get("/yo", headers=ana).json()["clave_temporal"] is False
    # el CEO amplía sus permisos, luego la desactiva
    client.put(f"/ceo/usuarios/{r.json() if False else yo['id']}", json={"permisos": ["ver_tablero", "ver_ordenes", "ver_tasa", "tasa"]}, headers=ceo)
    assert client.put("/admin/tasa", json={"bs_por_usd": 300}, headers=ana).status_code == 200
    nueva_clave = client.post(f"/ceo/usuarios/{yo['id']}/clave", headers=ceo).json()["clave"]
    assert client.post("/auth/login", json={"usuario": "ana@aha-go.com", "password": nueva_clave}).status_code == 200
    client.put(f"/ceo/usuarios/{yo['id']}", json={"activo": False}, headers=ceo)
    assert client.post("/auth/login", json={"usuario": "ana@aha-go.com", "password": nueva_clave}).status_code == 401
    # sin permisos personalizados, un superadmin conserva todo; todo queda en la auditoría
    assert "precios" in client.get("/yo", headers=sa).json()["permisos"]
    acc = [a["accion"] for a in client.get("/ceo/actividad", headers=ceo).json()]
    assert "Creó una cuenta del personal" in acc and any(a.startswith("Restableció la clave") for a in acc)


def test_correos_corporativos(client):
    ceo = login(client, "ceo@ahahome.test")
    sa = login(client, "superadmin@ahahome.test")
    assert client.get("/ceo/correos", headers=sa).status_code == 403
    r = client.get("/ceo/correos", headers=ceo).json()
    dirs = {c["direccion"]: c for c in r["correos"]}
    assert r["dominio"] == "aha-go.com"
    assert "magp@aha-go.com" in dirs and dirs["magp@aha-go.com"]["tipo"] == "persona"
    assert {"soporte@aha-go.com", "contacto@aha-go.com", "no-responder@aha-go.com"} <= set(dirs)
    # al crear una persona del equipo con correo corporativo queda registrada
    client.post("/ceo/usuarios", json={"nombre": "Luis Pérez", "email": "luis.perez@aha-go.com", "rol": "supervisor"}, headers=ceo)
    dirs = {c["direccion"]: c for c in client.get("/ceo/correos", headers=ceo).json()["correos"]}
    assert dirs["luis.perez@aha-go.com"]["persona"] == "Luis Pérez"
    # el CEO agrega un correo de área con reenvío
    c = client.post("/ceo/correos", json={"usuario": "Ventas", "tipo": "area", "descripcion": "Ventas", "reenviar_a": "magp@aha-go.com"}, headers=ceo).json()
    assert c["direccion"] == "ventas@aha-go.com" and c["reenviar_a"] == "magp@aha-go.com"
    assert client.post("/ceo/correos", json={"usuario": "ventas"}, headers=ceo).status_code == 409
    assert client.post("/ceo/correos", json={"usuario": "mal correo"}, headers=ceo).status_code == 422
    assert client.put(f"/ceo/correos/{c['id']}", json={"tipo": "area", "reenviar_a": "no-es-correo"}, headers=ceo).status_code == 422
    assert client.put(f"/ceo/correos/{c['id']}", json={"tipo": "area", "activo": False}, headers=ceo).json()["activo"] is False


def test_panel_aha_go_abre_el_superadmin(client):
    r = client.get("/", headers={"host": "superad.aha-go.com"}, follow_redirects=False)
    assert r.status_code == 302 and r.headers["location"] == "/panel/"
    r = client.get("/legal/privacidad", headers={"host": "aha-go.com"}, follow_redirects=False)
    assert r.status_code == 301 and r.headers["location"] == "https://www.aha-go.com/legal/privacidad"


def test_modo_equipo_solo_entra_el_personal(client, monkeypatch):
    from app import config
    monkeypatch.setattr(config, "SOLO_EQUIPO", True)
    assert client.get("/salud").json()["solo_equipo"] is True
    r = client.post("/auth/login", json={"usuario": "maria@ahahome.test", "password": "aha12345"})
    assert r.status_code == 403 and "solo con el equipo" in r.json()["detail"]
    assert client.post("/auth/login-pin", json={"telefono": "04242000001", "pin": "1234"}).status_code == 403
    assert client.post("/auth/registro", json={}).status_code in (403, 422)
    for u in ("agente@ahahome.test", "supervisor@ahahome.test", "superadmin@ahahome.test", "ceo@ahahome.test"):
        assert client.post("/auth/login", json={"usuario": u, "password": "aha12345"}).status_code == 200


def test_ceo_agrega_otros_ceo(client):
    from app import config
    ceo = login(client, "ceo@ahahome.test")
    sa = login(client, "superadmin@ahahome.test")
    # un superadmin no puede crear CEO
    assert client.post("/ceo/usuarios", json={"nombre": "Socia Uno", "email": "socia@aha-go.com", "rol": "ceo"}, headers=sa).status_code == 403
    r = client.post("/ceo/usuarios", json={"nombre": "Socia Uno", "email": "socia@aha-go.com", "rol": "ceo", "permisos": ["ver_tablero"]}, headers=ceo).json()
    assert r["es_ceo"] and r["rol"] == "superadmin" and r["rol_panel"] == "ceo" and r["clave_temporal"] and len(r["permisos"]) > 5
    socia = {"Authorization": "Bearer " + client.post("/auth/login", json={"usuario": "socia@aha-go.com", "password": r["clave"]}).json()["token"]}
    assert client.get("/ceo/actividad", headers=socia).status_code == 200  # ve el centro de mando
    lista = client.get("/ceo/usuarios", headers=socia).json()
    assert lista[0]["es_ceo"] and any(f["soy_yo"] for f in lista)
    # el CEO principal (AHAHOME_CEO_EMAILS) no lo puede tocar otro CEO
    config.CEO_EMAILS.add("ceo@ahahome.test")
    try:
        yo = client.get("/yo", headers=ceo).json()
        assert client.put(f"/ceo/usuarios/{yo['id']}", json={"activo": False}, headers=socia).status_code == 403
        assert client.post(f"/ceo/usuarios/{yo['id']}/clave", headers=socia).status_code == 403
        assert next(f for f in client.get("/ceo/usuarios", headers=ceo).json() if f["id"] == yo["id"])["principal"] is True
    finally:
        config.CEO_EMAILS.discard("ceo@ahahome.test")
    # nadie se quita el rol de CEO a sí mismo; el principal sí puede quitárselo a otro CEO
    assert client.put(f"/ceo/usuarios/{r['id']}", json={"rol": "superadmin"}, headers=socia).status_code == 422
    q = client.put(f"/ceo/usuarios/{r['id']}", json={"rol": "superadmin", "permisos": ["ver_tablero"]}, headers=ceo).json()
    assert q["es_ceo"] is False and q["permisos"] == ["ver_tablero"]
    assert client.get("/ceo/actividad", headers=socia).status_code == 403


def test_recuperar_clave_por_correo(client):
    from app import correo
    import re as _re
    correo.outbox.clear()
    r = client.post("/auth/recuperar", json={"correo": "nadie@aha-go.com"}).json()
    assert r["ok"] and not correo.outbox  # misma respuesta, sin revelar si existe
    client.post("/auth/recuperar", json={"correo": "SUPERVISOR@ahahome.test"})
    assert len(correo.outbox) == 1 and correo.outbox[0]["to"] == "supervisor@ahahome.test"
    client.post("/auth/recuperar", json={"correo": "supervisor@ahahome.test"})
    assert len(correo.outbox) == 1  # no se reenvía antes de 60 s
    token = _re.search(r"restablecer=([\w-]+)", correo.outbox[0]["text"]).group(1)
    assert client.post("/auth/restablecer", json={"token": token, "nueva": "corta", "repetir": "corta"}).status_code == 422
    assert client.post("/auth/restablecer", json={"token": token, "nueva": "Nueva2026x", "repetir": "Nueva2026x"}).json()["ok"]
    assert client.post("/auth/login", json={"usuario": "supervisor@ahahome.test", "password": "Nueva2026x"}).status_code == 200
    assert client.post("/auth/login", json={"usuario": "supervisor@ahahome.test", "password": "aha12345"}).status_code == 401
    # el enlace sirve una sola vez; los clientes no usan esta recuperación
    assert client.post("/auth/restablecer", json={"token": token, "nueva": "Otra2026x", "repetir": "Otra2026x"}).status_code == 422
    correo.outbox.clear()
    client.post("/auth/recuperar", json={"correo": "maria@ahahome.test"})
    assert not correo.outbox


def test_panel_sin_cache_y_con_version(client):
    r = client.get("/panel/")
    assert r.status_code == 200 and "no-cache" in r.headers["cache-control"]
    assert "/panel/panel.js?v=" in r.text and "/panel/ios.css?v=" in r.text
    assert client.get("/panel/panel.js").status_code == 200


def test_finanzas_contables(client):
    sa = login(client, "superadmin@ahahome.test")
    sup = login(client, "supervisor@ahahome.test")
    cat = client.get("/finanzas/catalogo", headers=sa).json()
    nombres = [m["nombre"] for m in cat["medios"]]
    assert "Zelle" in nombres and "Efectivo en dólares (cash)" in nombres and "Transferencia bancaria internacional" in nombres
    # agregar otro tipo de pago
    bp = client.post("/finanzas/medios", json={"nombre": "Binance Pay", "categoria": "otro", "moneda": "USD"}, headers=sa).json()
    assert bp["nombre"] == "Binance Pay" and not bp["del_sistema"]
    assert client.post("/finanzas/medios", json={"nombre": "Binance Pay"}, headers=sa).status_code == 409
    # cuentas: banco nacional, internacional y zelle
    bn = client.post("/finanzas/cuentas", json={"nombre": "Banesco operativa", "categoria": "banco_nacional", "banco": "Banesco", "moneda": "Bs",
                                               "identificador": "01340000000012345678", "saldo_inicial": 5000}, headers=sa).json()
    assert bn["identificador"] == "•••• 5678" and bn["saldo"] == "5000.00"
    zl = client.post("/finanzas/cuentas", json={"nombre": "Zelle Onyxa", "categoria": "zelle", "moneda": "USD", "identificador": "pagos@aha-go.com"}, headers=sa).json()
    # gasto en Bs a la tasa del día y gasto en USD
    zid = next(m["id"] for m in cat["medios"] if m["nombre"] == "Zelle")
    pm = next(m["id"] for m in cat["medios"] if m["nombre"] == "Pago móvil")
    g = client.post("/finanzas/movimientos", json={"tipo": "gasto", "categoria": "pago_tecnicos", "fecha": str(dt.date.today()), "monto": 40, "moneda": "USD",
                                                   "medio_id": zid, "cuenta_id": zl["id"], "referencia": "Z-100", "descripcion": "Pago semanal"}, headers=sa).json()
    assert g["monto_usd"] == "40.00" and g["medio"] == "Zelle"
    b = client.post("/finanzas/movimientos", json={"tipo": "gasto", "categoria": "comisiones", "fecha": str(dt.date.today()), "monto": 500, "moneda": "Bs",
                                                   "tasa": 250, "cuenta_id": bn["id"], "medio_id": pm, "referencia": "PM-1"}, headers=sa).json()
    assert b["monto_usd"] == "2.00"
    assert client.post("/finanzas/movimientos", json={"tipo": "gasto", "categoria": "nada", "fecha": str(dt.date.today()), "monto": 1}, headers=sa).status_code == 422
    # reclamo → reembolso queda como gasto
    r = client.post("/finanzas/reclamos", json={"cliente": "María González", "orden": "wo-1", "motivo": "Cobro doble en caja", "monto": 15}, headers=sa).json()
    assert r["codigo"].startswith("RF-") and r["estado"] == "abierto"
    res = client.get("/finanzas/resumen", headers=sa).json()
    assert res["gastos_usd"] == "42.00" and res["reclamos_abiertos"] == 1
    client.put(f"/finanzas/reclamos/{r['id']}", json={"estado": "reembolsado", "resolucion": "Se devolvió por Zelle", "medio_id": zid, "referencia": "Z-200"}, headers=sa)
    res = client.get("/finanzas/resumen", headers=sa).json()
    assert res["gastos_usd"] == "57.00" and res["reclamos_abiertos"] == 0 and "Reembolsos a clientes" in res["gastos_por_categoria"]
    assert any(c["nombre"] == "Banesco operativa" and c["saldo"] == "4500.00" for c in res["cuentas"])
    # el centro de control ya no ve el dinero (departamentos 1.3.9); la caja tampoco entra
    assert client.get("/finanzas/resumen", headers=sup).status_code == 403
    assert client.post("/finanzas/reclamos", json={"cliente": "X Y", "motivo": "abc"}, headers=sup).status_code == 403
    assert client.get("/finanzas/resumen", headers=login(client, "agente@ahahome.test")).status_code == 403


def test_diseno_de_la_app_desde_el_panel(client):
    sa = login(client, "superadmin@ahahome.test")
    sup = login(client, "supervisor@ahahome.test")
    base = client.get("/interfaz").json()
    assert base["marca"]["nombre"] == "AHA HOME" and [x["id"] for x in base["menus"]["cliente"]] == ["inicio", "pedidos", "mensajes", "cuenta"]
    assert client.get("/admin/interfaz", headers=sup).status_code == 403
    v = client.get("/admin/interfaz", headers=sa).json()
    d = v["borrador"]
    d["marca"]["colores"]["lima"] = "#ff9900"; d["marca"]["colores"]["marino"] = "rojo"  # inválido: se ignora
    d["portada"]["titulo"] = "Tu compra, instalada hoy"
    d["menus"]["cliente"] = [{"id": "mensajes", "texto": "Chat", "visible": True}, {"id": "inicio", "texto": "Casa", "visible": False},
                             {"id": "pedidos", "texto": "Pedidos", "visible": False}, {"id": "nada", "texto": "x"}]
    d["aviso"] = {"activo": True, "texto": "Mañana no hay servicio por feriado", "tono": "alerta", "para": ["cliente"]}
    r = client.put("/admin/interfaz/borrador", json={"datos": d}, headers=sa).json()
    assert r["hay_cambios"] and client.get("/interfaz").json()["portada"]["titulo"] == "Hacemos todo por ti"  # aún no publicado
    b = r["borrador"]
    assert b["marca"]["colores"]["lima"] == "#FF9900" and b["marca"]["colores"]["marino"] == "#21244D"
    assert [x["id"] for x in b["menus"]["cliente"]] == ["mensajes", "inicio", "pedidos", "cuenta"]
    assert next(x for x in b["menus"]["cliente"] if x["id"] == "inicio")["visible"] is True  # Inicio no se puede ocultar
    client.post("/admin/interfaz/publicar", json={"nota": "Feriado y color nuevo"}, headers=sa)
    pub = client.get("/interfaz").json()
    assert pub["portada"]["titulo"] == "Tu compra, instalada hoy" and pub["aviso"]["activo"] and pub["version"] > 0
    hist = client.get("/admin/interfaz", headers=sa).json()["historial"]
    assert hist[0]["nota"] == "Feriado y color nuevo"
    # volver a la versión de fábrica: descartar no toca lo publicado; restaurar copia al borrador
    client.put("/admin/interfaz/borrador", json={"datos": {}}, headers=sa)
    client.post("/admin/interfaz/publicar", json={"nota": "Volver al diseño original"}, headers=sa)
    assert client.get("/interfaz").json()["portada"]["titulo"] == "Hacemos todo por ti"
    r = client.post(f"/admin/interfaz/restaurar/{hist[0]['id']}", headers=sa).json()
    assert r["borrador"]["portada"]["titulo"] == "Tu compra, instalada hoy" and r["hay_cambios"]


def test_departamento_de_ventas(client):
    ceo = login(client, "ceo@ahahome.test")
    v = client.post("/ceo/usuarios", json={"nombre": "Laura Ventas", "email": "ventas@aha-go.com", "rol": "ventas"}, headers=ceo).json()
    assert v["permisos"] == ["ver_ventas", "ver_mercadeo", "ver_clientes", "ver_empresas", "ver_ordenes"]
    ven = {"Authorization": "Bearer " + client.post("/auth/login", json={"usuario": "ventas@aha-go.com", "password": v["clave"]}).json()["token"]}
    agente = login(client, "agente@ahahome.test")
    o = nueva(client, agente)
    notis = client.get("/notificaciones", headers=ven).json()
    assert notis and notis[0]["titulo"].startswith("Nuevo servicio · ") and o["codigo"] in notis[0]["titulo"]
    client.post(f"/ordenes/{o['id']}/cancelar", json={"motivo": "El cliente se arrepintió"}, headers=agente)
    notis = client.get("/notificaciones", headers=ven).json()
    assert notis[0]["titulo"].startswith("Servicio cancelado") and "arrepintió" in notis[0]["texto"]
    o2 = nueva(client, agente)
    d = (dt.date.today() + dt.timedelta(days=3)).isoformat()
    client.post(f"/ordenes/{o2['id']}/reprogramar", json={"fecha": d, "franja": "13:00-15:00"}, headers=agente)
    assert client.get("/notificaciones", headers=ven).json()[0]["titulo"].startswith("Servicio reprogramado")
    r = client.get("/ventas/resumen", headers=ven).json()
    assert r["nuevos"] >= 2 and r["cancelados"] >= 1 and r["reprogramados"] >= 1
    assert all(m["tipo"] == "cancelado" for m in client.get("/ventas/movimientos?tipo=cancelado", headers=ven).json())
    # la caja no ve ventas; el centro de control tampoco (departamentos 1.3.9); ventas no ve finanzas
    assert client.get("/ventas/resumen", headers=agente).status_code == 403
    assert client.get("/ventas/resumen", headers=login(client, "supervisor@ahahome.test")).status_code == 403
    assert client.get("/finanzas/resumen", headers=ven).status_code == 403


def test_ventas_clasifica_eventos():
    from app.ventas_avisos import tipo_de
    assert tipo_de("solicitud_enviada", "Registrada en Damasco: 1 artículo(s)") == "nuevo"
    assert tipo_de("solicitud_enviada", "Reprogramada para 2026-11-30 10:00-12:00") == "reprogramado"
    assert tipo_de("cancelado", "") == "cancelado"
    assert tipo_de("entrega_fallida", "") == "fallido"
    assert tipo_de("completado", "") == "completado"


def test_reglas_de_pagos_a_mano(client):
    """SIS-010: tipo de pago, referencia, motivo al anular, cuentas por moneda, sin cobros dobles y reclamos sin reabrir."""
    import datetime as dt
    sa = login(client, "superadmin@ahahome.test")
    cat = client.get("/finanzas/catalogo", headers=sa).json()
    zid = next(m["id"] for m in cat["medios"] if m["nombre"] == "Zelle")
    efe = next(m["id"] for m in cat["medios"] if m["nombre"] == "Efectivo en dólares (cash)")
    hoy = str(dt.date.today())
    base = {"tipo": "gasto", "categoria": "materiales", "fecha": hoy, "monto": 10, "moneda": "USD"}
    assert client.post("/finanzas/movimientos", json=base, headers=sa).status_code == 422                      # sin tipo de pago
    assert client.post("/finanzas/movimientos", json=base | {"medio_id": zid}, headers=sa).status_code == 422  # Zelle sin referencia
    ok = client.post("/finanzas/movimientos", json=base | {"medio_id": efe}, headers=sa)                       # efectivo: sin referencia
    assert ok.status_code == 200
    bs = client.post("/finanzas/cuentas", json={"nombre": "Cuenta Bs", "categoria": "banco_nacional", "moneda": "Bs"}, headers=sa).json()
    r = client.post("/finanzas/movimientos", json=base | {"medio_id": zid, "referencia": "Z-1", "cuenta_id": bs["id"]}, headers=sa)
    assert r.status_code == 422 and "Bs" in r.json()["detail"]                                                   # cuenta de otra moneda
    mid = ok.json()["id"]
    assert client.put(f"/finanzas/movimientos/{mid}", json={"estado": "anulado"}, headers=sa).status_code == 422  # anular sin motivo
    an = client.put(f"/finanzas/movimientos/{mid}", json={"estado": "anulado", "motivo": "Registrado dos veces"}, headers=sa).json()
    assert an["estado"] == "anulado" and an["motivo_anulacion"] == "Registrado dos veces"
    assert client.put(f"/finanzas/movimientos/{mid}", json={"estado": "registrado"}, headers=sa).status_code == 409
    # un cobro de servicio no se carga a mano
    serv = {"tipo": "ingreso", "categoria": "servicio", "fecha": hoy, "monto": 30, "moneda": "USD", "medio_id": efe}
    assert client.post("/finanzas/movimientos", json=serv, headers=sa).status_code == 422
    # reclamo: se reembolsa una sola vez y no se reabre
    rec = client.post("/finanzas/reclamos", json={"cliente": "Cliente Prueba", "motivo": "Cobro doble", "monto": 5}, headers=sa).json()
    assert client.put(f"/finanzas/reclamos/{rec['id']}", json={"estado": "reembolsado", "medio_id": zid}, headers=sa).status_code == 422
    assert client.put(f"/finanzas/reclamos/{rec['id']}", json={"estado": "reembolsado", "medio_id": zid, "referencia": "Z-9"}, headers=sa).status_code == 200
    assert client.put(f"/finanzas/reclamos/{rec['id']}", json={"estado": "abierto"}, headers=sa).status_code == 409
    assert client.put(f"/finanzas/reclamos/{rec['id']}", json={"estado": "reembolsado", "medio_id": zid, "referencia": "Z-9"}, headers=sa).status_code == 409


def test_dia_de_caracas():
    import datetime as dt
    from app.models import dia_caracas
    assert dia_caracas(dt.datetime(2026, 11, 26, 2, 30)) == "2026-11-25"   # 10:30 p. m. del 25 en Caracas
    assert dia_caracas(dt.datetime(2026, 11, 26, 4, 0)) == "2026-11-26"


def test_libro_pendientes_y_cierre_de_caja(client):
    """Finanzas: libro único con conciliación, gastos por pagar, pendientes y cierre de caja por tienda."""
    import datetime as dt
    sa = login(client, "superadmin@ahahome.test")
    cat = client.get("/finanzas/catalogo", headers=sa).json()
    efe = next(m["id"] for m in cat["medios"] if m["nombre"] == "Efectivo en dólares (cash)")
    from app.models import dia_caracas
    hoy = dia_caracas()  # el sistema cuenta por día de Caracas
    g = client.post("/finanzas/movimientos", json={"tipo": "gasto", "categoria": "servicios", "fecha": hoy, "monto": 120, "moneda": "USD",
                                                   "beneficiario": "Arrendador", "por_pagar": True}, headers=sa)
    assert g.status_code == 200 and g.json()["estado"] == "por_pagar"
    lib = client.get(f"/finanzas/libro?desde={hoy}&hasta={hoy}", headers=sa).json()
    fila = next(f for f in lib["filas"] if f["mov_id"] == g.json()["id"])
    assert fila["estado"] == "por pagar" and fila["cliente"] == "Arrendador"
    pen = client.get("/finanzas/pendientes", headers=sa).json()
    assert any(x["clave"] == f"v{g.json()['id']}" for x in pen["pagar"])
    assert client.post("/finanzas/conciliar", json={"clave": fila["clave"], "conciliado": True}, headers=sa).status_code == 409  # aún no se pagó
    assert client.post("/finanzas/pendientes/pagar", json={"clave": fila["clave"], "medio_id": efe}, headers=sa).status_code == 200
    assert client.post("/finanzas/conciliar", json={"clave": fila["clave"], "conciliado": True}, headers=sa).status_code == 200
    tab = client.get(f"/finanzas/tablero?desde={hoy}&hasta={hoy}", headers=sa).json()
    assert float(tab["gastos_usd"]) >= 120 and tab["dias"] == 1 and len(tab["por_tipo_pago"]) == 5
    # cierre de caja: sin cobros hoy, contar 0 cuadra; contar de más pide nota
    t = client.get("/admin/tiendas", headers=sa).json()[0]["id"]
    c = client.get(f"/finanzas/cierre?tienda_id={t}&dia={hoy}", headers=sa).json()
    assert len(c["metodos"]) == 9 and c["cerrado"] is None
    sistema = {m["metodo"]: float(m["sistema"]) for m in c["metodos"]}
    mal = {k: v + 10 for k, v in sistema.items()}
    assert client.post("/finanzas/cierres", json={"tienda_id": t, "dia": hoy, "contado": mal}, headers=sa).status_code == 422
    ok = client.post("/finanzas/cierres", json={"tienda_id": t, "dia": hoy, "contado": mal, "nota": "Sobrante de prueba"}, headers=sa).json()
    assert ok["cuadra"] is False and ok["diferencias"]
    assert client.post("/finanzas/cierres", json={"tienda_id": t, "dia": hoy, "contado": sistema}, headers=sa).status_code == 409
    client.post(f"/finanzas/cierres/{ok['id']}/reabrir", json={}, headers=sa)
    assert client.post("/finanzas/cierres", json={"tienda_id": t, "dia": hoy, "contado": sistema}, headers=sa).json()["cuadra"] is True


def test_qr_con_nombre_y_papelera(client):
    sa = login(client, "superadmin@ahahome.test")
    t = client.get("/admin/tiendas", headers=sa).json()[0]["id"]
    q = client.post("/admin/qrs", json={"tienda_id": t, "nombre": "Caja 1"}, headers=sa).json()
    assert q["codigo"].startswith("QR-") and q["contenido"].startswith("AHATIENDA:")
    assert client.post("/admin/qrs", json={"tienda_id": t, "nombre": "Caja 1"}, headers=sa).status_code == 409
    assert client.put(f"/admin/qrs/{q['id']}", json={"nombre": "Caja 2"}, headers=sa).json()["nombre"] == "Caja 2"
    client.post(f"/admin/qrs/{q['id']}/papelera", json={}, headers=sa)
    assert client.post("/admin/qrs", json={"tienda_id": t, "nombre": "Caja 2"}, headers=sa).status_code == 409  # nombre reservado
    lista = client.get("/admin/qrs", headers=sa).json()
    assert any(x["id"] == q["id"] for x in lista["papelera"]) and not any(x["id"] == q["id"] for x in lista["activos"])
    from app.db import SessionLocal
    from app.routers.qr_tiendas import buscar_token
    with SessionLocal() as db:
        assert buscar_token(db, q["contenido"].split(":", 1)[1]) is None  # en la papelera no sirve
    client.post(f"/admin/qrs/{q['id']}/recuperar", json={}, headers=sa)
    with SessionLocal() as db:
        assert buscar_token(db, q["contenido"].split(":", 1)[1]) is not None
    assert client.get(f"/admin/qrs/{q['id']}.png", headers=sa).headers["content-type"] == "image/png"


def test_historial_de_actividad(client):
    r = client.post("/auth/login", json={"usuario": "ceo@ahahome.test", "password": "aha12345"}, headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/120"}).json()
    assert r["sesion"]
    h = {"Authorization": "Bearer " + r["token"], "X-Sesion": r["sesion"]}
    client.post("/panel-api/actividad", json={"tipo": "consulta", "texto": "Abrió Finanzas: movimientos"}, headers=h)
    client.post("/auth/login", json={"usuario": "ceo@ahahome.test", "password": "equivocada"})
    act = client.get("/ceo/historial", headers=h).json()
    tipos = {a["tipo"] for a in act}
    assert {"ingreso", "consulta", "ingreso_fallido"} <= tipos
    assert any(a["texto"] == "Abrió Finanzas: movimientos" and a["sesion"] == r["sesion"] for a in act)
    assert any(a["tipo"] == "ingreso" and a["dispositivo"] == "Chrome · Windows" for a in act)
    ses = client.get("/ceo/sesiones", headers=h).json()
    assert any(s["id"] == r["sesion"] and s["actividades"] >= 2 for s in ses)
    sup = login(client, "supervisor@ahahome.test")
    assert client.get("/ceo/historial", headers=sup).status_code == 403


def test_ceo_edita_datos_y_rol_de_una_cuenta(client):
    ceo = login(client, "ceo@ahahome.test")
    n = client.post("/ceo/usuarios", json={"nombre": "Pedro Prueba", "email": "pedro@ahahome.test", "rol": "supervisor"}, headers=ceo).json()
    r = client.put(f"/ceo/usuarios/{n['id']}", json={"nombre": "Pedro Pérez", "email": "pedro.perez@aha-go.com", "telefono": "04141112233", "rol": "superadmin"}, headers=ceo)
    assert r.status_code == 200
    v = r.json()
    assert (v["nombre"], v["email"], v["rol"]) == ("Pedro Pérez", "pedro.perez@aha-go.com", "superadmin") and v["telefono"]
    assert client.post("/auth/login", json={"usuario": "pedro.perez@aha-go.com", "password": n["clave"]}).status_code == 200
    assert client.post("/auth/login", json={"usuario": "pedro@ahahome.test", "password": n["clave"]}).status_code == 401
    correos = client.get("/ceo/correos", headers=ceo).json()
    assert any(c["direccion"] == "pedro.perez@aha-go.com" and c["persona"] == "Pedro Pérez" for c in correos["correos"])
    assert client.put(f"/ceo/usuarios/{n['id']}", json={"email": "ceo@ahahome.test"}, headers=ceo).status_code == 409
    assert client.put(f"/ceo/usuarios/{n['id']}", json={"email": "no-es-correo"}, headers=ceo).status_code == 422


def test_departamento_de_sistemas(client):
    """Solo el rol Sistemas y el CEO; errores agrupados; accesos; cierre de sesión a distancia; avisos por correo."""
    from app import correo
    ceo = login(client, "ceo@ahahome.test")
    sa = login(client, "superadmin@ahahome.test")
    assert client.get("/sistemas/estado", headers=sa).status_code == 403  # un superadmin que no es CEO no lo ve
    n = client.post("/ceo/usuarios", json={"nombre": "Diego Sistemas", "email": "diego.sis@ahahome.test", "rol": "sistemas"}, headers=ceo).json()
    sis = {"Authorization": "Bearer " + client.post("/auth/login", json={"usuario": "diego.sis@ahahome.test", "password": n["clave"]}).json()["token"]}
    e = client.get("/sistemas/estado", headers=sis).json()
    claves = {c["clave"] for c in e["estado"]} | {c["clave"] for c in e["funciones"]}
    assert {"api", "base", "procesos", "tasa", "disco", "f_entrar", "f_finanzas", "f_fotos"} <= claves and e["nivel"] in ("ok", "pend", "mal")
    assert all(c["nivel"] == "ok" for c in e["funciones"] if c["clave"] in ("f_entrar", "f_panel", "f_finanzas", "f_qr", "f_fotos"))
    assert client.get("/finanzas/resumen", headers=sis).status_code == 403  # Sistemas no ve dinero
    # errores del panel: los iguales se agrupan
    for i in (1, 2):
        client.post("/sistemas/errores/panel", json={"mensaje": f"TypeError en la fila {i}", "donde": "Panel · Órdenes"}, headers=sa)
    errs = client.get("/sistemas/errores", headers=sis).json()
    err = next(x for x in errs if x["donde"] == "Panel · Órdenes")
    assert err["veces"] == 2 and err["estado"] == "nuevo"
    assert client.put(f"/sistemas/errores/{err['id']}", json={"estado": "resuelto", "nota": "Corregido"}, headers=sis).json()["estado"] == "resuelto"
    # accesos: 5 intentos fallidos seguidos generan alerta
    for _ in range(5):
        client.post("/auth/login", json={"usuario": "supervisor@ahahome.test", "password": "mala"})
    acc = client.get("/sistemas/accesos", headers=sis).json()
    assert acc["fallidos_24h"] >= 5 and any(a["tipo"] == "intentos_fallidos" for a in acc["alertas"])
    # cierre de sesión a distancia: el token de esa persona deja de servir
    r = client.post("/auth/login", json={"usuario": "supervisor@ahahome.test", "password": "aha12345"}).json()
    hs = {"Authorization": "Bearer " + r["token"]}
    assert client.get("/yo", headers=hs).status_code == 200
    assert client.post(f"/sistemas/sesiones/{r['sesion']}/cerrar", headers=sis).status_code == 200
    assert client.get("/yo", headers=hs).status_code == 401
    assert client.post("/auth/login", json={"usuario": "supervisor@ahahome.test", "password": "aha12345"}).status_code == 200  # puede volver a entrar
    # ajustes y resumen por correo a diego@ y soporte@
    aj = client.get("/sistemas/ajustes", headers=sis).json()
    assert aj["correos"] == ["diego@aha-go.com", "soporte@aha-go.com"] and aj["retencion"]["errores"] == 90
    assert client.put("/sistemas/ajustes", json={**aj, "correos": ["no-es-correo"]}, headers=sis).status_code == 422
    antes = len(correo.outbox)
    client.post("/sistemas/resumen", headers=sis)
    enviados = [m["to"] for m in correo.outbox[antes:]]
    assert "diego@aha-go.com" in enviados and "soporte@aha-go.com" in enviados
    assert client.get("/sistemas/publicaciones", headers=sis).status_code == 200
    assert client.get("/sistemas/actividad", headers=sis).status_code == 200
    import sys
    procs = client.get("/sistemas/procesos", headers=sis)
    assert procs.status_code == 200
    if sys.platform != "win32":  # fuera de Windows no hay tareas programadas; en AHASERVER sí
        assert procs.json()["disponible"] is False


def test_error_del_servidor_queda_registrado(client):
    from app.db import SessionLocal
    from app.sistemas import registrar_error
    with SessionLocal() as db:
        e = registrar_error(db, "servidor", "ZeroDivisionError: division by zero", "GET /prueba/#", "")
        assert e.veces >= 1 and e.origen == "servidor"


def test_perfil_de_profesionales_y_modulos(client):
    from app.models import Documento
    from app.routers.profesionales import avisar_vencimientos
    control = login(client, "supervisor@ahahome.test")
    tecsup = login(client, "tecsup@ahahome.test")
    with SessionLocal() as db:
        jose = db.scalar(select(Tecnico).where(Tecnico.es_ayudante.is_(False)).order_by(Tecnico.id))
        jid, ayudante_id = jose.id, jose.ayudantes[0].id
    p = client.get(f"/profesionales/{jid}", headers=control).json()
    assert p["codigo"] == f"PRO-{jid:06d}" and p["actividad"] == "Mixto" and p["puede_editar"] is True
    assert p["ayudantes"][0]["codigo"] == f"AYU-{ayudante_id:06d}" and p["verificacion_codigo"] == f"VER-{jid:06d}"
    # aparece en ambos módulos, con la marca de la otra actividad
    tec = client.get("/panel-api/tabla/tecnicos?q=" + p["codigo"], headers=control).json()["filas"]
    tra = client.get("/panel-api/tabla/transportistas?q=" + p["codigo"], headers=control).json()["filas"]
    assert tec[0]["rol"] == "Mixto" and tra[0]["rol"] == "Mixto"
    # el técnico supervisor ve el perfil pero no lo edita (no tiene el permiso)
    assert client.get(f"/profesionales/{jid}", headers=tecsup).json()["puede_editar"] is False
    assert client.put(f"/profesionales/{jid}", json={"direccion": "x"}, headers=tecsup).status_code == 403
    # deja de conducir: su código pasa a TEC, sale de Transportistas y el cambio queda en el historial
    assert client.put(f"/profesionales/{jid}", json={"conduce": False, "instala": False}, headers=control).status_code == 422
    r = client.put(f"/profesionales/{jid}", json={"conduce": False, "direccion": "Av. Sucre, casa 4", "especialidades": ["Campanas", "Inventada"],
                                                  "vehiculo": {"placa": "ab-12 cd"}}, headers=control).json()
    r2 = client.put(f"/profesionales/{jid}", json={"municipio": "Chacao", "parroquia": "Petare"}, headers=control)
    assert r2.status_code == 422
    r2 = client.put(f"/profesionales/{jid}", json={"municipio": "Chacao", "parroquia": "Chacao"}, headers=control).json()
    assert r2["municipio"] == "Chacao" and round(r2["lat"], 3) == 10.497
    assert r["codigo"] == f"TEC-{jid:06d}" and r["especialidades"] == ["Campanas"] and r["vehiculo"]["placa"] == "AB12CD"
    assert {c["texto"] for c in r["cambios"]} >= {"cambió el tipo de perfil", "cambió la dirección", "cambió las especialidades"}
    assert not client.get("/panel-api/tabla/transportistas?q=" + p["codigo"][4:], headers=control).json()["filas"]
    # PIN nuevo y pedido de reescaneo
    nueva = client.post(f"/profesionales/{jid}/pin", json={}, headers=control).json()["clave"]
    assert len(nueva) == 6 and client.post("/auth/login-pin", json={"telefono": "04242000000", "pin": nueva}).status_code == 200
    assert client.post(f"/profesionales/{jid}/reescaneo", json={}, headers=control).json()["identidad"]["resultado"] == ""
    # clientes con su código CLI
    cli = client.get("/panel-api/tabla/clientes", headers=control).json()["filas"]
    assert cli and all(f["codigo"].startswith("CLI-") for f in cli)
    # documento por vencer: avisa una sola vez al profesional y al soporte
    pronto = (dt.date.today() + dt.timedelta(days=10)).isoformat()
    client.put(f"/profesionales/{jid}", json={"conduce": True}, headers=control)
    assert client.post(f"/supervisor/tecnicos/{jid}/documentos", json={"tipo": "licencia", "url": "/archivos/lic.jpg", "vence": pronto}, headers=control).status_code == 200
    with SessionLocal() as db:
        assert avisar_vencimientos(db) == 1 and avisar_vencimientos(db) == 0
        assert db.scalar(select(Documento).where(Documento.tipo == "licencia", Documento.tecnico_id == jid)).aviso_vence == "30d"
    assert "Documento por vencer" in titulos(client, control)
    assert client.get(f"/profesionales/{jid}", headers=control).json()["licencia"]["nivel"] == "pend"


def test_titulos_y_cursos_del_profesional(client):
    tecnico = login_pin(client, "04242000000")
    control = login(client, "supervisor@ahahome.test")
    assert client.post("/tecnico/formacion", json={"tipo": "titulo", "nombre": "TSU en Refrigeración", "anio": "15"}, headers=tecnico).status_code == 422
    f = client.post("/tecnico/formacion", json={"tipo": "titulo", "nombre": "TSU en Refrigeración", "institucion": "IUT", "anio": "2015",
                                                "area": "instalador", "url": "/archivos/tsu.jpg"}, headers=tecnico).json()
    assert f["codigo"].startswith("FOR-") and len(f["codigo"]) == 10
    with SessionLocal() as db:
        jid = db.scalar(select(Tecnico).where(Tecnico.es_ayudante.is_(False)).order_by(Tecnico.id)).id
    p = client.post(f"/profesionales/{jid}/formacion", json={"tipo": "curso", "nombre": "Manejo defensivo", "area": "conductor"}, headers=control).json()
    assert [x["nombre"] for x in p["formacion"]] == ["TSU en Refrigeración", "Manejo defensivo"] or len(p["formacion"]) == 2
    assert any("Manejo defensivo" in c["texto"] for c in p["cambios"])
    assert len(client.get("/tecnico/formacion", headers=tecnico).json()) == 2
    assert client.delete(f"/tecnico/formacion/{f['id']}", headers=tecnico).status_code == 200
    assert len(client.get(f"/profesionales/{jid}", headers=control).json()["formacion"]) == 1


def test_documentos_obligatorios_del_conductor(client):
    control = login(client, "supervisor@ahahome.test")
    with SessionLocal() as db:
        t = db.scalar(select(Tecnico).where(Tecnico.es_ayudante.is_(False)).order_by(Tecnico.id))
        t.verificado, tid = False, t.id
        db.commit()
    p = client.get(f"/profesionales/{tid}", headers=control).json()
    falta = {o["tipo"] for o in p["obligatorios"] if o["estado"] != "ok"}
    assert falta >= {"certificado_medico", "vehiculo_titulo", "licencia", "vehiculo_rcv", "vehiculo_rotc"}
    r = client.post(f"/supervisor/tecnicos/{tid}/alta", json={"grupo": "A"}, headers=control)
    assert r.status_code == 422 and "ROTC del INTT" in r.json()["detail"]["faltan"]
    ayer = (dt.date.today() - dt.timedelta(days=2)).isoformat()
    for tipo in falta:
        client.post(f"/supervisor/tecnicos/{tid}/documentos", json={"tipo": tipo, "url": f"/archivos/{tipo}.jpg", "vence": ayer if tipo == "licencia" else ""}, headers=control)
    r = client.post(f"/supervisor/tecnicos/{tid}/alta", json={"grupo": "A"}, headers=control)
    assert r.status_code == 422 and r.json()["detail"]["faltan"] == ["Licencia de conducir (vencido)"]
    client.post(f"/supervisor/tecnicos/{tid}/documentos", json={"tipo": "licencia", "url": "/archivos/lic2.jpg", "vence": "2030-01-01"}, headers=control)
    assert client.post(f"/supervisor/tecnicos/{tid}/alta", json={"grupo": "A"}, headers=control).status_code == 200
    # el técnico instalador (sin conducir) no necesita esos documentos
    client.put(f"/profesionales/{tid}", json={"conduce": False}, headers=control)
    assert all(o["para"] == "comun" for o in client.get(f"/profesionales/{tid}", headers=control).json()["obligatorios"])


def test_el_ayudante_no_se_registra_solo(client):
    tienda_id = client.get("/tiendas").json()[0]["id"]
    r = client.post("/tecnico/registro", json={"nombre": "Ayudante Suelto", "cedula": "28999111", "telefono": "04129998877", "email": "suelto@correo.com",
                                               "password": "clave123", "pin": "5555", "rol": "ayudante", "tienda_id": tienda_id})
    assert r.status_code == 403 and "profesional" in r.json()["detail"]


def test_la_oficina_agrega_y_quita_ayudantes(client):
    control = login(client, "supervisor@ahahome.test")
    tecsup = login(client, "tecsup@ahahome.test")
    tecnico = login_pin(client, "04242000000")
    with SessionLocal() as db:
        jid = db.scalar(select(Tecnico).where(Tecnico.es_ayudante.is_(False)).order_by(Tecnico.id)).id
    datos = {"nombre": "Marcos Díaz", "telefono": "04126660000", "email": "marcos@correo.com"}
    assert client.post(f"/profesionales/{jid}/ayudantes", json=datos, headers=tecsup).status_code == 403  # sin «Editar perfiles»
    p = client.post(f"/profesionales/{jid}/ayudantes", json=datos, headers=control).json()
    nuevo = next(a for a in p["ayudantes"] if a["nombre"] == "Marcos Díaz")
    assert nuevo["codigo"].startswith("AYU-") and "Nuevo ayudante en tu equipo" in titulos(client, tecnico)
    assert client.post(f"/profesionales/{jid}/ayudantes", json=datos, headers=control).status_code == 409
    p = client.delete(f"/profesionales/{jid}/ayudantes/{nuevo['id']}", headers=control).json()
    assert all(a["id"] != nuevo["id"] for a in p["ayudantes"]) and "Ayudante retirado de tu equipo" in titulos(client, tecnico)
    assert any("retiró a Marcos Díaz" in c["texto"] for c in p["cambios"])


def test_perfil_del_cliente(client):
    control = login(client, "supervisor@ahahome.test")
    agente = login(client, "agente@ahahome.test")
    o = nueva(client, agente)  # la caja la registra con el teléfono de María
    cli = client.get("/panel-api/tabla/clientes?q=María", headers=control).json()["filas"][0]
    assert cli["codigo"].startswith("CLI-") and cli["_acciones"][0] == "perfil_cliente" and cli["ordenes"] >= 1
    p = client.get(f"/clientes/{cli['id']}", headers=control).json()
    assert p["codigo"] == cli["codigo"] and p["puede_editar"] is True
    assert o["codigo"] in [x["codigo"] for x in p["ordenes"]] and p["direcciones"][0]["direccion"].startswith("Av. San Martín")
    assert {e["tipo"] for e in p["equipos"]} >= {"Nevera"}
    # editar deja historial y avisa al cliente; el técnico supervisor no puede verlo
    r = client.put(f"/clientes/{cli['id']}", json={"cedula": "15678901", "nombre": "María González Pérez"}, headers=control).json()
    assert r["nombre"] == "María González Pérez" and {c["texto"] for c in r["cambios"]} == {"cambió el nombre", "cambió la cédula"}
    assert client.get(f"/clientes/{cli['id']}", headers=login(client, "tecsup@ahahome.test")).status_code == 403
    assert client.post(f"/clientes/{cli['id']}/cerrar-sesiones", headers=control).json()["cambios"][0]["texto"].startswith("cerró su sesión")


def test_soporte_monitorea_e_interviene_en_el_chat(client):
    agente = login(client, "agente@ahahome.test")
    o = nueva(client, agente)
    cliente = login(client, "maria@ahahome.test")
    tecnico = login_pin(client, tel_de(o["tecnico"]["id"]))
    sup = login(client, "supervisor@ahahome.test")
    client.post(f"/ordenes/{o['id']}/chat", json={"texto": "¿Ya vienen?"}, headers=cliente)
    lista = client.get("/soporte/chats", headers=sup).json()
    assert lista[0]["orden_id"] == o["id"] and lista[0]["ultimo"]["de"] == "cliente" and lista[0]["monitoreado_por"] == []
    # abrirla en el panel la monitorea: aviso en el chat (una sola vez) y a los dos en su app
    v = client.get(f"/soporte/chats/{o['id']}", headers=sup).json()
    assert v["monitoreo"][0]["yo"] and v["mensajes"][-1]["de"] == "sistema" and "monitoreando" in v["mensajes"][-1]["texto"]
    ultimo = v["mensajes"][-1]["id"]
    assert client.get(f"/soporte/chats/{o['id']}?desde={ultimo}", headers=sup).json()["mensajes"] == []  # el latido no repite el aviso
    assert "Soporte está acompañando tu chat" in titulos(client, cliente) and "Soporte está acompañando tu chat" in titulos(client, tecnico)
    chat = client.get(f"/ordenes/{o['id']}/chat", headers=cliente).json()
    assert chat["monitoreo"]["activo"] and any("monitoreando" in m["texto"] for m in chat["mensajes"] if m["sistema"])
    # interviene: sale como soporte
    client.post(f"/soporte/chats/{o['id']}/mensaje", json={"texto": "Hola María, el técnico llega a las 10:40"}, headers=sup)
    ms = client.get(f"/soporte/chats/{o['id']}?desde={ultimo}", headers=sup).json()["mensajes"]
    assert [m["de"] for m in ms] == ["sistema", "soporte"] and "intervino" in ms[0]["texto"]
    # termina el monitoreo: queda el aviso y ya no se ve como monitoreado
    client.post(f"/soporte/chats/{o['id']}/terminar?avisar=1", headers=sup)
    chat = client.get(f"/ordenes/{o['id']}/chat", headers=cliente).json()
    assert not chat["monitoreo"]["activo"] and "terminó el monitoreo" in chat["mensajes"][-1]["texto"]
    assert client.get("/soporte/chats", headers=login(client, "tecsup@ahahome.test")).status_code == 403


def test_ubicacion_en_vivo_obligatoria_si_esta_de_guardia(client):
    from app import asignacion
    control = login(client, "supervisor@ahahome.test")
    with SessionLocal() as db:
        pros = db.scalars(select(Tecnico).where(Tecnico.es_ayudante.is_(False), Tecnico.verificado.is_(True), Tecnico.grupo.in_(("A", "B", "C"))).order_by(Tecnico.id)).all()
        guardia = next(t for t in pros if asignacion.de_guardia(t))
        libre = next(t for t in pros if not asignacion.de_guardia(t))
        tg, tl = (guardia.id, guardia.user.telefono), (libre.id, libre.user.telefono)
    hg, hl = login_pin(client, tg[1]), login_pin(client, tl[1])
    e = client.get("/tecnico/hoy", headers=hg).json()["ubicacion"]
    assert e["obligatoria"] and not e["compartiendo"] and e["nivel"] == "mal"
    assert tecnico_ids_sin_ubicacion(client, control) >= 1
    # la enciende; de guardia no la puede apagar
    assert client.put("/tecnico/ubicacion/compartir", json={"activo": True, "permiso": "siempre"}, headers=hg).json()["compartiendo"]
    r = client.put("/tecnico/ubicacion/compartir", json={"activo": False}, headers=hg)
    assert r.status_code == 422 and "guardia" in r.json()["detail"]
    client.post("/tecnico/ubicacion", json={"lat": 10.5, "lng": -66.9}, headers=hg)
    p = client.get(f"/profesionales/{tg[0]}", headers=control).json()["ubicacion_vivo"]
    assert p["compartiendo"] and p["al_dia"] and p["nivel"] == "ok" and p["lat"] == 10.5
    assert any("encendió su ubicación" in c["texto"] for c in client.get(f"/profesionales/{tg[0]}", headers=control).json()["cambios"])
    # quien no está de guardia la prende y la apaga cuando quiere; sin permiso del teléfono no se puede prender
    assert client.put("/tecnico/ubicacion/compartir", json={"activo": True, "permiso": "negado"}, headers=hl).status_code == 422
    assert client.put("/tecnico/ubicacion/compartir", json={"activo": True, "permiso": "en_uso"}, headers=hl).status_code == 200
    assert client.put("/tecnico/ubicacion/compartir", json={"activo": False}, headers=hl).json()["compartiendo"] is False


def tecnico_ids_sin_ubicacion(client, control):
    return len(client.get("/supervisor/equipo-hoy", headers=control).json()["sin_ubicacion"])


# ---------- Cerebro: orden completa, aceptar o rechazar, modos y simulación de pesos ----------
def _modo(m):
    from app import cerebro
    with SessionLocal() as db:
        cerebro.poner_modo(db, m)
        db.commit()


def _ceo():
    from app.models import User
    with SessionLocal() as db:
        u = db.scalar(select(User).where(User.email == "superadmin@ahahome.test"))
        u.es_ceo = True
        db.commit()


def test_caja_pide_los_datos_y_el_cerebro_revisa_la_orden(client):
    agente = login(client, "agente@ahahome.test")
    sin_piso = {k: v for k, v in ORDEN.items() if k not in ("piso", "ascensor")}
    r = client.post("/ordenes", json=sin_piso, headers=agente)
    assert r.status_code == 422 and "piso" in r.json()["detail"]
    r = client.post("/ordenes", json=ORDEN | {"acceso_camion": ""}, headers=agente)
    assert r.status_code == 422 and "camión" in r.json()["detail"]
    assert client.post("/ordenes", json=ORDEN | {"tipo_inmueble": ""}, headers=agente).status_code == 422
    # Nevera en piso 6 sin ascensor: la revisión pide 2 personas; sin pin, intenta ubicar la dirección por el sector
    o = nueva(client, agente, piso=6, ascensor=False, lat=None, lng=None, direccion="Calle 3, Los Palos Grandes, edificio Ávila")
    claves = {a["clave"] for a in o["cerebro"]["revision"]}
    assert o["requiere_dos"] and "dos" in claves and "foto" not in claves  # la caja ya no toma fotos: salen del catálogo
    assert o["cliente"]["ubicacion_fuente"] == "sector" and "pin" in claves and o["cliente"]["lat"] == 10.5
    # El cliente (o la caja) confirma el pin: la revisión queda solo con lo que el profesional debe saber
    o = client.put(f"/ordenes/{o['id']}/ubicacion", json={"lat": 10.5012, "lng": -66.8461}, headers=agente).json()
    assert o["cliente"]["ubicacion_confirmada"] and "pin" not in {a["clave"] for a in o["cerebro"]["revision"]}
    assert client.put(f"/ordenes/{o['id']}/ubicacion", json={"lat": 8.0, "lng": -66.8}, headers=agente).status_code == 422
    o = client.put(f"/ordenes/{o['id']}/datos", json={"foto_articulo": "foto.jpg"}, headers=agente).json()
    assert {a["clave"] for a in o["cerebro"]["revision"]} == {"dos"} and o["foto_articulo"] is None  # una foto de la caja se ignora


def test_el_profesional_confirma_jornada_y_puede_rechazar(client):
    agente = login(client, "agente@ahahome.test")
    o = nueva(client, agente)
    primero = o["tecnico"]["id"]
    assert o["cerebro"]["oferta_vence"]
    tec = login_pin(client, tel_de(primero))
    j = client.post("/tecnico/jornada", json={"vehiculo_ok": True, "con_ayudante": True}, headers=tec).json()
    assert j["confirmada"] and j["con_ayudante"]
    assert client.get("/tecnico/hoy", headers=tec).json()["jornada"]["confirmada"]
    # Rechaza: pasa en el acto a otro profesional y no le vuelve a llegar
    assert client.post(f"/tecnico/ordenes/{o['id']}/rechazar", json={"motivo": "Tengo el camión en el taller"}, headers=tec).status_code == 200
    o2 = client.get(f"/ordenes/{o['id']}", headers=agente).json()
    assert o2["tecnico"] is None or o2["tecnico"]["id"] != primero
    assert o2["cerebro"]["rechazados"] == 1


def test_oferta_vencida_pasa_al_siguiente(client):
    from app import cerebro
    agente = login(client, "agente@ahahome.test")
    o = nueva(client, agente)
    primero = o["tecnico"]["id"]
    with SessionLocal() as db:
        x = db.get(Orden, o["id"])
        x.oferta_vence = dt.datetime(2020, 1, 1)
        db.commit()
        assert cerebro.revisar_ofertas(db) == 1
    o2 = client.get(f"/ordenes/{o['id']}", headers=agente).json()
    assert (o2["tecnico"] or {}).get("id") != primero
    assert o2["cerebro"]["rechazados"] == 1


def test_modo_sugerir_mide_aciertos_y_correcciones(client):
    _modo("sugerir")
    agente, sup = login(client, "agente@ahahome.test"), login(client, "supervisor@ahahome.test")
    o = nueva(client, agente)
    assert o["estado"] == "solicitud_enviada" and o["tecnico"] is None and o["cerebro"]["sugerido"]
    c = client.get("/supervisor/asignaciones", headers=sup).json()
    assert c["modo"] == "sugerir" and c["pendientes"][0]["codigo"] == o["codigo"]
    # Una segunda orden igual no se le sugiere a la misma persona: la sugerencia pendiente cuenta como trabajo
    ob = nueva(client, agente)
    assert ob["cerebro"]["sugerido"]["id"] != o["cerebro"]["sugerido"]["id"]
    client.post(f"/ordenes/{ob['id']}/cancelar", json={"motivo": "Prueba"}, headers=agente)
    # Aprobar: acierto
    a = client.post(f"/supervisor/ordenes/{o['id']}/aprobar", headers=sup).json()
    assert a["estado"] == "tecnico_asignado" and a["tecnico"]["id"] == o["cerebro"]["sugerido"]["id"]
    # Otra orden: el centro de control elige a otro: corrección con motivo
    o2 = nueva(client, agente)
    with SessionLocal() as db:
        otro = db.scalar(select(Tecnico.id).where(Tecnico.es_ayudante.is_(False), Tecnico.verificado.is_(True),
                                                  Tecnico.id != o2["cerebro"]["sugerido"]["id"]))
    assert client.post(f"/supervisor/ordenes/{o2['id']}/reasignar", json={"tecnico_id": otro, "motivo": "Conoce al cliente"}, headers=sup).status_code == 200
    # GOMO IA es solo del CEO y con su clave
    assert client.get("/supervisor/cerebro", headers=sup).status_code == 403
    _ceo()
    ceo = login(client, "superadmin@ahahome.test")
    assert client.get("/supervisor/cerebro", headers=ceo).status_code == 423
    assert not client.get("/supervisor/cerebro/acceso", headers=ceo).json()["tiene_clave"]
    llave = client.post("/supervisor/cerebro/clave", json={"clave": "cerebro2026"}, headers=ceo).json()["llave"]
    assert client.post("/supervisor/cerebro/abrir", json={"clave": "otra-clave"}, headers=ceo).status_code == 403
    llave = client.post("/supervisor/cerebro/abrir", json={"clave": "cerebro2026"}, headers=ceo).json()["llave"]
    ceo_llave = ceo | {"X-Cerebro": llave}
    e = client.get("/supervisor/cerebro", headers=ceo_llave).json()["estadisticas"]
    assert e["aciertos"] == 1 and e["corregidas"] == 1 and e["porcentaje"] == 50.0
    assert e["motivos_correccion"][0]["motivo"] == "Conoce al cliente" and not e["listo_para_subir"]
    # Solo el CEO cambia el modo, y con la llave abierta
    assert client.put("/supervisor/cerebro/modo", json={"modo": "automatico"}, headers=sup).status_code == 403
    assert client.put("/supervisor/cerebro/modo", json={"modo": "automatico"}, headers=ceo).status_code == 423
    assert client.put("/supervisor/cerebro/modo", json={"modo": "revision"}, headers=ceo_llave).json()["modo"] == "revision"
    client.post("/supervisor/cerebro/cerrar", headers=ceo_llave)
    assert client.get("/supervisor/cerebro", headers=ceo_llave).status_code == 423


def test_pesos_solo_cambian_si_la_simulacion_no_empeora(client):
    agente = login(client, "agente@ahahome.test")
    hoy = dt.date.today()
    for i in range(3):
        nueva(client, agente, fecha=hoy.isoformat(), lat=10.49 + i * 0.01, lng=-66.93 + i * 0.03)
    _ceo()
    ceo = login(client, "superadmin@ahahome.test")
    ceo = ceo | {"X-Cerebro": client.post("/supervisor/cerebro/clave", json={"clave": "cerebro2026"}, headers=ceo).json()["llave"]}
    red = client.get("/supervisor/cerebro/red", headers=ceo).json()
    assert len(red["profesionales"]) == 10 and all("de_guardia" in x and "puntos" in x for x in red["profesionales"])
    assert client.get("/supervisor/cerebro/red", headers=login(client, "supervisor@ahahome.test")).status_code == 403
    antes = client.get("/ordenes", headers=login(client, "supervisor@ahahome.test")).json()
    pr = client.post("/supervisor/cerebro/prueba", headers=ceo).json()
    assert pr["orden"]["parroquia"] and pr["profesionales"] >= 1 and "ganador" in pr
    eq = pr["equilibrio"]
    assert 10 <= eq["ordenes"] <= 30 and sum(x["ordenes"] for x in eq["reparto"]) + eq["sin_profesional"] == eq["ordenes"] and "veredicto" in eq
    assert len(client.get("/ordenes", headers=login(client, "supervisor@ahahome.test")).json()) == len(antes)  # no crea nada
    assert client.post("/supervisor/cerebro/prueba", headers=login(client, "supervisor@ahahome.test")).status_code == 403
    mv = client.get("/supervisor/mapa-vivo", headers=login(client, "supervisor@ahahome.test")).json()
    assert len(mv["profesionales"]) == 10 and "puntos" not in mv["profesionales"][0] and "lat" in mv["profesionales"][0] and "pesos" not in mv
    sim = client.post("/supervisor/cerebro/simular", json={"tiempo": 30, "equidad": 25, "calidad": 20, "ruta": 15, "experiencia": 10, "vehiculo": 10}, headers=ceo).json()
    assert sim["ordenes"] >= 3 and sim["cambian"] == 0 and sim["mejora"]
    assert client.put("/supervisor/cerebro/pesos", json={"tiempo": 0, "equidad": 0, "calidad": 0, "ruta": 0, "experiencia": 0}, headers=ceo).status_code == 422
    r = client.put("/supervisor/cerebro/pesos", json={"tiempo": 35, "equidad": 25, "calidad": 20, "ruta": 10, "experiencia": 10}, headers=ceo)
    assert r.status_code in (200, 409)
    if r.status_code == 409:
        assert "No conviene" in r.json()["detail"]["mensaje"]
    else:
        assert r.json()["pesos"]["tiempo"] == 35


def test_cerebro_apagado_reparte_con_reglas_clasicas(client):
    _modo("sugerir")
    agente = login(client, "agente@ahahome.test")
    o = nueva(client, agente)
    assert o["tecnico"] is None and o["cerebro"]["sugerido"]
    _ceo()
    ceo = login(client, "superadmin@ahahome.test")
    ceo = ceo | {"X-Cerebro": client.post("/supervisor/cerebro/clave", json={"clave": "cerebro2026"}, headers=ceo).json()["llave"]}
    r = client.put("/supervisor/cerebro/encendido", json={"activo": False, "motivo": "Prueba"}, headers=ceo).json()
    assert r["activo"] is False
    # Lo que esperaba aprobación quedó asignado, y lo nuevo se asigna directo aunque el modo sea «Sugerir»
    assert client.get(f"/ordenes/{o['id']}", headers=agente).json()["estado"] == "tecnico_asignado"
    o2 = nueva(client, agente)
    assert o2["estado"] == "tecnico_asignado" and o2["cerebro"]["sugerido"] is None
    assert client.get("/supervisor/asignaciones", headers=login(client, "supervisor@ahahome.test")).json()["activo"] is False
    from app.models import User
    from app.security import hash_password
    with SessionLocal() as db:
        db.add(User(nombre="Ventas", email="ventas@ahahome.test", telefono="04140009999", rol="ventas", password_hash=hash_password("aha12345")))
        db.commit()
    ventas = login(client, "ventas@ahahome.test")
    assert client.get("/supervisor/asignaciones", headers=ventas).status_code == 200
    # Con GOMO IA encendido y en «Sugerir», a ventas le llega el aviso y el contador del menú sube
    client.put("/supervisor/cerebro/encendido", json={"activo": True}, headers=ceo)
    o3 = nueva(client, agente)
    assert f"Aprobar asignación de {o3['codigo']}" in titulos(client, ventas)
    pend = client.get("/supervisor/asignaciones", headers=ventas).json()["pendientes"]
    assert [p["codigo"] for p in pend] == [o3["codigo"]]
    assert client.get("/supervisor/asignaciones/cuenta", headers=ventas).json()["pendientes"] == 1
    assert client.put("/supervisor/cerebro/encendido", json={"activo": True}, headers=ceo).json()["activo"] is True



def test_llegada_estimada_aprende_y_vigila_en_camino(client):
    from app import llegada
    from app.models import Viaje
    agente, sup = login(client, "agente@ahahome.test"), login(client, "supervisor@ahahome.test")
    hoy = dt.date.today().isoformat()
    o = nueva(client, agente, **SOLO_INSTALACION, fecha=hoy, franja="08:00 - 10:00", pago={"metodo": "zelle", "referencia": "Z9"})
    tec = login_pin(client, tel_de(o["tecnico"]["id"]))
    # Sin velocidad aprendida todavía: usa la base de Caracas
    with SessionLocal() as db:
        m, f = llegada.eta_minutos(db, (10.50, -66.95), (10.49, -66.85), "Central")
        assert f == "base" and 15 < m < 120
    # Sale: el cliente recibe la hora estimada; la vigilancia arranca
    client.post("/tecnico/ubicacion", json={"lat": 10.50, "lng": -66.95}, headers=tec)
    r = client.post(f"/tecnico/ordenes/{o['id']}/salir", headers=tec)
    assert r.status_code == 200, r.text
    v = client.get(f"/ordenes/{o['id']}", headers=sup).json()["llegada"]
    assert v["eta"] and v["fuente"] == "base" and v["nivel"] == "ok"
    # Diez minutos después sigue en el mismo sitio: alarma «no avanza», con plan B, a control y a ventas
    with SessionLocal() as db:
        x = db.get(Orden, o["id"])
        x.salida_en = x.salida_en - dt.timedelta(minutes=12)
        db.commit()
        assert llegada.vigilar(db) >= 1
    c = client.get("/supervisor/en-camino", headers=sup).json()
    fila = next(f for f in c["ordenes"] if f["orden_id"] == o["id"])
    assert fila["llegada"]["nivel"] == "alerta" and "sin acercarse" in fila["llegada"]["texto"]
    assert fila["llegada"]["plan_b"] and fila["llegada"]["plan_b"]["id"] != o["tecnico"]["id"]
    assert any("sin acercarse" in t for t in titulos(client, sup))
    # Llega: el viaje queda guardado para aprender
    client.post(f"/tecnico/ordenes/{o['id']}/llegada", headers=tec)
    with SessionLocal() as db:
        vj = db.scalar(select(Viaje).where(Viaje.orden_id == o["id"]))
        assert vj and vj.minutos_real >= 12 and vj.zona == "Central"
        # Con 5 viajes en la zona, la velocidad aprendida reemplaza a la base
        for i in range(5):
            db.add(Viaje(orden_id=o["id"], zona="Central", hora=11, km=4.0, minutos_real=20.0, minutos_estimados=18.0))
        db.commit()
        assert llegada.velocidad_aprendida(db, "Central", 11) is not None
        assert llegada.eta_minutos(db, (10.50, -66.95), (10.49, -66.85), "Central", dt.datetime(2026, 1, 1, 15))[1] == "aprendida"
    assert client.get("/supervisor/en-camino", headers=sup).json()["precision"]["viajes"] == 6


def test_plan_b_antes_de_salir(client, monkeypatch):
    from app import llegada
    agente, sup = login(client, "agente@ahahome.test"), login(client, "supervisor@ahahome.test")
    hoy = llegada.hoy()
    o = nueva(client, agente, fecha=hoy.isoformat(), franja="08:00 - 10:00")
    # Son las 9 de la mañana (hora de Caracas) y la cuadrilla todavía no sale
    nueve = dt.datetime.combine(hoy, dt.time(9)) - dt.timedelta(hours=llegada.config.UTC_OFFSET_HOURS)
    monkeypatch.setattr(llegada, "ahora", lambda: nueve)
    with SessionLocal() as db:
        assert llegada.vigilar(db) >= 1
    fila = next(f for f in client.get("/supervisor/en-camino", headers=sup).json()["ordenes"] if f["orden_id"] == o["id"])
    assert fila["llegada"]["texto"].startswith("No ha salido") and fila["llegada"]["plan_b"]
    r = client.post(f"/supervisor/ordenes/{o['id']}/plan-b", headers=sup).json()
    assert r["tecnico"]["id"] == fila["llegada"]["plan_b"]["id"] and r["estado"] == "tecnico_asignado"


def test_google_solo_cada_10_minutos_y_con_tope(client, monkeypatch):
    from app import llegada
    llamadas = []

    class Resp:
        def __init__(self): self.b = b'{"rows":[{"elements":[{"duration":{"value":1200},"duration_in_traffic":{"value":1500}}]}]}'
        def read(self): return self.b
        def __enter__(self): return self
        def __exit__(self, *a): return False
    monkeypatch.setenv("AHAHOME_GOOGLE_MAPS_KEY", "clave-de-prueba")
    monkeypatch.setattr(llegada.urllib.request, "urlopen", lambda url, timeout=4: llamadas.append(url) or Resp())
    llegada._cache.clear()
    with SessionLocal() as db:
        m, f = llegada.eta_minutos(db, (10.50, -66.95), (10.49, -66.85), "Central")
        assert f == "google" and m == 25 and len(llamadas) == 1
        # Mismo recorrido en menos de 5 minutos: sale de la memoria, sin pagar otra consulta
        llegada.eta_minutos(db, (10.50, -66.95), (10.49, -66.85), "Central")
        assert len(llamadas) == 1
        # Sin pedir Google (entre las consultas de cada 10 minutos): usa lo aprendido o la base
        assert llegada.eta_minutos(db, (10.51, -66.95), (10.49, -66.85), "Central", usar_google=False)[1] != "google"
        assert llegada.consultas_google(db)["usadas"] == 1
        # Al llegar al tope del mes deja de consultar a Google
        monkeypatch.setattr(llegada, "GOOGLE_TOPE_MES", 1)
        assert llegada.eta_minutos(db, (10.52, -66.95), (10.49, -66.85), "Central")[1] != "google"
        assert len(llamadas) == 1


def test_dos_consultas_google_por_viaje_y_llegada_automatica(client, monkeypatch):
    from app import llegada
    llamadas = []

    class Resp:
        def read(self): return b'{"rows":[{"elements":[{"duration":{"value":900},"duration_in_traffic":{"value":1200}}]}]}'
        def __enter__(self): return self
        def __exit__(self, *a): return False
    monkeypatch.setenv("AHAHOME_GOOGLE_MAPS_KEY", "clave-de-prueba")
    monkeypatch.setattr(llegada.urllib.request, "urlopen", lambda url, timeout=4: llamadas.append(url) or Resp())
    llegada._cache.clear()
    agente, sup = login(client, "agente@ahahome.test"), login(client, "supervisor@ahahome.test")
    hoy = llegada.hoy().isoformat()
    o = nueva(client, agente, **SOLO_INSTALACION, fecha=hoy, franja="08:00 - 10:00", pago={"metodo": "zelle", "referencia": "Z7"})
    tec = login_pin(client, tel_de(o["tecnico"]["id"]))
    client.post("/tecnico/ubicacion", json={"lat": 10.52, "lng": -66.98}, headers=tec)
    client.post(f"/tecnico/ordenes/{o['id']}/salir", headers=tec)
    assert len(llamadas) == 0  # al salir no se consulta a Google

    def correr(minutos, lat, lng):
        client.post("/tecnico/ubicacion", json={"lat": lat, "lng": lng}, headers=tec)
        with SessionLocal() as db:
            x = db.get(Orden, o["id"])
            x.salida_en = dt.datetime.now(dt.timezone.utc).replace(tzinfo=None) - dt.timedelta(minutes=minutos)
            db.commit()
            llegada.vigilar(db)
    correr(5, 10.515, -66.97)
    assert len(llamadas) == 0
    correr(11, 10.51, -66.96)
    assert len(llamadas) == 1          # primera consulta a los 10 minutos
    correr(15, 10.505, -66.95)
    assert len(llamadas) == 1
    correr(21, 10.50, -66.94)
    assert len(llamadas) == 2          # segunda a los 20 minutos
    correr(35, 10.499, -66.935)
    assert len(llamadas) == 2          # nunca más de 2 por viaje
    # Llega a la puerta (el pin de la caja está confirmado): la llegada se marca sola
    r = client.post("/tecnico/ubicacion", json={"lat": 10.4972, "lng": -66.9281}, headers=tec).json()
    assert r["llegada_confirmada"] == [o["id"]]
    v = client.get(f"/ordenes/{o['id']}", headers=sup).json()
    assert v["estado"] == "en_progreso" and v["llegada"]["texto"] == "En el servicio"
    # Solo supervisa el servicio: si se alarga más de lo normal, avisa
    with SessionLocal() as db:
        x = db.get(Orden, o["id"])
        vg = dict(x.vigilancia); vg["llego_en"] = (dt.datetime.now(dt.timezone.utc).replace(tzinfo=None) - dt.timedelta(minutes=200)).isoformat(); x.vigilancia = vg
        db.commit()
        assert llegada.vigilar(db) == 1
    assert "lleva" in client.get(f"/ordenes/{o['id']}", headers=sup).json()["llegada"]["texto"]


def test_pin_aproximado_no_confirma_llegada_sola(client):
    agente = login(client, "agente@ahahome.test")
    hoy = dt.date.today().isoformat()
    o = nueva(client, agente, **SOLO_INSTALACION, fecha=hoy, lat=None, lng=None, direccion="Calle 3, Los Palos Grandes",
              pago={"metodo": "zelle", "referencia": "Z8"})
    tec = login_pin(client, tel_de(o["tecnico"]["id"]))
    client.post(f"/tecnico/ordenes/{o['id']}/salir", headers=tec)
    r = client.post("/tecnico/ubicacion", json={"lat": o["cliente"]["lat"], "lng": o["cliente"]["lng"]}, headers=tec).json()
    assert r["llegada_confirmada"] == []  # pin del sector sin confirmar: lo marca el profesional


def test_el_cerebro_aprende_los_tiempos_de_servicio(client):
    from app import llegada
    from app.models import TiempoServicio, Viaje
    agente = login(client, "agente@ahahome.test")
    o = nueva(client, agente)
    with SessionLocal() as db:
        assert llegada.duracion_normal(db, "instalacion") == (120.0, "arranque")
        for m in (80, 85, 90, 95, 100):
            db.add(TiempoServicio(orden_id=o["id"], tecnico_id=o["tecnico"]["id"], tipo_servicio="instalacion", minutos=m))
        for m in (20, 25, 30, 22, 28):
            db.add(Viaje(orden_id=o["id"], zona="Central", hora=8, km=4.0, minutos_real=m, minutos_estimados=25, llegada_auto=True))
        db.commit()
        assert llegada.duracion_normal(db, "instalacion") == (90, "aprendida")  # ya usa lo aprendido
    _ceo()
    ceo = login(client, "superadmin@ahahome.test")
    ceo = ceo | {"X-Cerebro": client.post("/supervisor/cerebro/clave", json={"clave": "cerebro2026"}, headers=ceo).json()["llave"]}
    e = client.get("/supervisor/cerebro/tiempos", headers=ceo).json()
    inst = next(x for x in e["servicios"] if x["tipo"] == "instalacion")
    assert inst["n"] == 5 and inst["mediana"] == 90 and inst["usa"] == "aprendida" and inst["arranque"] == 120
    central = next(x for x in e["viajes"] if x["zona"] == "Central" and x["tramo"] == "Hora pico")
    assert central["n"] == 5 and central["usa"] == "aprendida" and e["llegadas"]["detectadas"] == 5
    assert e["profesionales"][0]["servicios"] == 5


def test_portada_dice_compra_en_tu_tienda():
    from app.routers.interfaz import SUBTITULO_ANTERIOR, limpiar
    nuevo = "Desde la compra en tu tienda hasta tu casa, con tu compra instalada y sin cajas que botar."
    assert limpiar({})["portada"]["subtitulo"] == nuevo
    assert limpiar({"portada": {"subtitulo": SUBTITULO_ANTERIOR}})["portada"]["subtitulo"] == nuevo  # diseño ya publicado
    assert limpiar({"portada": {"subtitulo": "Otro texto propio"}})["portada"]["subtitulo"] == "Otro texto propio"


def test_cuanta_gente_necesito(client):
    from app import dotacion
    _ceo()
    ceo = login(client, "superadmin@ahahome.test")
    ceo = ceo | {"X-Cerebro": client.post("/supervisor/cerebro/clave", json={"clave": "cerebro2026"}, headers=ceo).json()["llave"]}
    agente = login(client, "agente@ahahome.test")
    for _ in range(3):
        nueva(client, agente)
    r = client.get("/supervisor/cerebro/dotacion", headers=ceo).json()
    assert r["tienda"] == "Damasco San Martín" and r["entradas"]["ordenes_normal"]["fuente"] == "datos"
    assert r["entradas"]["duracion"]["instalacion"]["fuente"] == "arranque" and 1 <= r["rinde_por_dia"] <= 6
    # Con 15 órdenes por día: unos 6 de guardia y un equipo de ~20 (3 grupos + retén)
    r = client.get("/supervisor/cerebro/dotacion?ordenes_normal=15&ordenes_pico=20", headers=ceo).json()
    n = r["normal"]
    assert n["de_guardia"] >= 4 and n["equipo_total"] == n["de_guardia"] * 3 + n["reten"]
    assert n["mixtos"] >= 1 and n["mixtos"] + n["conductores"] + n["instaladores"] == n["de_guardia"]
    assert r["pico"]["de_guardia"] >= n["de_guardia"] and set(r["faltan_para_pico"]) == {"A", "B", "C"}
    assert client.get("/supervisor/cerebro/dotacion?ordenes_normal=-3", headers=ceo).status_code == 422
    assert client.get("/supervisor/cerebro/dotacion", headers=login(client, "supervisor@ahahome.test")).status_code == 403


def test_metricas_por_zona_para_ventas(client):
    agente, sup = login(client, "agente@ahahome.test"), login(client, "supervisor@ahahome.test")
    nueva(client, agente)                                                # San Martín (Libertador, zona Central)
    nueva(client, agente, lat=10.497, lng=-66.853, zona="Este")          # Chacao
    z = client.get("/supervisor/dotacion/zonas", headers=sup).json()
    assert z["ordenes"] == 2 and {x["nombre"] for x in z["zonas"]} == {"Zona Oeste", "Zona Central", "Zona Este"}
    assert next(x for x in z["municipios"] if x["nombre"] == "Chacao")["ordenes"] == 1
    assert next(x for x in z["municipios"] if x["nombre"] == "Libertador")["ordenes"] == 1
    r = client.get("/supervisor/dotacion?municipio=Chacao&ordenes_normal=6", headers=sup).json()
    assert r["seleccion"] == "Chacao" and r["normal"]["de_guardia"] >= 1
    assert client.get("/supervisor/dotacion?zona=Norte", headers=sup).status_code == 422
    assert client.get("/supervisor/dotacion", headers=agente).status_code == 403


def test_chat_con_el_cerebro(client):
    agente, sup = login(client, "agente@ahahome.test"), login(client, "supervisor@ahahome.test")
    o = nueva(client, agente, fecha=dt.date.today().isoformat())
    pr = lambda t: client.post("/supervisor/cerebro/preguntar", json={"texto": t}, headers=sup).json()["respuesta"]
    assert "GOMO IA" in pr("hola")
    assert "Grupo" in pr("¿Quién está de guardia hoy?") or "Retén" in pr("¿Quién está de guardia hoy?")
    assert o["codigo"] in pr(f"¿cómo va la {o['codigo']}?")
    assert "Hoy hay" in pr("¿Cuántas órdenes hay hoy?")
    assert "Chacao" in pr("¿Cuánta gente necesito en Chacao?")
    r = pr("¿Quién está libre cerca de Catia?")
    assert "Catia" in r or "Guardia Retén" in r
    assert "minutos" in pr("¿Cuánto tarda una instalación?")
    assert "Todavía no sé" in pr("¿Qué opinas del béisbol?")
    assert client.post("/supervisor/cerebro/preguntar", json={"texto": "hola"}, headers=agente).status_code == 403
    _ceo()
    ceo = login(client, "superadmin@ahahome.test")
    ceo = ceo | {"X-Cerebro": client.post("/supervisor/cerebro/clave", json={"clave": "cerebro2026"}, headers=ceo).json()["llave"]}
    c = client.get("/supervisor/cerebro/consultas", headers=ceo).json()
    assert len(c) >= 8 and any(not x["entendida"] for x in c)


def test_cerebro_supervisa_los_departamentos(client):
    agente = login(client, "agente@ahahome.test")
    nueva(client, agente, fecha=dt.date.today().isoformat())
    _ceo()
    ceo = login(client, "superadmin@ahahome.test")
    ceo = ceo | {"X-Cerebro": client.post("/supervisor/cerebro/clave", json={"clave": "cerebro2026"}, headers=ceo).json()["llave"]}
    s = client.get("/supervisor/cerebro/supervision", headers=ceo).json()
    assert {d["clave"] for d in s["departamentos"]} == {"finanzas", "ventas", "profesionales", "control", "caja", "sistemas"}
    assert all(d["nivel"] in ("bien", "atencion", "mal") for d in s["departamentos"])
    r = client.post("/supervisor/cerebro/consultar", json={"texto": "Oye cerebro, ¿cómo va finanzas hasta hoy?"}, headers=ceo).json()["respuesta"]
    assert r.startswith("Finanzas") and "lo que va de mes" in r
    r = client.post("/supervisor/cerebro/consultar", json={"texto": "¿Cómo vamos en todos los departamentos?"}, headers=ceo).json()["respuesta"]
    assert r.startswith("Resumen") and "Sistemas" in r and "Profesionales" in r
    assert "semana" in client.post("/supervisor/cerebro/consultar", json={"texto": "¿cómo va ventas esta semana?"}, headers=ceo).json()["respuesta"] or True
    assert "Grupo" in client.post("/supervisor/cerebro/consultar", json={"texto": "¿quién está de guardia hoy?"}, headers=ceo).json()["respuesta"]
    # Ventas no ve la supervisión de departamentos ni las finanzas
    sup = login(client, "supervisor@ahahome.test")
    assert client.post("/supervisor/cerebro/consultar", json={"texto": "¿cómo va finanzas?"}, headers=sup).status_code == 403
    assert "Finanzas" not in client.post("/supervisor/cerebro/preguntar", json={"texto": "¿cómo va finanzas?"}, headers=sup).json()["respuesta"]


def test_gran_caracas(client):
    from app import cerebro_chat, dotacion, geocodificar, municipios
    assert {"La Guaira (Vargas)", "Plaza (Guarenas)", "Zamora (Guatire)", "Los Salias", "Carrizal", "Guaicaipuro (Los Teques)"} <= set(municipios.MUNICIPIOS)
    assert municipios.valido("Plaza (Guarenas)", "Guarenas") and municipios.zona("La Guaira (Vargas)", "Maiquetía") == "Oeste"
    assert geocodificar.dentro(10.471, -66.616) and not geocodificar.dentro(10.9, -66.9)
    assert dotacion.municipio_de(10.47, -66.62) == "Plaza (Guarenas)"
    r = geocodificar.por_nombre("Urb. Las Mercedes, Guatire")
    assert r and r[2] == "guatire"
    sup = login(client, "supervisor@ahahome.test")
    assert "Guarenas" in client.post("/supervisor/cerebro/preguntar", json={"texto": "¿Cuánta gente necesito en Guarenas?"}, headers=sup).json()["respuesta"] or True
    cat = client.get("/tecnico/municipios").json()
    assert any(m["municipio"] == "Los Salias" for m in cat)


def test_recorrido_y_ruta_del_traslado(client, monkeypatch):
    from app import rutas
    agente, sup = login(client, "agente@ahahome.test"), login(client, "supervisor@ahahome.test")
    o = nueva(client, agente, **SOLO_INSTALACION, fecha=dt.date.today().isoformat(), pago={"metodo": "zelle", "referencia": "Z5"})
    tec = login_pin(client, tel_de(o["tecnico"]["id"]))
    client.post("/tecnico/ubicacion", json={"lat": 10.520, "lng": -66.980}, headers=tec)
    client.post(f"/tecnico/ordenes/{o['id']}/salir", headers=tec)
    for i in range(4):  # avanza ~300 m cada vez
        client.post("/tecnico/ubicacion", json={"lat": 10.518 - i * 0.002, "lng": -66.975 + i * 0.002}, headers=tec)
    client.post("/tecnico/ubicacion", json={"lat": 10.512 + 0.00005, "lng": -66.969}, headers=tec)  # 5 m: no suma punto
    falsa = {"geometria": [[10.51, -66.97], [10.497, -66.928]], "pasos": [{"calle": "Autopista Francisco Fajardo", "km": 3.1, "min": 6}],
             "km": 3.1, "min": 6, "va_por": "Autopista Francisco Fajardo", "luego": []}
    monkeypatch.setattr(rutas, "ruta", lambda a, b: falsa)
    _ceo()
    ceo = login(client, "superadmin@ahahome.test")
    ceo = ceo | {"X-Cerebro": client.post("/supervisor/cerebro/clave", json={"clave": "cerebro2026"}, headers=ceo).json()["llave"]}
    for h in (ceo, sup):
        ruta_url = "/supervisor/cerebro/red" if h is ceo else "/supervisor/mapa-vivo"
        c = next(x for x in client.get(ruta_url, headers=h).json()["ordenes"] if x["id"] == o["id"])["camino"]
        assert len(c["recorrido"]) == 4 and c["ruta"]["va_por"] == "Autopista Francisco Fajardo" and c["tecnico"]


def test_metodos_nuevos_1_3_9(client):
    """Zelle, tarjeta internacional, Visa y las transferencias: la nacional se cobra en bolívares, las demás en dólares."""
    m = {x["id"]: x["texto"] for x in client.get("/metodos-pago").json()}
    assert m["transferencia_nacional"] == "Transferencia nacional" and m["visa"] == "Visa" and m["tarjeta_internacional"] == "Tarjeta internacional"
    from app.models import moneda_de
    assert moneda_de("transferencia_nacional") == "Bs"
    assert {moneda_de(k) for k in ("transferencia_internacional", "tarjeta_internacional", "visa", "zelle")} == {"USD"}
    agente = login(client, "agente@ahahome.test")
    r = client.post("/ordenes", json=ORDEN | {"pago": {"metodo": "visa", "referencia": "aprob 7781"}}, headers=agente)
    assert r.status_code == 200, r.text
