"""Tasa oficial del BCV automática: el servidor la busca en bcv.org.ve y la deja cargada sin que nadie la escriba.

- Busca a las 4:30 p. m. (el BCV publica la tasa del día hábil siguiente en la tarde) y otra vez a las 8:00 a. m.
  por si no la consiguió; también se puede pedir a mano desde el panel («Traer del BCV ahora»).
- La guarda con la «Fecha valor» que publica el BCV y la fuente «BCV automático». La carga manual sigue igual de respaldo.
- Si cambia más de un 10 % frente a la tasa vigente no se aplica sola: queda «por confirmar» en el panel.
- Si falla (página caída o cambiada) la caja sigue con la última tasa y Sistemas lo ve en su semáforo.

Certificado: la página del BCV suele enviar su certificado sin la cadena completa. En Windows se usa el almacén del
sistema (truststore), que completa la cadena solo; nunca se apaga la verificación.
"""
import datetime as dt
import json
import logging
import os
import re
import ssl
import threading
import time

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import ConfigSistema, TasaCambio, ahora

log = logging.getLogger("ahahome.bcv")
URL = os.environ.get("AHAHOME_BCV_URL", "https://www.bcv.org.ve/")
CAMBIO_MAXIMO = 0.10          # más de 10 % de diferencia con la vigente: pide confirmación
HORAS = ((16, 30), (8, 0))   # hora de Caracas en que se busca
CARACAS = dt.timedelta(hours=-4)
FUENTE = "BCV automático"
_CLAVE = "bcv_estado"
_lock = threading.Lock()


def _contexto_ssl() -> ssl.SSLContext | bool:
    try:
        import truststore  # usa el almacén de certificados del sistema (en Windows completa la cadena del BCV)
        return truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    except Exception:
        return True


def _numero(texto: str) -> float:
    """«487,12340000» o «1.234,56» → 487.1234 / 1234.56."""
    t = re.sub(r"[^\d,\.]", "", texto)
    if "," in t:
        t = t.replace(".", "").replace(",", ".")
    return float(t)


def leer_pagina(html: str) -> tuple[float, str]:
    """Saca la tasa del dólar y la fecha valor de la portada del BCV. Lanza ValueError si la página cambió."""
    i = html.find('id="dolar"')
    if i < 0:
        raise ValueError("La página del BCV no tiene el recuadro del dólar (¿cambió su diseño?)")
    m = re.search(r"<strong>\s*([\d\.,]+)\s*</strong>", html[i:i + 3000])
    if not m:
        raise ValueError("No encontré la cifra del dólar en la página del BCV")
    tasa = _numero(m.group(1))
    if not 1 <= tasa <= 10_000_000:
        raise ValueError(f"La cifra del BCV no parece una tasa: {m.group(1)}")
    f = re.search(r'Fecha\s+Valor.{0,400}?content="(\d{4}-\d{2}-\d{2})', html, re.S | re.I)
    if not f:
        f = re.search(r'date-display-single[^>]*content="(\d{4}-\d{2}-\d{2})', html)
    if not f:
        raise ValueError("No encontré la «Fecha valor» en la página del BCV")
    return round(tasa, 4), f.group(1)


def estado(db: Session) -> dict:
    c = db.get(ConfigSistema, _CLAVE)
    try:
        return json.loads(c.valor) if c and c.valor else {}
    except ValueError:
        return {}


def _guardar_estado(db: Session, **datos) -> None:
    c = db.get(ConfigSistema, _CLAVE) or ConfigSistema(clave=_CLAVE)
    actual = estado(db)
    actual.update(datos)
    c.valor = json.dumps(actual, ensure_ascii=False)
    db.merge(c)


def activa(db: Session) -> bool:
    return estado(db).get("activa", True)


