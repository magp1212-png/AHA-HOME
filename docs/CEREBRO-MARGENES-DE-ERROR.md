# Cerebro de asignación: cómo medimos sus márgenes de error

AHA HOME · Onyxa LLC · Documento interno · Versión del 30 de noviembre de 2026

Este documento explica dónde se puede equivocar el cerebro que reparte las órdenes, cuánto se puede equivocar y cómo lo revisamos para que cada semana se equivoque menos.

> **Importante:** las cifras de este documento son valores de diseño y de prueba. Cuando el cerebro trabaje con órdenes reales en Damasco San Martín, se cambian por las cifras medidas.

---

## 1. Las cinco fuentes de error

El cerebro decide con datos. Si un dato llega mal, la decisión puede salir mal. Hay cinco lugares donde puede fallar:

| # | Dónde se puede equivocar | Ejemplo |
|---|---|---|
| 1 | **La ubicación del profesional** | El GPS dice que está en Chacao, pero en realidad está en Los Palos Grandes. |
| 2 | **El tiempo de llegada** | El cerebro calcula 25 minutos y el profesional tarda 45 por el tráfico. |
| 3 | **La lectura de la orden** | La orden dice «piso 5» pero no dice que no hay ascensor, y el profesional va sin ayudante. |
| 4 | **Los datos del perfil** | El perfil dice que tiene una NPR, pero ese día la tiene en el taller. |
| 5 | **La elección final** | Todo estaba bien, pero el cerebro escogió a alguien peor que otro profesional disponible. |

---

## 2. Margen de cada fuente y cómo se mide

### 2.1 Ubicación del teléfono

| Situación | Margen normal |
|---|---|
| Al aire libre, con buen GPS | 3 a 10 metros |
| Entre edificios altos | 10 a 50 metros |
| Solo con la red del teléfono (sin GPS) | 100 a 500 metros |

- **Cada cuánto llega la ubicación:** cada 60 segundos o cada 75 metros en la jornada, y cada 30 segundos cuando va en ruta. Llega al panel en 1 a 3 segundos.
- **Cuándo deja de servir:** si la última ubicación tiene más de **10 minutos**, el sistema la marca como «no al día». Si no está al día, el cerebro **no** usa ese punto para calcular. Usa el punto central de su parroquia y le resta puntos en «tiempo».
- **Cómo se mide:** el teléfono manda, junto con cada ubicación, su propia precisión en metros. Se guarda y se revisa el promedio por profesional.
- **Alarma:** si un profesional manda más de la mitad de sus ubicaciones con más de 100 metros de error, el centro de control le pide que revise el GPS o los permisos del teléfono.

### 2.2 Tiempo de llegada

- **Cómo lo calcula hoy:** la distancia por calle (distancia recta × 1,35) dividida entre la velocidad de la ciudad. Se usan 14 km/h en hora pico (7:00 a 9:30 y 17:00 a 19:30) y 23 km/h el resto del día.
- **Margen esperado al empezar:** ±10 minutos en trayectos cortos, y hasta ±20 minutos en trayectos largos o con lluvia.
- **Cómo se mide:** en cada orden se guardan tres horas: la **hora estimada** de llegada, la **hora real** en que el profesional marca «llegué», y la **diferencia** entre las dos.
- **Indicador:** el porcentaje de órdenes donde la diferencia fue de **15 minutos o menos**. Meta inicial: **80 %**.
- **Corrección:** si en una zona o a una hora el error siempre va en la misma dirección, se ajusta la velocidad de esa zona y esa hora. Por ejemplo: Petare a las 6 de la tarde siempre tarda más de lo calculado.

### 2.3 Lectura de la orden

- **Qué se revisa:** si la orden pedía vehículo grande, 2 personas o una especialidad, y si eso coincidía con lo que el profesional encontró al llegar.
- **Cómo se mide:** al cerrar la orden, el profesional responde una sola pregunta: «¿La orden decía la verdad?» (Sí / No, y qué faltaba).
- **Indicador:** el porcentaje de órdenes con datos incompletos. Meta inicial: **menos del 5 %**.
- **Corrección:** cuando falta un dato que se repite (por ejemplo, el ascensor), se agrega como pregunta obligatoria en la caja de la tienda.

