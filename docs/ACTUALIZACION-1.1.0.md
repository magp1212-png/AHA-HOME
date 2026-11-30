# AHA HOME · Actualización 1.1.0 — Genio AHA

Onyxa LLC · 30 de noviembre de 2026 · Documento para pasar la actualización a la PC principal de la oficina y luego a AHASERVER.

> **Estado:** lista en la rama `claude/beautiful-mendel-gu0z47`, con las **84 pruebas automáticas aprobadas**. **No está en producción:** se publica solo cuando el CEO diga «súbelo».
>
> **Versión en producción hoy:** 1.0.1 (confirmación `5195d630`). Esta actualización trae **34 cambios** sobre ella.
>
> **Enlaces de prueba** (datos de ejemplo; no se guarda nada):
> - Panel completo: https://claude.ai/artifact/3TZM9q5t1LKfgFxLmqPMq5
> - Genio AHA en 3D (propuesta del personaje animado): https://claude.ai/artifact/RNAXt88nwasZ6uD7P5aS7z

---

## Índice

1. [Resumen en una página](#1-resumen-en-una-página)
2. [Qué cambia, pantalla por pantalla](#2-qué-cambia-pantalla-por-pantalla)
3. [Cómo trabaja el Genio por dentro](#3-cómo-trabaja-el-genio-por-dentro)
4. [Servicios de internet que usa y su costo](#4-servicios-de-internet-que-usa-y-su-costo)
5. [Pasar la actualización a la PC principal](#5-pasar-la-actualización-a-la-pc-principal)
6. [Publicar en AHASERVER](#6-publicar-en-ahaserver)
7. [Justo después de publicar](#7-justo-después-de-publicar-lista-de-verificación)
8. [Ajustes opcionales del servidor](#8-ajustes-opcionales-del-servidor)
9. [Si algo sale mal](#9-si-algo-sale-mal)
10. [Pendiente](#10-pendiente)

---

## 1. Resumen en una página

- **Genio AHA:** es la inteligencia propia de AHA HOME. Antes se llamaba «Cerebro AHA».
  - Reparte las órdenes entre los profesionales.
  - Vigila los traslados en camino.
  - Aprende de cada viaje y de cada servicio.
  - Supervisa todos los departamentos y responde preguntas en un chat.
- **Solo el CEO entra al Genio AHA,** con su clave propia. Tiene un botón **ON / OFF**: apagado, la app reparte con las reglas de siempre, sin IA.
- **Departamento de ventas:** ahora tiene «Asignaciones por aprobar», «Zonas de Caracas y personal», un mapa en vivo y su propio chat con el Genio.
- **Mapa de la Gran Caracas:** normal, nítido y con la demarcación de 11 municipios. En los traslados en camino se ve la calle, avenida o autopista exacta por donde va el profesional.
- **La caja pide los datos completos:** piso, ascensor y acceso del camión. La dirección se convierte sola en un pin del mapa.
- **El profesional confirma** su vehículo y su ayudante al empezar el día, y acepta o rechaza cada orden con plazo.
- **El cliente** confirma el pin de su casa y recibe la hora aproximada de llegada.
- **Incluye lo pendiente de la 1.0.2:** mensajería arreglada, acceso de profesionales con clave de la oficina y huella, ubicación en vivo, municipio y parroquia al registrarse.

---

## 2. Qué cambia, pantalla por pantalla

### 2.1 Panel → **Genio AHA** (🧞, debajo de «Panel principal», solo el CEO)

**Entrada con clave propia del CEO**
- La primera vez se crea ahí mismo, con al menos 6 caracteres.
- Se cierra sola tras 15 minutos sin uso.
- Tras 5 intentos fallidos se bloquea 15 minutos.
- Nadie más la ve: ni el centro de control, ni ventas, ni los demás superadministradores.

**Botón ON / OFF**
- **Encendido:** el Genio reparte con su puntuación y su modo de trabajo.
- **Apagado:** la app reparte sola con las reglas clásicas: guardia de la zona, quien tenga menos trabajo y quien esté más cerca.
- Al apagarlo, lo que esperaba aprobación se asigna en el acto, y esas órdenes no cuentan como errores del Genio.
- Al encenderlo o apagarlo se avisa al centro de control, y queda anotado en la auditoría.

**Núcleo 3D**
- En el centro, el Genio con Claude adentro. Alrededor, en una circunferencia que gira, los profesionales **reales**.
- Brillan los que están de guardia activa; los demás quedan apagados.
- Cada alta nueva se agrega sola.
- Al tocar a un profesional, se ilumina y aparece su ficha: estado, guardia, jornada, vehículo, calificación y puntaje.

**Botones debajo del núcleo**
- **«Asignar una orden de prueba»:**
  - El Genio decide una orden inventada de un cliente de Damasco San Martín, con los profesionales reales. **No crea nada ni avisa a nadie.**
  - Además reparte en silencio un día normal (según el promedio real de órdenes) y dice si está **equilibrado**: ninguna orden sin profesional, trabajo parejo entre los del mismo perfil y distancias razonables.
  - Si no lo está, explica qué falla: capacidad, perfiles o pesos.
- **«Detener giro»:** detiene o reanuda el giro de la circunferencia.

**Caracas en vivo**
- Debajo del núcleo, un mapa de la Gran Caracas con los mismos profesionales en su ubicación.
- Los dos gráficos están sincronizados: si tocas a alguien en uno, se ilumina en el otro.
- El Genio **verifica todo cada 5 segundos**.

**Semáforo de los departamentos**
- Cubre Finanzas, Ventas y operación, Profesionales, Centro de control y soporte, Caja de las tiendas y Sistemas.
- Cada uno sale en verde, amarillo o rojo, con lo que va bien y lo que va mal.

**Chat del CEO («Hablar con el Genio»)**
- Responde preguntas como «¿cómo va finanzas hasta hoy?» o «¿cómo vamos en todos los departamentos?» con un análisis completo.
- En finanzas revisa: ingresos, gastos, margen, cobros sin conciliar, pagos y propinas pendientes, reclamos, tasa BCV y cierres de caja que faltan o no cuadran.
- Se puede pedir por día, semana, mes o año.
- Cada pregunta queda anotada, para ver qué falta enseñarle.

**Modo de trabajo**
- **Sugerir** (el de inicio): una persona aprueba cada orden.
- **Automático con revisión:** el Genio asigna y el centro de control revisa después.
- **Automático:** el Genio asigna solo.
- El panel mide los aciertos y recomienda subir de modo con 95 % de aciertos en al menos 50 órdenes.

**Enseñar al Genio (pesos)**
- Son cinco: tiempo de llegada, reparto justo, calificación, cercanía y experiencia.
- Antes de aplicarlos se prueban con las órdenes de los últimos 7 días, y solo se aplican si el resultado no empeora.

**¿Cuánta gente necesito?**
- Calcula cuántos profesionales hacen falta de guardia cada día y el equipo total (3 grupos más la retén), por perfil.
- Usa las órdenes por día, la mezcla de servicios, las duraciones y los viajes aprendidos.
- Se puede calcular por zona o por municipio, o escribiendo las órdenes esperadas.

**Lo que el Genio va aprendiendo**
- Duración normal de cada tipo de servicio.
- Viajes por zona y horario, con su velocidad y cuántos llegan a tiempo.
- Llegadas detectadas por la ubicación frente a las marcadas a mano.
- Ritmo de cada profesional.

**Indicadores**
- Aciertos, corregidas, órdenes sin profesional y llegadas a tiempo.
- Consultas a Google Maps usadas en el mes.

### 2.2 Panel → **Departamento de ventas** (menú plegable)

**Asignaciones por aprobar**, con un contador en el menú y avisos a ventas:
- **Por aprobar o revisar:** lo que sugiere el Genio, con la revisión de la orden. Cada fila tiene los botones «Aprobar» y «Elegir a otro»; este último pide el motivo, que le enseña al Genio.
- **Servicios de hoy:** por salir, en camino y en la casa del cliente, con la hora de llegada estimada, las alarmas y el botón **«Usar plan B»**.
- **Caracas en vivo:** el mismo mapa del Genio, sin los puntajes.

**Zonas de Caracas y personal**
- Muestra de dónde salen las órdenes, por zona y por municipio: cuántas son, qué porcentaje, cuántas por día y en un día pico, y la distancia a la tienda.
- Incluye la calculadora de personal.
- Cubre los municipios de la Gran Caracas.

**Chat con el Genio («Preguntar al Genio»)**
- Responde con los datos del sistema, por ejemplo:
  - guardias de hoy y órdenes de hoy;
  - alarmas y lo que está por aprobar;
  - cómo va una orden (WO-…) y dónde está un profesional;
  - quién está libre cerca de un lugar;
  - cuánta gente hace falta en una zona, tiempos de servicio y equilibrio.
- **No muestra datos de dinero.**
- **Lo usan:** ventas, el centro de control y el técnico supervisor.

### 2.3 Mapas (Genio AHA y Ventas)

- **Mapa normal de calles,** claro y nítido. Ya no es oscuro: se le quitó el filtro que lo volvía turbio.
- **Zoom:** con la rueda del ratón, con dos toques o pellizcando. Avanza en pasos enteros para que las calles no se vean borrosas, y se puede acercar hasta ver el nombre de cada calle.
- **Demarcación de los 11 municipios de la Gran Caracas,** con su color y su nombre:
  - **Distrito Metropolitano, con línea continua:** Libertador, Chacao, Baruta, Sucre y El Hatillo.
  - **Alrededores, con línea punteada:** La Guaira (Vargas), Plaza (Guarenas), Zamora (Guatire), Los Salias, Carrizal y Guaicaipuro (Los Teques).
  - Los límites son oficiales y abiertos (C. E. Porto Tapiquén, vía geoBoundaries, licencia ODbL); el crédito aparece al pie del mapa.
- **Botón «Ver la Gran Caracas».**
- **Traslado en camino:**
  - En azul marino, lo que el profesional ya recorrió; en verde lima, la ruta que le falta **por las calles reales**.
  - Un letrero dice **por qué calle, avenida o autopista va**, por dónde sigue, cuántos km faltan y cuántos minutos.
  - Ejemplo: «va por Autopista Gran Cacique Guaicaipuro → luego Distribuidor El Ciempiés → Av. Andrés Galarraga · faltan 5,1 km · unos 7 min».
- **Marcadores:**
  - de guardia, brillan con el color de su estado (libre, en camino, en servicio);
  - fuera de guardia, en gris;
  - sin ubicación en vivo, con línea punteada en su parroquia;
  - órdenes de hoy, en cuadros; las que tienen alarma, en rojo;
  - la tienda, con una estrella.

### 2.4 App → **Caja de la tienda**

- **Pide sí o sí:**
  - el tipo de lugar (casa, edificio u oficina);
  - en edificio u oficina, **el piso y si hay ascensor**;
  - si hay traslado, **si el camión llega a la puerta** (sí, con limitaciones o no).
- **Puede tomar la foto del artículo.**
- **La dirección exacta se convierte sola en un pin del mapa.** La caja ve la revisión de la orden, puede confirmar o mover el pin y completar lo que falte.

### 2.5 App → **Profesional**

- **Al empezar el día** confirma si tiene el vehículo listo y si sale con ayudante.
- **Cada orden trae un plazo para aceptarla,** con cuenta atrás:
  - 3 minutos si es para el mismo día;
  - hasta las 6 de la tarde del día anterior si es para otro día.
- **Si la rechaza** (eligiendo el motivo) **o no responde,** pasa sola al siguiente de la lista.
- **En cada orden ve** el piso, el ascensor, el acceso del camión y los avisos («van 2 personas»).
- **Entra con la clave de 6 números de la oficina,** con «Recordarme» y huella.
- **Ubicación en vivo** desde su perfil; es obligatoria cuando está de guardia.
- **Llegada automática:** al estar a 100 metros o menos del pin confirmado del cliente, la llegada se marca sola.

### 2.6 App → **Cliente**

- **Confirma dónde es su casa:** arrastra el pin hasta su puerta o usa «Estoy en la casa: usar mi ubicación».
- **Cuando el profesional sale,** ve «Llega aprox. a las …», y si se atrasa 10 minutos o más recibe la hora nueva.
- **Portada:** «Desde la compra en tu tienda hasta tu casa, con tu compra instalada y sin cajas que botar». Si el diseño publicado tenía el texto viejo, cambia solo al nuevo.

### 2.7 Otras mejoras incluidas (pendientes de la 1.0.2)

- Mensajería: la pestaña «Mensajes directos con soporte» vuelve a responder al clic.
- Una sola app para clientes y profesionales, cada uno con su cuenta; el encabezado del profesional dice «AHA HOME» y el nombre de la tienda.
- Registro del profesional con municipio y parroquia, y ahora también con los de la Gran Caracas.

---

## 3. Cómo trabaja el Genio por dentro

**1. Revisa la orden**
- Marca lo que falta: pin, piso, ascensor o acceso.
- Marca lo que el profesional debe saber, por ejemplo: nevera en piso 6 sin ascensor, van 2 personas.

**2. Filtra a los profesionales**
- Deja solo a los que tienen el perfil adecuado: conductor para traslados, instalador para instalaciones, mixto para traslado con instalación.
- Para las órdenes de hoy, tiene en cuenta lo que confirmó cada uno al empezar el día: vehículo y ayudante.
- Respeta la guardia y las ausencias.
- **Tope de 6 órdenes por profesional al día.**

**3. Niveles por zona**
- Una zona con equipo propio la atiende su equipo, y la vecina ayuda.
- Una zona **sin equipo propio** (en el piloto, el Oeste y el Este) la cubre la guardia de las tiendas que existen, y gana el más cercano.
- Al abrir una tienda nueva, su zona pasa sola a tener equipo propio.

**4. Puntúa a cada candidato**
- Tiempo de llegada 30, reparto justo 25, calificación 20, cercanía 15 y experiencia 10.

**5. Plazo para aceptar.** Si el profesional no acepta, pasa al siguiente de la lista.

**6. Vigila cada 5 segundos**
- Avisa si alguien no ha salido y la cita está cerca, si no hay señal de su ubicación, si no se acerca al cliente o si se aleja.
- Cada alarma trae un **plan B**.
- Después de llegar, solo supervisa la instalación hasta que termina.

**7. Aprende**
- Guarda cada viaje y la duración de cada servicio.
- Con 5 casos de un tipo deja los valores de arranque y usa lo aprendido.

**Detalle de las mediciones:** `docs/CEREBRO-MARGENES-DE-ERROR.md`.

---

## 4. Servicios de internet que usa y su costo

| Servicio | Para qué | Costo |
|---|---|---|
| **OpenStreetMap** (mapas) | Las calles del mapa del panel | Gratis, con crédito en el mapa. |
| **OpenStreetMap Nominatim** | Convertir la dirección en pin, si no hay clave de Google | Gratis. |
| **OSRM** (rutas) | La ruta por calles y el nombre de la calle por donde va el traslado | Gratis (servidor público). Se puede cambiar por uno propio. |
| **Google Maps** *(opcional)* | Tráfico real: **2 consultas por viaje** (a los 10 y a los 20 minutos de salir) y la dirección en pin | Dentro del **cupo gratis**: tope de 4.500 consultas de tráfico al mes (Google regala 5.000). Al llegar al tope, sigue con lo aprendido. |
| **Claude** *(cuando se conecte)* | Que el Genio responda cualquier pregunta libre y proponga mejoras | Opus 5.5, tope de 40 dólares al mes. |

> **Importante sobre la privacidad:** para el pin y la ruta, el **punto del cliente** (sin su nombre ni teléfono) se envía a esos servicios de mapas. Si se prefiere que no salga de la empresa, se puede instalar un servidor de rutas propio más adelante.

**Si alguno de esos servicios no responde, la app sigue funcionando:**
- la ruta se dibuja en línea recta;
- la hora de llegada sale de lo aprendido;
- el pin se pone en el centro del sector, y el cliente o la caja lo confirman.

---

## 5. Pasar la actualización a la PC principal

En la PC principal, abre **PowerShell** en la carpeta del proyecto `APP AHA HOME`.

1. Trae lo último de GitHub:

```bash
git fetch origin
```

2. Cámbiate a la rama de la actualización:

```bash
git checkout claude/beautiful-mendel-gu0z47
```

3. Asegúrate de tener la última versión de esa rama:

```bash
git pull origin claude/beautiful-mendel-gu0z47
```

4. Instala lo que haga falta del servidor. No hay librerías nuevas de Python, pero no hace daño:

```bash
backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
```

5. Corre las pruebas. Deben decir **84 passed**:

```bash
cd backend; .venv\Scripts\python.exe -m pytest -q; cd ..
```

6. Para verlo en la PC, abre la **copia de prueba** del panel. Usa su propia base de datos y **no toca los datos reales**:

```bash
ops\prueba-local.cmd
```

**Qué revisar en la copia de prueba** (se abre en `http://127.0.0.1:8097/panel/`):
- **Genio AHA** (con `ceo@ahahome.test`): la primera vez pide crear una **clave de prueba**. No uses tu clave real.
- **Departamento de ventas:** «Asignaciones por aprobar» y «Zonas de Caracas y personal», con `ventas@ahahome.test` o `supervisor@ahahome.test`.
- **El mapa necesita internet** para cargar las calles y las rutas.
- **Si la copia de prueba ya existía,** las tablas y columnas nuevas se agregan solas al arrancar.

**Archivos nuevos del panel,** ya incluidos en el proyecto:
- `three.min.js`: la librería del 3D.
- `leaflet.js` y `leaflet.css`: la librería del mapa.
- `caracas.geojson`: los límites de la Gran Caracas.

Se sirven desde el propio servidor, así que el 3D y el mapa no dependen de páginas externas para cargar.

---

## 6. Publicar en AHASERVER

AHASERVER **no se actualiza a mano**. El camino es siempre el mismo:

1. El CEO revisa el enlace de prueba o la copia de prueba y dice **«súbelo»**.
2. Se abre y se fusiona un PR de la rama a `main`.
3. Se abre y se fusiona un PR de `main` a `produccion` («Publicar versión 1.1.0 en producción»).
4. AHASERVER lo publica solo en menos de 5 minutos:
   - corre **todas** las pruebas; si una falla, **no publica**;
   - hace un **respaldo** de la base de datos;
   - actualiza el servidor y la app web;
   - crea solas las **tablas nuevas**: decisiones del Genio, viajes, tiempos de servicio y consultas al Genio;
   - agrega solas las **columnas nuevas** de órdenes y profesionales;
   - reinicia y comprueba que responde; si algo sale mal, **vuelve a la versión anterior**.
5. Para comprobar la publicación, entra en AHASERVER y corre:

```bash
Get-Content "C:\Users\Administrator\APP AHA HOME\ops\publicar.log" -Tail 3 -Encoding UTF8
```

   Debe decir `PUBLICADO <confirmación> v1.1.0`. Al pie del Panel principal debe aparecer **«Versión 1.1.0»**.

---

## 7. Justo después de publicar (lista de verificación)

| # | Qué | Quién |
|---|---|---|
| 1 | Entrar a **Genio AHA** y **crear la clave del CEO**. La primera vez el panel la pide. Escríbela solo ahí, nunca por chat ni por correo. | CEO |
| 2 | Confirmar el **modo de inicio**. Arranca en **«Sugerir»**: desde ese momento cada orden nueva espera que **ventas o el centro de control** la apruebe en «Asignaciones por aprobar». Si se prefiere arrancar sin aprobación, se cambia en Genio AHA. Y si algo falla, el botón **OFF** vuelve a las reglas clásicas en el acto. | CEO |
| 3 | Tocar **«Asignar una orden de prueba»** y leer la **prueba de equilibrio**. Revisar después **«¿Cuánta gente necesito?»** con las órdenes reales de San Martín. | CEO |
| 4 | Avisar a **ventas** y al **centro de control**: les llegarán avisos de «Aprobar asignación» y alarmas con plan B, y tienen su chat con el Genio. | CEO |
| 5 | Avisar a la **caja**: ahora pide piso, ascensor y acceso del camión, y puede tomar la foto del artículo. | Oficina |
| 6 | Avisar a los **profesionales**: confirmar la jornada al empezar el día, aceptar o rechazar cada orden dentro del plazo y tener la ubicación encendida cuando estén de guardia. | Oficina |
| 7 | Completar el **municipio y la parroquia** de los profesionales que ya existían, desde su perfil en el panel. | Oficina |
| 8 | *(Opcional)* Configurar la **clave de Google Maps** en AHASERVER, solo en el servidor. Sin clave, todo funciona con lo aprendido. | Sistemas |

---

## 8. Ajustes opcionales del servidor

Se configuran en AHASERVER como las demás variables del servidor. **Nunca** se escriben claves por chat ni por correo.

| Variable | Qué hace | Si no se pone |
|---|---|---|
| `AHAHOME_GOOGLE_MAPS_KEY` | Tráfico real y direcciones con Google Maps | Usa OpenStreetMap y lo aprendido |
| `AHAHOME_GOOGLE_TOPE_MES` | Tope mensual de consultas de tráfico | 4.500 (cupo gratis) |
| `AHAHOME_MAX_ORDENES_DIA` | Máximo de órdenes por profesional al día | 6 |
| `AHAHOME_CEREBRO_SEGUNDOS` | Cada cuántos segundos verifica el Genio | 5 |
| `AHAHOME_CEREBRO_MODO` | Modo de inicio si nunca se eligió uno | Sugerir |
| `AHAHOME_OSRM_URL` | Servidor de rutas propio | El público de OSRM |

---

## 9. Si algo sale mal

- **El Genio molesta o se equivoca:** el CEO lo apaga con **OFF** en Genio AHA. La app sigue repartiendo con las reglas clásicas y nada se detiene.
- **El mapa o la ruta no cargan:** revisar la conexión a internet de AHASERVER. Todo lo demás sigue funcionando.
- **La publicación falla:** AHASERVER no publica si una prueba falla, y vuelve solo a la versión anterior si no arranca. El motivo queda en `ops\publicar.log`.
- **Hay que volver atrás después de publicar:** se revierte el PR en `produccion` y AHASERVER publica la versión anterior. El respaldo de la base queda en `backend\respaldos`, con un nombre que termina en `-antes-de-publicar`.

---

## 10. Pendiente

- **Repositorio propio del Genio:** decidido que cada app (AHA HOME, AHA VOY, AHA FLY…) tendrá su Genio adaptado a su negocio. El repositorio se crea en GitHub.
- **Cuenta de Claude de Onyxa LLC:** Opus 5.5, tope de 40 dólares al mes. La clave se escribe solo en AHASERVER. Con ella el Genio podrá responder cualquier pregunta libre.
- **Clave de Google Maps,** con un límite de gasto en la cuenta de Google.
- **Personaje animado del Genio AHA:** propuesta en 3D lista en el enlace de prueba. Es un personaje original de AHA, distinto de cualquier genio de película. Falta decidir el color final y cuándo pasarlo al panel.
- **Duraciones de arranque de cada servicio:** traslado 60, instalación 120 y traslado con instalación 150 minutos. Se ajustan solas con 5 servicios de cada tipo.

Más detalle en `docs/CEREBRO-MARGENES-DE-ERROR.md` y `docs/VERSIONES.md`.
