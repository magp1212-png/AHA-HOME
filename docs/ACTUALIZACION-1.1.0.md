# AHA HOME · Actualización 1.1.0

Onyxa LLC · 30 de noviembre de 2026 · Documento para pasar la actualización al computador principal y a AHASERVER.

> **Estado:** lista en la rama `claude/beautiful-mendel-gu0z47`, con las 77 pruebas automáticas aprobadas. **No está en producción.** Se publica solo cuando el CEO diga «súbelo».
>
> **Enlace de prueba del panel** (datos de ejemplo; no se guarda nada): https://claude.ai/artifact/3TZM9q5t1LKfgFxLmqPMq5

---

## 1. Qué trae la 1.1.0

La 1.1.0 incluye todo lo que estaba pendiente de la 1.0.2, más el **Cerebro AHA**.

### Pendiente de la 1.0.2
- La pestaña «Mensajes directos con soporte» de Mensajería vuelve a responder al clic.
- **Acceso de los profesionales:** entran con una clave de 6 números que les asigna la oficina, con «Recordarme» y con su huella. La app de cliente y la de profesional son una sola; el encabezado muestra «AHA HOME» y el nombre de la tienda.
- **Ubicación en vivo** del profesional: la enciende desde su perfil, y es obligatoria cuando está de guardia.
- **Municipio y parroquia** al registrarse.

### Cerebro AHA (la IA propia de AHA HOME)

**1. La orden llega completa**
- La caja ya no deja crear la orden sin el tipo de lugar (casa, edificio u oficina), el piso, si hay ascensor y si el camión llega a la puerta. Puede tomar la foto del artículo.
- La dirección exacta se convierte sola en un **pin del mapa**. El cliente lo confirma en su app o lo arrastra hasta su puerta, y la caja también puede ajustarlo.
- Cada orden trae una **revisión automática** que marca lo que falta y lo que el profesional debe saber. Por ejemplo: «nevera en piso 6 sin ascensor: van 2 personas».

**2. El profesional confirma antes de ir**
- Al empezar el día confirma su vehículo y si sale con ayudante.
- Cada orden tiene un **plazo para aceptarla**: 3 minutos si es para el mismo día, o hasta las 6 de la tarde del día anterior si es para otro día. Si la rechaza o no responde, pasa sola al siguiente de la lista.

**3. Hora de llegada**
- Al salir, el cliente recibe la hora aproximada de llegada.
- El cerebro **aprende la velocidad** de los viajes propios por zona y horario.
- Con la clave de Google Maps hará 2 consultas de tráfico real por viaje, a los 10 y a los 20 minutos de salir, con un tope de 4.500 consultas al mes (**cupo gratis** de Google).

**4. Vigilancia en camino**
- Alarmas al centro de control y a ventas cuando el profesional no ha salido y la cita está cerca, no hay señal de su ubicación, no se acerca al cliente o se aleja.
- Cada alarma trae un **plan B** que se activa con un toque.
- Si la llegada se atrasa, el cliente recibe la hora nueva.

**5. Llegada automática**
- Si el profesional está a 100 metros o menos del pin confirmado del cliente, la llegada se marca sola.
- Desde ese momento el cerebro solo supervisa la instalación y su culminación, y avisa si el servicio se alarga.

**6. Aprende en el camino**
- Guarda cada viaje y la duración de cada servicio.
- Con 5 casos de un tipo deja los valores de arranque y usa lo aprendido.
- Arma la estadística por tipo de servicio, por zona y horario, y el ritmo de cada profesional.

**7. Modos de trabajo** (solo el CEO los cambia)
- **Sugerir:** el cerebro propone y una persona aprueba cada orden. Es el **modo de inicio**.
- **Automático con revisión:** el cerebro asigna solo y el centro de control revisa después.
- **Automático:** el cerebro asigna solo.
- El panel mide el porcentaje de aciertos y recomienda subir de modo cuando llega al 95 % en al menos 50 órdenes.

**8. Pesos de la decisión**
- Son tiempo, reparto justo, calificación, cercanía y experiencia.
- Solo cambian si la prueba con las órdenes de los últimos 7 días muestra que el resultado no empeora.

**9. Pestaña «Cerebro AHA» en el panel**
- Solo la abre el CEO, con su **clave propia**.
- Se cierra sola a los 15 minutos sin uso.
- Tiene el botón **ON / OFF**. Apagado, la app reparte con las reglas clásicas, sin IA: guardia de la zona, quien tenga menos trabajo y quien esté más cerca.
- Muestra el **núcleo 3D**, con los profesionales reales en una circunferencia que gira. Brillan los de guardia activa y los demás quedan apagados.

**10. Departamento de ventas**
- Es un menú plegable que incluye **«Asignaciones por aprobar»**, con contador y avisos.
- También muestra **«Servicios de hoy»**: por salir, en camino y en la casa del cliente, con la hora de llegada, las alarmas y el plan B.

---

## 2. Pasar la actualización al computador principal

En el computador principal, abre **PowerShell** en la carpeta del proyecto `APP AHA HOME`.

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

