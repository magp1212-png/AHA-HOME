"""La caja no ve avisos de versiones ni de sistemas; sí los de órdenes, clientes y profesionales (1.3.9)."""
from app.notificar import relevante


def test_caja_sin_versiones():
    assert not relevante("agente", "Versión 1.3.9 disponible", "Actualiza la app")
    assert not relevante("agente", "Nueva actualización", "Se instaló la 1.3.8 en el servidor")
    assert not relevante("agente", "Sistemas · servidor reiniciado", "")
    assert not relevante("agente", "Promo de diciembre", "", "promo")


def test_caja_con_lo_suyo():
    assert relevante("agente", "Orden AH-1023 asignada", "Luis instalará mañana")
    assert relevante("agente", "Pago recibido", "El cliente pagó por Zelle")
    assert relevante("agente", "Conversión a dólares", "Tasa BCV del día")


def test_otros_roles_sin_cambio():
    assert relevante("cliente", "Versión 1.3.9 disponible", "")
    assert relevante("sistemas", "Sistemas · servidor reiniciado", "")