### 2.4 Datos del perfil

- **Qué se revisa:** documentos vencidos, vehículo no disponible y especialidad que no domina.
- **Cómo se mide:** cada vez que un profesional rechaza o no puede hacer una orden, se guarda el motivo.
- **Indicador:** los rechazos por «perfil desactualizado». Meta inicial: **menos del 3 %**.
- **Corrección:** el sistema ya avisa de los documentos por vencer. Además, el profesional confirma su vehículo al encender la jornada.

### 2.5 La elección final

Es la más importante. Se mide de tres maneras:

1. **Comparación con el segundo lugar.** Si el segundo profesional de la lista habría llegado mucho antes, se revisa la orden. Por ejemplo, si habría llegado más de 20 minutos antes y no había un motivo de equidad.
2. **Correcciones del centro de control.** Cada vez que una persona cambia al profesional que el cerebro eligió, se guarda el cambio y su motivo. Si hay muchas correcciones, el cerebro se está equivocando en algo.
   - Meta inicial: **menos del 10 %** de las órdenes corregidas.
3. **Equidad del día.** Al cerrar el día se compara cuántos servicios hizo cada profesional disponible.
   - Meta: que nadie tenga más de **2 servicios de diferencia** con el promedio, salvo que no hubiera otro profesional disponible.

---

## 3. Procedimiento de revisión

### Todos los días (automático, al cerrar la jornada)
1. El sistema calcula los indicadores del día: llegada a tiempo, órdenes corregidas, órdenes con datos incompletos, rechazos y equidad.
2. Si algún indicador sale de su meta, aparece en rojo en la pestaña **AHA IA**.

### Cada semana (el CEO, en la pestaña AHA IA)
1. Revisar los indicadores de la semana contra sus metas.
2. Abrir las órdenes marcadas para revisión: las corregidas a mano, las que llegaron tarde y las que tenían datos incompletos.
3. En cada una, decidir:
   - **El cerebro se equivocó:** se anota qué debía haber hecho. Eso se convierte en una lección.
   - **El cerebro tenía razón:** se anota también. Así el cerebro aprende que esa decisión era buena.
4. Si hace falta, ajustar los pesos en **«Enseñar al cerebro»**: tiempo 30, equidad 25, calidad 20, ruta 15, experiencia 10.
5. **Antes de aplicar un cambio de pesos,** el sistema vuelve a repartir las órdenes de la semana con los pesos nuevos y muestra cuántas habrían cambiado y si habrían llegado antes. Solo se aplica si mejora.

### Cada mes
- Comparar el mes contra el mes anterior: ¿bajaron los errores?
- Guardar un informe del mes con los indicadores y los cambios que se hicieron.

---

## 4. Mejoras para acercar el error a cero

Cero errores no existe: el tráfico, la lluvia o un teléfono sin señal no los controla nadie. La meta es doble: que el cerebro **casi nunca elija mal**, y que **cuando algo falle se note en minutos y se corrija solo**.