4. Instala lo que haga falta del servidor. No hay librerías nuevas, pero no hace daño:

```bash
backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
```

5. Corre las pruebas. Deben decir **77 passed**:

```bash
cd backend; .venv\Scripts\python.exe -m pytest -q; cd ..
```

6. Para verlo en el computador, abre la **copia de prueba** del panel. Usa su propia base de datos y **no toca los datos reales**:

```bash
ops\prueba-local.cmd
```

   - Se abre en `http://127.0.0.1:8097/panel/`.
   - Usuarios de prueba: `ceo@ahahome.test`, `supervisor@ahahome.test`, `ventas@ahahome.test` y `agente@ahahome.test`, todos con la clave de prueba que indica la ventana.
   - En **Cerebro AHA**, la primera vez el sistema te pide crear una clave **de prueba**. No uses tu clave real.
   - Si la copia de prueba ya existía, las columnas y tablas nuevas se agregan solas al arrancar.

---

## 3. Pasarla a AHASERVER (publicar)

AHASERVER **no se actualiza a mano**. El camino es siempre el mismo:

1. El CEO revisa el enlace de prueba o la copia de prueba y dice **«súbelo»**.
2. Se abre y se fusiona un PR de la rama a `main`.
3. Se abre y se fusiona un PR de `main` a `produccion` («Publicar versión 1.1.0 en producción»).
4. AHASERVER lo publica solo en menos de 5 minutos, con su tarea `aha home publicar`:
   - corre **todas** las pruebas; si una falla, **no publica**;
   - hace un **respaldo** de la base de datos;
   - actualiza el servidor y la app web;
   - agrega solas las columnas y tablas nuevas;
   - reinicia y comprueba que responde; si algo sale mal, **vuelve a la versión anterior**.
5. Para comprobar la publicación, entra en AHASERVER y corre:

```bash
Get-Content "C:\Users\Administrator\APP AHA HOME\ops\publicar.log" -Tail 3 -Encoding UTF8
```

   Debe decir `PUBLICADO <confirmación> v1.1.0`. Al pie del Panel principal debe aparecer **«Versión 1.1.0»**.

---

## 4. Justo después de publicar (lista de verificación)

| # | Qué | Quién |
|---|---|---|
| 1 | Entrar a **Cerebro AHA** y **crear la clave del CEO**. La primera vez el panel la pide. Escríbela solo ahí, nunca por chat ni por correo. | CEO |
| 2 | Confirmar el **modo de inicio**. Arranca en **«Sugerir»**: desde ese momento cada orden nueva espera que ventas o el centro de control la apruebe en «Asignaciones por aprobar». Si se prefiere arrancar sin aprobación, se cambia en Cerebro AHA. Y si algo falla, el botón **OFF** vuelve a las reglas clásicas en el acto. | CEO |
| 3 | Avisar al equipo de **ventas** y al **centro de control** que les llegarán avisos de «Aprobar asignación» y de alarmas con plan B. | CEO |
| 4 | Avisar a la **caja** que ahora pide piso, ascensor y acceso del camión, y que puede tomar la foto del artículo. | Oficina |
| 5 | Avisar a los **profesionales**: confirmar la jornada al empezar el día, aceptar o rechazar cada orden dentro del plazo y tener la ubicación encendida cuando estén de guardia. | Oficina |
| 6 | Completar el **municipio y la parroquia** de los profesionales que ya existían, desde su perfil en el panel. | Oficina |
| 7 | (Opcional, cuando haya clave) Configurar la **clave de Google Maps** en AHASERVER, como las demás claves del servidor. Se escribe solo en el servidor. Sin clave, todo funciona con lo que el cerebro aprende. | Sistemas |

---

## 5. Si algo sale mal

- **El cerebro molesta o se equivoca:** el CEO lo apaga con **OFF** en Cerebro AHA. La app sigue repartiendo con las reglas clásicas y nada se detiene.
- **La publicación falla:** AHASERVER no publica si una prueba falla, y vuelve solo a la versión anterior si no arranca. El motivo queda en `ops\publicar.log`.
- **Hay que volver atrás después de publicar:** se revierte el PR en `produccion` y AHASERVER publica la versión anterior. El respaldo de la base queda en `backend\respaldos`, con un nombre que termina en `-antes-de-publicar`.

---

## 6. Pendiente (decisiones del CEO)

- Crear mañana el **repositorio propio del Cerebro**. Cada app tendrá su cerebro adaptado a su negocio.
- Crear la **cuenta de Claude** de Onyxa LLC (Opus 5.5, tope de 40 dólares al mes). La clave se escribe solo en AHASERVER.
- Sacar la **clave de Google Maps**, con un límite de gasto en la cuenta de Google.
- Ajustar, si hace falta, las **duraciones de arranque** de cada servicio: traslado 60, instalación 120 y traslado con instalación 150 minutos. Con 5 servicios de cada tipo, el cerebro usa lo aprendido.

Más detalle en `docs/CEREBRO-MARGENES-DE-ERROR.md` y `docs/VERSIONES.md`.
