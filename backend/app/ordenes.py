"""Reglas de la orden de servicio: estados, asignación de la cuadrilla, avisos y lo que ve cada rol."""
import datetime as dt

from fastapi import HTTPException
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, object_session

from . import asignacion, codigos, config
from .models import (ESTADO_CANCELADO, ESTADO_TEXTO, TIPO_INMUEBLE_TEXTO, ESTADOS, TIPO_EQUIPO_TEXTO, TIPO_SERVICIO_TEXTO, Articulo, Evento, Orden,
                     Tecnico, User, ahora, dia_caracas, checklist_de, con_retiro, fotos_de)
from .notificar import notificar
from .avisos_push import aviso

ROLES_SEGUIMIENTO = ("supervisor", "superadmin")
ACCESO_TEXTO = {"si": "El camión llega a la puerta", "no": "El camión no llega a la puerta", "limitado": "Acceso limitado para el camión"}


def nuevo_codigo(db: Session) -> str:
    """Código provisional y único mientras la orden aún no tiene número; asignar_codigo() pone el definitivo."""
    import secrets
    return f"TMP-{secrets.token_hex(8)}"


def asignar_codigo(orden: Orden) -> None:
    """ORD-AAMM-NNNNNN: año y mes (Caracas) en que se creó, y el número interno de la orden con mínimo 6 dígitos.
    El número nunca se repite ni se reinicia; después de 999999 sigue en 1000000. Las órdenes viejas conservan su WO-xxxx."""
    aamm = dia_caracas(orden.creado or ahora())[2:7].replace("-", "")
    orden.codigo = f"ORD-{aamm}-{orden.id:06d}"


PATRON_CODIGO = r"\b(?:ord-?\s?(?:(\d{4})-\s?)?(\d{4,9})|wo-?\s?(\d{1,7}))\b"


def buscar_por_codigo(db: Session, texto: str) -> Orden | None:
    """Encuentra una orden por su código, nuevo (ORD-2612-000123) o viejo (WO-4921), aunque lo escriban en minúsculas o sin guiones."""
    import re
    m = re.search(PATRON_CODIGO, (texto or "").lower())
    if not m:
        return None
    if m.group(3):
        return db.scalar(select(Orden).where(Orden.codigo == f"WO-{m.group(3)}"))
    o = db.get(Orden, int(m.group(2)))
    return o if o and o.codigo.startswith("ORD-") else None


def registrar(db: Session, orden: Orden, estado: str, actor: User | None, nota: str = "") -> None:
    orden.estado = estado
    db.add(Evento(orden_id=orden.id, estado=estado, nota=nota, actor_id=actor.id if actor else None))
    from .ventas_avisos import avisar
    avisar(db, orden, estado, nota)  # campana del departamento de ventas


def nombre_articulo(a: Articulo) -> str:
    return a.descripcion or " ".join(x for x in (TIPO_EQUIPO_TEXTO.get(a.tipo, a.tipo), a.marca) if x)


def descripcion(orden: Orden) -> str:
    """Ej.: «Traslado e instalación · Nevera Samsung (instalar), Cocina Mabe»"""
    arts = ", ".join(nombre_articulo(a) + (" (instalar)" if a.instalar and orden.tipo_servicio != "instalacion" else "")
                     for a in orden.articulos)
    return f"{TIPO_SERVICIO_TEXTO.get(orden.tipo_servicio, orden.tipo_servicio)} · {arts}"


def hay_sin_instalar(orden: Orden) -> bool:
    return any(not a.instalar for a in orden.articulos)


def requeridos(orden: Orden) -> tuple[tuple[str, ...], tuple[str, ...]]:
    if orden.dividida:  # cada profesional cierra solo su parte
        if not orden.en_instalacion:
            return checklist_de("traslado"), fotos_de("traslado")
        return checklist_de("instalacion", False, orden.retirar_residuos is not False), fotos_de("instalacion")
    sin = hay_sin_instalar(orden)
    return checklist_de(orden.tipo_servicio, sin, orden.retirar_residuos is not False), fotos_de(orden.tipo_servicio, sin)


def dinero(centavos: int) -> str:
    return f"{centavos / 100:.2f}"