def traer(db: Session, html: str | None = None) -> dict:
    """Busca la tasa en el BCV y la guarda. Devuelve {ok, resultado, texto, ...}. html: para las pruebas."""
    from .routers.tasa import tasa_vigente
    with _lock:
        cuando = ahora().isoformat() + "Z"
        try:
            if html is None:
                r = httpx.get(URL, timeout=25, verify=_contexto_ssl(), follow_redirects=True,
                              headers={"User-Agent": "Mozilla/5.0 (AHA HOME; tasa oficial)"})
                r.raise_for_status()
                html = r.text
            tasa, fecha = leer_pagina(html)
        except Exception as e:
            texto = str(e) if isinstance(e, ValueError) else f"No se pudo abrir la página del BCV ({type(e).__name__})"
            log.warning("tasa BCV automática: %s", e)
            _guardar_estado(db, ultimo_intento=cuando, ok=False, error=texto)
            db.commit()
            return {"ok": False, "resultado": "error", "texto": texto}
        vig = tasa_vigente(db)
        if vig and vig.fecha == fecha and abs(vig.bs_por_usd - tasa) < 0.00005:
            _guardar_estado(db, ultimo_intento=cuando, ok=True, error="", ultima_leida=tasa, ultima_fecha=fecha)
            db.commit()
            return {"ok": True, "resultado": "igual", "texto": f"Ya estaba cargada la tasa del {fecha}: Bs {tasa:.2f}", "tasa": tasa, "fecha": fecha}
        salto = abs(tasa - vig.bs_por_usd) / vig.bs_por_usd if vig and vig.bs_por_usd else 0
        pendiente = salto > CAMBIO_MAXIMO
        t = TasaCambio(bs_por_usd=tasa, fecha=fecha, fuente=FUENTE, estado="por_confirmar" if pendiente else "vigente")
        db.add(t)
        _guardar_estado(db, ultimo_intento=cuando, ok=True, error="", ultima_leida=tasa, ultima_fecha=fecha)
        db.commit()
        if pendiente:
            from .models import User
            from .notificar import notificar
            for u in db.scalars(select(User).where(User.rol == "superadmin", User.activo.is_(True))):
                notificar(db, u.id, "Tasa BCV por confirmar",
                          f"El BCV publicó Bs {tasa:.2f} para el {fecha}, un {salto * 100:.0f} % distinta de la vigente. Confírmala en Tasa BCV.")
            db.commit()
            return {"ok": True, "resultado": "por_confirmar", "texto": f"Bs {tasa:.2f} ({fecha}) cambia {salto * 100:.0f} %: queda por confirmar",
                    "tasa": tasa, "fecha": fecha, "id": t.id}
        return {"ok": True, "resultado": "cargada", "texto": f"Cargada la tasa del {fecha}: Bs {tasa:.2f}", "tasa": tasa, "fecha": fecha, "id": t.id}


def _toca(ahora_caracas: dt.datetime, ultimo: dict) -> bool:
    """¿Ya pasó una de las horas de búsqueda de hoy y aún no se intentó después de ella?"""
    hechos = set(ultimo.get("rondas", []))
    for h, m in HORAS:
        ronda = f"{ahora_caracas.date().isoformat()} {h:02d}:{m:02d}"
        if (ahora_caracas.hour, ahora_caracas.minute) >= (h, m) and ronda not in hechos:
            return True
    return False


def _bucle() -> None:
    from .db import SessionLocal
    time.sleep(20)
    while True:
        try:
            with SessionLocal() as db:
                if activa(db):
                    loc = ahora() + CARACAS
                    est = estado(db)
                    if _toca(loc, est):
                        res = traer(db)
                        rondas = [f"{loc.date().isoformat()} {h:02d}:{m:02d}" for h, m in HORAS if (loc.hour, loc.minute) >= (h, m)]
                        # un error se reintenta cada 30 minutos hasta la siguiente ronda; si salió bien, la ronda queda hecha
                        if res["ok"]:
                            _guardar_estado(db, rondas=(estado(db).get("rondas", []) + rondas)[-10:])
                            db.commit()
                        log.info("tasa BCV automática: %s", res["texto"])
        except Exception:
            log.exception("falló la tasa BCV automática")
        time.sleep(1800 if not _ultimo_ok() else 300)


def _ultimo_ok() -> bool:
    from .db import SessionLocal
    try:
        with SessionLocal() as db:
            return estado(db).get("ok", True)
    except Exception:
        return True


def arrancar() -> None:
    if os.environ.get("AHAHOME_BCV", "1") == "1":
        threading.Thread(target=_bucle, daemon=True).start()