| # | Mejora | Estado |
|---|---|---|
| 1 | **Orden completa antes de repartirla.** La caja pide sí o sí el tipo de lugar, el piso, si hay ascensor y si el camión llega a la puerta, y puede tomar la foto del artículo. La **dirección exacta se convierte sola en un pin del mapa** (Google Maps si el servidor tiene su clave; si no, OpenStreetMap; si tampoco, el centro del sector). El cliente confirma el pin en su app o lo arrastra hasta su puerta, y la caja también puede hacerlo. El cerebro revisa cada orden y marca lo que falta y lo que el profesional debe saber, por ejemplo «nevera en piso 6 sin ascensor: van 2 personas». | Hecho (versión de prueba) |
| 2 | **El profesional confirma antes de ir.** Al empezar el día confirma su vehículo y si sale con ayudante; el cerebro no le da lo que no puede hacer. Cada orden tiene un plazo para aceptarla: 3 minutos si es del mismo día, y hasta las 6 de la tarde del día anterior si es de otro día. Si la rechaza, o no responde, pasa sola al siguiente de la lista y ya no le vuelve a llegar. | Hecho (versión de prueba) |
| 3 | **Tiempos de llegada.** Al salir, el sistema calcula la hora de llegada y se la dice al cliente: con Google Maps y el tráfico del momento si el servidor tiene la clave; si no, con la velocidad **aprendida de los viajes propios** en esa zona y a esa hora (con 5 viajes o más); si no, con la velocidad base de Caracas (14 km/h en hora pico, 23 km/h el resto). Cada viaje real se guarda al marcar «llegué», y el cerebro mide cuántos llegaron con 15 minutos o menos de diferencia (meta 80 %). **Costo de Google: cupo gratis.** Solo 2 consultas por viaje: a los 10 y a los 20 minutos de salir (al salir y entre consultas, la velocidad aprendida), con un tope de 4.500 consultas al mes, por debajo de las 5.000 gratis de Google; al llegar al tope sigue con lo aprendido. El contador se ve en Cerebro AHA. | Hecho (versión de prueba); Google Maps cuando haya clave |
| 4 | **Vigilancia, cada minuto.** Alarmas al centro de control y a ventas cuando: no ha salido y la cita está cerca; no hay señal de su ubicación hace más de 10 minutos; lleva 10 minutos sin acercarse; o se está alejando. Cada alarma trae un **plan B** (el siguiente profesional que elegiría el cerebro), que se activa con un toque si la cuadrilla todavía no lleva la compra en el camión. Si la llegada se atrasa 10 minutos o más, el cliente recibe la hora nueva. **Llegada automática:** cuando la ubicación del profesional está a 100 metros o menos del pin confirmado del cliente, la llegada se marca sola (con un pin aproximado, sin confirmar, la marca el profesional). Desde ese momento el cerebro solo supervisa la instalación y su culminación: si el servicio dura 30 minutos más de lo normal (traslado 60, instalación 120, traslado e instalación 150 minutos) avisa al centro de control y a ventas, y al cerrar anota cuánto duró. Se ve en Departamento de ventas → Asignaciones por aprobar → «Servicios de hoy». | Hecho (versión de prueba) |
| 5 | **Arrancar con supervisión.** Modo «Sugerir» de inicio: el cerebro propone y el centro de control aprueba o elige a otro (diciendo por qué). El panel muestra el porcentaje de aciertos de los últimos 30 días, y recomienda subir de modo cuando acierta el 95 % o más en al menos 50 órdenes. Solo el CEO cambia el modo. | Hecho (versión de prueba) |
| 6 | **Nunca cambiar las reglas a ciegas.** Los pesos se prueban con las órdenes de los últimos 7 días; el sistema compara la distancia promedio, el reparto del trabajo y las órdenes sin profesional. Solo se aplican si no empeoran. Solo el CEO los cambia. | Hecho (versión de prueba) |

**El cerebro aprende en el camino.** Detecta la llegada (por la ubicación) y el cierre de cada servicio, y guarda cuánto tardó el viaje y cuánto duró el servicio en la casa del cliente. Con 5 casos o más de un tipo deja los valores de arranque y usa lo aprendido: la duración normal de cada servicio (para avisar cuando uno se alarga) y la velocidad por zona y horario (para la hora de llegada). En Cerebro AHA → «Lo que el cerebro va aprendiendo» se ve la estadística: duración normal, rápido y lento por tipo de servicio, viajes por zona y horario con su velocidad y cuántos llegan a tiempo, llegadas detectadas solas frente a las marcadas a mano, y el ritmo de cada profesional (100 = el tiempo normal).

**Cobertura y precauciones al crecer.** El cerebro revisa en su base de datos qué zonas tienen equipo propio de guardia. Una zona sin equipo propio (en el piloto, el Oeste y el Este) la cubre la gente de guardia de las tiendas que existen, y gana el más cercano. Al abrir una tienda en esa zona, pasa sola a tener su equipo. Nadie recibe más de 6 órdenes al día.