def estado_articulo(orden: Orden, a: Articulo) -> str:
    e = orden.estado
    if e == "cancelado":
        return "Cancelado"
    if e == "completado":
        return "Instalado" if a.instalar else "Entregado"
    if e == "en_progreso":
        return "Instalando" if a.instalar else "Entregado"
    if orden.en_instalacion:
        return "Entregado, por instalar" if a.instalar else "Entregado"
    if e == "en_ruta":
        return "En camino"
    return "En tu casa, por instalar" if orden.tipo_servicio == "instalacion" else "Por retirar en tienda"


def articulos_vista(orden: Orden) -> list[dict]:
    return [{"id": a.id, "tipo": a.tipo, "tipo_texto": TIPO_EQUIPO_TEXTO.get(a.tipo, a.tipo), "nombre": nombre_articulo(a),
             "descripcion": a.descripcion, "marca": a.marca, "modelo": a.modelo, "serial": a.serial, "garantia": a.garantia,
             "instalar": a.instalar, "precio_instalacion": dinero(a.precio_instalacion_centavos),
             "servicio": a.servicio, "servicio_texto": SERVICIO_ARTICULO.get(a.servicio, ""), "precio": dinero(a.precio_instalacion_centavos),
             "precio_por_definir": _por_definir(a), "estado": estado_articulo(orden, a)} for a in orden.articulos]


SERVICIO_ARTICULO = {"traslado": "Traslado", "instalacion": "Instalación", "combo": "Traslado + instalación"}


def _por_definir(a) -> bool:
    """Sin precio en la tabulación: no se cobró en caja. En órdenes viejas solo contaba la instalación."""
    return not a.precio_instalacion_centavos and (bool(a.servicio) or a.instalar)


def nombres_cuadrilla(orden: Orden) -> str:
    if not orden.tecnico:
        return "sin técnico asignado"
    txt = orden.tecnico.user.nombre
    if orden.ayudantes:
        txt += " + ayudantes " + ", ".join(a.user.nombre for a in orden.ayudantes)
    if orden.dividida:
        txt = f"conductor {txt} · técnico {orden.instalador.user.nombre}"
    return txt


def ayudantes_disponibles(tec: Tecnico) -> list[Tecnico]:
    return [a for a in tec.ayudantes if a.verificado and a.disponible and a.user.activo and not a.retirado_en]


def supervisores_de(db: Session, orden: Orden) -> list[User]:
    """Técnico supervisor de la tienda + equipo supervisor + superadmin: todos siguen cada orden."""
    return db.scalars(select(User).where(User.activo.is_(True), or_(
        User.rol.in_(ROLES_SEGUIMIENTO),
        (User.rol == "tecnico_supervisor") & (User.tienda_id == orden.tienda_id)))).all()


def avisar_seguimiento(db: Session, orden: Orden, titulo: str, texto: str) -> None:
    for u in supervisores_de(db, orden):
        notificar(db, u.id, titulo, texto, orden.id)


def poner_cuadrilla(db: Session, orden: Orden, tec: Tecnico | None) -> None:
    """Los ayudantes no se eligen: salen solos con el profesional, los de su equipo que estén activos."""
    orden.tecnico_id, orden.tecnico = (tec.id, tec) if tec else (None, None)
    orden.ayudantes = ayudantes_disponibles(tec) if tec else []


POR_SALIR = ("solicitud_enviada", "tecnico_asignado", "cita_confirmada")


def sincronizar_ayudantes(db: Session, tec: Tecnico | None) -> None:
    """El equipo del profesional cambió (entró, salió, se activó o se pausó un ayudante): sus órdenes por salir
    llevan a los ayudantes activos de su equipo, sin que nadie los toque en la orden."""
    if not tec or tec.es_ayudante:
        return
    db.flush()
    db.refresh(tec, ["ayudantes"])
    equipo = ayudantes_disponibles(tec)
    for o in db.scalars(select(Orden).where(Orden.tecnico_id == tec.id, Orden.estado.in_(POR_SALIR))):
        if not o.en_instalacion:
            o.ayudantes = list(equipo)


