"""Período de los módulos del panel: «desde» y «hasta» (fechas de Caracas, ambas incluidas) o los últimos N días."""
import datetime as dt

from fastapi import HTTPException

from .models import CARACAS, ahora


def rango(desde: str | None, hasta: str | None, dias: int = 30, maximo: int = 1100) -> tuple[dt.datetime, dt.datetime, dt.date, dt.date]:
    """Devuelve (inicio UTC, fin UTC exclusivo, primer día, último día). Sin fechas: los últimos «dias» hasta hoy."""
    hoy = (ahora() + CARACAS).date()
    try:
        d1 = dt.date.fromisoformat(hasta) if hasta else hoy
        d0 = dt.date.fromisoformat(desde) if desde else d1 - dt.timedelta(days=max(1, dias) - 1)
    except ValueError:
        raise HTTPException(422, "Fecha inválida: usa AAAA-MM-DD")
    if d0 > d1:
        d0, d1 = d1, d0
    if (d1 - d0).days + 1 > maximo:
        raise HTTPException(422, f"El período no puede pasar de {maximo} días")
    ini = dt.datetime.combine(d0, dt.time()) - CARACAS
    fin = dt.datetime.combine(d1 + dt.timedelta(days=1), dt.time()) - CARACAS
    return ini, fin, d0, d1
