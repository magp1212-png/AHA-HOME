# Forma de trabajo en AHA HOME

Base: «Regla de trabajo entre estaciones» del 24/11/2026 (Especialista de Sistemas → CEO), completada con la práctica real del repositorio (PR #1 a #80). Copia del original en la carpeta de respaldo `IMPORTANTE` (`regla-de-trabajo-aha-home.pdf`).

## Regla principal
**Nada se sube al servidor mientras se está modificando o probando.** Primero se termina y se prueba en local, con datos de prueba. Se sube solo con un «sí» expreso de la persona para ese cambio. Lo que llega a `produccion` se instala solo en AHASERVER (la tarea «aha home publicar» lo revisa cada 5 minutos).

## Las dos estaciones
| | CEO | Especialista de Sistemas |
|---|---|---|
| Ramas | `ceo/nombre-del-cambio` | `sistemas/nombre-del-cambio` |
| Fichas | CEO-001, CEO-002… | SIS-001, SIS-002… |

## Pasos de cada cambio
1. Avisar a la otra estación qué archivos se van a tocar.
2. Crear la rama propia desde lo último de `produccion`.
3. Guardar el antes: captura y explicación de cómo funciona.
4. Modificar y probar en local.
5. Guardar el después y completar la ficha.
6. Preparar la subida: integrar lo último, resolver choques sin borrar trabajo de la otra estación y pasar **todas** las pruebas con **Python 3.12**, la versión del servidor (`cd backend` y `python -m pytest -q`).
7. Abrir el pull request hacia `main`. Debería aprobarlo una persona distinta de quien hizo el cambio.
8. Publicar (PR de `main` → `produccion`), comprobar y marcar la versión.

## Versión (como se hace desde la 1.0.1)
- El commit final de la rama es `Versión X.Y.Z: resumen` y toca `VERSION`, `mobile/app.config.js` (`version`) y `docs/VERSIONES.md` (fila nueva arriba, con fecha DD/MM/AAAA y si necesita APK nueva o basta con `.\hacer-actualizacion.ps1`).
- Último número para correcciones, el del medio para funciones nuevas y el primero para cambios que obligan a todos a adaptarse.
- Los commits van en español, con el formato `Área: qué cambia` (`App:`, `Panel:`, `Caja:`, `GOMO IA:`…).

## Qué se registra
- **Informe del antes y el después:** `informes/AHA-HOME-Version-X.Y.Z-Informe.pdf`, en su rama `sistemas/informe-XYZ` y con su propio PR.
- **Ficha del cambio:** versión de partida y nueva; motivo, antes y después con capturas y archivos cambiados; responsable (persona, estación, fecha y hora); pruebas hechas, resultado y lo que no se probó; quién aprobó la subida y cuándo; cómo volver atrás.
- **Estados:** En curso · Probado en local · Aprobado · Publicado · Descartado.
- `docs/PENDIENTES-PRODUCCION.md` es la lista viva de lo acordado para el lanzamiento.

## Respaldo
Todo archivo que se cree para el proyecto (informes, fichas, guías y documentos) se copia también a `C:\Users\Administrator\Desktop\AHASERVER\AHA HOME\IMPORTANTE`.

## Seguridad
- Las llaves, claves y tokens se escriben solo en el servidor; nunca en código, chats, correos, fichas ni capturas.
- Las pruebas no usan datos reales de clientes.
- Cada persona entra a GitHub con su propia cuenta; no se comparten.
- En AHASERVER y en la red de la oficina no se cambia nada sin la confirmación del usuario.