def poner_instalador(db: Session, orden: Orden, tec: Tecnico | None) -> None:
    """Técnico aparte para la instalación (solo «traslado e instalación»). None = la misma cuadrilla hace todo."""
    orden.instalador_id, orden.instalador = (tec.id, tec) if tec else (None, None)


def avisar_instalador(db: Session, orden: Orden) -> None:
    if not orden.dividida:
        return
    texto = (f"{descripcion(orden)} · {orden.fecha} {orden.franja} · {orden.direccion}. "
             f"Te toca la instalación: {orden.tecnico.user.nombre} lleva el equipo y te avisamos cuando lo entregue.")
    notificar(db, orden.instalador.user_id, f"Nueva instalación {orden.codigo}", texto, orden.id)


def entregar(db: Session, orden: Orden, actor: User) -> None:
    """El conductor entregó (con el código del cliente): queda la instalación del técnico, con su salida, llegada y cierre."""
    from .llegada import terminar_servicio
    terminar_servicio(db, orden)  # termina la vigilancia del viaje del conductor
    orden.entrega_en = ahora()
    orden.salida_en = orden.eta_llegada = orden.eta_prometida = None  # el viaje del técnico empieza de cero
    orden.distancia_salida, orden.vigilancia = None, {}
    # el acta de la entrega queda guardada; la instalación tiene la suya, y se cierra con el mismo código
    orden.acta = {"entrega": {k: v for k, v in (orden.acta or {}).items() if k != "entrega"}}
    orden.token_intentos = 0
    tec = orden.instalador.user.nombre
    registrar(db, orden, "cita_confirmada", actor, f"Entrega hecha por {orden.tecnico.user.nombre}. Falta la instalación: {tec}")
    notificar(db, orden.instalador.user_id, f"{orden.codigo}: ya puedes salir a instalar",
              f"{orden.tecnico.user.nombre} entregó el equipo en {orden.direccion}. Sal cuando estés listo.", orden.id)
    notificar(db, orden.cliente_id, "Tu equipo fue entregado",
              f"{orden.codigo}: el traslado terminó. {tec} viene a instalarlo; te avisamos cuando salga.", orden.id)
    avisar_seguimiento(db, orden, f"{orden.codigo} entregada · falta la instalación", f"Conductor {orden.tecnico.user.nombre} · técnico {tec}")


def marcar_llegada(db: Session, orden: Orden, actor: User | None, nota: str = "Cuadrilla en el domicilio", auto: bool = False) -> None:
    """La cuadrilla llegó (la marca el profesional o la confirma su ubicación): empieza el servicio."""
    from .llegada import cerrar_viaje
    cerrar_viaje(db, orden, auto)  # GOMO IA aprende cuánto tardó de verdad
    registrar(db, orden, "en_progreso", actor, nota)
    aviso(db, orden.cliente_id, "llegamos", orden.id, codigo=orden.codigo)
    avisar_seguimiento(db, orden, f"{orden.codigo} en progreso", nota)


def avisar_ventas(db: Session, orden: Orden, titulo: str, texto: str) -> None:
    """Departamento de ventas: le llega cada servicio o asignación por aprobar."""
    for u in db.scalars(select(User).where(User.activo.is_(True), User.rol == "ventas")):
        notificar(db, u.id, titulo, texto, orden.id)


def avisar_cuadrilla(db: Session, orden: Orden) -> None:
    texto = f"{descripcion(orden)} · {orden.fecha} {orden.franja} · {orden.direccion}"
    aviso(db, orden.tecnico.user_id, "nueva_orden", orden.id, codigo=orden.codigo, detalle=texto)
    for a in orden.ayudantes:
        notificar(db, a.user_id, f"Nueva orden {orden.codigo}", f"Sales con {orden.tecnico.user.nombre} · {texto}", orden.id)


def dar_orden(db: Session, orden: Orden, tec: Tecnico, actor: User | None, nota: str) -> None:
    """Pone la cuadrilla, abre el plazo para que la acepte y avisa a todos."""
    from . import cerebro
    poner_cuadrilla(db, orden, tec)
    orden.sugerido_id = None
    orden.oferta_vence = cerebro.plazo_oferta(orden)
    registrar(db, orden, "tecnico_asignado", actor,
              f"{nota}: {nombres_cuadrilla(orden)} (Grupo {tec.grupo}, {tec.tienda.nombre})")
    avisar_cuadrilla(db, orden)
    aviso(db, orden.cliente_id, "tecnico_asignado", orden.id, codigo=orden.codigo)


