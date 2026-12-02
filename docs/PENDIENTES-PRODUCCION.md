# Pendientes antes de pasar AHA HOME a producción

Lista viva: lo que se acordó dejar para el lanzamiento (fuera del piloto). Se actualiza en cada versión.

| # | Pendiente | Por qué | Quién | Anotado |
|---|---|---|---|---|
| 1 | **Verificación facial (biometría) de los clientes** | Igual que los profesionales: al crear su cuenta en la app, escaneo facial y foto con su cédula, comparados con la de la cédula. Durante el piloto no se pide. Al hacerlo: pantalla de registro del cliente en la app, requisito «Verificación facial» en el cuadro del perfil del cliente en el panel (con «Verificar en persona» como en el profesional) y que el modo producción lo exija antes de su primera orden. | Sistemas | 02/12/2026 |
| 2 | **Separar la app en dos: clientes y profesionales** | En las tiendas cada uno descarga la suya (como Uber / Uber Driver). Dos identificadores, dos compilaciones y dos fichas. Para el piloto se mantiene una sola APK. | Sistemas + CEO | 02/12/2026 |
| 3 | **Notificaciones push en Android (Firebase)** | Sin Firebase, los avisos al teléfono no llegan con la app cerrada. El CEO crea el proyecto en Firebase y se sube el archivo a expo.dev (nunca al repositorio). | CEO + Sistemas | 02/12/2026 |
| 4 | **Repositorio de GitHub privado** | Hoy es público. Orden: llave de solo lectura en AHASERVER → el CEO la agrega → comprobar la publicación → hacerlo privado. Las reglas de protección de ramas en privado requieren plan de pago. | CEO + Sistemas | 02/12/2026 (recordatorio 03/12) |
| 5 | **Quitar el modo equipo** | Hoy solo entran el equipo y las «Cuentas de prueba». Al lanzar, en la portada vuelven «Crear mi cuenta» y «¿Eres profesional?». | CEO | 02/12/2026 |
| 6 | **Finanzas paginado en el servidor** | El libro y el tablero envían todos los movimientos del período; con mucho volumen mensual conviene paginar en el servidor. | Sistemas | 01/12/2026 |
| 7 | **Confirmaciones del contador** | Materiales como reembolso sin comisión; 20 % en mano de obra y penalidad; parte del profesional sobre la base sin IVA; quién emite el número de factura. | CEO + contador | 30/11/2026 |