**Orden de prueba y prueba de equilibrio.** En Cerebro AHA, «Asignar una orden de prueba» hace que el cerebro real decida una orden inventada de un cliente de Damasco San Martín, con los profesionales reales, sin crear nada. Además reparte en silencio un día normal (según el promedio real de órdenes) y dice si está **equilibrado**: ninguna orden sin profesional, trabajo parejo entre los del mismo perfil y distancias razonables. Si no, explica qué falta: capacidad, perfiles o pesos.

**¿Cuánta gente necesito?** En Cerebro AHA, el cerebro calcula la dotación con su base de datos: órdenes por día normal y pico, mezcla de servicios, duraciones y viajes aprendidos, y cuántas necesitan 2 personas. Dice cuántos hacen falta de guardia cada día, el equipo total (3 grupos más retén) por perfil, y cuánto le falta a cada grupo. Si aún no hay datos, se escriben las órdenes por día esperadas.

**El cerebro supervisa todos los departamentos.** En Cerebro AHA hay un semáforo de Finanzas, Ventas y operación, Profesionales, Centro de control y soporte, Caja de las tiendas y Sistemas, con lo que va bien, lo que requiere atención y lo que va mal. El chat del CEO responde «¿cómo va finanzas hasta hoy?» con un análisis completo: ingresos, gastos, margen, cobros sin conciliar, pagos y propinas pendientes, reclamos, tasa BCV y cierres de caja que faltan o no cuadran. Lo mismo con los demás departamentos, por día, semana, mes o año. Ventas tiene su propio chat, sin datos de dinero. Cada pregunta queda anotada para que el CEO vea qué falta enseñarle. Hoy responde con reglas y con los datos del sistema; con la cuenta de Claude conectada podrá responder cualquier pregunta.

**Dónde se ve en el panel (menú Operación):**
- **Cerebro AHA**: solo el CEO, con su clave de acceso propia. La primera vez se crea ahí mismo, y se cierra sola tras 15 minutos sin uso. Tras 5 intentos fallidos se bloquea 15 minutos. Ahí están el botón **ON / OFF**, el modo de trabajo, los aciertos y los pesos.
- **Departamento de ventas → Asignaciones por aprobar** (menú que se pliega, con contador): ventas y el centro de control aprueban o corrigen lo que propone el cerebro, diciendo por qué. A ventas le llega un aviso por cada servicio o asignación por aprobar. No ven ni cambian el cerebro.

**Botón ON / OFF.** Si el cerebro interfiere, el CEO lo apaga. Mientras está apagado, la app sigue repartiendo sola con las reglas clásicas: guardia de la zona, quien tenga menos trabajo y quien esté más cerca, sin puntuación ni IA. Las órdenes que esperaban aprobación se asignan en el acto y no cuentan como errores del cerebro. La revisión de la orden, el pin y el plazo para aceptar siguen funcionando, porque son reglas fijas y no IA. Al apagarlo o encenderlo se avisa al centro de control, y queda anotado en la auditoría.

---

## 5. Cómo ayudará Claude (cuando esté conectado)

- **Cada noche:** Claude lee las órdenes del día y sus errores, y escribe un resumen en palabras sencillas: qué falló, en qué zona, a qué hora, y una propuesta de ajuste.
- **Solo propone:** Claude **no** cambia nada por su cuenta. Cada propuesta queda en la pestaña AHA IA, y solo el CEO la aprueba o la rechaza.
- **Datos que usa:** las órdenes sin datos personales del cliente (sin nombres, teléfonos ni direcciones exactas, solo la parroquia).
- **Modelo:** Opus 5.5. **Gasto máximo:** 40 dólares al mes, con el límite puesto en la cuenta de Anthropic.

---

## 6. Anexo: crear la cuenta de Claude para Onyxa LLC

Lo hace el CEO. La clave **nunca** se envía por chat ni por correo.

1. Entrar en **console.anthropic.com** y registrarse con el correo de la empresa.
2. Ponerle a la organización el nombre **Onyxa LLC**.
3. En facturación, agregar la tarjeta y comprar un primer saldo.
4. En límites de gasto, fijar **40 dólares al mes**.
5. Crear una clave de acceso (API key) y escribirla **directamente en AHASERVER**, igual que las demás claves del sistema.
6. Avisar al equipo técnico que la clave ya está puesta, para activar la conexión en la versión de prueba.