def asignar(db: Session, orden: Orden, actor: User | None, nota: str = "Asignación automática", automatico: bool = True) -> Tecnico | None:
    """automatico=True cuando nadie lo pidió (caja, cambio de fecha, rechazo): ahí manda el modo del cerebro.
    Cuando una persona del centro de control pide «que el sistema elija», se asigna de una vez."""
    from . import cerebro
    tec = asignacion.elegir_tecnico(db, orden)
    modo = cerebro.modo(db) if automatico and cerebro.activo(db) else ""  # apagado: asigna directo, sin sugerencias
    if not tec:
        poner_cuadrilla(db, orden, None)
        orden.sugerido_id, orden.oferta_vence = None, None
        if modo:
            cerebro.anotar(db, orden, modo, None)
        return None
    if modo == "sugerir":
        poner_cuadrilla(db, orden, None)
        orden.sugerido_id, orden.oferta_vence = tec.id, None
        db.add(Evento(orden_id=orden.id, estado=orden.estado, nota=f"GOMO IA sugiere a {tec.user.nombre}: falta que el centro de control lo apruebe",
                      actor_id=actor.id if actor else None))
        cerebro.anotar(db, orden, modo, tec)
        titulo, texto = f"Aprobar asignación de {orden.codigo}", f"GOMO IA sugiere a {tec.user.nombre} ({tec.tienda.nombre}). Apruébalo o elige a otro."
        avisar_seguimiento(db, orden, titulo, texto)
        avisar_ventas(db, orden, titulo, texto)
        return None
    dar_orden(db, orden, tec, actor, nota if modo != "revision" else nota + " (por revisar)")
    if modo == "revision":
        avisar_ventas(db, orden, f"Revisar asignación de {orden.codigo}", f"GOMO IA asignó a {tec.user.nombre}. Revisa si está bien o elige a otro.")
    if modo:  # con GOMO IA apagado no se anota: no es una decisión suya
        cerebro.anotar(db, orden, modo, tec)
    return tec


def aprobar_sugerencia(db: Session, orden: Orden, user: User) -> Tecnico:
    from . import cerebro
    tec = db.get(Tecnico, orden.sugerido_id) if orden.sugerido_id else None
    if not tec:
        raise HTTPException(409, "Esta orden no tiene una sugerencia de GOMO IA por aprobar")
    if not tec.verificado or not tec.disponible or not tec.user.activo:
        raise HTTPException(409, f"{tec.user.nombre} ya no está disponible: elige a otro profesional")
    dar_orden(db, orden, tec, user, f"Aprobada por {user.nombre} (sugerencia de GOMO IA)")
    cerebro.resolver(db, orden, tec.id, user.id)
    return tec


def soltar_oferta(db: Session, orden: Orden, anterior: Tecnico | None, motivo: str) -> Tecnico | None:
    """El profesional rechazó la orden o no respondió: queda fuera de esta orden y pasa al siguiente de la lista."""
    if anterior:
        orden.rechazados = list(orden.rechazados or []) + [anterior.id]
    poner_cuadrilla(db, orden, None)
    orden.oferta_vence = None
    registrar(db, orden, "solicitud_enviada", None, f"{anterior.user.nombre if anterior else 'El profesional'} no tomó la orden: {motivo}")
    db.flush()
    tec = asignar(db, orden, None, "Pasó al siguiente de la lista")
    if not tec and not orden.sugerido_id:
        avisar_seguimiento(db, orden, f"{orden.codigo} sin profesional",
                           f"{motivo}. No hay otro profesional disponible: activa la Guardia Retén o asígnala a mano.")
    return tec


