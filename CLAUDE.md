# Forma de trabajo en AHA HOME

Reconstruida el 08/12/2026 a partir del historial del repositorio (PR #1 a #80), tras perder la cuenta anterior.

## Idioma y estilo
- Todo en español: commits, documentación, textos de la app y del panel, y las respuestas al usuario.
- Lenguaje claro, para el CEO y el equipo, no solo para programadores.

## Ramas y publicación
1. Cada cambio se trabaja en su propia rama `sistemas/<tema>` (por ejemplo, `sistemas/tarjetas-android`), creada desde `main`.
2. Commits con el formato `Área: qué cambia` (por ejemplo, `App: …`, `Panel: …`, `Caja: …`, `GOMO IA: …`).
3. El último commit de la rama sube la versión: `Versión X.Y.Z: resumen`. Ese commit toca tres archivos:
   - `VERSION`
   - `mobile/app.config.js` (campo `version`)
   - `docs/VERSIONES.md` (fila nueva arriba: versión, fecha DD/MM/AAAA y qué trae, y si necesita APK nueva o basta con `.\hacer-actualizacion.ps1`)
4. Numeración: el último número para mejoras y arreglos, el del medio para módulos grandes.
5. Se abre un PR de la rama hacia `main`.
6. Después, en otra rama `sistemas/informe-XYZ`, se agrega `informes/AHA-HOME-Version-X.Y.Z-Informe.pdf` («Informe del antes y el después») y se abre su PR hacia `main`.
7. Por último, un PR de `main` hacia `produccion`. La tarea «aha home publicar» de AHASERVER descarga `produccion`: fusionar ahí es publicar.

## Antes de publicar
- Correr las pruebas del servidor: `cd backend` y luego `python -m pytest -q`. Cada arreglo trae su prueba.
- Las órdenes de prueba (`es_prueba`) nunca cuentan en Finanzas, Ventas, Marketing ni los indicadores.
- Nunca subir llaves ni secretos al repositorio (es público mientras siga pendiente el punto 4 de `docs/PENDIENTES-PRODUCCION.md`).

## Seguimiento
- `docs/PENDIENTES-PRODUCCION.md` es la lista viva de lo acordado para el lanzamiento; se actualiza en cada versión.
- En AHASERVER y en la red de la oficina no se cambia nada sin la confirmación del usuario.
