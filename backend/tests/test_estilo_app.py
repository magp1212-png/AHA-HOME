"""Estilo visual de la app (Diseño de la app › Estilo): glass por defecto desde la 1.2.6; «clasico» si el panel lo elige."""
from app.routers.interfaz import limpiar


def test_glass_por_defecto():
    assert limpiar({})["marca"]["estilo"] == "glass"
    assert limpiar({"marca": {"estilo": "raro"}})["marca"]["estilo"] == "glass"


def test_clasico_si_se_elige():
    assert limpiar({"marca": {"estilo": "clasico"}})["marca"]["estilo"] == "clasico"