def avisar_nueva_orden(db: Session, orden: Orden) -> None:
    if orden.tecnico:
        texto = f"{descripcion(orden)} · {orden.fecha} {orden.franja} · Asignada a {nombres_cuadrilla(orden)}"
    elif orden.sugerido_id:
        return  # ya se avisó: «Aprobar asignación»
    else:
        texto = f"{descripcion(orden)} · {orden.fecha} {orden.franja} · SIN TÉCNICO DISPONIBLE: activa la Guardia Retén o reasigna"
    avisar_seguimiento(db, orden, f"Nueva orden {orden.codigo} · {orden.tienda.nombre}", texto)


def exigir_estado(orden: Orden, *permitidos: str) -> None:
    if orden.estado not in permitidos:
        raise HTTPException(409, f"La orden está en «{ESTADO_TEXTO.get(orden.estado, orden.estado)}»; este paso no aplica ahora")


def nuevo_token_cierre() -> str:
    import secrets
    return f"{secrets.randbelow(1_000_000):06d}"


def emitir_codigo_cierre(db: Session, orden: Orden, mismo: bool = False) -> None:
    """Código de 6 dígitos (vale 30 min): llega al cliente en su app, en la campanita y por correo. Con «mismo», vuelve
    a dar el código que ya usó el conductor en la entrega, para que el técnico cierre la instalación con él."""
    from . import correo
    orden.token_cierre, orden.token_intentos, orden.token_emitido_en = (orden.token_cierre if mismo and orden.token_cierre else nuevo_token_cierre()), 0, ahora()
    notificar(db, orden.cliente_id, "Tu código de cierre", f"{orden.codigo}: tu código es {orden.token_cierre}"
              f"{' (el mismo de la entrega)' if mismo else ''}. Díctaselo al técnico para cerrar el servicio. Vale {config.CIERRE_MINUTOS} minutos.", orden.id)
    cliente = db.get(User, orden.cliente_id) if orden.cliente_id else None
    if cliente and cliente.email:
        try:
            correo.enviar(cliente.email, f"AHA HOME · Código de cierre {orden.codigo}", correo.plantilla("Tu código de cierre",
                f"<p>Para cerrar el servicio <b>{orden.codigo}</b>, díctale este código al técnico:</p><p style='font-size:32px;font-weight:900;letter-spacing:8px'>{orden.token_cierre}</p>"
                f"<p>Vale {config.CIERRE_MINUTOS} minutos. Si vence, pide otro desde la app.</p>"), f"Tu código de cierre {orden.codigo}: {orden.token_cierre}")
        except Exception:  # el correo nunca debe tumbar el cierre
            pass


def codigo_vigente(orden: Orden) -> bool:
    return bool(orden.token_cierre and orden.token_emitido_en and ahora() - orden.token_emitido_en < dt.timedelta(minutes=config.CIERRE_MINUTOS))


def faltantes_cierre(orden: Orden) -> list[str]:
    hechos = orden.checklist or {}
    fotos = orden.fotos or {}
    chk, fts = requeridos(orden)
    falta = [k for k in chk if not hechos.get(k)]
    falta += [f"foto_{k}" for k in fts if not fotos.get(k)]
    return falta


def ficha(tec: Tecnico | None) -> dict | None:
    if not tec:
        return None
    return {"id": tec.id, "nombre": tec.user.nombre, "cedula": tec.user.cedula, "telefono": tec.user.telefono,
            "foto": tec.foto_perfil or tec.foto_rostro, "grupo": tec.grupo, "tienda": tec.tienda.nombre, "verificado": tec.verificado,
            "rol": "ayudante" if tec.es_ayudante else "tecnico", "conduce": tec.conduce, "instala": tec.instala,
            "codigo": codigos.profesional(tec), "tipo_perfil": codigos.actividad_texto(tec)}


def ficha_cliente(tec: Tecnico | None) -> dict | None:
    """El cliente solo ve la foto (y el nombre) del técnico y del ayudante asignados: nada de cédula ni teléfono."""
    if not tec:
        return None
    d = {"nombre": tec.user.nombre, "foto": tec.foto_perfil or tec.foto_rostro,
         "rol": "ayudante" if tec.es_ayudante else "tecnico"}
    if not tec.es_ayudante:
        from sqlalchemy.orm import object_session
        prom, n = object_session(tec).execute(select(func.avg(Orden.calificacion), func.count(Orden.calificacion))
                                              .where(Orden.tecnico_id == tec.id, Orden.calificacion.is_not(None))).one()
        d["calificacion"] = round(float(prom), 1) if prom is not None else None
        d["calificaciones"] = n
    return d


def _iso(x: dt.datetime | None) -> str | None:
    return x.isoformat() + "Z" if x else None


def linea_de_tiempo(orden: Orden) -> list[dict]:
    cuando = {}
    for e in orden.eventos:
        cuando[e.estado] = e.creado
    actual = ESTADOS.index(orden.estado) if orden.estado in ESTADOS else -1
    return [{"estado": s, "texto": ESTADO_TEXTO[s], "hecho": i <= actual, "actual": i == actual,
             "fecha": _iso(cuando.get(s)) if i <= actual else None} for i, s in enumerate(ESTADOS)]


def _insp(orden: Orden) -> int:
    from sqlalchemy.orm import object_session
    from .routers.precios import precio_inspeccion_centavos
    db = object_session(orden)
    return precio_inspeccion_centavos(db) if db else round(config.INSPECCION_USD * 100)


def _escaneo(orden: Orden) -> dict:
    from .routers.escaneo_cliente import estado
    return estado(orden)


def division(orden: Orden) -> dict | None:
    """Conductor y técnico por separado: qué parte va y quién la hace."""
    if not orden.dividida:
        return None
    return {"fase": "instalacion" if orden.en_instalacion else "traslado",
            "fase_texto": "Instalación (técnico)" if orden.en_instalacion else "Traslado (conductor)",
            "conductor": {"id": orden.tecnico.id, "nombre": orden.tecnico.user.nombre},
            "instalador": {"id": orden.instalador.id, "nombre": orden.instalador.user.nombre},
            "entrega_en": _iso(orden.entrega_en)}


def vista(orden: Orden, rol: str) -> dict:
    """Lo que ve cada rol. El cliente recibe la ficha de seguridad de la cuadrilla cuando ya va en camino."""
    from .routers.tasa import info_pago
    d = {
        "id": orden.id, "codigo": orden.codigo, "estado": orden.estado, "estado_texto": ESTADO_TEXTO.get(orden.estado),
        "tipo_servicio": orden.tipo_servicio, "tipo_servicio_texto": TIPO_SERVICIO_TEXTO.get(orden.tipo_servicio),
        "con_retiro_en_tienda": con_retiro(orden.tipo_servicio),
        "cliente": {"nombre": orden.cliente_nombre, "telefono": orden.cliente_telefono, "direccion": orden.direccion,
                    "referencia": orden.referencia, "lat": orden.lat, "lng": orden.lng, "zona": orden.zona,
                    "tipo_inmueble": orden.tipo_inmueble, "tipo_inmueble_texto": TIPO_INMUEBLE_TEXTO.get(orden.tipo_inmueble, ""),
                    "piso": orden.piso, "ascensor": orden.ascensor, "acceso_camion": orden.acceso_camion,
                    "acceso_camion_texto": ACCESO_TEXTO.get(orden.acceso_camion, ""),
                    "ubicacion_fuente": orden.ubicacion_fuente, "ubicacion_confirmada": orden.ubicacion_confirmada,
                    "puede_mover_pin": orden.estado not in ("completado", "cancelado", "en_progreso")},
        "foto_articulo": orden.foto_articulo, "requiere_dos": orden.requiere_dos,
        "escaneo_cliente": _escaneo(orden),
        "articulos": articulos_vista(orden),
        "compra": {"factura": orden.factura, "numero_factura": orden.numero_factura, "fecha_compra": orden.fecha_compra},
        "pago_instalacion": {**info_pago(orden.pago_metodo, orden.monto_instalacion_centavos + orden.inspeccion_centavos, orden.pago_moneda, orden.pago_tasa),
                             "monto": dinero(orden.monto_instalacion_centavos), "inspeccion": dinero(orden.inspeccion_centavos),
                             "precio_por_definir": any(_por_definir(a) for a in orden.articulos),
                             "referencia": orden.pago_referencia, "pagado": orden.pagado_en is not None,
                             "pagado_en": _iso(orden.pagado_en)},
        "fecha": orden.fecha, "franja": orden.franja,
        "tienda": {"id": orden.tienda.id, "nombre": orden.tienda.nombre, "direccion": orden.tienda.direccion,
                   "lat": orden.tienda.lat, "lng": orden.tienda.lng},
        "linea_de_tiempo": linea_de_tiempo(orden),
        "checklist_requerido": list(requeridos(orden)[0]), "fotos_requeridas": list(requeridos(orden)[1]),
        "retirado_en": _iso(orden.retirado_en), "completado_en": _iso(orden.completado_en),
        "checklist": orden.checklist or {}, "fotos": orden.fotos or {},
        "calificacion": orden.calificacion, "comentario": orden.comentario, "calificacion_etiquetas": orden.calificacion_etiquetas or [],
        "inspeccion": {"requerida": orden.requiere_inspeccion, "fecha": orden.inspeccion_fecha, "franja": orden.inspeccion_franja,
                       "costo": dinero(_insp(orden)), "pagada_en_tienda": orden.inspeccion_centavos > 0},
        "residuos": {"retirar": orden.retirar_residuos is not False, "aplica": orden.tipo_servicio != "traslado",
                     "puede_cambiar": orden.tipo_servicio != "traslado" and orden.estado in ("solicitud_enviada", "tecnico_asignado", "cita_confirmada", "en_ruta")},
        "propina": {"monto": dinero(orden.propina_centavos), "metodo": orden.propina_metodo, "dada": orden.propina_en is not None,
                    "entregada_al_tecnico": orden.propina_entregada_en is not None},
        "creado": _iso(orden.creado),
    }
    from .llegada import vista as vista_llegada
    d["llegada"] = vista_llegada(orden)
    if rol == "cliente" and d["llegada"]:
        d["llegada"] = {k: d["llegada"][k] for k in ("eta", "eta_texto", "salida_en")}  # el cliente solo ve la hora
    if rol != "cliente":
        sug = orden.sugerido_id and object_session(orden).get(Tecnico, orden.sugerido_id)
        d["cerebro"] = {"revision": orden.revision or [], "sugerido": ficha(sug) if sug else None,
                        "oferta_vence": _iso(orden.oferta_vence), "rechazados": len(orden.rechazados or [])}
    from .routers.presupuestos import info_pausa, listo_para_instalar, vigente, vista_presupuesto
    p = vigente(orden)
    d["presupuesto"] = vista_presupuesto(p, rol) if p else None
    d["listo_para_instalar"] = listo_para_instalar(orden)
    d["pausa"] = info_pausa(orden)
    from .routers.conformidad import info as info_conformidad
    d.update(info_conformidad(orden))
    from .routers.penalidad import info_penalidad, info_reprogramar
    d["reprogramar"] = info_reprogramar(orden)
    d["penalidad"] = info_penalidad(orden)
    en_camino = orden.estado in ("en_ruta", "en_progreso", "completado")
    d["division"] = division(orden)
    if rol == "cliente":
        t = orden.en_turno
        # GPS de la cuadrilla solo mientras va en camino o está en su casa
        d["tecnico_gps"] = ({"lat": t.lat_actual, "lng": t.lng_actual, "en": _iso(t.ubicacion_en)}
                            if t and orden.estado in ("en_ruta", "en_progreso") and t.lat_actual else None)
        d["tecnico"] = ficha_cliente(orden.en_turno) if en_camino or orden.en_instalacion else None
        d["ayudantes"] = [ficha_cliente(a) for a in orden.ayudantes] if en_camino and not orden.en_instalacion else []
        d["tecnico_asignado"] = orden.tecnico is not None
        # Código de cierre: el cliente se lo dicta al técnico (o se lo manda por el chat) cuando termina el servicio
        # el código aparece cuando el cliente confirma el acta de conformidad (fusión AHA HOGAR)
        if orden.estado == "en_progreso" and (orden.acta or {}).get("en"):
            vence = orden.token_emitido_en + dt.timedelta(minutes=config.CIERRE_MINUTOS) if orden.token_emitido_en else None
            d["cierre"] = {"token": orden.token_cierre if codigo_vigente(orden) else None, "vencido": not codigo_vigente(orden),
                           "vence_en": _iso(vence), "emitido_en": _iso(orden.token_emitido_en), "minutos": config.CIERRE_MINUTOS}
        else:
            d["cierre"] = {"token": None, "falta_acta": True} if orden.estado == "en_progreso" else None
    else:
        d["tecnico"] = ficha(orden.tecnico)
        d["instalador"] = ficha(orden.instalador) if orden.dividida else None
        d["ayudantes"] = [ficha(a) for a in orden.ayudantes]
        d["faltantes_cierre"] = faltantes_cierre(orden)
    if rol in ("tecnico", "ayudante"):
        # Privacidad: la cuadrilla no ve el teléfono del cliente; se comunica por el chat supervisado
        d["cliente"].pop("telefono", None)
    if rol in ("tecnico", "ayudante"):
        d["cierre"] = {"requiere_token": True, "intentos": orden.token_intentos}
    if rol in ("tecnico_supervisor", "supervisor", "superadmin") and orden.estado in ("en_ruta", "en_progreso"):
        d["cierre"] = {"token": orden.token_cierre}  # para dictarlo por teléfono si el cliente no tiene la app
    if rol in ("agente", "tecnico_supervisor", "supervisor", "superadmin"):
        if con_retiro(orden.tipo_servicio) and config.RETIRO_QR_ORDEN:  # QR de retiro de la orden: en papelera (ver config)
            d["qr"] = f"AHAHOME:{orden.qr_token}"
        from .routers.qr_tiendas import qr_de_tienda
        db = object_session(orden)
        d["qr_cliente"] = qr_de_tienda(db, orden.tienda_id) if db else None  # el QR de la caja, para mostrárselo al cliente
        d["eventos"] = [{"estado": e.estado, "texto": ESTADO_TEXTO.get(e.estado), "nota": e.nota, "fecha": _iso(e.creado)}
                        for e in orden.eventos]
        # la caja ve la orden completa: documento del cliente, quién la creó y quién cobró
        d["cliente"]["documento"] = orden.cliente_documento or ""
        quien = lambda uid: (db.get(User, uid).nombre if db and uid and db.get(User, uid) else None)
        d["creado_por"] = quien(orden.agente_id)
        d["cobrado_por"] = quien(orden.cobrado_por)
    return d


def cancelar(db: Session, orden: Orden, actor: User, motivo: str) -> None:
    exigir_estado(orden, "solicitud_enviada", "tecnico_asignado", "cita_confirmada")
    nota = motivo or "Cancelada"
    if orden.pagado_en:
        nota += f" · REEMBOLSO PENDIENTE de la instalación: USD {dinero(orden.monto_instalacion_centavos)}"
    registrar(db, orden, ESTADO_CANCELADO, actor, nota)
    for t in ([orden.tecnico] if orden.tecnico else []) + list(orden.ayudantes) + ([orden.instalador] if orden.dividida else []):
        notificar(db, t.user_id, f"{orden.codigo} cancelada", motivo or "La orden fue cancelada", orden.id)
    avisar_seguimiento(db, orden, f"{orden.codigo} cancelada", f"{actor.nombre}: {nota}")


def marcar_completada(db: Session, orden: Orden, actor: User) -> None:
    falta = faltantes_cierre(orden)
    if falta:
        raise HTTPException(422, {"mensaje": "Completa el checklist y las fotos antes de cerrar", "faltan": falta})
    orden.completado_en = ahora()
    from .llegada import terminar_servicio
    terminar_servicio(db, orden)  # la vigilancia termina: anota cuánto duró el servicio para aprender los tiempos
    nota = ("Entrega en empaque original completada" if orden.tipo_servicio == "traslado"
            else "Instalación y retiro de embalaje completados" if orden.retirar_residuos is not False
            else "Instalación completada · el cliente se quedó con el empaque")
    nota += " · cerrado con el código del cliente"
    registrar(db, orden, "completado", actor, nota)
    aviso(db, orden.cliente_id, "servicio_completado", orden.id, codigo=orden.codigo)
    avisar_seguimiento(db, orden, f"{orden.codigo} completada", f"{descripcion(orden)} · {nombres_cuadrilla(orden)}")
