// Panel web del superadministrador AHA HOME (modelo del panel de AHA VOY). Sin dependencias: HTML + SVG.
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const S = {
    token: localStorage.getItem("ahahome.panel.token"), sesion: localStorage.getItem("ahahome.panel.sesion") || "", gAbiertos: new Set((() => { try { return JSON.parse(localStorage.getItem("ahahome.panel.grupos") || "[]"); } catch { return []; } })()), yo: null, ruta: location.hash.slice(1) || "inicio",
    ocultas: JSON.parse(localStorage.getItem("ahahome.panel.ocultas") || "[]"), dias: {}, cache: {}, tabla: {}, notif: 0,
  };
  document.documentElement.dataset.tema = localStorage.getItem("ahahome.panel.tema") || "claro";  // como en el catálogo de pantallas: claro de entrada

  async function api(ruta, opts = {}) {
    const r = await fetch(ruta, { method: opts.method || (opts.body ? "POST" : "GET"), headers: { "Content-Type": "application/json", ...(S.token ? { Authorization: "Bearer " + S.token } : {}), ...(S.sesion ? { "X-Sesion": S.sesion } : {}), ...(opts.headers || {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined });
    if (r.status === 401) { const d = await r.clone().json().catch(() => ({})); if (S.token && /inactividad|se cerró/.test(d.detail || "")) S.avisoLogin = d.detail; salir(); throw new Error("Inicia sesión de nuevo"); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(typeof j.detail === "string" ? j.detail : j.detail?.mensaje || "No se pudo completar"); e.api = true; e.detalle = typeof j.detail === "object" ? j.detail : null; throw e; }
    return j;
  }
  function salir(voluntario) {
    if (voluntario === true && S.token) fetch("/panel-api/actividad", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json", Authorization: "Bearer " + S.token, "X-Sesion": S.sesion },
      body: JSON.stringify({ tipo: "cierre_sesion", texto: "Cerró sesión" }) }).catch(() => {});
    localStorage.removeItem("ahahome.panel.token"); localStorage.removeItem("ahahome.panel.sesion"); localStorage.removeItem("ahahome.panel.grupos"); S.gAbiertos = new Set(); S.token = null; S.sesion = ""; S.yo = null; pintar();
  }
  // ---------- Cierre de sesión por inactividad (15 minutos) ----------
  // Cuenta como actividad solo lo que hace la persona (mouse, teclado, rueda, pantalla táctil); las consultas
  // automáticas del panel no. Un minuto antes avisa con «Seguir conectado». Vale para todas las pestañas abiertas:
  // la última actividad se comparte por localStorage. Al servidor le avisa su presencia como mucho una vez por minuto,
  // así el Departamento de sistemas ve en tiempo real quién está dentro.
  const INACTIVO_MS = 15 * 60000, AVISO_MS = 14 * 60000, CLAVE_ACT = "ahahome.panel.actividad";
  let presenciaEn = 0, actGuardada = 0;
  const ultimaActividad = () => Math.max(actGuardada, Number(localStorage.getItem(CLAVE_ACT)) || 0);
  function huboActividad() {
    if (!S.token) return;
    const t = Date.now();
    if (t - actGuardada > 2000) { actGuardada = t; localStorage.setItem(CLAVE_ACT, String(t)); }
    if (document.getElementById("inact")) cerrarAvisoInactividad();
    if (S.sesion && t - presenciaEn > 60000) { presenciaEn = t; api("/panel-api/presencia", { body: {} }).catch(() => {}); }
  }
  ["mousemove", "mousedown", "keydown", "wheel", "touchstart"].forEach((ev) => document.addEventListener(ev, huboActividad, { passive: true, capture: true }));
  function cerrarAvisoInactividad() { document.getElementById("inact")?.remove(); }
  function avisoInactividad(quedan) {
    let v = document.getElementById("inact");
    if (!v) {
      v = document.createElement("div"); v.id = "inact"; v.className = "inact-velo";
      v.innerHTML = `<div class="inact-caja" role="alertdialog" aria-labelledby="inact-t"><div style="font-size:34px">⏳</div><b id="inact-t">¿Sigues ahí?</b>
        <span>Por seguridad, tu sesión se cerrará en <b id="inact-s"></b> por inactividad.</span>
        <button class="btn pri" id="inact-seguir">Seguir conectado</button><button class="enlace" id="inact-salir">Cerrar sesión ahora</button></div>`;
      document.body.append(v);
      $("#inact-seguir").onclick = () => { presenciaEn = 0; huboActividad(); };
      $("#inact-salir").onclick = () => { cerrarAvisoInactividad(); salir(true); };
    }
    const s = Math.max(0, Math.ceil(quedan / 1000)), el = $("#inact-s");
    if (el) el.textContent = s >= 60 ? "1 minuto" : `${s} segundo${s === 1 ? "" : "s"}`;
  }
  function vigilarInactividad() {
    if (!S.token || !S.yo) { cerrarAvisoInactividad(); return; }
    if (!ultimaActividad()) { actGuardada = Date.now(); localStorage.setItem(CLAVE_ACT, String(actGuardada)); }
    const quieto = Date.now() - ultimaActividad();
    if (quieto >= INACTIVO_MS) {
      cerrarAvisoInactividad();
      if (S.token) fetch("/panel-api/actividad", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json", Authorization: "Bearer " + S.token, "X-Sesion": S.sesion },
        body: JSON.stringify({ tipo: "cierre_sesion", texto: "Sesión cerrada por inactividad (15 min sin actividad)" }) }).catch(() => {});
      S.avisoLogin = "Tu sesión se cerró porque estuvo 15 minutos sin actividad. Entra de nuevo para continuar.";
      salir();
    } else if (quieto >= AVISO_MS) avisoInactividad(INACTIVO_MS - quieto);
    else cerrarAvisoInactividad();
  }
  setInterval(vigilarInactividad, 1000);
  // Si en otra pestaña se cerró la sesión (o por inactividad), esta también sale
  window.addEventListener("storage", (e) => { if (e.key === "ahahome.panel.token" && !e.newValue && S.token) { S.avisoLogin = S.avisoLogin || "Tu sesión se cerró."; S.token = null; S.sesion = ""; S.yo = null; pintar(); } });

  function anotarConsulta(main) {
    // Historial de actividad: qué pantalla se abrió (una vez por pantalla o pestaña)
    const t = main.querySelector("h1")?.textContent || "", clave = S.ruta + "|" + (S.ruta === "finanzas" || S.ruta === "contabilidad" ? S.finTab : S.ruta === "historial" ? S.hTab : "");
    if (!t || clave === S.consultaVista || S.ruta === "sinpermisos") return;
    S.consultaVista = clave;
    const texto = S.ruta === "finanzas" || S.ruta === "contabilidad" ? `Abrió ${S.ruta === "finanzas" ? "Finanzas" : "Contabilidad"}: ${(FIN_TABS.find((x) => x[0] === S.finTab) || [, "resumen"])[1].toLowerCase()}` : `Abrió ${t}`;
    api("/panel-api/actividad", { body: { tipo: "consulta", texto, ms: Math.round(performance.now() - (S.t0 || performance.now())) } }).catch(() => {});
  }

  // ---------- Menú ----------
  // Cada tipo de registro va en su propia sección; el personal interno (superadmin, control, caja) va aparte.
  const CHEV = '<svg class="chev" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
  const MENU = [
    { k: "inicio", t: "Panel principal", i: "⌂" },
    { k: "cerebro", t: "GOMO IA", i: "🤖", ceo: true },
    { sec: "REGISTROS" },
    { k: "clientes", t: "Clientes", i: "🙋" },
    { k: "empresas", t: "Empresas aliadas", i: "🏬" },
    { g: "Conductores", i: "🚚", hijos: [["transportistas", "Conductores y ayudantes"], ["verificaciones_transportistas", "Verificaciones", "verifTra"]] },
    { g: "Técnicos instaladores", i: "🔧", hijos: [["tecnicos", "Técnicos y ayudantes"], ["verificaciones_tecnicos", "Verificaciones", "verifTec"]] },
    { sec: "OPERACIÓN" },
    { k: "ordenes", t: "Órdenes", i: "🛒" },
    { g: "Centro de soporte", i: "◎", hijos: [["mensajeria", "Mensajería"], ["reportes", "Reportes", "rep"], ["resenas", "Reseñas", null, "sp"]] },
    { sec: "VENTAS, MARKETING Y FINANZAS" },
    { g: "Departamento de ventas", i: "📈", hijos: [["ventas", "Panel de ventas"], ["mercadeo", "Mercadeo"], ["asignaciones", "Asignaciones por aprobar", "asig"], ["dotacion", "Zonas y personal"]] },
    { g: "Marketing", i: "📣", hijos: [["marketing", "Panel de marketing"], ["diseno", "Diseño de la app"], ["anuncios", "Banners y aliados"], ["resenas", "Reseñas", null, "mk"]] },
    { g: "Finanzas", i: "💼", hijos: [["finanzas", "Finanzas"], ["transacciones", "Transacciones"], ["liquidaciones", "Liquidaciones"]] },
    { k: "contabilidad", t: "Contabilidad", i: "🧮" },
    { sec: "NEGOCIO" },
    { k: "tasa", t: "Tasa BCV", i: "💱" },
    { k: "precios", t: "Tabulación de precios", i: "🏷" },
    { k: "catalogo", t: "Catálogo de productos", i: "📦" },
    { k: "qrs", t: "QR de las tiendas", i: "▦" },
    { sec: "ADMINISTRACIÓN AHA HOME" },
    { g: "Personal interno", i: "🛡", hijos: [["administradores", "Superadministradores"], ["control", "Centro de control"], ["caja", "Operadores de caja"]] },
    { k: "sistemas", t: "Departamento de sistemas", i: "🖥", sis: true },
    { k: "usuarios", t: "Usuarios y permisos", i: "🔑", ceo: true },
    { k: "correos", t: "Correos corporativos", i: "✉", ceo: true },
    { k: "auditoria", t: "Auditoría del equipo", i: "🔍", ceo: true },
    { k: "historial", t: "Historial de actividad", i: "📒", ceo: true },
  ];
  const TITULOS = { inicio: ["Tableros", "Panel principal"], tecnicos: ["Técnicos instaladores", "Técnicos y ayudantes"], empresas: ["Registros", "Empresas aliadas"], clientes: ["Registros", "Clientes"],
    equipo: ["Administración", "Personal AHA HOME"], administradores: ["Administración", "Superadministradores"], control: ["Administración", "Centro de control"], caja: ["Administración", "Operadores de caja"], anuncios: ["Marketing", "Banners y aliados"], ordenes: ["Operación", "Órdenes"], asignaciones: ["Ventas", "Asignaciones por aprobar"], dotacion: ["Ventas", "Zonas de Caracas y personal"], cerebro: ["Tableros", "GOMO IA"], transacciones: ["Finanzas", "Transacciones"],
    mensajeria: ["Centro de soporte", "Mensajería"], liquidaciones: ["Finanzas", "Liquidaciones"], verificaciones: ["Técnicos", "Verificaciones"], verificaciones_tecnicos: ["Técnicos instaladores", "Verificaciones"], transportistas: ["Conductores", "Conductores y ayudantes"],
    verificaciones_transportistas: ["Conductores", "Verificaciones"], reportes: ["Centro de soporte", "Reportes"],
    resenas: ["Centro de soporte", "Reseñas"], auditoria: ["Administración", "Auditoría del equipo"], usuarios: ["Administración", "Usuarios y permisos"], correos: ["Administración", "Correos corporativos"], historial: ["Administración", "Historial de actividad"], sistemas: ["Administración", "Departamento de sistemas"],
    finanzas: ["Finanzas", "Finanzas"], contabilidad: ["Contabilidad", "Contabilidad"], diseno: ["Marketing", "Diseño de la app"], ventas: ["Ventas", "Departamento de ventas"], marketing: ["Marketing", "Panel de marketing"], mercadeo: ["Ventas", "Mercadeo"], tasa: ["Negocio", "Tasa oficial BCV"], tarifas: ["Negocio", "Tarifas de instalación"], precios: ["Negocio", "Tabulación de precios"], catalogo: ["Negocio", "Catálogo de productos"], qrs: ["Negocio", "QR de las tiendas"] };

  // Permiso que necesita cada pantalla (el CEO lo asigna a cada usuario)
  const PERM_RUTA = { inicio: "ver_tablero", clientes: "ver_clientes", empresas: "ver_empresas", tecnicos: "ver_tecnicos", verificaciones: "ver_tecnicos", transportistas: "ver_tecnicos", verificaciones_tecnicos: "ver_tecnicos", verificaciones_transportistas: "ver_tecnicos",
    ordenes: "ver_ordenes", asignaciones: "ver_ventas", dotacion: "ver_ventas", transacciones: "ver_finanzas", liquidaciones: "ver_finanzas", mensajeria: "ver_soporte", reportes: "ver_soporte", resenas: ["ver_soporte", "ver_resenas"],
    anuncios: "banners", finanzas: "ver_finanzas", contabilidad: "ver_contabilidad", diseno: "diseno", ventas: "ver_ventas", marketing: "ver_marketing", mercadeo: "ver_mercadeo", tasa: "ver_tasa", precios: "ver_tablero", catalogo: "precios", qrs: "qr_tiendas", administradores: "ver_personal", control: "ver_personal", caja: "ver_personal" };
  const puede = (k) => S.yo?.es_ceo || !PERM_RUTA[k] || [].concat(PERM_RUTA[k]).some((p) => (S.yo?.permisos || []).includes(p));
  // Reseñas sale en el Centro de soporte para quien tiene la mensajería, y en Marketing para quien solo tiene «Reseñas» (1.3.9)
  const hijoVisible = ([k, , , d]) => puede(k) && (!d || (d === "sp") === (S.yo?.es_ceo || puedeHacer("ver_soporte")));
  const puedeHacer = (p) => S.yo?.es_ceo || (S.yo?.permisos || []).includes(p);

  // Flechas de orden de las tablas (dibujadas, para que se vean igual en todas las computadoras)
  const ORD_SVG = {
    no: `<svg viewBox="0 0 10 14" width="9" height="12"><path d="M5 1 9 5.5H1z M5 13 1 8.5h8z" fill="currentColor"/></svg>`,
    asc: `<svg viewBox="0 0 10 14" width="9" height="12"><path d="M5 1 9 5.5H1z" fill="currentColor"/><path d="M5 13 1 8.5h8z" fill="currentColor" opacity=".25"/></svg>`,
    desc: `<svg viewBox="0 0 10 14" width="9" height="12"><path d="M5 1 9 5.5H1z" fill="currentColor" opacity=".25"/><path d="M5 13 1 8.5h8z" fill="currentColor"/></svg>`,
  };
  function menuHTML() {
    const it = (k, t, i) => `<a class="it ${S.ruta === k ? "on" : ""}" href="#${k}"><span class="i">${i}</span><span class="t">${t}</span></a>`;
    let h = "";
    const vis = MENU.map((m) => (m.hijos ? { ...m, hijos: m.hijos.filter(hijoVisible) } : m))
      .filter((m) => m.sec || (m.ceo ? S.yo?.es_ceo : m.sis ? S.yo?.es_ceo || S.yo?.rol === "sistemas" : S.yo?.rol === "sistemas" ? (m.k ? !!PERM_RUTA[m.k] && puede(m.k) : m.hijos.length) : m.k ? puede(m.k) : m.hijos.length));
    const lim = vis.filter((m, i) => !m.sec || (vis[i + 1] && !vis[i + 1].sec));
    for (const m of lim) {
      if (m.sec) { h += `<div class="lat-sec">${m.sec}</div>`; continue; }
      if (m.k) { h += it(m.k, m.t, m.i); continue; }
      const abierto = S.gAbiertos.has(m.g) || m.hijos.some(([k]) => k === S.ruta);
      const pend = m.hijos.reduce((n, [, , c]) => n + (c && S.cuentas?.[c] ? S.cuentas[c] : 0), 0);
      h += `<button type="button" class="grupo ${abierto ? "abierto" : ""}" data-grupo="${esc(m.g)}" aria-expanded="${abierto}"><span class="g-izq"><span class="i">${m.i}</span><span class="t">${m.g}</span></span><span class="g-der">${!abierto && pend ? `<span class="cuenta">${pend}</span>` : ""}<span class="flecha">${CHEV}</span></span></button>`;
      if (m.cap) h += `<div class="cap" ${abierto ? "" : "hidden"}>${m.cap}</div>`;
      h += `<div class="sub" ${abierto ? "" : "hidden"}>${m.hijos.map(([k, t, c]) => `<a href="#${k}" class="${S.ruta === k ? "on" : ""}"><span class="t">${t}</span>${c && S.cuentas?.[c] ? `<span class="cuenta">${S.cuentas[c]}</span>` : ""}</a>`).join("")}</div>`;
    }
    return h;
  }

  // ---------- Gráficos (SVG) ----------
  function spark(serie, alto = 78) {
    const n = serie.length, max = Math.max(1, ...serie), w = 600;
    const pts = serie.map((v, i) => [n > 1 ? (i * w) / (n - 1) : 0, alto - 8 - (v / max) * (alto - 22)]);
    const linea = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
    return `<svg class="spark" viewBox="0 0 ${w} ${alto}" preserveAspectRatio="none"><path d="${linea} L${w} ${alto} L0 ${alto} Z" fill="var(--acento)" opacity=".14"/>
      <path d="${linea}" fill="none" stroke="var(--acento)" stroke-width="2.2" vector-effect="non-scaling-stroke"/>${n <= 40 ? pts.map((p) => `<circle cx="${p[0]}" cy="${p[1]}" r="3" fill="var(--acento)" vector-effect="non-scaling-stroke"/>`).join("") : ""}</svg>`;
  }
  const COLORES = ["#F2555A", "#F28A3C", "#C9A227", "#7DBE3C", "#2BD4A4", "#3FA9F5", "#8E6CF5", "#E063B8"];
  function dona(obj) {
    const ent = Object.entries(obj).filter(([, v]) => v > 0), tot = ent.reduce((a, [, v]) => a + v, 0);
    if (!tot) return `<div class="total" style="margin-top:14px">Sin datos en este período.</div>`;
    let a0 = -Math.PI / 2, arcos = "";
    ent.forEach(([, v], i) => {
      const a1 = a0 + (v / tot) * Math.PI * 2 - 0.04, r = 36, c = 46;
      const p = (a) => `${(c + r * Math.cos(a)).toFixed(2)} ${(c + r * Math.sin(a)).toFixed(2)}`;
      arcos += `<path d="M${p(a0)} A${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${p(a1)}" stroke="${COLORES[i % COLORES.length]}" stroke-width="9" fill="none" stroke-linecap="round"/>`;
      a0 = a1 + 0.04;
    });
    return `<div class="dona"><div class="leyenda">${ent.map(([k, v], i) => `<div><i style="background:${COLORES[i % COLORES.length]}"></i>${esc(k)} (${v} - ${Math.round((v * 100) / tot)}%)</div>`).join("")}</div>
      <svg width="92" height="92" viewBox="0 0 92 92">${arcos}</svg></div>`;
  }
  const pct = (p) => p === null || p === undefined ? `<div class="pct" style="color:var(--suave)">— sin período anterior</div>`
    : `<div class="pct ${p < 0 ? "baja" : "sube"}">${p < 0 ? "↘" : "↗"} ${Math.abs(p).toString().replace(".", ",")}% ${p < 0 ? "Disminuir" : "Aumentar"}</div>`;
  const usd = (x) => "$" + Number(x).toLocaleString("es-VE", { minimumFractionDigits: 2 });

  // ---------- Panel principal ----------
  const TARJETAS = [
    { id: "clientes_total", t: "Total de clientes", f: (r) => kpi("👥", r.clientes.total, r.clientes.pct) },
    { id: "clientes_nuevos", t: "Nuevos clientes", ancho: 2, f: (r) => `<div class="grande">${r.clientes.nuevos}</div>${spark(r.clientes.serie)}` },
    { id: "tecnicos_total", t: "Total de profesionales", f: (r) => kpi("👷", r.tecnicos.total, r.tecnicos.pct) },
    { id: "tecnicos_validados", t: "Total de profesionales validados", f: (r) => kpi("✔", r.tecnicos_validados.total, r.tecnicos_validados.pct) },
    { id: "tecnicos_nuevos", t: "Nuevos profesionales", f: (r) => `<div class="grande">${r.tecnicos.nuevos}</div>${spark(r.tecnicos.serie)}` },
    { id: "ordenes_total", t: "Total de órdenes", f: (r) => kpi("🛒", r.ordenes.total, r.ordenes.pct) },
    { id: "ordenes_nuevas", t: "Nuevas órdenes", f: (r) => `<div class="grande">${r.ordenes.nuevos}</div>${spark(r.ordenes.serie)}` },
    { id: "por_servicio", t: "Órdenes por servicio", sinDias: false, total: (r) => Object.values(r.ordenes_por_servicio).reduce((a, b) => a + b, 0), f: (r) => dona(r.ordenes_por_servicio) },
    { id: "por_equipo", t: "Artículos por equipo", total: (r) => Object.values(r.articulos_por_equipo).reduce((a, b) => a + b, 0), f: (r) => dona(r.articulos_por_equipo) },
    { id: "caja", din: 1, t: "Total cobrado en caja", f: (r) => kpi("$", usd(r.cobrado_en_caja.usd), r.cobrado_en_caja.pct, `${r.cobrado_en_caja.pct_bs}% cobrado en bolívares`) },
    { id: "presupuestos", din: 1, t: "Total de pagos de presupuestos", f: (r) => kpi("$", usd(r.pagos_de_presupuestos.usd), r.pagos_de_presupuestos.pct, `${r.pagos_de_presupuestos.pct_bs}% en bolívares`) },
    { id: "por_estado", t: "Órdenes por estado", total: (r) => Object.values(r.ordenes_por_estado).reduce((a, b) => a + b, 0), f: (r) => dona(r.ordenes_por_estado) },
    { id: "por_tienda", t: "Órdenes por tienda aliada", total: (r) => Object.values(r.ordenes_por_tienda).reduce((a, b) => a + b, 0), f: (r) => dona(r.ordenes_por_tienda) },
    { id: "inspecciones", t: "Inspecciones (USD 10)", f: (r) => kpi("🔍", r.inspecciones.pedidas, undefined, `${r.inspecciones.cobradas_usd == null ? "" : usd(r.inspecciones.cobradas_usd) + " cobrado · "}${r.inspecciones.en_pausa} en pausa ahora`) },
    { id: "cumplimiento", t: "Cumplimiento del servicio", f: (r) => kpi("✔", r.cumplimiento.completados, undefined,
        `${r.cumplimiento.con_acta ?? "—"}% con acta · ${r.cumplimiento.cancelados} cancelados · ${r.cumplimiento.fallidos} fallidos`) },
    { id: "penalidades", t: "Penalidades por entrega fallida", f: (r) => kpi("⚠", r.penalidades.cantidad, undefined, `${r.penalidades.cobradas_usd == null ? "Este período" : usd(r.penalidades.cobradas_usd) + " cobrado"}`) },
    { id: "materiales", din: 1, t: "Materiales por pagar a técnicos", sinDias: true, f: (r) => kpi("🧰", usd(r.materiales_por_pagar.usd), undefined, `${r.materiales_por_pagar.cantidad} presupuesto(s) pendientes`) },
    { id: "residuos", t: "Retiro de residuos", total: (r) => r.residuos.retirados + r.residuos.cliente_guarda, f: (r) => dona({ "Se retiraron (reciclaje)": r.residuos.retirados, "Cliente guardó el empaque": r.residuos.cliente_guarda }) },
    { id: "tasa", ptasa: 1, t: "Tasa oficial BCV", sinDias: true, f: (r) => kpi("Bs", r.tasa.bs_por_usd ? Number(r.tasa.bs_por_usd).toLocaleString("es-VE", { minimumFractionDigits: 2 }) : "—", undefined, r.tasa.fecha ? `Bs por USD · ${r.tasa.fecha}` : "Sin cargar: no se puede cobrar en Bs") },
    { id: "empresas", t: "Total de empresas", sinDias: true, f: (r) => kpi("🏬", r.empresas.total, undefined, "Tiendas aliadas") },
    { id: "calificacion", t: "Calificación de técnicos", sinDias: true, f: (r) => kpi("★", r.calificacion.promedio ?? "—", undefined, `${r.calificacion.resenas} reseñas`) },
    { id: "dispositivos", t: "Dispositivos con notificaciones", sinDias: true, total: (r) => r.dispositivos.total, f: (r) => r.dispositivos.total ? dona(r.dispositivos.por_rol) : `<div class="total" style="margin-top:14px">Todavía no hay teléfonos registrados para recibir avisos.</div>` },
  ];
  function kpi(ic, num, p, nota) {
    return `<div class="kpi"><div class="ic">${ic}</div><div><div class="num">${esc(num)}</div>${p !== undefined ? pct(p) : ""}${nota ? `<div class="pct" style="color:var(--suave);font-weight:500">${esc(nota)}</div>` : ""}</div></div>`;
  }
  async function datos(dias) {
    if (!S.cache[dias]) S.cache[dias] = await api(`/panel-api/resumen?dias=${dias}`);
    return S.cache[dias];
  }
  // Logotipo en 3D (la versión en relieve del diseño), con un vaivén suave
  const logo3D = (px) => `<div class="logo3d" style="--s:${px}px"><img src="/panel/logo-3d.png" alt=""></div>`;
  // Inclinación 3D de las tarjetas con el mouse (estilo vidrio de iOS)
  document.addEventListener("pointermove", (e) => {
    const c = e.target.closest && e.target.closest(".card:not(.quieta)"); document.querySelectorAll(".card.incl").forEach((x) => { if (x !== c) { x.classList.remove("incl"); x.style.transform = ""; } });
    if (!c || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const r = c.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    c.classList.add("incl"); c.style.transform = `rotateX(${(0.5 - y) * 7}deg) rotateY(${(x - 0.5) * 9}deg) translateZ(6px)`;
    c.style.setProperty("--mx", `${x * 100}%`); c.style.setProperty("--my", `${y * 100}%`);
  });
  async function inicio(main) {
    // El centro de control no ve montos ni la tasa (1.3.9): esas tarjetas solo salen con Finanzas o Tasa BCV
    const tarjetaPermitida = (c) => (!c.din || puedeHacer("ver_finanzas")) && (!c.ptasa || puedeHacer("ver_tasa"));
    const vis = TARJETAS.filter((c) => tarjetaPermitida(c) && !S.ocultas.includes(c.id));
    const h = new Date().getHours(), saludo = h < 12 ? "Buenos días" : h < 19 ? "Buenas tardes" : "Buenas noches";
    const fecha = new Date().toLocaleDateString("es-VE", { weekday: "long", day: "numeric", month: "long" });
    main.innerHTML += `<section class="hero"><div class="txt"><div class="hola">${esc(fecha.charAt(0).toUpperCase() + fecha.slice(1))}</div>
        <h2>${saludo}, ${esc((S.yo?.nombre || "").split(" ")[0])}</h2><div class="total" style="font-size:15px">AHA HOME · Hacemos todo por ti. Así va el negocio hoy.</div>
        <div class="chips" id="chips"></div></div>
        <div class="escenario" aria-hidden="true"><div class="orbita"><i></i><i></i><i></i></div>${logo3D(130)}<div class="pedestal"></div></div></section>
      <button class="ocultar" id="ocu">${S.verOcultar ? `LISTO <span class="chev-arriba">${CHEV}</span>` : `OCULTAR TARJETAS ${CHEV}`}</button>
      ${S.verOcultar ? `<div class="card" style="min-height:0;margin-bottom:18px;display:flex;flex-wrap:wrap;gap:10px">${TARJETAS.filter(tarjetaPermitida).map((c) => `<label style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-oc="${c.id}" ${S.ocultas.includes(c.id) ? "" : "checked"}>${c.t}</label>`).join("")}</div>` : ""}
      <div class="grid">${vis.map((c) => `<div class="card ${c.ancho === 2 ? "ancho2" : ""}" id="c-${c.id}"><div class="tit"><span>${c.t}</span>${c.sinDias ? `<span class="total" data-tot="${c.id}"></span>` : `<span style="display:flex;gap:8px;align-items:center"><span class="total" data-tot="${c.id}"></span><select class="sel" data-dias="${c.id}">${[7, 30, 90, 365].map((d) => `<option value="${d}" ${(S.dias[c.id] || 30) === d ? "selected" : ""}>${d === 365 ? "1 año" : d + " días"}</option>`).join("")}</select></span>`}</div><div class="cont">…</div></div>`).join("")}</div>
      <div class="pie-app">AHA HOME — Hacemos todo por ti · Onyxa LLC © 2026 · <span id="ver-app" title="Versión que está funcionando en línea">Versión ${esc(S.version || "")}</span></div>`;
    if (!S.version) api("/salud").then((x) => { S.version = x.version; const v = $("#ver-app"); if (v) v.textContent = "Versión " + x.version; }).catch(() => {});
    $("#ocu").onclick = () => { S.verOcultar = !S.verOcultar; pintar(); };
    datos(30).then((r) => {
      const ch = $("#chips"); if (!ch) return;
      const t = r.tasa && (r.tasa.bs_por_usd || r.tasa.valor);
      const cobrado = r.cobrado_en_caja && r.cobrado_en_caja.usd ? r.cobrado_en_caja.usd : "0.00";
      ch.innerHTML = [["Órdenes · 30 días", r.ordenes ? r.ordenes.nuevos : 0], r.cobrado_en_caja ? ["Cobrado en caja", "USD " + cobrado] : null,
        r.tasa ? ["Tasa BCV", t ? "Bs " + t : "por cargar"] : null, ["Verificaciones", r.verificaciones_pendientes || 0]].filter(Boolean)
        .map(([k, v]) => `<span class="chip">${k} <b>${esc(String(v))}</b></span>`).join("");
    }).catch(() => {});
    main.querySelectorAll("[data-oc]").forEach((x) => (x.onchange = () => {
      S.ocultas = x.checked ? S.ocultas.filter((y) => y !== x.dataset.oc) : [...S.ocultas, x.dataset.oc];
      localStorage.setItem("ahahome.panel.ocultas", JSON.stringify(S.ocultas)); pintar();
    }));
    main.querySelectorAll("[data-dias]").forEach((x) => (x.onchange = () => { S.dias[x.dataset.dias] = Number(x.value); llenar(TARJETAS.find((c) => c.id === x.dataset.dias)); }));
    const llenar = async (c) => {
      const r = await datos(S.dias[c.id] || 30), el = $(`#c-${c.id}`);
      if (!el) return;
      el.querySelector(".cont").innerHTML = c.f(r);
      if (c.total) el.querySelector(`[data-tot]`).textContent = `(${c.total(r)} total)`;
    };
    for (const c of vis) llenar(c).catch((e) => ($(`#c-${c.id} .cont`).textContent = e.message));
  }

  // ---------- Tablas ----------
  const ESTADO_TONO = (e) => /aprob|valid|activo|cobrado|confirm|pagad|resuelt|complet/i.test(e) ? "ok" : /pend|por |abiert|en ruta|asignad|recibid/i.test(e) ? "pend" : /inactiv|suspend|no |cancel|fall/i.test(e) ? "mal" : "neutro";
  const fmt = (k, v) => {
    if (v === null || v === undefined || v === "") return "—";
    if (/^\d{4}-\d{2}-\d{2}T/.test(v)) return new Date(v).toLocaleString("es-VE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) { const [a, m, d] = v.split("-"); return `${d}/${m}/${a}`; }
    if (k === "estrellas" || k === "calificacion") return "★".repeat(Math.round(v)) + ` ${v}`;
    if ((k === "codigo" || k === "solicitud") && /^[A-Z]{3}-\d{6,}$/.test(v)) return `<span class="pf-id">${esc(v)}</span>`;
    return esc(v);
  };
  // ---------- Agregar y eliminar registros (con el permiso que da el CEO) ----------
  const campoReg = (id, t, o = {}) => `<label class="flab">${t}${o.opc ? ' <span class="total">(opcional)</span>' : ""}</label><input class="finp" id="${id}" ${o.ph ? `placeholder="${esc(o.ph)}"` : ""} ${o.max ? `maxlength="${o.max}"` : ""} ${o.tipo ? `type="${o.tipo}" inputmode="${o.tipo === "tel" ? "tel" : "text"}"` : ""} autocomplete="off">`;
  const valReg = (id) => (document.getElementById(id)?.value || "").trim();
  async function guardarYAbrir(ruta, body) { const r = await api(ruta, { body }); S.cache = {}; S.pfDesde = S.ruta; if (r.ir) setTimeout(() => { location.hash = r.ir; }, 0); return r; }
  function nuevoCliente() {
    cajonFin("Nuevo cliente", `<p class="total">Queda registrado sin clave, como cuando lo registra la caja. Cuando entre a la app con su teléfono crea su propia clave.</p>
      ${campoReg("rn", "Nombre y apellido", { max: 120, ph: "María González" })}${campoReg("rt", "Teléfono", { tipo: "tel", max: 30, ph: "0414-1234567" })}
      ${campoReg("rc", "Cédula (solo los números)", { opc: true, max: 12, ph: "12345678" })}${campoReg("re", "Correo", { opc: true, max: 160, ph: "correo@ejemplo.com" })}`,
      () => guardarYAbrir("/panel-api/registros/clientes", { nombre: valReg("rn"), telefono: valReg("rt"), cedula: valReg("rc") || null, email: valReg("re") || null }), "Clientes");
  }
  function formEmpresa(e, alGuardar) {
    const c = cajonFin(e ? `Editar ${esc(e.nombre)}` : "Nueva empresa aliada", `${e ? "" : `<p class="total">La tienda donde la caja registra los servicios. Después podrás crear su QR y registrar su personal y sus profesionales.</p>`}
      ${campoReg("efq", "Franquicia (cadena a la que pertenece)", { max: 80, ph: "Escribe una nueva o elige una existente" })}<datalist id="efq-l"></datalist>
      ${campoReg("en", "Nombre de la tienda", { max: 120, ph: "Tienda Los Ruices" })}
      <label class="flab">Zona</label><select class="finp" id="ez">${["Oeste", "Central", "Este"].map((z) => `<option ${e && z === e.zona ? "selected" : ""}>${z}</option>`).join("")}</select>
      ${campoReg("edir", "Dirección", { max: 250, ph: "Av. Principal de Los Ruices, Caracas" })}
      <label class="flab">Ubicación <span class="total">toca el mapa para mover el punto, o pega un enlace de Google Maps</span></label>
      <div id="emapa" style="height:220px;border-radius:14px;overflow:hidden;border:1px solid var(--borde)"></div>
      <input class="finp" id="egm" placeholder="Pega aquí un enlace de Google Maps (opcional)" style="margin-top:8px">
      <div class="fila2"><div><label class="flab">Latitud</label><input class="finp" id="ela" inputmode="decimal"></div><div><label class="flab">Longitud</label><input class="finp" id="elo" inputmode="decimal"></div></div>`,
      alGuardar, "Empresas aliadas");
    const pon = (k, v) => { c.querySelector("#" + k).value = v; };
    if (e) { pon("en", e.nombre); pon("edir", e.direccion || ""); pon("efq", e.franquicia || ""); }
    c.querySelector("#efq").setAttribute("list", "efq-l");
    api("/panel-api/registros/franquicias").then((fs) => { c.querySelector("#efq-l").innerHTML = fs.map((f) => `<option value="${esc(f.nombre)}">`).join(""); }).catch(() => {});
    let lat = e ? e.lat : 10.4880, lng = e ? e.lng : -66.8792, pin = null, mapa = null;
    const fijar = (a, b, mover = true) => { lat = Number(a.toFixed ? a.toFixed(6) : a); lng = Number(b.toFixed ? b.toFixed(6) : b); pon("ela", lat); pon("elo", lng); if (pin) pin.setLatLng([lat, lng]); if (mapa && mover) mapa.setView([lat, lng], Math.max(mapa.getZoom(), 15)); };
    fijar(lat, lng, false);
    c.querySelector("#egm").oninput = (ev) => { const m = ev.target.value.match(/(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/) || ev.target.value.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/); if (m) fijar(Number(m[1]), Number(m[2])); };
    ["ela", "elo"].forEach((k) => (c.querySelector("#" + k).onchange = () => { const a = Number(valReg("ela")), b = Number(valReg("elo")); if (a && b) fijar(a, b); }));
    cargarLeaflet().then(() => {
      const L = window.L; mapa = L.map(c.querySelector("#emapa"), { attributionControl: false }).setView([lat, lng], e ? 16 : 12); baseMapa(L, mapa);
      pin = L.marker([lat, lng], { draggable: true, icon: L.divIcon({ className: "emp-pin", html: "<i></i>", iconSize: [28, 38], iconAnchor: [14, 36] }), title: "Arrástrame a la tienda" }).addTo(mapa);
      pin.on("dragend", () => { const p = pin.getLatLng(); fijar(p.lat, p.lng, false); });
      mapa.on("click", (ev) => fijar(ev.latlng.lat, ev.latlng.lng, false));
      setTimeout(() => mapa.invalidateSize(), 200);
    }).catch(() => { c.querySelector("#emapa").innerHTML = `<p class="total" style="padding:12px">No se pudo cargar el mapa: escribe la latitud y la longitud.</p>`; });
    return c;
  }
  const datosEmpresa = () => ({ franquicia: valReg("efq"), nombre: valReg("en"), zona: document.getElementById("ez").value, direccion: valReg("edir"), lat: Number(valReg("ela")), lng: Number(valReg("elo")) });
  const nuevaEmpresa = () => formEmpresa(null, () => guardarYAbrir("/panel-api/registros/empresas", datosEmpresa()));
  async function nuevoProfesional(actividad) {
    const ts = await api("/admin/tiendas").catch(() => []);
    cajonFin(actividad === "conductor" ? "Nuevo conductor" : "Nuevo técnico instalador", `<p class="total">Queda registrado y <b>pendiente</b>: termina su registro en la app (escaneo facial, huella y datos de pago) y luego se le da el alta en Verificaciones, donde recibe su clave.</p>
      ${campoReg("pn", "Nombre y apellido", { max: 120, ph: "José Pérez" })}${campoReg("pc", "Cédula (solo los números)", { max: 12, ph: "12345678" })}
      ${campoReg("pt", "Teléfono", { tipo: "tel", max: 30, ph: "0414-1234567" })}${campoReg("pe", "Correo", { opc: true, max: 160 })}
      <label class="flab">Empresa aliada (tienda)</label><select class="finp" id="pti">${ts.map((t) => `<option value="${t.id}">${esc(t.nombre)} · ${esc(t.zona)}</option>`).join("")}</select>
      <label class="flab">Qué hace</label><select class="finp" id="pac"><option value="instalador" ${actividad === "instalador" ? "selected" : ""}>Técnico instalador</option><option value="conductor" ${actividad === "conductor" ? "selected" : ""}>Conductor (traslado)</option><option value="ambos">Conduce e instala</option></select>
      <label class="flab">Grupo <span class="total">(opcional: se confirma en el alta)</span></label><select class="finp" id="pg"><option value="">Sin grupo todavía</option>${["A", "B", "C", "RETEN"].map((g) => `<option>${g}</option>`).join("")}</select>`,
      () => guardarYAbrir("/panel-api/registros/profesionales", { nombre: valReg("pn"), cedula: valReg("pc"), telefono: valReg("pt"), email: valReg("pe") || null,
        tienda_id: Number(document.getElementById("pti").value), actividad: document.getElementById("pac").value, grupo: document.getElementById("pg").value || null }),
      actividad === "conductor" ? "Conductores" : "Técnicos instaladores");
  }
  const NUEVO_REGISTRO = { clientes: ["＋ Nuevo cliente", "editar_clientes", nuevoCliente], empresas: ["＋ Nueva empresa", "editar_empresas", nuevaEmpresa],
    tecnicos: ["＋ Nuevo técnico", "editar_profesionales", () => nuevoProfesional("instalador")], transportistas: ["＋ Nuevo conductor", "editar_profesionales", () => nuevoProfesional("conductor")] };
  // Eliminar: pide el motivo y escribir el código del registro. El registro queda archivado con su historial.
  function eliminarRegistro(tipo, id, nombre, codigo, volver) {
    const c = cajonFin(`Eliminar a ${esc(nombre)}`, `<div class="pf-nota" style="background:rgba(229,72,77,.1);border:1px solid rgba(229,72,77,.35);border-radius:12px;padding:10px 12px">
        <b>Esto lo quita del panel y de la app.</b> ${tipo === "empresas" ? "La tienda deja de aparecer en la caja, en los mapas y en las listas." : "Ya no podrá entrar y se cierran sus sesiones."}
        Su historial (órdenes, pagos y reseñas) se conserva, y queda en la auditoría quién lo eliminó y por qué.</div>
      <label class="flab">Motivo</label><textarea class="finp" id="elm" rows="3" maxlength="200" placeholder="Ej.: se registró dos veces / pidió darse de baja / la tienda cerró"></textarea>
      <label class="flab">Para confirmar, escribe el código <b>${esc(codigo)}</b></label><input class="finp" id="elc" autocomplete="off" placeholder="${esc(codigo)}">`,
      async () => { await api(`/panel-api/registros/${tipo}/${id}/eliminar`, { body: { motivo: valReg("elm"), confirmacion: valReg("elc") } }); S.cache = {}; location.hash = volver; }, "Eliminar registro");
    const b = c.querySelector("#fg"); b.textContent = "Eliminar"; b.classList.replace("pri", "rojo"); b.disabled = true;
    const rev = () => { b.disabled = valReg("elc").toUpperCase() !== codigo || valReg("elm").length < 5; };
    c.querySelector("#elc").oninput = rev; c.querySelector("#elm").oninput = rev;
  }

  async function tabla(main, nombre) {
    const st = (S.tabla[nombre] = S.tabla[nombre] || { q: "", pagina: 1, orden: null, dir: "desc", estado: "" });
    // Filas por página: lo que eligió esta persona en esta tabla (se recuerda en este navegador); 25 si nunca eligió
    const clavePP = `ahahome.panel.pp.${S.yo?.id || ""}.${nombre}`;
    if (!st.porPagina) { let v = 25; try { v = Number(localStorage.getItem(clavePP)) || 25; } catch { /* sin almacenamiento */ } st.porPagina = [25, 50, 100].includes(v) ? v : 25; }
    const qs = new URLSearchParams({ q: st.q, pagina: st.pagina, dir: st.dir, por_pagina: st.porPagina, ...(st.orden ? { orden: st.orden } : {}), ...(st.estado ? { estado: st.estado } : {}) });
    const nuevo = NUEVO_REGISTRO[nombre] && puedeHacer(NUEVO_REGISTRO[nombre][1]) ? NUEVO_REGISTRO[nombre] : null;
    main.innerHTML += `<div class="tb-barra"><input id="bq" placeholder="⌕  Buscar" value="${esc(st.q)}" style="height:40px;border-radius:20px;border:1px solid var(--borde);background:var(--panel);color:var(--texto);padding:0 16px;min-width:min(340px,100%)">${nuevo ? `<button class="btn pri" id="tb-nuevo">${nuevo[0]}</button>` : ""}</div><div class="tabla" id="tb">Cargando…</div>`;
    if (nuevo) $("#tb-nuevo").onclick = () => nuevo[2]();
    const bq = $("#bq"); let t;
    bq.oninput = () => { clearTimeout(t); t = setTimeout(() => { st.q = bq.value; st.pagina = 1; S.enfocar = true; pintar(true); }, 300); };
    if (S.enfocar) { bq.focus(); bq.setSelectionRange(bq.value.length, bq.value.length); S.enfocar = false; }
    const r = await api(`/panel-api/tabla/${nombre}?${qs}`);
    const nombreCol = r.columnas.find((c) => ["nombre", "codigo", "quien", "tecnico"].includes(c.k))?.k;
    $("#tb").innerHTML = `<div class="barra"><span style="flex:1;color:var(--suave)">${r.total} registro(s)</span>
        ${r.estados.length ? `<label class="fil-est">Estado <select class="sel" id="fe" aria-label="Estado"><option value="">Todos</option>${r.estados.map((e) => `<option ${st.estado === e ? "selected" : ""}>${esc(e)}</option>`).join("")}</select></label>` : ""}</div>
      <div style="overflow:auto"><table><thead><tr>${r.columnas.map((c) => `<th data-o="${c.k}" class="ordenable ${r.orden === c.k ? "on" : ""}" aria-sort="${r.orden === c.k ? (r.dir === "desc" ? "descending" : "ascending") : "none"}"><span class="th-in"><span class="th-t">${esc(c.t)}</span><span class="th-flecha" aria-hidden="true">${ORD_SVG[r.orden === c.k ? r.dir : "no"]}</span></span></th>`).join("")}<th></th></tr></thead>
      <tbody>${r.filas.map((f, i) => `<tr>${r.columnas.map((c) => c.k === "estado" ? `<td><span class="est ${ESTADO_TONO(String(f.estado))}">${esc(f.estado)}</span></td>`
        : `<td class="${c.k === nombreCol ? "nombre" : ""}">${fmt(c.k, f[c.k])}</td>`).join("")}<td><div class="acc"><button title="Ver" data-ver="${i}">👁</button>${(f._acciones || []).includes("gestion") ? `<button title="Gestionar: cuadrilla, datos y fecha" data-ge="${i}">🛠</button>` : ""}${(f._acciones || []).includes("ficha") ? `<button title="Ficha financiera" data-fi="${i}">🧾</button>` : (f._acciones || []).length ? `<button title="Editar" data-ed="${i}">✎</button>` : ""}</div></td></tr>`).join("") || `<tr><td colspan="${r.columnas.length + 1}" style="color:var(--suave)">Sin resultados.</td></tr>`}</tbody></table></div>
      <div class="pie"><span style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">Página ${r.pagina} de ${r.paginas}
        <label class="pp" title="Filas por página">Mostrar <select class="sel" id="pp">${[25, 50, 100].map((n) => `<option value="${n}" ${st.porPagina === n ? "selected" : ""}>${n}</option>`).join("")}</select> por página</label></span><span style="display:flex;gap:8px"><button id="ant" ${r.pagina <= 1 ? "disabled" : ""}>← Anterior</button><button id="sig" ${r.pagina >= r.paginas ? "disabled" : ""}>Siguiente →</button></span></div>`;
    $("#tb").querySelectorAll("[data-o]").forEach((th) => (th.onclick = () => { st.dir = st.orden === th.dataset.o && st.dir === "desc" ? "asc" : "desc"; st.orden = th.dataset.o; pintar(); }));
    const fe = $("#fe"); if (fe) fe.onchange = () => { st.estado = fe.value; st.pagina = 1; pintar(); };
    $("#ant").onclick = () => { st.pagina--; pintar(); }; $("#sig").onclick = () => { st.pagina++; pintar(); };
    $("#pp").onchange = (e) => {  // al cambiar el tamaño se queda en la misma zona del listado
      const n = Number(e.target.value), primera = (st.pagina - 1) * st.porPagina;
      st.porPagina = n; st.pagina = Math.floor(primera / n) + 1;
      try { localStorage.setItem(clavePP, String(n)); } catch { /* sin almacenamiento */ }
      pintar(true);
    };
    const conPerfil = (f) => f._acciones?.includes("perfil") || f._acciones?.includes("perfil_cliente") || f._acciones?.includes("perfil_empresa");
    const aPerfil = (f) => { S.pfDesde = nombre; location.hash = f._acciones.includes("perfil_cliente") ? "cliente-" + f.id : f._acciones.includes("perfil_empresa") ? "empresa-" + f.id : "profesional-" + f.tecnico_id; };
    $("#tb").querySelectorAll("[data-ver]").forEach((b) => (b.onclick = () => r.filas[b.dataset.ver]._acciones?.includes("gestion") ? (location.hash = "gestion-" + r.filas[b.dataset.ver].id) : conPerfil(r.filas[b.dataset.ver]) ? aPerfil(r.filas[b.dataset.ver]) : cajon(nombre, r.columnas, r.filas[b.dataset.ver], false)));
    $("#tb").querySelectorAll("[data-ge]").forEach((b) => (b.onclick = () => { location.hash = "gestion-" + r.filas[b.dataset.ge].id; }));
    $("#tb").querySelectorAll("[data-fi]").forEach((b) => (b.onclick = () => { const f = r.filas[b.dataset.fi]; location.hash = "orden-" + (f.orden_id || f.id); }));
    $("#tb").querySelectorAll("[data-ed]").forEach((b) => (b.onclick = async () => {
      if (conPerfil(r.filas[b.dataset.ed])) return aPerfil(r.filas[b.dataset.ed]);
      if (S.yo?.es_ceo && ["administradores", "control", "caja"].includes(nombre)) {
        const [cat, us, ts, cc] = await Promise.all([api("/ceo/permisos"), api("/ceo/usuarios"), api("/admin/tiendas"), api("/ceo/correos")]);
        S.dominio = cc.dominio;
        const u = us.find((x) => x.id === r.filas[b.dataset.ed].id);
        if (u && !(u.principal && !u.soy_yo)) return fichaUsuario(cat, ts, u);
      }
      cajon(nombre, r.columnas, r.filas[b.dataset.ed], true);
    }));
  }

  async function cajon(nombre, cols, f, editar) {
    document.querySelector(".cajon")?.remove();
    const c = document.createElement("div"); c.className = "cajon";
    let extra = "";
    if (f._acciones?.includes("expediente") && f.tecnico_id) {
      try {
        const e = await api(`/supervisor/tecnicos/${f.tecnico_id}/expediente`);
        const vf = e.verificacion_facial || {};
        extra = `<h3 style="margin:18px 0 6px">Expediente</h3>
          <div class="fila"><span>Verificación facial</span><span>${vf.resultado === "coincide" ? `✓ Coincide (${vf.similitud})` : esc(vf.resultado || "pendiente")}</span></div>
          <div class="fila"><span>Huella</span><span>${e.huella_registrada ? "✓ Registrada" : "Sin registrar"}</span></div>
          <div class="fila"><span>Documentos</span><span>${e.documentos.length} cargado(s)</span></div>
          ${e.documentos.map((d) => `<div class="fila"><span>${esc(d.tipo_texto)}</span><span><a href="${esc(d.url)}" target="_blank" style="color:var(--acento)">Ver</a></span></div>`).join("")}
          <div class="fila"><span>Faltan</span><span>${e.documentos_faltantes.length ? esc(e.documentos_faltantes.map((d) => e.tipos_documento[d] || d).join(", ")) : "Nada"}</span></div>
          ${!e.verificado && editar ? `<div style="display:flex;gap:8px;margin-top:14px"><select class="sel" id="grp">${["A", "B", "C", "D", "RETEN"].map((g) => `<option>${g}</option>`).join("")}</select><button class="btn pri" id="alta">Aprobar y dar de alta</button></div>` : ""}`;
      } catch (err) { extra = `<p class="error">${esc(err.message)}</p>`; }
    }
    const activo = f._acciones?.includes("activo") && editar ? `<div style="margin-top:16px"><button class="btn ${/inactiv|suspend/i.test(f.estado) ? "pri" : "pel"}" id="act">${/inactiv|suspend/i.test(f.estado) ? "Activar cuenta" : "Desactivar cuenta"}</button></div>` : "";
    const resolver = f._acciones?.includes("resolver") && editar ? `<div style="margin-top:16px"><button class="btn pri" id="res">Marcar como resuelta</button></div>` : "";
    c.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center"><span class="total">${esc(TITULOS[nombre]?.[1] || nombre)}</span><button class="btn sec" id="cer">✕</button></div>
      <h2 style="margin-top:8px">${esc(f.nombre || f.codigo || f.quien || f.orden || "Detalle")}</h2>
      ${cols.map((k) => `<div class="fila"><span>${esc(k.t)}</span><span>${fmt(k.k, f[k.k])}</span></div>`).join("")}${extra}${activo}${resolver}<p class="error" id="err"></p>`;
    document.body.appendChild(c);
    $("#cer").onclick = () => c.remove();
    const err = (e) => avisoError($("#err"), e);
    const act = $("#act"); if (act) act.onclick = () => api(`/admin/usuarios/${f.id}/activo`, { body: { activo: /inactiv|suspend/i.test(f.estado) } }).then(() => { c.remove(); pintar(); }).catch(err);
    const res = $("#res"); if (res) res.onclick = () => api(`/supervisor/incidencias/${f.id}/resolver`, { body: {} }).then(() => { c.remove(); pintar(); }).catch(err);
    const alta = $("#alta"); if (alta) alta.onclick = () => api(`/supervisor/tecnicos/${f.tecnico_id}/alta`, { body: { grupo: $("#grp").value } }).then((r) => { c.remove(); S.cache = {}; if (r.clave) S.claveNueva = { id: f.tecnico_id, clave: r.clave }; location.hash = "profesional-" + f.tecnico_id; }).catch(err);
  }


  // ---------- Perfil del profesional (conduce, instala o ambas) y del ayudante ----------
  const DOCS_CONDUCIR = ["certificado_medico", "licencia", "vehiculo_titulo", "vehiculo_rcv", "vehiculo_rotc", "vehiculo_seguro", "vehiculo_foto"];
  async function subirArchivo(archivo) {
    const fd = new FormData(); fd.append("archivo", archivo);
    const r = await fetch("/archivos", { method: "POST", headers: { Authorization: "Bearer " + S.token, ...(S.sesion ? { "X-Sesion": S.sesion } : {}) }, body: fd });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(typeof j.detail === "string" ? j.detail : "No se pudo subir el archivo");
    return j.url;
  }
  // ---------- Tablas: los códigos, cédulas, órdenes y fechas no se parten en el guion ----------
  // (ORD-2612-000123, V-12.345.678, PRO-000003, 2026-11-30). Se marca cada uno al pintar cualquier tabla del panel.
  const NO_CORTAR = /\b(?:[A-Z]{1,4}-[\d.]+(?:-\d+)*|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4})\b/g;
  const NO_CORTAR_1 = new RegExp(NO_CORTAR.source);  // sin «g»: .test() no guarda posición entre llamadas
  function noCortar(raiz) {
    raiz.querySelectorAll("td").forEach((td) => {
      if (td.dataset.nc) return; td.dataset.nc = "1";
      const w = document.createTreeWalker(td, NodeFilter.SHOW_TEXT), nodos = [];
      while (w.nextNode()) if (NO_CORTAR_1.test(w.currentNode.nodeValue) && !w.currentNode.parentElement.closest(".nb,.pf-id,input,textarea,select")) nodos.push(w.currentNode);
      nodos.forEach((n) => { const f = document.createElement("span"); f.innerHTML = esc(n.nodeValue).replace(NO_CORTAR, (m) => `<span class="nb">${m}</span>`); n.replaceWith(...f.childNodes); });
    });
  }
  new MutationObserver(() => { const m = document.querySelector(".main"); if (m && m.querySelector("td:not([data-nc])")) noCortar(m); })
    .observe(document.getElementById("app") || document.body, { childList: true, subtree: true });

  // Contraseña temporal para que el cliente o el profesional entren a la app con su teléfono (se muestra una sola vez)
  function darClaveTemporal(tipo, id, nombre) {
    const c = cajonFin(`Contraseña temporal para ${esc(nombre)}`, `<p class="total">Se genera una contraseña nueva para que entre a la app con <b>su teléfono</b>.
        Se muestra <b>una sola vez</b>: entrégasela en persona, nunca por chat ni correo. Al entrar, la app le pide cambiarla por una propia.
        Si ya tenía una contraseña, deja de servir y se cierran sus sesiones abiertas.</p><div id="ct-res"></div>`,
      async () => {
        const r = await api(`/panel-api/registros/${tipo}/${id}/clave-temporal`, { body: {} });
        const res = document.getElementById("ct-res");
        res.innerHTML = `<div class="card quieta pf-clave" role="alert" style="margin-top:12px"><div><b>Teléfono: ${esc(r.telefono)}</b><span class="total">Contraseña temporal (respeta mayúsculas y minúsculas):</span></div>
          <div class="pf-clave-n" style="font-size:28px;letter-spacing:.08em">${esc(r.clave)}</div></div>
          <ol class="total" style="margin:10px 0 0 18px;line-height:1.6"><li>Abre la app AHA HOME.</li><li>Toca <b>Entrar</b> («Entrar · Equipo AHA HOME» mientras siga el modo de pruebas).</li>
          <li>Escribe el teléfono y esta contraseña.</li><li>La app le pide crear su contraseña propia (8 caracteres o más, con una letra y un número).</li></ol>`;
        const b = c.querySelector("#fg"); b.textContent = "Listo, ya la entregué"; b.onclick = () => { c.remove(); pintar(true); };
        throw Object.assign(new Error(""), { silencioso: true });  // deja el cajón abierto para que se vea la contraseña
      }, "Acceso a la app");
    const b = c.querySelector("#fg"); b.textContent = "Generar contraseña";
  }

  // Botón «‹ Volver» de los perfiles (vidrio, como los demás botones): regresa a la pantalla de donde se vino
  // (la tabla conserva su búsqueda, página y orden) o, si se entró directo, al listado del módulo.
  function cabeceraPerfil(destino, modulo) {
    const previa = S.rutaAnterior && S.rutaAnterior !== S.ruta && !/^(empresa|cliente|profesional)-\d+$/.test(S.rutaAnterior) ? S.rutaAnterior : destino;
    const nombre = TITULOS[previa]?.[1] || (previa === destino ? modulo : "la pantalla anterior");
    return `<div class="perfil-top"><a class="btn-volver" href="#${esc(previa)}" title="Volver a ${esc(nombre)} (Esc)"><span aria-hidden="true">‹</span> Volver<span class="bv-a">a ${esc(nombre)}</span></a>
      <div class="migas"><a href="#${esc(destino)}" style="color:inherit">${esc(modulo)}</a> › <b>Perfil</b></div></div>`;
  }

  // Perfiles en dos columnas parejas: las tarjetas de abajo de la columna más larga pasan al final de la más corta
  // mientras eso reduzca la diferencia (las de arriba no se mueven). Se recalcula al cambiar el tamaño o al cargar fotos.
  function equilibrarColumnas(raiz = document) {
    raiz.querySelectorAll(".pf-cols").forEach((cols) => {
      const [a, b] = cols.children; if (!a || !b) return;
      if (!cols.dataset.orden) {  // el reparto original, para volver a él antes de recalcular
        [...a.children].forEach((x, i) => { x.dataset.col = "0"; x.dataset.pos = i; });
        [...b.children].forEach((x, i) => { x.dataset.col = "1"; x.dataset.pos = i; });
        cols.dataset.orden = "1";
      }
      const orden = (col) => [...cols.querySelectorAll(`[data-col="${col}"]`)].sort((x, y) => x.dataset.pos - y.dataset.pos);
      orden(0).forEach((x) => a.appendChild(x)); orden(1).forEach((x) => b.appendChild(x));
      if (getComputedStyle(cols).gridTemplateColumns.split(" ").length < 2) return;  // en pantallas angostas va una sola columna
      const alto = (c) => c.getBoundingClientRect().height;
      for (let n = 0; n < 12; n++) {
        const [larga, corta] = alto(a) >= alto(b) ? [a, b] : [b, a];
        const dif = alto(larga) - alto(corta);
        // De la mitad de abajo de la columna larga, la tarjeta que mejor empareja al pasarla al final de la corta
        const cand = [...larga.children].slice(Math.max(1, Math.floor(larga.children.length / 2)));
        let mejor = null, resto = dif;
        for (const x of cand) { const r = Math.abs(dif - 2 * (x.getBoundingClientRect().height + 14)); if (r < resto) { resto = r; mejor = x; } }
        if (!mejor || resto >= dif - 8) break;  // ya no se empareja más
        corta.appendChild(mejor);
      }
    });
  }
  let _eqT; window.addEventListener("resize", () => { clearTimeout(_eqT); _eqT = setTimeout(() => equilibrarColumnas(), 150); });
  new MutationObserver(() => { const c = document.querySelector(".main .pf-cols:not([data-orden])"); if (c) requestAnimationFrame(() => {
    equilibrarColumnas(); c.querySelectorAll("img").forEach((im) => im.complete || im.addEventListener("load", () => equilibrarColumnas(), { once: true })); }); })
    .observe(document.getElementById("app") || document.body, { childList: true, subtree: true });

  // ---------- Visor flotante de archivos (fotos y PDF) sin salir del panel ----------
  // Ventana que se puede mover (arrastrando la barra), cambiar de tamaño y maximizar; con zoom, giro y paso entre archivos.
  function enlazarVisor(raiz) {
    const lista = () => [...raiz.querySelectorAll("a[data-visor]")].filter((a, k, t) => t.findIndex((b) => b.getAttribute("href") === a.getAttribute("href")) === k);
    raiz.querySelectorAll("a[data-visor]").forEach((a) => (a.onclick = (ev) => {
      if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.button === 1) return;  // con Ctrl/clic medio se abre en otra pestaña, como siempre
      ev.preventDefault();
      const l = lista(); abrirVisor(l.map((x) => ({ url: x.getAttribute("href"), titulo: x.dataset.visor })), l.findIndex((x) => x.getAttribute("href") === a.getAttribute("href")));
    }));
  }
  function abrirVisor(items, inicio = 0) {
    document.querySelector(".visor")?.remove();
    let k = Math.max(0, inicio), zoom = 1, giro = 0, dx = 0, dy = 0;
    const v = document.createElement("div"); v.className = "visor"; v.setAttribute("role", "dialog"); v.setAttribute("aria-label", "Visor de archivos");
    v.innerHTML = `<div class="vs-bar"><b class="vs-tit"></b><span class="vs-n total"></span><span class="vs-esp"></span>
        <button class="vs-b" data-a="menos" title="Alejar (−)">−</button><button class="vs-b" data-a="mas" title="Acercar (+)">+</button><button class="vs-b" data-a="girar" title="Girar">⟳</button>
        <a class="vs-b" data-a="abrir" target="_blank" rel="noopener" title="Abrir en otra pestaña">↗</a><a class="vs-b" data-a="bajar" download title="Descargar">⬇</a>
        <button class="vs-b" data-a="max" title="Maximizar">⛶</button><button class="vs-b vs-x" data-a="cerrar" title="Cerrar (Esc)" aria-label="Cerrar">✕</button></div>
      <div class="vs-cuerpo"><button class="vs-flecha vs-ant" data-a="ant" aria-label="Anterior">‹</button><div class="vs-lienzo"></div><button class="vs-flecha vs-sig" data-a="sig" aria-label="Siguiente">›</button></div>`;
    document.body.appendChild(v);
    const lienzo = v.querySelector(".vs-lienzo");
    const esPdf = (u) => /\.pdf($|\?)/i.test(u);
    const aplicar = () => { const im = lienzo.querySelector("img"); if (im) im.style.transform = `translate(${dx}px,${dy}px) scale(${zoom}) rotate(${giro}deg)`; };
    const pinta = () => {
      const it = items[k]; zoom = 1; giro = 0; dx = 0; dy = 0;
      v.querySelector(".vs-tit").textContent = it.titulo || "Archivo";
      v.querySelector(".vs-n").textContent = items.length > 1 ? `${k + 1} de ${items.length}` : "";
      v.querySelector('[data-a="abrir"]').href = it.url; v.querySelector('[data-a="bajar"]').href = it.url;
      v.querySelectorAll(".vs-flecha").forEach((b) => (b.hidden = items.length < 2));
      ["menos", "mas", "girar"].forEach((a) => (v.querySelector(`[data-a="${a}"]`).hidden = esPdf(it.url)));
      lienzo.innerHTML = esPdf(it.url) ? `<iframe src="${esc(it.url)}" title="${esc(it.titulo || "Documento")}"></iframe>`
        : `<img src="${esc(it.url)}" alt="${esc(it.titulo || "")}" draggable="false">`;
      const im = lienzo.querySelector("img");
      if (im) im.onerror = () => { lienzo.innerHTML = `<div class="vs-vacio">No se pudo mostrar este archivo aquí.<br><a href="${esc(it.url)}" target="_blank" rel="noopener">Abrirlo en otra pestaña ↗</a></div>`; };
    };
    const cerrar = () => { v.remove(); document.removeEventListener("keydown", teclas); };
    const mover = (d) => { k = (k + d + items.length) % items.length; pinta(); };
    const acc = { cerrar, ant: () => mover(-1), sig: () => mover(1), mas: () => { zoom = Math.min(6, zoom * 1.25); aplicar(); }, menos: () => { zoom = Math.max(.4, zoom / 1.25); if (zoom <= 1) { dx = dy = 0; } aplicar(); },
      girar: () => { giro = (giro + 90) % 360; aplicar(); }, max: () => v.classList.toggle("vs-grande") };
    v.querySelectorAll("button[data-a]").forEach((b) => (b.onclick = () => acc[b.dataset.a]()));
    const teclas = (e) => { if (e.key === "Escape") cerrar(); else if (e.key === "ArrowLeft") acc.ant(); else if (e.key === "ArrowRight") acc.sig(); else if (e.key === "+") acc.mas(); else if (e.key === "-") acc.menos(); };
    document.addEventListener("keydown", teclas);
    // Zoom con la rueda y arrastre de la imagen cuando está ampliada
    lienzo.addEventListener("wheel", (e) => { if (!lienzo.querySelector("img")) return; e.preventDefault(); e.deltaY < 0 ? acc.mas() : acc.menos(); }, { passive: false });
    let arr = null;
    lienzo.addEventListener("pointerdown", (e) => { if (!lienzo.querySelector("img") || zoom <= 1) return; arr = { x: e.clientX - dx, y: e.clientY - dy }; lienzo.setPointerCapture(e.pointerId); lienzo.classList.add("arrastra"); });
    lienzo.addEventListener("pointermove", (e) => { if (!arr) return; dx = e.clientX - arr.x; dy = e.clientY - arr.y; aplicar(); });
    lienzo.addEventListener("pointerup", () => { arr = null; lienzo.classList.remove("arrastra"); });
    lienzo.addEventListener("dblclick", () => { if (zoom > 1) { zoom = 1; dx = dy = 0; } else zoom = 2.5; aplicar(); });
    // Mover la ventana arrastrando su barra
    const bar = v.querySelector(".vs-bar"); let mv = null;
    bar.addEventListener("pointerdown", (e) => { if (e.target.closest(".vs-b") || v.classList.contains("vs-grande")) return; const r = v.getBoundingClientRect(); mv = { x: e.clientX - r.left, y: e.clientY - r.top }; bar.setPointerCapture(e.pointerId); });
    bar.addEventListener("pointermove", (e) => { if (!mv) return; v.style.left = Math.min(innerWidth - 120, Math.max(0, e.clientX - mv.x)) + "px"; v.style.top = Math.min(innerHeight - 60, Math.max(0, e.clientY - mv.y)) + "px"; v.style.right = "auto"; });
    bar.addEventListener("pointerup", () => { mv = null; });
    bar.addEventListener("dblclick", (e) => { if (!e.target.closest(".vs-b")) acc.max(); });
    pinta(); v.querySelector(".vs-x").focus();
  }

  // Aviso de error visible: título grande, lista de lo que falta y una animación para que no pase desapercibido
  function avisoError(el, e) {
    if (!el) return;
    const faltan = e?.detalle?.faltan || [];
    el.className = "aviso-err"; el.hidden = false;
    el.innerHTML = `<span class="ae-ic" aria-hidden="true">!</span><div><b>${esc(e.message || "No se pudo completar")}</b>${faltan.length ? `<ul>${faltan.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}</div><button class="ae-x" aria-label="Cerrar aviso">✕</button>`;
    el.setAttribute("role", "alert");
    el.querySelector(".ae-x").onclick = () => { el.hidden = true; };
    el.classList.remove("sacude"); void el.offsetWidth; el.classList.add("sacude");
    el.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
  }

  async function perfilProfesional(main, id) {
    const p = await api(`/profesionales/${id}`);
    const ed = p.puede_editar, dis = ed ? "" : "disabled";
    const desde = S.pfDesde || (p.conduce && !p.instala ? "transportistas" : "tecnicos");
    setTimeout(() => { const del = document.getElementById("pf-del"); if (del) del.onclick = () => eliminarRegistro("profesionales", id, p.nombre, p.codigo, desde); }, 0);
    const modulo = desde.includes("transport") ? "Conductores" : "Técnicos instaladores";
    const ini = (n) => esc(String(n || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join("").toUpperCase());
    const campo = (t, k, v, o = {}) => `<label class="pf-c ${o.ancho ? "ancho" : ""}"><span>${t}</span><input class="finp" data-k="${k}" value="${esc(v ?? "")}" ${o.tipo ? `type="${o.tipo}"` : ""} ${o.fijo ? "readonly" : dis} ${o.ph ? `placeholder="${esc(o.ph)}"` : ""}></label>`;
    const lista = (t, k, v, ops, o = {}) => `<label class="pf-c ${o.ancho ? "ancho" : ""}"><span>${t}</span><select class="sel" data-k="${k}" ${dis}>${o.vacio ? `<option value="">${o.vacio}</option>` : ""}${ops.map(([val, txt]) => `<option value="${esc(val)}" ${String(val) === String(v ?? "") ? "selected" : ""}>${esc(txt)}</option>`).join("")}</select></label>`;
    const bloque = (t, cuerpo, nota = "") => `<div class="card quieta pf-b"><div class="pf-bt"><b>${t}</b>${nota ? `<span class="total">${nota}</span>` : ""}</div>${cuerpo}</div>`;
    const chip = (n, t) => `<span class="est ${n}">${esc(t)}</span>`;
    const v = p.vehiculo, c = p.cuenta, idn = p.identidad, sv = p.servicios;
    const tipoPerfil = p.conduce && p.instala ? "mixto" : p.conduce ? "conductor" : "instalador";
    const fecha = (x) => fmt("", x);

    const actividades = p.es_ayudante
      ? bloque("Equipo", `<div class="pf-nota total">Ayudante sin acceso a la app, registrado por su profesional bajo su responsabilidad${p.clausula_aceptada_en ? ` (aceptó la cláusula el ${fecha(p.clausula_aceptada_en)})` : ""}.</div>
          ${lista("Acompaña a", "jefe_id", p.jefe?.id, p.catalogo.jefes.map((j) => [j.id, `${j.nombre} · ${j.codigo}`]), { ancho: true })}
          ${p.jefe ? `<a class="total" href="#profesional-${p.jefe.id}">Ver el perfil de ${esc(p.jefe.nombre)} ›</a>` : ""}`)
      : bloque("Tipo de perfil", [["conductor", "🚚 Conductor", "Retira en la tienda y lleva los artículos a la casa del cliente. Aparece en Conductores."],
          ["instalador", "🔧 Técnico instalador", "Desembala, instala y prueba los equipos. Aparece en Técnicos instaladores."],
          ["mixto", "🚚🔧 Mixto", "Hace las dos cosas: tiene marcados los dos módulos y aparece en ambos."]].map(([k, t, d]) =>
          `<label class="pf-actsel"><input type="radio" name="pf-tipo" value="${k}" ${tipoPerfil === k ? "checked" : ""} ${dis}><span><b>${t}</b><small>${d}</small></span></label>`).join("")
          + `<div class="pf-nota total">Un solo perfil. Si cambia de tipo, su código cambia de letras (TRA conductor · TEC técnico instalador · PRO mixto); el número no cambia.</div>`, "lo eligió al registrarse");

    const datos = bloque("Datos personales", campo("Código", "", p.codigo, { fijo: true }) + campo("Registrado el", "", fecha(p.registrado), { fijo: true })
      + campo("Nombre y apellido", "nombre", p.nombre, { ancho: true }) + campo("Cédula", "cedula", p.cedula) + campo("Fecha de nacimiento", "fecha_nacimiento", p.fecha_nacimiento, { tipo: "date" })
      + campo("Teléfono", "telefono", p.telefono) + campo("Correo", "email", p.email) + lista("Municipio donde vive", "municipio", p.municipio, p.catalogo.municipios.map((m) => [m.municipio, m.municipio]), { vacio: "Elegir…" })
      + lista("Parroquia", "parroquia", p.parroquia, ((p.catalogo.municipios.find((m) => m.municipio === p.municipio) || {}).parroquias || []).map((x) => [x.nombre, `${x.nombre} · ${x.zona}`]), { vacio: "Elegir…" })
      + campo("Dirección", "direccion", p.direccion, { ancho: true, ph: "Sector, calle, casa" }));

    const trabajo = bloque("Trabajo", lista("Tienda", "tienda_id", p.tienda_id, p.catalogo.tiendas.map((t) => [t.id, t.nombre]))
      + (p.es_ayudante ? campo("Grupo", "", p.grupo || "—", { fijo: true }) : lista("Grupo", "grupo", p.grupo, p.catalogo.grupos.map((g) => [g, g === "RETEN" ? "Retén" : "Grupo " + g]), { vacio: "Sin grupo" }))
      + lista("Disponible", "disponible", String(p.disponible), [["true", "Sí, recibe servicios"], ["false", "No (ausente)"]], { ancho: true }));

    const fdoc = (d) => `<div class="pf-doc"><span class="pf-dic">${d.tipo === "foto_perfil" || d.tipo === "vehiculo_foto" ? "🖼" : "📄"}</span><div><b>${esc(d.tipo_texto)}</b><small><span class="pf-id chico">${esc(d.codigo)}</span> · subido ${fecha(d.subido)}${d.vence ? ` · vence ${fmt("", d.vence)}` : ""}${d.descripcion ? " · " + esc(d.descripcion) : ""}</small></div>
      ${d.vence ? chip(d.nivel, d.estado) : ""}<a class="btn sec chico" href="${esc(d.url)}" target="_blank" data-visor="${esc(d.tipo_texto)} · ${esc(d.codigo)}">Ver</a>${ed ? `<button class="btn rojo chico" data-qd="${d.id}">Quitar</button>` : ""}</div>`;
    const comunes = p.documentos.filter((d) => d.para === "comun"), conducir = p.documentos.filter((d) => d.para === "conducir");
    const oblig = (para) => {
      const l = p.obligatorios.filter((o) => o.para === para);
      return l.length ? `<div class="pf-oblig">${l.map((o) => `<span class="pf-tag ${o.estado}">${o.estado === "ok" ? "✓" : o.estado === "vencido" ? "⚠" : "○"} ${esc(o.texto)}${o.estado === "vencido" ? " · vencido" : o.estado === "falta" ? " · falta" : ""}</span>`).join("")}</div>` : "";
    };
    const pendientes = p.obligatorios.filter((o) => o.estado !== "ok").length;
    const vehiculo = p.conduce && !p.es_ayudante ? bloque("🚚 Módulo conductor", `<div class="pf-sub">Vehículo</div>` + lista("Tipo", "v.tipo", v.tipo, p.catalogo.vehiculos.map((x) => [x, x]), { vacio: "Elegir…", ancho: true })
      + campo("Placa", "v.placa", v.placa) + campo("Marca", "v.marca", v.marca) + campo("Modelo", "v.modelo", v.modelo) + campo("Año", "v.anio", v.anio)
      + campo("Color", "v.color", v.color) + campo("Capacidad de carga", "v.capacidad", v.capacidad, { ph: "Ej.: 3.500 kg" }) + campo("Grado de licencia", "v.licencia_grado", v.licencia_grado, { ph: "Ej.: 4.º" })
      + `<div class="pf-mapa">Licencia de conducir: ${chip(p.licencia.nivel, p.licencia.texto)}</div>`
      + `<div class="pf-sub">Documentos obligatorios para conducir</div>${oblig("conducir")}${conducir.map(fdoc).join("") || `<div class="pf-nota total">Sin licencia ni documentos del vehículo. Se agregan en Expediente.</div>`}`, tipoPerfil === "mixto" ? "perfil mixto" : "") : "";

    const espec = p.instala && !p.es_ayudante ? bloque("🔧 Módulo técnico instalador", `<div class="pf-sub">Especialidades</div>` + `<div class="pf-tags">${p.catalogo.especialidades.map((e) => `<label class="pf-tag"><input type="checkbox" data-esp="${esc(e)}" ${p.especialidades.includes(e) ? "checked" : ""} ${dis}>${esc(e)}</label>`).join("")}</div>`
      + campo("Herramientas propias", "herramientas", p.herramientas, { ancho: true, ph: "Ej.: bomba de vacío, manómetros, taladro" }), tipoPerfil === "mixto" ? "perfil mixto" : "") : "";

    // Bancos de Venezuela con su código (0134 · Banesco). Si tenía un banco escrito a mano de antes, se conserva como opción.
    const bancos = (actual) => [...(actual && !p.catalogo.bancos.some((x) => x.codigo === actual) ? [[actual, `${actual} (escrito a mano: elige uno de la lista)`]] : []),
      ...p.catalogo.bancos.map((x) => [x.codigo, `${x.codigo} · ${x.nombre}`])];
    const mod = c.modalidad || "ambos";
    const cuenta = p.es_ayudante ? "" : bloque("Cuenta de pago",
      lista("Cómo se le paga", "c.modalidad", mod, [["cuenta", "Cuenta bancaria"], ["pago_movil", "Solo pago móvil"], ["ambos", "Cuenta bancaria y pago móvil"]])
      + lista("Quién carga los datos", "c.desde_app", String(!!c.desde_app), [["false", "La oficina (aquí en el panel)"], ["true", "El profesional desde su app"]])
      + `<div class="cp-sec" data-cp="cuenta" ${mod === "pago_movil" ? "hidden" : ""}><div class="pf-sub">Cuenta bancaria</div>`
      + lista("Banco", "c.banco", c.banco, bancos(c.banco), { vacio: "Elige el banco…", ancho: true }) + lista("Tipo", "c.tipo", c.tipo, [["corriente", "Corriente"], ["ahorro", "Ahorro"]], { vacio: "—" })
      + campo("Número (20 dígitos)", "c.numero", c.numero, { ph: "0134 0000 00 0000000000" }) + campo("Titular", "c.titular", c.titular) + campo("Cédula del titular", "c.cedula", c.cedula, { ph: "12345678" }) + `</div>`
      + `<div class="cp-sec" data-cp="pm" ${mod === "cuenta" ? "hidden" : ""}><div class="pf-sub">Pago móvil</div>`
      + campo("Teléfono", "c.pago_movil_telefono", c.pago_movil_telefono, { ph: "0414-1234567" }) + lista("Banco", "c.pago_movil_banco", c.pago_movil_banco, bancos(c.pago_movil_banco), { vacio: "Elige el banco…" })
      + `<div class="pf-nota total" style="grid-column:1/-1">Usa la cédula del titular de arriba${mod === "pago_movil" ? " (escríbela aunque no tenga cuenta bancaria)" : ""}.</div></div>`
      + (c.desde_app ? `<div class="pf-nota total" style="grid-column:1/-1">📱 Puede cargar o cambiar estos datos desde su app; cada cambio queda en su historial.</div>` : ""),
      c.registrada ? `✓ ${esc(c.modalidad_texto || "registrada")}` : "sin registrar");

    const img = (u, t) => `<div class="pf-foto">${u ? `<a href="${esc(u)}" target="_blank" data-visor="${esc(t)}"><img src="${esc(u)}" alt="" style="width:96px;height:96px;border-radius:18px;object-fit:cover"></a>` : `<div class="pf-cedimg">—</div>`}<small>${t}</small></div>`;
    const res = { coincide: ["ok", "Coincide"], no_coincide: ["mal", "No coincide"], revision_manual: ["pend", "Revisar a mano"], oficina: ["ok", "Verificado en persona"] }[idn.resultado] || ["neutro", "Pendiente"];
    const identidad = p.es_ayudante ? bloque("Verificación en la oficina", `<div class="pf-nota total">El ayudante no usa la app: la oficina revisa su foto de perfil y su cédula y le da el alta.${p.retirado_en ? ` Su profesional lo retiró del equipo el ${fecha(p.retirado_en)}.` : ""}</div>
        <div class="pf-verd" style="grid-column:1/-1"><div class="fila"><span>Alta</span><span>${idn.alta_en ? `${fecha(idn.alta_en)}${idn.alta_por ? " · " + esc(idn.alta_por) : ""}` : "Todavía no"}</span></div></div>
        ${ed && !p.verificado && !p.retirado_en && puedeHacer("altas_tecnicos") ? `<div class="pf-cabacc" style="grid-column:1/-1"><button class="btn pri chico" id="pf-alta">Aprobar y dar de alta</button></div>` : ""}`)
      : bloque("Verificación de identidad", `<div class="pf-ver">${img(idn.foto_rostro, "Escaneo facial")}${img(idn.selfie_cedula, "Con su cédula")}
        <div class="pf-verd"><div class="fila"><span>Solicitud</span><span class="pf-id">${esc(p.verificacion_codigo)}</span></div>
        <div class="fila"><span>Resultado</span><span>${chip(res[0], res[1])}${idn.similitud ? ` ${idn.similitud}%` : ""}</span></div>
        <div class="fila"><span>Intentos</span><span>${idn.intentos}</span></div><div class="fila"><span>Huella</span><span>${idn.huella ? "✓ Registrada" : "Sin registrar"}</span></div>
        <div class="fila"><span>Alta</span><span>${idn.alta_en ? `${fecha(idn.alta_en)}${idn.alta_por ? " · " + esc(idn.alta_por) : ""}` : "Todavía no"}</span></div></div></div>
      ${ed ? `<div class="pf-cabacc" style="grid-column:1/-1;margin-top:8px"><button class="btn sec chico" id="pf-scan">Pedir nuevo escaneo</button>${!p.es_ayudante && idn.resultado !== "oficina" && puedeHacer("altas_tecnicos") ? `<button class="btn sec chico" data-req-persona>Verificar en persona</button>` : ""}${p.es_ayudante ? "" : `<button class="btn sec chico" id="pf-pin">Asignar nueva clave de acceso</button>${puedeHacer("altas_tecnicos") ? `<button class="btn sec chico" id="pf-ctmp">🔑 Contraseña temporal para la app</button>` : ""}`}
        ${!p.verificado && puedeHacer("altas_tecnicos") ? `${p.es_ayudante ? "" : `<select class="sel" id="pf-gr" style="height:32px">${p.catalogo.grupos.map((g) => `<option>${g}</option>`).join("")}</select>`}<button class="btn pri chico" id="pf-alta">Aprobar y dar de alta</button>` : ""}</div>` : ""}`);

    const tiposDoc = Object.entries(p.catalogo.tipos_documento).filter(([k]) => p.conduce || !DOCS_CONDUCIR.includes(k));
    const expediente = bloque("Expediente", `<div class="pf-sub">Documentos comunes</div>${oblig("comun")}${comunes.map(fdoc).join("") || `<div class="pf-nota total">Sin documentos.</div>`}
      ${p.conduce && !p.es_ayudante ? `<div class="pf-nota total">Los documentos para conducir se ven en el Módulo conductor.</div>` : ""}
      ${ed ? `<div class="pf-sub">Agregar o reemplazar</div><div class="pf-grupo" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <select class="sel" id="pf-dt" style="height:38px;flex:1;min-width:180px">${tiposDoc.map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join("")}</select>
        <label class="total" style="display:flex;gap:6px;align-items:center">Vence <input class="finp" type="date" id="pf-dv" style="width:150px;min-height:38px"></label>
        <input type="file" id="pf-df" accept="image/*,application/pdf"><button class="btn pri chico" id="pf-ds">Subir</button></div>` : ""}
      <div class="pf-nota total">Te avisamos (a ti y al profesional en su app) 30 días antes de que venza un documento y el día que vence.</div>`, pendientes ? `${pendientes} obligatorio(s) pendiente(s)` : `${p.documentos.length} documento(s) · completo`);

    const uv = p.ubicacion_vivo, fila = (a, b) => `<div class="fila"><span>${a}</span><span>${b}</span></div>`;
    const ubicacionB = !uv ? "" : bloque("📍 Ubicación en vivo", `<div class="pf-nota" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">${chip(uv.nivel === "ok" ? "ok" : uv.nivel === "mal" ? "mal" : uv.nivel === "pend" ? "pend" : "neutro", uv.texto)}${uv.obligatoria ? chip("info", "De guardia hoy") : ""}</div>
      <div class="pf-verd" style="grid-column:1/-1">${fila("Permiso del teléfono", { siempre: "Siempre (con la app cerrada)", en_uso: "Solo con la app abierta", negado: "Sin permiso" }[uv.permiso] || "Sin revisar")}
      ${fila("Última ubicación", uv.ultima_en ? fecha(uv.ultima_en) : "Nunca")}${uv.desde ? fila("Encendida desde", fecha(uv.desde)) : ""}</div>
      ${uv.lat && uv.lng ? `<a class="btn sec chico" href="https://www.google.com/maps?q=${uv.lat},${uv.lng}" target="_blank" rel="noopener" style="justify-self:start">Ver en el mapa</a>` : ""}
      <div class="pf-nota total">El profesional la prende y la apaga en su perfil de la app. Si está de guardia es obligatoria y no la puede apagar.</div>`);
    const ffor = (f) => `<div class="pf-doc"><span class="pf-dic">${f.tipo === "titulo" ? "🎓" : "📜"}</span><div><b>${esc(f.nombre)}</b><small><span class="pf-id chico">${esc(f.codigo)}</span> · ${esc(f.tipo_texto)}${f.institucion ? " · " + esc(f.institucion) : ""}${f.anio ? " · " + esc(f.anio) : ""}</small></div>
      ${chip("neutro", f.area_texto)}${f.url ? `<a class="btn sec chico" href="${esc(f.url)}" target="_blank" data-visor="${esc(f.nombre || "Título o curso")}">Ver</a>` : ""}${ed ? `<button class="btn rojo chico" data-qf="${f.id}">Quitar</button>` : ""}</div>`;
    const formacionB = p.es_ayudante ? "" : bloque("🎓 Títulos y cursos", (p.formacion.map(ffor).join("") || `<div class="pf-nota total">Todavía no ha subido títulos ni cursos. Los sube él mismo desde su app (Mi perfil › Títulos y cursos).</div>`)
      + (ed ? `<div class="pf-sub">Agregar</div><div class="pf-grupo" style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <select class="sel" id="pf-ft" style="height:38px">${Object.entries(p.catalogo.formacion_tipos).map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join("")}</select>
          <select class="sel" id="pf-fa" style="height:38px">${Object.entries(p.catalogo.formacion_areas).filter(([k]) => k === "general" || (k === "conductor" ? p.conduce : p.instala)).map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join("")}</select>
          <input class="finp" id="pf-fn" placeholder="Nombre del título o curso" style="grid-column:1/-1;min-height:38px">
          <input class="finp" id="pf-fi" placeholder="Institución" style="min-height:38px"><input class="finp" id="pf-fy" placeholder="Año (ej.: 2019)" maxlength="4" style="min-height:38px">
          <input type="file" id="pf-ff" accept="image/*,application/pdf" style="grid-column:1/-1"><button class="btn pri chico" id="pf-fs" style="justify-self:start">Agregar</button></div>` : ""),
      `${p.formacion.length}`);
    const ayudantes = p.es_ayudante ? "" : bloque("Ayudantes", (p.ayudantes.map((a) => `<div class="pf-ay"><span class="pf-av" style="background:linear-gradient(135deg,#7AA2FF,#3B5BDB)">${ini(a.nombre)}</span><div><b>${esc(a.nombre)}</b><small><span class="pf-id chico">${esc(a.codigo)}</span>${a.cedula ? " · " + esc(a.cedula) : ""} · ${a.verificado ? "Validado" : "Por verificar"}</small></div><a class="btn sec chico" href="#profesional-${a.id}">Ver perfil</a>${ed ? `<button class="btn rojo chico" data-qa="${a.id}" data-na="${esc(a.nombre)}">Quitar</button>` : ""}</div>`).join("")
      || `<div class="pf-nota total">No tiene ayudantes. Los agrega él desde su app (bajo su responsabilidad) o la oficina desde aquí.</div>`)
      + (ed ? `<div class="pf-sub">Agregar ayudante</div><div class="pf-grupo" style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <input class="finp" id="pf-an" placeholder="Nombre completo" style="grid-column:1/-1;min-height:38px">
          <input class="finp" id="pf-at" placeholder="Teléfono" style="min-height:38px"><input class="finp" id="pf-ae" placeholder="Correo" style="min-height:38px">
          <input class="finp" id="pf-ac" placeholder="Cédula (opcional)" style="min-height:38px"><label class="total" style="display:flex;gap:6px;align-items:center">Foto <input type="file" id="pf-af" accept="image/*"></label>
          <button class="btn pri chico" id="pf-as" style="justify-self:start">Agregar al equipo</button></div>
          <div class="pf-nota total">El ayudante no usa la app. Queda anexado a este profesional y bajo su responsabilidad; se le avisa en su app.</div>` : ""), `${p.ayudantes.length}`);

    const servicios = bloque("Servicios y calificación", `<div class="fin-kpis" style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px">${[["Traslados", sv.traslados], ["Instalaciones", sv.instalaciones], ["Calificación", sv.calificacion ? "★ " + sv.calificacion : "—"], ["Entregas fallidas", sv.fallidas]].map(([t, n]) => `<div><div class="total">${t}</div><b style="font-size:20px">${n}</b></div>`).join("")}</div>
      ${sv.ultimos.map((o) => `<div class="fila"><span><b>${esc(o.codigo)}</b> · ${esc(o.cliente)}</span><span>${fmt("", o.fecha)}${o.estrellas ? " · " + "★".repeat(o.estrellas) : ""}</span></div>`).join("") || `<div class="pf-nota total">Todavía no tiene servicios.</div>`}`, sv.resenas ? `${sv.resenas} reseña(s)` : "");

    const historial = bloque("Historial de cambios", p.cambios.map((x) => `<div class="fila"><span><b>${esc(x.quien)}</b> ${esc(x.texto)}${x.antes || x.despues ? `<br><small class="total">${esc(x.antes || "—")} → ${esc(x.despues || "—")}</small>` : ""}</span><span class="total">${fecha(x.en)}</span></div>`).join("")
      || `<div class="pf-nota total">Sin cambios registrados.</div>`);

    // Lo que le falta para el alta, cada cosa con un botón para resolverla aquí mismo
    const puedeAlta = ed && !p.verificado && !p.retirado_en && puedeHacer("altas_tecnicos");
    const accionReq = (r) => {
      if (!ed) return "";
      if (r.clave === "selfie_cedula") return `<button class="btn sec chico" data-req-doc="selfie_cedula">Subir la foto</button>${puedeAlta ? `<button class="btn sec chico" data-req-persona>Verificar en persona</button>` : ""}`;
      if (r.clave === "verificacion_facial") return `${puedeAlta ? `<button class="btn sec chico" data-req-persona>Verificar en persona</button>` : ""}<button class="btn sec chico" data-req-doc="foto_rostro">Subir foto del rostro</button>`;
      if (r.clave === "cuenta") return `<button class="btn sec chico" data-req-ir="Cuenta de pago">Completar</button>`;
      if (r.clave.startsWith("doc:")) return `<button class="btn sec chico" data-req-doc="${esc(r.clave.slice(4))}">Subir</button>`;
      return `<span class="total">${r.clave === "huella" ? "La activa él en la app" : ""}</span>`;
    };
    const req = p.requisitos_alta || [];
    const requisitos = !p.verificado && !p.retirado_en && req.length ? `<div class="card quieta req-alta" id="pf-req"><div class="req-cab"><span class="req-ic" aria-hidden="true">${req.length}</span>
        <div><b>Para darle el alta le falta${req.length > 1 ? "n" : ""} ${req.length} requisito${req.length > 1 ? "s" : ""}</b><small>Resuélvelos aquí mismo${p.puede_alta_sin_requisitos ? " o, para una prueba, dale el alta igual" : ""}.</small></div>
        ${puedeAlta && p.puede_alta_sin_requisitos ? `<button class="btn pri chico" data-req-forzar>Dar el alta igual…</button>` : ""}</div>
      <ol class="req-lista">${req.map((r, k) => `<li style="--k:${k}"><span>${esc(r.texto)}</span><span class="req-acc">${accionReq(r)}</span></li>`).join("")}</ol></div>`
      : (p.alta_excepciones || []).length ? `<div class="card quieta req-alta req-exc"><div class="req-cab"><span class="req-ic" aria-hidden="true">!</span><div><b>Tiene el alta, pero se le dio con ${p.alta_excepciones.length} requisito(s) pendiente(s)</b><small>${esc(p.alta_excepciones.join(" · "))}</small></div></div></div>` : "";

    // Foto de perfil que el profesional subió desde la app (1.3.9): la oficina la compara con la actual y la aprueba o la rechaza
    const fotoNueva = p.foto_pendiente ? `<div class="card quieta pf-fotonueva"><div class="pf-fn-fotos">
        <figure><img src="${esc(p.foto_perfil || "")}" alt="" ${p.foto_perfil ? "" : "hidden"}>${p.foto_perfil ? "" : `<span class="pf-av grande">${ini(p.nombre)}</span>`}<figcaption>Actual</figcaption></figure><span class="pf-fn-fl">→</span>
        <figure><a href="${esc(p.foto_pendiente)}" data-visor="Foto nueva"><img src="${esc(p.foto_pendiente)}" alt="Foto nueva"></a><figcaption>Nueva · ${fecha(p.foto_pendiente_en)}</figcaption></figure></div>
      <div class="pf-fn-t"><b>Foto de perfil nueva por aprobar</b><small>La subió desde la app. Es la que verán los clientes: revisa que se le vea bien la cara, sin lentes oscuros ni gorra, con fondo claro.</small>
        ${ed ? `<div class="pf-fn-acc"><button class="btn pri chico" id="pf-fn-si">✓ Aprobar foto</button><input class="finp" id="pf-fn-mot" placeholder="Motivo si la rechazas (se lo enviamos)"><button class="btn rojo chico" id="pf-fn-no">Rechazar</button></div>` : ""}</div></div>` : "";
    const tono = p.estado === "Validado" ? "ok" : p.estado === "Pendiente" ? "pend" : "mal";
    main.innerHTML = `${cabeceraPerfil(desde, modulo)}
      <div class="card quieta pf-cab">${p.foto_perfil ? `<a href="${esc(p.foto_perfil)}" data-visor="Foto de perfil" title="Ver la foto"><img src="${esc(p.foto_perfil)}" alt="" style="width:72px;height:72px;border-radius:22px;object-fit:cover"></a>` : `<span class="pf-av grande" style="background:linear-gradient(135deg,#7AA2FF,#3B5BDB)">${ini(p.nombre)}</span>`}
        <div class="pf-cabt"><h2>${esc(p.nombre)} <span class="pf-id grande">${esc(p.codigo)}</span><button class="pf-copiar" id="pf-cp" title="Copiar el código">⧉</button></h2>
          <div class="pf-chips">${chip("info", p.actividad)}${chip(tono, p.estado)}${p.conduce && !p.es_ayudante ? chip(p.licencia.nivel, "Licencia: " + p.licencia.texto) : ""}${(p.alta_excepciones || []).length ? chip("pend", `Alta con ${p.alta_excepciones.length} pendiente(s)`) : ""}${pendientes ? chip("mal", `Faltan ${pendientes} documento(s)`) : chip("ok", "Expediente completo")}${p.grupo ? chip("neutro", p.grupo === "RETEN" ? "Retén" : "Grupo " + p.grupo) : ""}${sv.calificacion ? `<span class="pf-star">★ ${sv.calificacion}</span>` : ""}<span class="total">· ${esc(p.tienda)}</span></div></div>
        <div class="pf-cabacc">${ed ? `${puedeActivar() ? `<button class="btn ${p.activo ? "rojo" : "sec"}" id="pf-act">${p.activo ? "Desactivar cuenta" : "Activar cuenta"}</button>` : ""}<button class="btn pri" id="pf-gu">Guardar cambios</button>` : `<span class="total">Solo lectura: pídele al CEO el permiso «Editar perfiles».</span>`}${p.puede_eliminar ? `<button class="btn rojo" id="pf-del">Eliminar</button>` : ""}</div></div>
      ${S.claveNueva && S.claveNueva.id === id ? `<div class="card quieta pf-clave" role="alert"><div><b>Clave de acceso de ${esc(p.nombre.split(" ")[0])}</b><span class="total">Entrégasela en persona. Entra a la app con su teléfono y esta clave. No se volverá a mostrar.</span></div><span class="pf-clave-num">${esc(S.claveNueva.clave.replace(/(\d{3})(\d{3})/, "$1 $2"))}</span><button class="btn sec chico" id="pf-clave-ok">Listo, ya la entregué</button></div>` : ""}
      <div id="pf-err" hidden></div><p class="total" id="pf-ok" style="color:var(--verde)"></p>${fotoNueva}${requisitos}
      <div class="pf-cols"><div>${actividades}${datos}${trabajo}${vehiculo}${espec}${cuenta}</div><div>${ubicacionB}${identidad}${formacionB}${expediente}${ayudantes}${servicios}${historial}</div></div>`;

    const err = (e) => { avisoError($("#pf-err"), e); $("#pf-ok").textContent = ""; };
    const ok = (t) => { $("#pf-ok").textContent = t; $("#pf-err").hidden = true; };
    $("#pf-cp").onclick = () => { navigator.clipboard?.writeText(p.codigo); ok("Código copiado: " + p.codigo); };
    enlazarVisor(main);
    if (!ed) return;
    const revisarFoto = async (aprobar) => {
      try { await api(`/profesionales/${id}/foto-pendiente`, { body: { aprobar, motivo: $("#pf-fn-mot")?.value || "" } }); toastPush(aprobar ? "Foto aprobada: ya la ven los clientes" : "Foto rechazada: le avisamos el motivo"); pintar(true); }
      catch (e) { err(e); }
    };
    if ($("#pf-fn-si")) { $("#pf-fn-si").onclick = () => revisarFoto(true); $("#pf-fn-no").onclick = () => revisarFoto(false); }
    const orig = {};
    main.querySelectorAll("[data-k]").forEach((x) => x.dataset.k && (orig[x.dataset.k] = x.value));
    const selMun = main.querySelector('[data-k="municipio"]'), selPar = main.querySelector('[data-k="parroquia"]');
    if (selMun && selPar) selMun.onchange = () => {  // las parroquias cambian según el municipio
      const ps = (p.catalogo.municipios.find((m) => m.municipio === selMun.value) || {}).parroquias || [];
      selPar.innerHTML = `<option value="">Elegir…</option>` + ps.map((x) => `<option value="${esc(x.nombre)}">${esc(x.nombre)} · ${esc(x.zona)}</option>`).join("");
    };
    $("#pf-gu").onclick = async () => {
      const body = {}, veh = {}, cta = {};
      main.querySelectorAll("[data-k]").forEach((x) => {
        const k = x.dataset.k; if (!k || x.readOnly || x.value === orig[k]) return;
        if (k.startsWith("v.")) veh[k.slice(2)] = x.value; else if (k.startsWith("c.")) cta[k.slice(2)] = x.value;
        else body[k] = k === "disponible" ? x.value === "true" : k === "tienda_id" || k === "jefe_id" ? Number(x.value) : x.value;
      });
      if (Object.keys(veh).length) body.vehiculo = veh;
      if (Object.keys(cta).length) body.cuenta = cta;
      const tipo = main.querySelector('input[name="pf-tipo"]:checked')?.value;
      if (tipo && tipo !== tipoPerfil) { body.conduce = tipo !== "instalador"; body.instala = tipo !== "conductor"; }
      const esp = [...main.querySelectorAll("[data-esp]")].filter((x) => x.checked).map((x) => x.dataset.esp);
      if (main.querySelector("[data-esp]") && esp.join("|") !== p.especialidades.join("|")) body.especialidades = esp;
      if (!Object.keys(body).length) return ok("No hay cambios por guardar.");
      try { await api(`/profesionales/${id}`, { method: "PUT", body }); S.cache = {}; await pintar(true); $("#pf-ok").textContent = "Cambios guardados. Quedaron en el historial."; } catch (e) { err(e); }
    };
    const pfAct = $("#pf-act"); if (pfAct) pfAct.onclick = () => api(`/admin/usuarios/${p.user_id}/activo`, { body: { activo: !p.activo } }).then(() => pintar(true)).catch(err);
    const scan = $("#pf-scan"), pin = $("#pf-pin");
    if (scan) scan.onclick = () => confirm("¿Pedirle que repita el escaneo facial y la foto con su cédula desde la app?") && api(`/profesionales/${id}/reescaneo`, { body: {} }).then(() => pintar(true)).catch(err);
    if (pin) pin.onclick = async () => {
      if (!confirm("¿Asignarle una clave de acceso nueva? La anterior deja de funcionar y se cierra su sesión en el teléfono.")) return;
      try { const r = await api(`/profesionales/${id}/pin`, { body: {} }); S.claveNueva = { id, clave: r.clave || r.pin }; pintar(true); } catch (e) { err(e); }
    };
    const selMod = main.querySelector('[data-k="c.modalidad"]');
    if (selMod) {
      const cp = (k) => main.querySelector(`.cp-sec[data-cp="${k}"]`);
      const verSec = () => { cp("cuenta").hidden = selMod.value === "pago_movil"; cp("pm").hidden = selMod.value === "cuenta"; };
      selMod.addEventListener("change", verSec);
      // Los 4 primeros dígitos de la cuenta dicen el banco: se elige solo
      const num = main.querySelector('[data-k="c.numero"]'), selB = main.querySelector('[data-k="c.banco"]');
      if (num && selB) num.addEventListener("input", () => { const d = num.value.replace(/\D/g, "").slice(0, 4); if (d.length === 4 && [...selB.options].some((o) => o.value === d)) selB.value = d; });
    }
    const ctmp = $("#pf-ctmp"); if (ctmp) ctmp.onclick = () => darClaveTemporal("profesionales", id, p.nombre);
    const okc = $("#pf-clave-ok"); if (okc) okc.onclick = () => { S.claveNueva = null; pintar(true); };
    const darAlta = (extra = {}) => api(`/supervisor/tecnicos/${id}/alta`, { body: { ...(p.es_ayudante ? { jefe_id: p.jefe?.id } : { grupo: ($("#pf-gr") || $("#fz-gr"))?.value }), ...extra } })
      .then((r) => { S.cache = {}; if (r.clave) S.claveNueva = { id, clave: r.clave }; pintar(true); });
    const alta = $("#pf-alta"); if (alta) alta.onclick = () => darAlta().catch((e) => {
      const caja = $("#pf-req"); if (caja && e.detalle?.faltan) { caja.classList.remove("sacude"); void caja.offsetWidth; caja.classList.add("sacude"); caja.scrollIntoView({ behavior: "smooth", block: "center" }); }
      else err(e);
    });
    main.querySelectorAll("[data-req-doc]").forEach((b) => (b.onclick = () => {
      const sel = $("#pf-dt"); if (!sel) return;
      sel.value = b.dataset.reqDoc; const caja = sel.closest(".pf-b"); caja.scrollIntoView({ behavior: "smooth", block: "center" });
      caja.classList.remove("resalta"); void caja.offsetWidth; caja.classList.add("resalta"); setTimeout(() => $("#pf-df")?.focus(), 450);
    }));
    main.querySelectorAll("[data-req-ir]").forEach((b) => (b.onclick = () => {
      const caja = [...main.querySelectorAll(".pf-b")].find((x) => x.querySelector(".pf-bt b")?.textContent === b.dataset.reqIr); if (!caja) return;
      caja.scrollIntoView({ behavior: "smooth", block: "center" }); caja.classList.remove("resalta"); void caja.offsetWidth; caja.classList.add("resalta"); setTimeout(() => caja.querySelector("input")?.focus(), 450);
    }));
    main.querySelectorAll("[data-req-persona]").forEach((b) => (b.onclick = () => cajonFin(`Verificar en persona a ${esc(p.nombre)}`,
      `<p class="total">Confírmalo solo si lo tienes enfrente y comprobaste que su cara coincide con la de su cédula original. Reemplaza el escaneo facial, la foto con la cédula y la huella de la app, y queda en su historial con tu nombre.</p>
       <label class="flab">Nota <span class="total">(opcional)</span></label><input class="finp" id="vp-n" maxlength="200" placeholder="Ej.: cédula original V-12.345.678 revisada en la tienda">`,
      () => api(`/profesionales/${id}/verificacion-oficina`, { body: { nota: valReg("vp-n") } }), "Verificación de identidad")));
    const fz = main.querySelector("[data-req-forzar]");
    if (fz) fz.onclick = () => {
      const c = cajonFin(`Dar el alta igual a ${esc(p.nombre)}`, `<div class="pf-nota" style="background:rgba(242,173,35,.12);border:1px solid rgba(242,173,35,.4);border-radius:12px;padding:10px 12px">
          Va a quedar <b>dado de alta y recibiendo servicios</b> aunque le falte:<ul style="margin:6px 0 0 18px">${req.map((r) => `<li>${esc(r.texto)}</li>`).join("")}</ul>
          Su perfil mostrará «Alta con pendientes» y queda en su historial y en la auditoría.</div>
        ${p.es_ayudante ? "" : `<label class="flab">Grupo</label><select class="finp" id="fz-gr">${p.catalogo.grupos.map((g) => `<option ${g === p.grupo ? "selected" : ""}>${g}</option>`).join("")}</select>`}
        <label class="flab">Motivo</label><textarea class="finp" id="fz-m" rows="3" maxlength="200" placeholder="Ej.: prueba del piloto con la APK; completa su registro esta semana"></textarea>`,
        () => darAlta({ forzar: true, motivo: valReg("fz-m") }), "Alta del profesional");
      const b = c.querySelector("#fg"); b.textContent = "Dar el alta"; b.disabled = true;
      c.querySelector("#fz-m").oninput = () => { b.disabled = valReg("fz-m").length < 5; };
    };
    main.querySelectorAll("[data-qd]").forEach((b) => (b.onclick = () => confirm("¿Quitar este documento del expediente?") && api(`/supervisor/tecnicos/${id}/documentos/${b.dataset.qd}`, { method: "DELETE" }).then(() => pintar(true)).catch(err)));
    main.querySelectorAll("[data-qf]").forEach((b) => (b.onclick = () => confirm("¿Quitar este título o curso?") && api(`/profesionales/${id}/formacion/${b.dataset.qf}`, { method: "DELETE" }).then(() => pintar(true)).catch(err)));
    main.querySelectorAll("[data-qa]").forEach((b) => (b.onclick = () => confirm(`¿Quitar a ${b.dataset.na} del equipo? Ya no saldrá en sus órdenes.`) && api(`/profesionales/${id}/ayudantes/${b.dataset.qa}`, { method: "DELETE" }).then(() => pintar(true)).catch(err)));
    const as = $("#pf-as"); if (as) as.onclick = async () => {
      try {
        const archivo = $("#pf-af").files[0], foto = archivo ? await subirArchivo(archivo) : null;
        await api(`/profesionales/${id}/ayudantes`, { body: { nombre: $("#pf-an").value, telefono: $("#pf-at").value, email: $("#pf-ae").value, cedula: $("#pf-ac").value || null, foto } });
        pintar(true);
      } catch (e) { err(e); }
    };
    const fs = $("#pf-fs"); if (fs) fs.onclick = async () => {
      try {
        const archivo = $("#pf-ff").files[0], url = archivo ? await subirArchivo(archivo) : "";
        await api(`/profesionales/${id}/formacion`, { body: { tipo: $("#pf-ft").value, area: $("#pf-fa").value, nombre: $("#pf-fn").value, institucion: $("#pf-fi").value, anio: $("#pf-fy").value, url } });
        pintar(true);
      } catch (e) { err(e); }
    };
    $("#pf-ds").onclick = async () => {
      const f = $("#pf-df").files[0]; if (!f) return err(new Error("Elige el archivo (foto o PDF)."));
      try { const url = await subirArchivo(f); await api(`/supervisor/tecnicos/${id}/documentos`, { body: { tipo: $("#pf-dt").value, url, vence: $("#pf-dv").value } }); pintar(true); } catch (e) { err(e); }
    };
  }


  // ---------- Perfil del cliente ----------
  const puedeActivar = () => S.yo?.es_ceo || (S.yo?.rol === "superadmin" && puedeHacer("activar_cuentas"));
  // ---------- Perfil de una empresa aliada (tienda) ----------
  async function perfilEmpresa(main, id) {
    const e = await api(`/panel-api/empresas/${id}`), r = e.resumen, d = e.dinero;
    const chip = (n, t) => `<span class="est ${n}">${esc(t)}</span>`;
    const bloque = (t, cuerpo, nota = "") => `<div class="card quieta pf-b"><div class="pf-bt"><b>${t}</b>${nota ? `<span class="total">${nota}</span>` : ""}</div>${cuerpo}</div>`;
    const fila = (a, b) => `<div class="fila"><span>${a}</span><span>${b}</span></div>`;
    const vacio = (t) => `<div class="pf-nota total">${t}</div>`;
    const kpi = (t, n, sub = "") => `<div class="emp-k"><small>${t}</small><b>${n}</b>${sub ? `<em>${sub}</em>` : ""}</div>`;
    const ini = String(e.nombre || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join("").toUpperCase();
    const max = Math.max(1, ...e.por_mes.map((m) => m.n));
    const MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
    const tonoOrden = (k) => (k === "completado" ? "ok" : k === "cancelado" || k === "entrega_fallida" ? "mal" : "info");

    const resumen = bloque("Actividad con AHA HOME", `<div class="emp-ks">${kpi("Órdenes", r.ordenes, `${r.ultimos_30} en 30 días`)}${kpi("Completadas", r.completadas, r.tasa_exito != null ? `${r.tasa_exito} % de las cerradas` : "")}
        ${kpi("En curso", r.en_curso)}${kpi("Calificación", r.calificacion ? "★ " + r.calificacion : "—", r.resenas ? `${r.resenas} reseña(s)` : "sin reseñas")}</div>
      <div class="pf-sub">Órdenes por mes</div><div class="emp-barras" role="img" aria-label="Órdenes por mes: ${e.por_mes.map((m) => `${m.mes} ${m.n}`).join(", ")}">${e.por_mes.map((m) =>
        `<div class="emp-bar"><span style="height:${Math.round((m.n / max) * 100)}%" title="${m.n} orden(es)"></span><b>${m.n}</b><small>${MES[Number(m.mes.slice(5)) - 1]}</small></div>`).join("")}</div>
      ${fila("Canceladas · entregas fallidas", `${r.canceladas} · ${r.fallidas}`)}${fila("Primera orden · última", `${r.desde ? fmt("", r.desde) : "—"} · ${r.ultima ? fmt("", r.ultima) : "—"}`)}
      ${e.servicios.length ? fila("Servicios", e.servicios.map((x) => `${esc(x.servicio)} ${x.n}`).join(" · ")) : ""}
      ${e.con_ordenes_de_prueba ? `<div class="pf-nota total">No cuenta las órdenes de prueba.</div>` : ""}`);
    const datos = bloque("Datos de la tienda", fila("Código", `<b>${esc(e.codigo)}</b>`) + fila("Nombre", esc(e.nombre)) + fila("Zona", esc(e.zona)) + fila("Dirección", esc(e.direccion || "—"))
      + `<div class="pf-cabacc" style="margin-top:8px"><a class="btn sec chico" href="https://www.google.com/maps?q=${e.lat},${e.lng}" target="_blank" rel="noopener">Ver en el mapa</a>${e.puede_editar ? `<button class="btn sec chico" id="emp-ed">Editar datos</button>` : ""}${e.puede_eliminar ? `<button class="btn rojo chico" id="emp-el">Eliminar</button>` : ""}</div>`);
    const personal = bloque("Personal de la tienda en AHA HOME", e.personal.map((u) => `<div class="pf-doc"><span class="pf-dic">${u.rol === "Operador de caja" ? "🧾" : "🛠"}</span><div><b>${esc(u.nombre)}</b><small>${esc(u.rol)}${u.telefono ? " · " + esc(u.telefono) : ""} · ${u.ultimo_acceso ? "entró " + fmt("", u.ultimo_acceso) : "nunca ha entrado"}</small></div>${chip(u.activo ? "ok" : "mal", u.activo ? "Activo" : "Inactivo")}</div>`).join("")
      || vacio("Todavía no tiene operadores de caja ni técnico supervisor."), `${e.personal.length}`);
    const pros = e.profesionales.filter((p) => !p.ayudante), ayu = e.profesionales.length - pros.length;
    const profesionales = bloque("Profesionales de la tienda", pros.map((p) => `<a class="pf-doc" href="#profesional-${p.tecnico_id}" style="color:inherit"><span class="pf-dic">🔧</span><div><b>${esc(p.nombre)}</b><small>${esc(p.codigo)} · grupo ${esc(p.grupo)} · ${p.ordenes} orden(es)${p.calificacion ? " · ★ " + p.calificacion : ""}</small></div>${chip(p.estado === "Validado" ? (p.disponible ? "ok" : "pend") : p.estado === "Pendiente" ? "pend" : "mal", p.estado === "Validado" && !p.disponible ? "Ausente hoy" : p.estado)}</a>`).join("")
      || vacio("Todavía no tiene profesionales."), `${pros.length}${ayu ? ` + ${ayu} ayudante(s)` : ""}`);
    const qrs = bloque("QR de la caja y retiros", (e.qrs.map((q) => fila(`▦ <b>${esc(q.nombre)}</b>${q.principal ? " " + chip("info", "Principal") : ""}`, `${q.escaneos} escaneo(s)`)).join("") || vacio("No tiene QR: créalo en «QR de las tiendas»."))
      + `<div class="pf-sub">Retiros en la caja</div>` + fila("Autorizados · no autorizados · esperando", `${e.retiros.autorizados} · ${e.retiros.rechazados} · ${e.retiros.pendientes}`)
      + e.retiros.ultimos.map((v) => fila(`<b>${esc(v.profesional)}</b> · ${v.ordenes} orden(es)${v.motivo ? `<br><small class="total">${esc(v.motivo)}</small>` : ""}`, `${chip(v.estado === "Autorizado" ? "ok" : v.estado === "No autorizado" ? "mal" : "pend", v.estado)} <span class="total">${fmt("", v.en)}</span>`)).join("")
      + `<a class="total" href="#qrs">Abrir QR de las tiendas ›</a>`);
    const dinero = d ? bloque("Cobros en la caja", `<div class="emp-ks">${kpi("Cobrado", "$" + d.cobrado, `${d.cobros} cobro(s)`)}${kpi("Últimos 30 días", "$" + d.cobrado_30)}${kpi("Ticket promedio", "$" + d.ticket)}</div>`
      + (d.metodos.length ? `<div class="pf-sub">Por forma de pago</div>` + d.metodos.map((m) => `<div class="emp-met"><span>${esc(m.metodo)}</span><i><b style="width:${m.pct}%"></b></i><span>$${m.monto} · ${m.pct} %</span></div>`).join("") : "")
      + (e.cierres ? `<div class="pf-sub">Cierres de caja</div>` + (e.cierres.map((c) => fila(fmt("", c.dia) + (c.nota ? `<br><small class="total">${esc(c.nota)}</small>` : ""), chip(c.abierto ? "pend" : c.cuadra ? "ok" : "mal", c.abierto ? "Reabierto" : c.cuadra ? "Cuadró" : "No cuadró"))).join("") || vacio("Sin cierres de caja todavía.")) : "")
      + `<a class="total" href="#contabilidad" id="emp-fin">Abrir Contabilidad › Cierre de caja ›</a>`, "solo lo cobrado en la caja de esta tienda") : "";
    const ordenes = bloque("Órdenes recientes", e.ordenes.map((o) => `<a class="fila" href="#${puede("ordenes") ? "gestion-" + o.id : puede("finanzas") ? "orden-" + o.id : "ordenes"}" data-oc="${esc(o.codigo)}" style="color:inherit"><span><b>${esc(o.codigo)}</b> · ${esc(o.servicio)}<br><small class="total">${esc(o.cliente)} · ${fmt("", o.fecha)} ${esc(o.franja || "")} · ${esc(o.profesional)}</small></span>${chip(tonoOrden(o.clave), o.estado)}</a>`).join("")
      || vacio("Todavía no tiene órdenes."), r.ordenes > e.ordenes.length ? `${e.ordenes.length} de ${r.ordenes} · <a href="#ordenes" id="emp-todas">ver todas</a>` : `${e.ordenes.length}`);
    const resenas = bloque("Reseñas de sus servicios", e.resenas.map((x) => fila(`${"★".repeat(x.estrellas)}${"☆".repeat(5 - x.estrellas)} <b>${esc(x.orden)}</b> · ${esc(x.profesional)}${x.comentario ? `<br><small class="total">«${esc(x.comentario)}»</small>` : ""}`, `<span class="total">${fmt("", x.fecha)}</span>`)).join("") || vacio("Todavía no hay reseñas."));
    const incid = e.incidencias.length ? bloque("Incidencias abiertas", e.incidencias.map((x) => fila(`<b>${esc(x.orden)}</b> · ${esc(x.texto)}`, `<span class="total">${fmt("", x.creado)}</span>`)).join("") + `<a class="total" href="#reportes">Abrir Reportes ›</a>`, `${e.incidencias.length}`) : "";

    main.innerHTML = `${cabeceraPerfil("empresas", "Empresas aliadas")}
      <div class="card quieta pf-cab"><span class="pf-av grande" style="background:linear-gradient(135deg,#CFD72A,#8E9418);color:#21244D">${esc(ini)}</span>
        <div class="pf-cabt"><h2>${esc(e.nombre)} <span class="pf-id grande">${esc(e.codigo)}</span></h2>
          <div class="pf-chips">${chip("info", "Empresa aliada")}${chip("neutro", "Zona " + e.zona)}${chip("neutro", `${r.ordenes} orden(es)`)}${r.calificacion ? chip("ok", "★ " + r.calificacion) : ""}${e.qrs.length ? "" : chip("pend", "Sin QR")}${e.incidencias.length ? chip("mal", `${e.incidencias.length} incidencia(s) abierta(s)`) : ""}</div>
          <div class="total" style="margin-top:6px">📍 ${esc(e.direccion || "Sin dirección")}</div></div></div>
      <p class="error" id="pf-err"></p>
      <div class="pf-cols"><div>${resumen}${dinero}${ordenes}${resenas}</div><div>${datos}${personal}${profesionales}${qrs}${incid}</div></div>`;
    const err = (x) => { $("#pf-err").textContent = x.message; window.scrollTo(0, 0); };
    const todas = $("#emp-todas"); if (todas) todas.onclick = () => { S.tabla.ordenes = { q: e.nombre, pagina: 1, dir: "desc", estado: "" }; };
    main.querySelectorAll("[data-oc]").forEach((a) => { if (!puede("finanzas")) a.onclick = () => { S.tabla.ordenes = { q: a.dataset.oc, pagina: 1, dir: "desc", estado: "" }; }; });
    const fin = $("#emp-fin"); if (fin) fin.onclick = () => { S.finTab = "cierre"; S.finPag = 1; S.finFil = {}; };
    const ed = $("#emp-ed");
    if (ed) ed.onclick = () => formEmpresa(e, async () => { await api(`/panel-api/registros/empresas/${e.id}`, { method: "PUT", body: datosEmpresa() }); });
    const el = $("#emp-el"); if (el) el.onclick = () => eliminarRegistro("empresas", e.id, e.nombre, e.codigo, "empresas");
  }

  async function perfilCliente(main, id) {
    const p = await api(`/clientes/${id}`);
    const ed = p.puede_editar, dis = ed ? "" : "disabled", r = p.resumen, c = p.cuenta;
    const fecha = (x) => fmt("", x);
    const chip = (n, t) => `<span class="est ${n}">${esc(t)}</span>`;
    const ini = String(p.nombre || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join("").toUpperCase();
    const campo = (t, k, v, o = {}) => `<label class="pf-c ${o.ancho ? "ancho" : ""}"><span>${t}</span><input class="finp" data-k="${k}" value="${esc(v ?? "")}" ${o.fijo ? "readonly" : dis} ${o.ph ? `placeholder="${esc(o.ph)}"` : ""}></label>`;
    const bloque = (t, cuerpo, nota = "") => `<div class="card quieta pf-b"><div class="pf-bt"><b>${t}</b>${nota ? `<span class="total">${nota}</span>` : ""}</div>${cuerpo}</div>`;
    const fila = (a, b) => `<div class="fila"><span>${a}</span><span>${b}</span></div>`;
    const vacio = (t) => `<div class="pf-nota total">${t}</div>`;
    const tono = (e) => ESTADO_TONO(String(e));

    const datos = bloque("Datos personales", campo("Código", "", p.codigo, { fijo: true }) + campo("Registrado el", "", fecha(p.registrado), { fijo: true })
      + campo("Nombre y apellido", "nombre", p.nombre, { ancho: true }) + campo("Cédula", "cedula", p.cedula, { ph: "12345678 (la V- se pone sola)" })
      + campo("Teléfono", "telefono", p.telefono) + campo("Correo", "email", p.email, { ancho: true }));
    // Verificación de identidad y acceso a la app: el mismo bloque que en el perfil del profesional
    const idn = p.identidad || {};
    const imgId = (u, t) => `<div class="pf-foto">${u ? `<a href="${esc(u)}" target="_blank" data-visor="${esc(t)}"><img src="${esc(u)}" alt="" style="width:96px;height:96px;border-radius:18px;object-fit:cover"></a>` : `<div class="pf-cedimg">—</div>`}<small>${t}</small></div>`;
    const acceso = !c.con_clave ? chip("mal", "Sin contraseña: no puede entrar") : c.clave_temporal ? chip("pend", "Contraseña temporal (debe cambiarla)") : chip("ok", "Contraseña propia");
    const cuenta = bloque("Verificación de identidad", `<div class="pf-ver">${imgId(idn.foto, "Foto al registrarse")}${imgId(idn.foto_cedula, "Con su cédula")}
        <div class="pf-verd">${fila("Cédula", p.cedula ? `<b>${esc(p.cedula)}</b>` : chip("pend", "Sin cédula"))}
        ${fila("Resultado", idn.resultado === "oficina" ? chip("ok", "Verificado en persona") : chip("neutro", "Pendiente"))}
        ${idn.verificado_en ? fila("Verificó", `${fecha(idn.verificado_en)}${idn.verificado_por ? " · " + esc(idn.verificado_por) : ""}`) : ""}
        ${fila("Acceso a la app", acceso)}${fila("Correo verificado", c.correo_verificado ? "✓ Sí" : chip("pend", "Sin verificar"))}
        ${fila("Último acceso", c.ultimo_acceso ? fecha(c.ultimo_acceso) : "Nunca ha entrado")}${fila("Avisos en el teléfono", c.notificaciones ? "✓ Activados" : "No activados")}</div></div>
      ${idn.nota ? `<div class="pf-nota total" style="grid-column:1/-1">Nota de la verificación: ${esc(idn.nota)}</div>` : ""}
      <div class="pf-nota total" style="grid-column:1/-1">En producción el cliente hará la verificación facial desde la app, como el profesional. Mientras tanto, la oficina puede verificarlo en persona.</div>
      ${ed ? `<div class="pf-cabacc" style="grid-column:1/-1;margin-top:8px">
          <button class="btn sec chico" id="cl-clave">🔑 ${c.con_clave ? "Reiniciar contraseña (temporal)" : "Asignar contraseña temporal"}</button>
          ${idn.resultado !== "oficina" ? `<button class="btn sec chico" id="cl-persona">Verificar en persona</button>` : ""}
          <button class="btn sec chico" id="cl-ses">Cerrar su sesión en todos sus teléfonos</button></div>
        <div class="pf-grupo" style="grid-column:1/-1;display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:6px">
          <select class="sel" id="cl-ft" style="height:36px"><option value="foto_cedula">Foto con su cédula</option><option value="foto">Foto del cliente</option></select>
          <input type="file" id="cl-ff" accept="image/*"><button class="btn sec chico" id="cl-fs">Subir foto</button></div>` : ""}`,
      idn.resultado === "oficina" ? "✓ verificado" : "pendiente");
    const dirs = bloque("Dónde se le presta el servicio", p.direcciones.map((d) => `<div class="pf-doc"><span class="pf-dic">📍</span><div><b>${esc(d.direccion)}</b><small>${esc(d.zona || "")} · ${d.veces} servicio(s) · último ${fmt("", d.ultima)}</small></div>
        ${d.lat && d.lng ? `<a class="btn sec chico" href="https://www.google.com/maps?q=${d.lat},${d.lng}" target="_blank" rel="noopener">Mapa</a>` : ""}</div>`).join("") || vacio("Todavía no tiene servicios."), `${p.direcciones.length}`);
    const equipos = bloque("Sus equipos", p.equipos.map((e) => `<div class="pf-doc"><span class="pf-dic">🔌</span><div><b>${esc(e.tipo)}${e.marca ? " · " + esc(e.marca) : ""}${e.modelo ? " " + esc(e.modelo) : ""}</b><small>${esc(e.orden)} · ${fmt("", e.fecha)}${e.serial ? " · serial " + esc(e.serial) : ""}${e.garantia ? " · garantía " + esc(e.garantia) : ""}</small></div>${e.instalado ? chip("ok", "Instalado") : chip("neutro", "Solo traslado")}</div>`).join("") || vacio("Sin equipos registrados."), `${p.equipos.length}`);

    const kpis = bloque("Resumen", `<div class="fin-kpis" style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px">${[["Órdenes", r.ordenes], ["Completadas", r.completadas], ["En curso", r.en_curso], ["Pagado", "$" + r.pagado]].map(([t, n]) => `<div><div class="total">${t}</div><b style="font-size:20px">${n}</b></div>`).join("")}</div>
      ${fila("Canceladas · entregas fallidas", `${r.canceladas} · ${r.fallidas}`)}${fila("Calificación que da", r.calificacion_dada ? "★ " + r.calificacion_dada : "—")}${fila("Cliente desde", r.cliente_desde ? fmt("", r.cliente_desde) : "—")}${fila("Última orden", r.ultima_orden ? fmt("", r.ultima_orden) : "—")}`);
    const ordenes = bloque("Órdenes", p.ordenes.map((o) => `<div class="fila"><span><b>${esc(o.codigo)}</b> · ${esc(o.servicio)}<br><small class="total">${fmt("", o.fecha)} ${esc(o.franja || "")} · ${esc(o.tienda)} · ${esc(o.profesional)}</small></span><span>${chip(tono(o.estado), o.estado)}</span></div>`).join("") || vacio("Sin órdenes."), `${p.ordenes.length}`);
    const pagos = bloque("Pagos", p.pagos.map((x) => `<div class="fila"><span><b>$${esc(x.monto)}</b> · ${esc(x.concepto)}<br><small class="total">${esc(x.orden)} · ${esc(x.metodo)}</small></span><span class="total">${fecha(x.en)}</span></div>`).join("") || vacio("Sin pagos registrados."));
    const resenas = bloque("Reseñas que dejó", p.resenas.map((x) => `<div class="fila"><span>${"★".repeat(x.estrellas)} <b>${esc(x.orden)}</b> · ${esc(x.profesional)}${x.comentario ? `<br><small class="total">«${esc(x.comentario)}»</small>` : ""}</span><span class="total">${fmt("", x.fecha)}</span></div>`).join("") || vacio("Todavía no ha calificado."));
    const sp = p.soporte;
    const soporte = bloque("Soporte y reclamos", (sp.reclamos.length ? `<div class="pf-sub">Reclamos de dinero</div>` + sp.reclamos.map((x) => fila(`${esc(x.motivo)}<br><small class="total">${esc(x.orden || "—")} · $${esc(x.monto)}</small>`, chip(x.estado === "abierto" ? "pend" : "ok", x.estado))).join("") : "")
      + (sp.incidencias.length ? `<div class="pf-sub">Incidencias en sus órdenes</div>` + sp.incidencias.map((x) => fila(esc(x.texto), chip(x.abierta ? "pend" : "ok", x.abierta ? "Abierta" : "Resuelta"))).join("") : "")
      + `<div class="pf-sub">Mensajes con AHA HOME</div>` + (sp.mensajes.map((m) => fila(`<b>${m.de_cliente ? esc(p.nombre.split(" ")[0]) : "AHA HOME"}</b>${m.tema ? ` · ${esc(m.tema)}` : ""}<br><small class="total">${esc(m.texto)}</small>`, `<span class="total">${fecha(m.en)}</span>`)).join("") || vacio("No ha escrito a soporte."))
      + `<a class="total" href="#mensajeria">Abrir Mensajería ›</a>`);
    const historial = bloque("Historial de cambios", p.cambios.map((x) => fila(`<b>${esc(x.quien)}</b> ${esc(x.texto)}${x.antes || x.despues ? `<br><small class="total">${esc(x.antes || "—")} → ${esc(x.despues || "—")}</small>` : ""}`, `<span class="total">${fecha(x.en)}</span>`)).join("") || vacio("Sin cambios registrados."));

    main.innerHTML = `${cabeceraPerfil("clientes", "Clientes")}
      <div class="card quieta pf-cab">${p.foto ? `<img src="${esc(p.foto)}" alt="" style="width:72px;height:72px;border-radius:22px;object-fit:cover">` : `<span class="pf-av grande" style="background:linear-gradient(135deg,#2BD4A4,#1F8F73)">${esc(ini)}</span>`}
        <div class="pf-cabt"><h2>${esc(p.nombre)} <span class="pf-id grande">${esc(p.codigo)}</span><button class="pf-copiar" id="pf-cp" title="Copiar el código">⧉</button></h2>
          <div class="pf-chips">${chip("info", "Cliente")}${chip(p.activo ? "ok" : "mal", p.activo ? "Activo" : "Inactivo")}${c.correo_verificado ? "" : chip("pend", "Correo sin verificar")}${chip("neutro", `${r.ordenes} orden(es)`)}${r.calificacion_dada ? `<span class="pf-star">★ ${r.calificacion_dada}</span>` : ""}<span class="total">· desde ${fecha(p.registrado)}</span></div></div>
        <div class="pf-cabacc">${puedeActivar() ? `<button class="btn ${p.activo ? "rojo" : "sec"}" id="pf-act">${p.activo ? "Desactivar cuenta" : "Activar cuenta"}</button>` : ""}${ed ? `<button class="btn pri" id="pf-gu">Guardar cambios</button>` : `<span class="total">Solo lectura: pídele al CEO el permiso «Agregar y editar clientes».</span>`}${p.puede_eliminar ? `<button class="btn rojo" id="pf-del">Eliminar</button>` : ""}</div></div>
      <div id="pf-err" hidden></div><p class="total" id="pf-ok" style="color:var(--verde)"></p>${(() => {
        // Lo que le falta para usar la app, con un botón para resolver cada cosa (igual que el alta del profesional)
        const req = p.requisitos_app || [];
        if (!req.length) return "";
        const acc = (q) => q.clave === "clave" ? (ed ? `<button class="btn sec chico" data-rq="clave">Asignar contraseña temporal</button>` : "")
          : q.clave === "telefono" || q.clave === "cedula" ? (ed ? `<button class="btn sec chico" data-rq="${q.clave}">Completar</button>` : "")
          : q.clave === "prueba" ? (S.yo?.es_ceo ? `<a class="btn sec chico" href="#usuarios">Abrir Cuentas de prueba</a>` : `<span class="total">Lo agrega el CEO</span>`)
          : `<span class="total">La cambia él en la app</span>`;
        const bloquea = req.some((q) => ["clave", "telefono", "prueba"].includes(q.clave));
        return `<div class="card quieta req-alta ${bloquea ? "" : "req-exc"}" id="pf-req"><div class="req-cab"><span class="req-ic" aria-hidden="true">${req.length}</span>
          <div><b>${bloquea ? "Todavía no puede usar la app" : "Pendiente en su cuenta"}</b><small>${bloquea ? "Resuelve esto para que pueda entrar con su teléfono." : "Puede entrar a la app; esto queda por completar."}</small></div></div>
          <ol class="req-lista">${req.map((q, n) => `<li style="--k:${n}"><span>${esc(q.texto)}</span><span class="req-acc">${acc(q)}</span></li>`).join("")}</ol></div>`;
      })()}
      <div class="pf-cols"><div>${datos}${cuenta}${dirs}${equipos}${historial}</div><div>${kpis}${ordenes}${pagos}${resenas}${soporte}</div></div>`;

    const err = (e) => { avisoError($("#pf-err"), e); $("#pf-ok").textContent = ""; };
    $("#pf-cp").onclick = () => { navigator.clipboard?.writeText(p.codigo); $("#pf-ok").textContent = "Código copiado: " + p.codigo; };
    enlazarVisor(main);
    main.querySelectorAll("[data-rq]").forEach((b) => (b.onclick = () => {
      if (b.dataset.rq === "clave") return darClaveTemporal("clientes", id, p.nombre);
      const x = main.querySelector(`[data-k="${b.dataset.rq}"]`); if (!x) return;
      const caja = x.closest(".pf-b"); caja.scrollIntoView({ behavior: "smooth", block: "center" });
      caja.classList.remove("resalta"); void caja.offsetWidth; caja.classList.add("resalta"); setTimeout(() => x.focus(), 450);
    }));
    const act = $("#pf-act"); if (act) act.onclick = () => api(`/admin/usuarios/${p.id}/activo`, { body: { activo: !p.activo } }).then(() => pintar(true)).catch(err);
    const del = $("#pf-del"); if (del) del.onclick = () => eliminarRegistro("clientes", p.id, p.nombre, p.codigo, "clientes");
    if (!ed) return;
    const orig = {}; main.querySelectorAll("[data-k]").forEach((x) => x.dataset.k && (orig[x.dataset.k] = x.value));
    $("#pf-gu").onclick = async () => {
      const body = {}; main.querySelectorAll("[data-k]").forEach((x) => { if (x.dataset.k && !x.readOnly && x.value !== orig[x.dataset.k]) body[x.dataset.k] = x.value; });
      if (!Object.keys(body).length) { $("#pf-ok").textContent = "No hay cambios por guardar."; return; }
      try { await api(`/clientes/${id}`, { method: "PUT", body }); await pintar(true); $("#pf-ok").textContent = "Cambios guardados. Quedaron en el historial y se le avisó al cliente."; } catch (e) { err(e); }
    };
    $("#cl-clave").onclick = () => darClaveTemporal("clientes", id, p.nombre);
    const persona = $("#cl-persona");
    if (persona) persona.onclick = () => cajonFin(`Verificar en persona a ${esc(p.nombre)}`,
      `<p class="total">Confírmalo solo si lo tienes enfrente y comprobaste que su cara coincide con la de su cédula original. Queda anotado con tu nombre y la fecha.</p>
       <label class="flab">Nota <span class="total">(opcional)</span></label><input class="finp" id="vc-n" maxlength="200" placeholder="Ej.: cédula original revisada en la tienda">`,
      () => api(`/panel-api/registros/clientes/${id}/verificacion-oficina`, { body: { nota: valReg("vc-n") } }), "Verificación de identidad");
    $("#cl-fs").onclick = async () => {
      const f = $("#cl-ff").files[0]; if (!f) return err(new Error("Elige la foto."));
      try { const url = await subirArchivo(f); await api(`/panel-api/registros/clientes/${id}/foto`, { body: { tipo: $("#cl-ft").value, url } }); pintar(true); } catch (e) { err(e); }
    };
    $("#cl-ses").onclick = () => confirm("¿Cerrar su sesión en todos sus teléfonos? Tendrá que volver a entrar.") && api(`/clientes/${id}/cerrar-sesiones`, { body: {} }).then(() => pintar(true)).catch(err);
  }


  // ---------- Centro de soporte › Mensajería: chats cliente ↔ profesional en vivo ----------
  S.ch = S.ch || { filtro: "activos", q: "", sel: null, ultimo: 0, msgs: [], info: null };
  function soltarChat(alCerrar, avisar) {
    clearInterval(S.chTimer); S.chTimer = null;
    const id = S.ch.sel; if (!id || !S.token) return;
    S.ch.sel = null;
    fetch(`/soporte/chats/${id}/terminar${avisar ? "?avisar=1" : ""}`, { method: "POST", keepalive: !!alCerrar, headers: { Authorization: "Bearer " + S.token, ...(S.sesion ? { "X-Sesion": S.sesion } : {}) } }).catch(() => {});
  }
  const hhmm = (x) => x ? new Date(x).toLocaleTimeString("es-VE", { hour: "2-digit", minute: "2-digit" }) : "";
  const DE_TXT = { cliente: "Cliente", profesional: "Profesional", ayudante: "Ayudante", soporte: "Soporte AHA HOME", sistema: "" };
  async function mensajeria(main) {
    S.msgTab = S.msgTab || "vivo";
    main.innerHTML += `<div class="tabs ch-tabs">${[["vivo", "🟢 Chats en vivo · cliente ↔ profesional"], ["directos", "Mensajes directos con soporte"]].map(([k, t]) => `<button data-mt="${k}" class="${S.msgTab === k ? "on" : ""}">${t}</button>`).join("")}</div>`;
    // por delegación: la pantalla se sigue dibujando debajo (innerHTML +=) y los botones no pierden su acción
    main.onclick = (e) => { const b = e.target.closest("[data-mt]"); if (!b || b.dataset.mt === S.msgTab) return; if (b.dataset.mt !== "vivo") soltarChat(); S.msgTab = b.dataset.mt; pintar(true); };
    if (S.msgTab === "directos") return directos(main);
    soltarDirectos();
    main.innerHTML += `<div class="ch-wrap"><div class="card quieta ch-lista"><div class="ch-fil">${[["activos", "En curso"], ["todos", "Todos"]].map(([k, t]) => `<button data-cf="${k}" class="${S.ch.filtro === k ? "on" : ""}">${t}</button>`).join("")}
        <input id="ch-q" placeholder="⌕ Orden, cliente o profesional" value="${esc(S.ch.q)}"></div><div id="ch-items"><div class="total" style="padding:14px">Cargando…</div></div></div>
      <div class="card quieta ch-conv" id="ch-conv"><div class="ch-vacio"><div style="font-size:34px">💬</div><b>Elige una conversación</b><span class="total">Al abrirla, el cliente y el profesional ven en su chat que el equipo de soporte la está monitoreando.</span></div></div></div>`;
    main.querySelectorAll("[data-cf]").forEach((b) => (b.onclick = () => { S.ch.filtro = b.dataset.cf; main.querySelectorAll("[data-cf]").forEach((x) => x.classList.toggle("on", x === b)); lista(); }));
    let tq; $("#ch-q").oninput = (e) => { clearTimeout(tq); tq = setTimeout(() => { S.ch.q = e.target.value; lista(); }, 250); };

    async function lista() {
      const box = $("#ch-items"); if (!box) return;
      const ls = await api(`/soporte/chats?filtro=${S.ch.filtro}&q=${encodeURIComponent(S.ch.q)}`).catch(() => null);
      if (!ls || !$("#ch-items")) return;
      box.innerHTML = ls.map((c) => `<button class="ch-item ${S.ch.sel === c.orden_id ? "on" : ""}" data-ch="${c.orden_id}">
          <div class="ch-it1"><b>${esc(c.codigo)}</b>${c.monitoreado_por.length ? `<span class="ch-vivo" title="Monitoreando: ${esc(c.monitoreado_por.join(", "))}">● En vivo</span>` : ""}<span class="total">${hhmm(c.ultimo.en)}</span></div>
          <div class="ch-it2">${esc(c.cliente)} <span class="total">↔</span> ${esc(c.profesional)}</div>
          <div class="ch-it3"><span>${c.ultimo.de && c.ultimo.de !== "sistema" ? `<b>${DE_TXT[c.ultimo.de]}:</b> ` : ""}${esc(c.ultimo.texto)}</span>${c.no_leidos ? `<span class="cuenta">${c.no_leidos}</span>` : ""}</div>
          <div class="ch-it4"><span class="est ${ESTADO_TONO(c.estado)}">${esc(c.estado)}</span><span class="total">${esc(c.servicio)} · ${c.mensajes} msj</span></div></button>`).join("")
        || `<div class="total" style="padding:18px;text-align:center">${S.ch.filtro === "activos" ? "No hay conversaciones en curso." : "Todavía no hay conversaciones."}</div>`;
      box.querySelectorAll("[data-ch]").forEach((b) => (b.onclick = () => abrir(Number(b.dataset.ch))));
    }

    const burbuja = (m) => m.de === "sistema" ? `<div class="ch-sis">${esc(m.texto)}<small>${hhmm(m.en)}</small></div>`
      : `<div class="ch-b ${m.de}"><div class="ch-de">${esc(m.autor || DE_TXT[m.de])} · ${DE_TXT[m.de]}${m.mio ? " (tú)" : ""}</div>${m.foto ? `<a href="${esc(m.foto)}" target="_blank"><img src="${esc(m.foto)}" alt=""></a>` : ""}${m.texto ? `<div>${esc(m.texto)}</div>` : ""}<small>${hhmm(m.en)}</small></div>`;

    function pintarConv() {
      const v = S.ch.info, conv = $("#ch-conv"); if (!v || !conv) return;
      const otros = v.monitoreo.filter((x) => !x.yo).map((x) => x.quien);
      conv.innerHTML = `<div class="ch-cab"><div style="flex:1;min-width:0"><div class="ch-t"><b>${esc(v.orden.codigo)}</b> <span class="est ${ESTADO_TONO(v.orden.estado)}">${esc(v.orden.estado)}</span> <span class="total">${esc(v.orden.servicio)} · ${fmt("", v.orden.fecha)} ${esc(v.orden.franja || "")}</span></div>
          <div class="ch-part"><span>🙋 <b>${esc(v.cliente.nombre)}</b> <span class="total">${esc(v.cliente.telefono || "")}</span>${v.cliente.id ? ` <a href="#cliente-${v.cliente.id}">perfil ›</a>` : ""}</span>
          <span>🔧 ${v.profesional ? `<b>${esc(v.profesional.nombre)}</b> <span class="pf-id chico">${esc(v.profesional.codigo)}</span> <a href="#profesional-${v.profesional.id}">perfil ›</a>` : "<b>Sin asignar</b>"}${v.ayudantes.length ? ` <span class="total">+ ${esc(v.ayudantes.join(", "))}</span>` : ""}</span></div>
          <div class="total" style="font-size:12px">📍 ${esc(v.orden.direccion)} · ${esc(v.orden.tienda)}</div></div>
          <div class="ch-acc"><span class="ch-vivo grande">● Monitoreando en vivo</span><button class="btn sec chico" id="ch-fin">Terminar monitoreo</button></div></div>
        <div class="ch-aviso">🛡 El cliente y el profesional ven en su chat que el equipo de soporte está monitoreando.${otros.length ? ` También está aquí: <b>${esc(otros.join(", "))}</b>.` : ""}</div>
        <div class="ch-msgs" id="ch-msgs">${S.ch.msgs.map(burbuja).join("") || `<div class="total" style="text-align:center;margin-top:20px">Sin mensajes todavía.</div>`}</div>
        ${v.orden.abierto ? `<div class="ch-rap">${["Estamos revisando tu caso", "El profesional va en camino", "Por favor, mantengan el respeto en el chat", "Te llamamos en un momento"].map((t) => `<button data-rap="${esc(t)}">${esc(t)}</button>`).join("")}</div>
        <div class="ch-pie"><textarea id="ch-txt" rows="1" placeholder="Intervenir como soporte de AHA HOME… (lo ven el cliente y el profesional)"></textarea><button class="btn pri" id="ch-env">Enviar</button></div><p class="error" id="ch-err"></p>`
        : `<div class="ch-cerrado">Esta orden terminó: el chat quedó de solo lectura.</div>`}`;
      const box = $("#ch-msgs"); box.scrollTop = box.scrollHeight;
      $("#ch-fin").onclick = () => { soltarChat(false, true); S.ch.info = null; S.ch.msgs = []; pintar(true); };
      const env = async (texto) => {
        texto = (texto || "").trim(); if (!texto) return;
        try { await api(`/soporte/chats/${v.orden.id}/mensaje`, { body: { texto } }); const t = $("#ch-txt"); if (t) t.value = ""; await refrescar(); } catch (e) { $("#ch-err").textContent = e.message; }
      };
      const txt = $("#ch-txt");
      if (txt) {
        $("#ch-env").onclick = () => env(txt.value);
        txt.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); env(txt.value); } };
        conv.querySelectorAll("[data-rap]").forEach((b) => (b.onclick = () => env(b.dataset.rap)));
      }
    }

    async function refrescar() {
      if (!S.ch.sel) return;
      const v = await api(`/soporte/chats/${S.ch.sel}?desde=${S.ch.ultimo}`).catch(() => null);
      if (!v || !$("#ch-conv")) return;
      const nuevos = v.mensajes.length, borrador = $("#ch-txt")?.value || "";
      S.ch.msgs = S.ch.msgs.concat(v.mensajes); if (nuevos) S.ch.ultimo = v.mensajes[nuevos - 1].id;
      const cambio = !S.ch.info || nuevos || JSON.stringify(S.ch.info.monitoreo.map((x) => x.quien)) !== JSON.stringify(v.monitoreo.map((x) => x.quien)) || S.ch.info.orden.estado !== v.orden.estado;
      S.ch.info = v;
      if (cambio) { pintarConv(); const t = $("#ch-txt"); if (t && borrador) { t.value = borrador; t.focus(); } }
    }

    async function abrir(id) {
      if (S.ch.sel && S.ch.sel !== id) soltarChat();
      S.ch = { ...S.ch, sel: id, ultimo: 0, msgs: [], info: null };
      $("#ch-items")?.querySelectorAll("[data-ch]").forEach((b) => b.classList.toggle("on", Number(b.dataset.ch) === id));
      await refrescar(); lista();
      clearInterval(S.chTimer);
      S.chTimer = setInterval(() => { if (location.hash !== "#mensajeria" || S.msgTab !== "vivo") return soltarChat(); refrescar(); lista(); }, 4000);
    }

    await lista();
    if (S.ch.sel) { const id = S.ch.sel; S.ch.sel = null; await abrir(id); }
    else { clearInterval(S.chTimer); S.chTimer = setInterval(() => { if (location.hash !== "#mensajeria" || S.msgTab !== "vivo") { clearInterval(S.chTimer); return; } lista(); }, 6000); }
  }

  // ---------- Centro de soporte › Mensajería › Mensajes directos con soporte ----------
  // Cada cliente, profesional o caja tiene su conversación con AHA HOME (aparte de las órdenes). A la izquierda las
  // conversaciones (emergencias sin leer primero); a la derecha el chat para responder. Se actualiza solo.
  S.dm = S.dm || { filtro: "todos", q: "", sel: null, n: 0 };
  const ROL_DM = { cliente: "Cliente", "técnico": "Profesional", ayudante: "Ayudante", caja: "Caja" };
  const ICONO_DM = { cliente: "🙋", "técnico": "🔧", ayudante: "🧰", caja: "🏬" };
  const cuandoDm = (x) => { if (!x) return ""; const d = new Date(x), hoy = new Date(); return d.toDateString() === hoy.toDateString() ? hhmm(x) : d.toLocaleDateString("es-VE", { day: "numeric", month: "short" }); };
  function soltarDirectos() { clearInterval(S.dmTimer); S.dmTimer = null; }
  async function directos(main) {
    soltarDirectos();
    main.innerHTML += `<div class="ch-wrap"><div class="card quieta ch-lista"><div class="ch-fil">${[["todos", "Todas"], ["sin_leer", "Sin leer"], ["emergencia", "🚨 Emergencias"], ["cliente", "Clientes"], ["técnico", "Profesionales"], ["caja", "Caja"]]
        .map(([k, t]) => `<button data-df="${k}" class="${S.dm.filtro === k ? "on" : ""}">${t}</button>`).join("")}
        <input id="dm-q" placeholder="⌕ Nombre, teléfono o mensaje" value="${esc(S.dm.q)}"></div><div id="dm-items"><div class="total" style="padding:14px">Cargando…</div></div></div>
      <div class="card quieta ch-conv" id="dm-conv"><div class="ch-vacio"><div style="font-size:34px">✉️</div><b>Elige una conversación</b><span class="total">Aquí escriben a AHA HOME los clientes, los profesionales y las cajas desde «Comunicación directa con AHA HOME» de su app. Tu respuesta les llega como notificación.</span></div></div></div>`;
    main.querySelectorAll("[data-df]").forEach((b) => (b.onclick = () => { S.dm.filtro = b.dataset.df; main.querySelectorAll("[data-df]").forEach((x) => x.classList.toggle("on", x === b)); lista(); }));
    let tq; $("#dm-q").oninput = (e) => { clearTimeout(tq); tq = setTimeout(() => { S.dm.q = e.target.value; lista(); }, 250); };
    const sinAc = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

    async function lista() {
      const box = $("#dm-items"); if (!box) return;
      let ls;
      try { ls = await api("/supervisor/soporte"); } catch (e) { box.innerHTML = `<p class="error" style="padding:14px">${esc(e.message)}</p>`; return; }
      if (!$("#dm-items")) return;
      const q = sinAc(S.dm.q).trim(), f = S.dm.filtro;
      const vis = ls.filter((c) => (f === "todos" || (f === "sin_leer" && c.no_leidos) || (f === "emergencia" && c.tema === "emergencia") || c.rol === f)
        && (!q || sinAc(`${c.nombre} ${c.telefono || ""} ${c.ultimo} ${c.detalle || ""}`).includes(q)));
      S.dm.n = ls.reduce((s, c) => s + (c.no_leidos ? 1 : 0), 0);
      const tab = document.querySelector('[data-mt="directos"]'); if (tab) tab.innerHTML = `Mensajes directos con soporte${S.dm.n ? ` <span class="cuenta">${S.dm.n}</span>` : ""}`;
      box.innerHTML = vis.map((c) => `<button class="ch-item ${S.dm.sel === c.hilo_id ? "on" : ""} ${c.emergencia ? "dm-urg" : ""}" data-dm="${c.hilo_id}">
          <div class="ch-it1"><b>${ICONO_DM[c.rol] || "💬"} ${esc(c.nombre)}</b>${c.emergencia ? '<span class="est mal">🚨 Emergencia</span>' : ""}<span class="total">${cuandoDm(c.creado)}</span></div>
          <div class="ch-it2"><span class="total">${esc(ROL_DM[c.rol] || c.rol)}${c.detalle ? ` · ${esc(c.detalle)}` : ""}${c.tema_texto ? ` · ${esc(c.tema_texto)}` : ""}</span></div>
          <div class="ch-it3"><span>${c.ultimo_de_equipo ? `<b>${c.ultimo_mio ? "Tú" : "AHA HOME"}:</b> ` : ""}${esc(c.ultimo)}</span>${c.no_leidos ? `<span class="cuenta">${c.no_leidos}</span>` : ""}</div></button>`).join("")
        || `<div class="total" style="padding:18px;text-align:center">${ls.length ? "Ninguna conversación con ese filtro." : "Todavía nadie ha escrito a soporte."}</div>`;
      box.querySelectorAll("[data-dm]").forEach((b) => (b.onclick = () => abrir(Number(b.dataset.dm))));
    }

    const burbuja = (m, con) => m.sistema ? `<div class="ch-sis">${esc(m.texto)}<small>${cuandoDm(m.creado)} ${hhmm(m.creado)}</small></div>`
      : `<div class="ch-b ${m.control || m.mio ? "dm-eq" : ""}"><div class="ch-de">${m.control || m.mio ? `${esc(m.autor || "AHA HOME")} · Soporte AHA HOME${m.mio ? " (tú)" : ""}` : `${esc(con.nombre)} · ${esc(ROL_DM[con.rol] || con.rol)}`}${m.tema_texto ? ` · <b>${esc(m.tema_texto)}</b>` : ""}</div>
          ${m.foto ? `<a href="${esc(m.foto)}" target="_blank"><img src="${esc(m.foto)}" alt="Foto enviada"></a>` : ""}${m.texto ? `<div>${esc(m.texto)}</div>` : ""}<small>${cuandoDm(m.creado) === hhmm(m.creado) ? hhmm(m.creado) : `${cuandoDm(m.creado)} · ${hhmm(m.creado)}`}</small></div>`;

    let ultimoId = 0;
    async function refrescar(forzar) {
      if (!S.dm.sel) return;
      const id = S.dm.sel;
      const v = await api(`/supervisor/soporte/${id}`).catch((e) => ({ error: e.message }));
      const conv = $("#dm-conv"); if (!conv || S.dm.sel !== id) return;
      if (v.error) { conv.innerHTML = `<p class="error" style="padding:18px">${esc(v.error)}</p>`; return; }
      const ult = v.mensajes.length ? v.mensajes[v.mensajes.length - 1].id : 0;
      if (!forzar && ult === ultimoId) return;
      ultimoId = ult;
      const borrador = $("#dm-txt")?.value || "", c = v.con;
      conv.innerHTML = `<div class="ch-cab"><div style="flex:1;min-width:0"><div class="ch-t"><b>${ICONO_DM[c.rol] || "💬"} ${esc(c.nombre)}</b> <span class="est neutro">${esc(ROL_DM[c.rol] || c.rol)}</span>${c.detalle ? ` <span class="total">${esc(c.detalle)}</span>` : ""}</div>
          <div class="ch-part">${c.telefono ? `<span>📞 <a href="tel:${esc(c.telefono)}">${esc(c.telefono)}</a></span>` : ""}${c.perfil ? `<span><a href="#${esc(c.perfil)}">Ver perfil ›</a></span>` : ""}<span class="total">${v.mensajes.length} mensaje${v.mensajes.length === 1 ? "" : "s"}</span></div></div></div>
        <div class="ch-msgs" id="dm-msgs">${v.mensajes.map((m) => burbuja(m, c)).join("") || `<div class="total" style="text-align:center;margin-top:20px">Sin mensajes todavía.</div>`}</div>
        <div class="ch-rap">${["Hola, te habla el equipo de AHA HOME. ¿En qué te ayudamos?", "Estamos revisando tu caso", "Te llamamos en un momento", "Ya quedó resuelto. ¿Necesitas algo más?"].map((t) => `<button data-rap="${esc(t)}">${esc(t)}</button>`).join("")}</div>
        <div class="ch-pie"><textarea id="dm-txt" rows="1" placeholder="Responder como soporte de AHA HOME… (le llega como notificación)"></textarea><button class="btn pri" id="dm-env">Enviar</button></div><p class="error" id="dm-err"></p>`;
      const box = $("#dm-msgs"); box.scrollTop = box.scrollHeight;
      const txt = $("#dm-txt"); if (borrador) { txt.value = borrador; txt.focus(); }
      const env = async (texto) => {
        texto = (texto || "").trim(); if (!texto) return;
        const b = $("#dm-env"); b.disabled = true;
        try { await api(`/supervisor/soporte/${id}`, { body: { texto } }); const t = $("#dm-txt"); if (t) t.value = ""; await refrescar(true); lista(); }
        catch (e) { const er = $("#dm-err"); if (er) er.textContent = e.message; }
        finally { const b2 = $("#dm-env"); if (b2) b2.disabled = false; }
      };
      $("#dm-env").onclick = () => env(txt.value);
      txt.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); env(txt.value); } };
      conv.querySelectorAll("[data-rap]").forEach((b) => (b.onclick = () => env(b.dataset.rap)));
    }

    async function abrir(id) {
      S.dm.sel = id; ultimoId = -1;
      $("#dm-items")?.querySelectorAll("[data-dm]").forEach((b) => b.classList.toggle("on", Number(b.dataset.dm) === id));
      await refrescar(true); lista();
    }

    await lista();
    if (S.dm.sel) await abrir(S.dm.sel);
    S.dmTimer = setInterval(() => {
      if (location.hash !== "#mensajeria" || S.msgTab !== "directos" || !$("#dm-items")) return soltarDirectos();
      refrescar(); lista();
    }, 5000);
  }

  // ---------- Banners y aliados: se manejan completos desde aquí (también para la app del profesional) ----------
  const PARA_BN = { cliente: "Clientes", tecnico: "Profesionales", todos: "Todos" };
  const COLOR_BN = { lima: ["#CFD72A", "#21244D"], azul: ["#2A78D6", "#fff"], marino: ["#21244D", "#fff"], naranja: ["#C8461B", "#fff"], verde: ["#1E8A4C", "#fff"] };
  // Dibujo del banner tal como sale en la app (con los colores publicados en Diseño de la app)
  function bannerHtml(b, col) {
    const c = col || (S.dis?.publicada?.marca?.colores) || { marino: "#21244D", lima: "#CFD72A", naranja: "#C8461B" };
    if (b.fondo) return `<div class="bn bn-arte" style="background-image:url('${esc(b.fondo)}')">${b.texto ? `<div class="bn-franja"><b>${esc(b.titulo)}</b><small>${esc(b.texto)}</small></div>` : ""}</div>`;
    if (b.tipo === "aha") return `<div class="bn bn-aha" style="background:${c.marino}"><span class="bn-logo">${'<svg width="28" height="28" viewBox="0 0 100 100"><use href="#logo"/></svg>'}</span><div><b style="color:${c.lima}">${esc(b.titulo || "Título del mensaje")}</b><small>${esc(b.texto)}</small></div></div>`;
    const [fondo, texto] = { ...COLOR_BN, lima: [c.lima, c.marino], marino: [c.marino, "#fff"], naranja: [c.naranja, "#fff"] }[b.color] || COLOR_BN.lima;
    return `<div class="bn bn-ali" style="background:${fondo};color:${texto}">${b.etiqueta ? `<i>${esc(b.etiqueta)}</i>` : ""}<b>${esc(b.titulo || "Título del aliado")}</b>${b.texto ? `<small>${esc(b.texto)}</small>` : ""}
      ${b.boton ? `<span class="bn-btn" style="background:${texto};color:${fondo}">${esc(b.boton)}</span>` : ""}<span class="bn-logo2 ${b.imagen ? "con" : ""}">${b.imagen ? `<img src="${esc(b.imagen)}" alt="">` : "LOGO DEL<br>ALIADO"}</span></div>`;
  }
  const EST_BN = { borrador: ["neutro", "Borrador"], programado: ["pend", "Programado"], activo: ["ok", "En la app"], pausado: ["neutro", "Pausado"], vencido: ["mal", "Vencido"] };
  function estadoBanner(b) {
    if (b.estado) return EST_BN[b.estado] || EST_BN.activo;
    const hoy = hoyLocal();
    if (!b.activo) return EST_BN.pausado;
    if (b.hasta && b.hasta < hoy) return EST_BN.vencido;
    if (b.desde && b.desde > hoy) return EST_BN.programado;
    return EST_BN.activo;
  }
  // días que le quedan a un banner en la app (para el aviso «vence en N días»)
  const diasBn = (b) => (b.hasta ? Math.round((new Date(b.hasta + "T12:00") - new Date(hoyLocal() + "T12:00")) / 864e5) : null);
  const DEST_BN = { web: "Página web", whatsapp: "WhatsApp", pantalla: "Pantalla de la app", codigo: "Código promocional" };
  const CLI_BN = { todos: "Todos los clientes", nuevos: "Clientes nuevos", recurrentes: "Clientes que ya compraron" };
  const usdBn = (cent) => "USD " + (Number(cent || 0) / 100).toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function publicoBn(b) {
    const op = S.bnOp || { tiendas: [], franquicias: [] };
    const p = [];
    if (b.zonas?.length) p.push("Zona " + b.zonas.join(", "));
    if (b.franquicias?.length) p.push(b.franquicias.map((id) => op.franquicias.find((f) => f.id === id)?.nombre || "Franquicia " + id).join(", "));
    if (b.tiendas?.length) p.push(b.tiendas.length === 1 ? (op.tiendas.find((t) => t.id === b.tiendas[0])?.nombre || "1 tienda") : b.tiendas.length + " tiendas");
    if (b.para !== "tecnico" && b.clientes && b.clientes !== "todos") p.push(CLI_BN[b.clientes]);
    return p.join(" · ");
  }
  async function anuncios(main) {
    const [bs] = await Promise.all([api("/admin/banners"), S.dis ? null : api("/admin/interfaz").then((d) => (S.dis = d)).catch(() => null),
      S.bnOp ? null : api("/admin/banners/opciones").then((d) => (S.bnOp = d)).catch(() => null)]);
    const edita = puedeHacer("banners");
    S.bnFiltro = S.bnFiltro || "todos"; S.bnEst = S.bnEst || "";
    const ver = bs.filter((b) => (S.bnFiltro === "todos" || b.para === S.bnFiltro || b.para === "todos") && (!S.bnEst || b.estado === S.bnEst));
    const cuenta = (e) => bs.filter((b) => b.estado === e).length;
    const porVencer = bs.filter((b) => b.estado === "activo" && diasBn(b) !== null && diasBn(b) <= 3);
    const grupo = (tipo, titulo, sub) => {
      const l = ver.filter((b) => b.tipo === tipo);
      return `<div class="bn-grupo"><div class="bn-gt"><b>${titulo}</b><span class="total">${sub}</span></div>
        <div class="bn-lista">${l.length ? l.map((b) => { const [cl, tx] = estadoBanner(b);
          const d = diasBn(b), pub = publicoBn(b);
          return `<div class="bn-item ${b.estado === "activo" || b.estado === "programado" ? "" : "apagado"}"><div class="bn-mini">${bannerHtml(b)}</div>
            <div class="bn-info"><div class="bn-chips"><span class="est ${cl}">${tx}</span>${b.estado === "activo" && d !== null && d <= 3 ? `<span class="est mal">${d <= 0 ? "Vence hoy" : `Vence en ${d} día${d === 1 ? "" : "s"}`}</span>` : ""}<span class="est info">${PARA_BN[b.para] || "Clientes"}</span>${b.ab ? '<span class="est pend">Prueba A/B</span>' : ""}${b.fondo ? '<span class="est pend">Arte de temporada</span>' : ""}</div>
              <b>${esc(b.titulo)}</b>${b.aliado_empresa ? `<span class="total">Aliado: ${esc(b.aliado_empresa)}${b.aliado_monto_centavos ? " · " + usdBn(b.aliado_monto_centavos) : ""}</span>` : ""}
              <span class="total">${b.desde || b.hasta ? `${b.desde ? "Desde " + b.desde : ""} ${b.hasta ? "hasta " + b.hasta : ""}` : "Siempre"} · botón: ${DEST_BN[b.destino] || "Página web"}${pub ? " · " + esc(pub) : ""}</span>
              <span class="bn-stats"><span><b>${(b.vistas_30 || 0).toLocaleString("es-VE")}</b> vistas</span><span><b>${(b.clics_30 || 0).toLocaleString("es-VE")}</b> toques</span><span><b>${String(b.ctr_30 || 0).replace(".", ",")} %</b> CTR</span><span class="total">últimos 30 días</span></span></div>
            <div class="bn-acc"><button class="btn sec" data-bst="${b.id}">Estadísticas</button>${edita ? `<button class="btn sec" data-bed="${b.id}">Editar</button>${b.estado !== "borrador" && b.estado !== "vencido" ? `<button class="btn sec" data-bon="${b.id}">${b.activo ? "Pausar" : "Activar"}</button>` : ""}` : ""}</div></div>`; }).join("")
          : `<div class="fin-vacio">No hay banners aquí${S.bnFiltro !== "todos" ? " para " + PARA_BN[S.bnFiltro].toLowerCase() : ""}.</div>`}</div></div>`;
    };
    main.innerHTML += `${porVencer.length ? `<div class="bn-alerta">⚠ ${porVencer.length === 1 ? `«${esc(porVencer[0].titulo)}» deja de salir en la app el ${porVencer[0].hasta}` : `${porVencer.length} banners dejan de salir en la app en los próximos 3 días`}. Renueva la fecha o prepara el informe para el aliado.</div>` : ""}
      <div class="bn-estados">${[["", "Todos", bs.length], ...Object.entries(EST_BN).map(([k, [, t]]) => [k, t, cuenta(k)])].map(([k, t, n]) => `<button class="bn-est ${S.bnEst === k ? "on" : ""}" data-be="${k}"><b>${n}</b>${t}</button>`).join("")}</div>
      <div class="bn-barra"><div class="tabs chica">${Object.entries({ todos: "Todos", cliente: "App del cliente", tecnico: "App del profesional" }).map(([k, t]) => `<button class="${S.bnFiltro === k ? "on" : ""}" data-bf="${k}">${t}</button>`).join("")}</div>
        <span class="total" style="flex:1">Los cambios llegan a la app al guardar, sin publicar una app nueva. Con fechas «desde / hasta» se muestran solos en temporada.</span>
        ${edita ? `<button class="btn sec" data-bnu="aha">＋ Mensaje de AHA HOME</button><button class="btn pri" data-bnu="aliado">＋ Banner de aliado</button>` : ""}</div>
      ${grupo("aha", "Mensajes de AHA HOME", "Carrusel azul del inicio · admite arte de temporada a todo el banner")}
      ${grupo("aliado", "Aliados y promociones", "Tarjetas de colores con el logo del aliado")}`;
    main.querySelectorAll("[data-bf]").forEach((x) => (x.onclick = () => { S.bnFiltro = x.dataset.bf; pintar(true); }));
    main.querySelectorAll("[data-bnu]").forEach((x) => (x.onclick = () => fichaBanner(null, x.dataset.bnu)));
    main.querySelectorAll("[data-be]").forEach((x) => (x.onclick = () => { S.bnEst = x.dataset.be; pintar(true); }));
    main.querySelectorAll("[data-bst]").forEach((x) => (x.onclick = () => estadisticasBanner(Number(x.dataset.bst))));
    main.querySelectorAll("[data-bed]").forEach((x) => (x.onclick = () => fichaBanner(bs.find((b) => b.id === Number(x.dataset.bed)))));
    main.querySelectorAll("[data-bon]").forEach((x) => (x.onclick = async () => { const b = bs.find((y) => y.id === Number(x.dataset.bon));
      await api(`/admin/banners/${b.id}`, { method: "PUT", body: { ...b, activo: !b.activo } }); pintar(true); }));
  }
  async function subirImagen(archivo) {
    if (!/^image\/(jpeg|png|webp)$/.test(archivo.type)) throw new Error("Usa una imagen JPG, PNG o WEBP");
    if (archivo.size > 6 * 1024 * 1024) throw new Error("La imagen pesa más de 6 MB");
    const data = await new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = mal; r.readAsDataURL(archivo); });
    return (await api("/archivos/base64", { body: { data, tipo: archivo.type } })).url;
  }
  function fichaBanner(b, tipo) {
    const B = b ? { ...b } : { tipo, para: "cliente", etiqueta: tipo === "aliado" ? "ALIADO" : "", titulo: "", texto: "", boton: tipo === "aliado" ? "VER OFERTA" : "", enlace: "",
      imagen: "", fondo: "", color: "lima", activo: true, orden: 0, desde: "", hasta: "", borrador: true, zonas: [], tiendas: [], franquicias: [], clientes: "todos",
      destino: "web", whatsapp: "", whatsapp_texto: "", pantalla: "", codigo: "", aliado_empresa: "", aliado_contacto: "", aliado_telefono: "", aliado_correo: "",
      aliado_monto_centavos: 0, contrato_desde: "", contrato_hasta: "", ab: false, titulo_b: "", texto_b: "", boton_b: "" };
    ["zonas", "tiendas", "franquicias"].forEach((k) => (B[k] = [...(B[k] || [])]));
    const op = S.bnOp || { zonas: ["Oeste", "Central", "Este"], tiendas: [], franquicias: [], pantallas: [] };
    let verB = false;
    const marcas = (id, lista, sel) => `<div class="bn-marcas" id="${id}">${lista.map(([v, t]) => `<label class="fchk"><input type="checkbox" value="${v}" ${sel.map(String).includes(String(v)) ? "checked" : ""}> ${esc(t)}</label>`).join("")}</div>`;
    const leer = (id, num) => [...document.querySelectorAll(`#${id} input:checked`)].map((x) => (num ? Number(x.value) : x.value));
    const c = cajonFin(b ? "Editar banner" : B.tipo === "aha" ? "Nuevo mensaje de AHA HOME" : "Nuevo banner de aliado", `
      <div class="bn-prev" id="bnp"></div><div class="total" style="text-align:center;margin:-2px 0 6px">Así se ve en la app</div>
      <label class="flab">¿Quién lo ve?</label><div class="fin-acc" id="bpa">${Object.entries(PARA_BN).map(([k, t]) => `<button class="btn ${B.para === k ? "pri" : "sec"}" data-p="${k}">${t}</button>`).join("")}</div>
      <label class="flab">Tipo</label><div class="fin-acc" id="bti">${[["aha", "Mensaje de AHA HOME"], ["aliado", "Aliado o promoción"]].map(([k, t]) => `<button class="btn ${B.tipo === k ? "pri" : "sec"}" data-t="${k}">${t}</button>`).join("")}</div>
      <div id="bsoloali">${finCampo("bet", "Etiqueta (arriba, pequeña)", B.etiqueta, "text", 'maxlength="40" placeholder="ALIADO · 10% OFF"')}</div>
      ${finCampo("btt", "Título", B.titulo, "text", 'maxlength="80"')}${finCampo("btx", "Texto", B.texto, "text", 'maxlength="160"')}
      <div id="bsoloali2">${finCampo("bbo", "Texto del botón", B.boton, "text", 'maxlength="30" placeholder="VER OFERTA"')}
        <label class="flab">Color</label><div class="fin-acc" id="bco">${Object.keys(COLOR_BN).map((k) => `<button class="bn-col ${B.color === k ? "on" : ""}" data-c="${k}" title="${k}" style="background:${COLOR_BN[k][0]}"></button>`).join("")}</div>
        <label class="flab">Logo del aliado</label><div class="fin-acc"><label class="btn sec">${B.imagen ? "Cambiar logo" : "Subir logo"}<input type="file" accept="image/png,image/jpeg,image/webp" id="blogo" hidden></label>${B.imagen ? '<button class="btn sec" id="blq">Quitar logo</button>' : ""}</div></div>
      <h3 class="bn-sec">Destino del botón</h3>
      <div class="fin-acc" id="bdst">${Object.entries(DEST_BN).map(([k, t]) => `<button class="btn ${B.destino === k ? "pri" : "sec"}" data-d="${k}">${t}</button>`).join("")}</div>
      <div data-dv="web">${finCampo("ben", "Página que abre (opcional)", B.enlace, "url", 'maxlength="300" placeholder="https://"')}</div>
      <div data-dv="whatsapp"><div class="fila2"><div>${finCampo("bwa", "WhatsApp del aliado", B.whatsapp, "tel", 'maxlength="20" placeholder="0412-555-1234"')}</div><div>${finCampo("bwt", "Mensaje que se escribe solo", B.whatsapp_texto, "text", 'maxlength="200" placeholder="Hola, vengo de AHA HOME"')}</div></div></div>
      <div data-dv="pantalla">${finSel("bpn", "Pantalla de la app que abre", [["", "Elige la pantalla"]].concat(op.pantallas.map((x) => [x.clave, x.nombre])), B.pantalla)}</div>
      <div data-dv="codigo">${finCampo("bcd", "Código promocional", B.codigo, "text", 'maxlength="30" placeholder="AHA10" style="text-transform:uppercase"')}<div class="total">Al tocar el botón, la app muestra el código para copiarlo y usarlo en la tienda o con el aliado.</div></div>
      <h3 class="bn-sec">Público</h3>
      <label class="flab">Zonas (ninguna marcada = todas)</label>${marcas("bzo", op.zonas.map((z) => [z, z]), B.zonas)}
      ${op.franquicias.length ? `<label class="flab">Franquicias (ninguna = todas)</label>${marcas("bfr", op.franquicias.map((f) => [f.id, f.nombre]), B.franquicias)}` : ""}
      ${op.tiendas.length ? `<label class="flab">Tiendas (ninguna = todas)</label>${marcas("bts", op.tiendas.map((t) => [t.id, `${t.nombre} · ${t.zona}`]), B.tiendas)}` : ""}
      <div id="bclis"><label class="flab">Clientes</label><div class="fin-acc" id="bcli">${Object.entries(CLI_BN).map(([k, t]) => `<button class="btn ${B.clientes === k ? "pri" : "sec"}" data-cl="${k}">${t}</button>`).join("")}</div>
        <div class="total">Nuevo: todavía no tiene un servicio completado. La zona y la tienda del cliente salen de su último pedido; las del profesional, de su tienda.</div></div>
      <div id="bsoloali3"><h3 class="bn-sec">Ficha del aliado</h3>
        <div class="fila2"><div>${finCampo("bae", "Empresa", B.aliado_empresa, "text", 'maxlength="120"')}</div><div>${finCampo("bac2", "Persona de contacto", B.aliado_contacto, "text", 'maxlength="120"')}</div></div>
        <div class="fila2"><div>${finCampo("bat", "Teléfono", B.aliado_telefono, "tel", 'maxlength="30"')}</div><div>${finCampo("bam", "Correo", B.aliado_correo, "email", 'maxlength="160"')}</div></div>
        <div class="fila2"><div>${finCampo("bcde", "Contrato desde", B.contrato_desde, "date")}</div><div>${finCampo("bcha", "Contrato hasta", B.contrato_hasta, "date")}</div></div>
        ${finCampo("bmo", "Monto que paga el aliado (USD)", B.aliado_monto_centavos ? (B.aliado_monto_centavos / 100).toFixed(2) : "", "number", 'step="0.01" min="0"')}</div>
      <h3 class="bn-sec">Prueba A/B</h3>
      <label class="fchk"><input type="checkbox" id="bab" ${B.ab ? "checked" : ""}> Probar dos versiones: la mitad de las personas ve la A y la otra mitad la B</label>
      <div id="babx">${finCampo("btb", "Título de la versión B", B.titulo_b, "text", 'maxlength="80"')}${finCampo("bxb", "Texto de la versión B (opcional)", B.texto_b, "text", 'maxlength="160"')}
        <div id="bsoloali4">${finCampo("bbb", "Botón de la versión B (opcional)", B.boton_b, "text", 'maxlength="30"')}</div>
        <div class="fin-acc"><button class="btn sec" id="bverb">Ver la versión B</button></div>
        <div class="total">Cada persona ve siempre la misma versión. En Estadísticas se comparan las dos y, con 30 vistas o más por versión, se indica la ganadora.</div></div>
      <h3 class="bn-sec">Arte de temporada</h3>
      <label class="flab">Arte a todo el banner (temporadas, campañas)</label>
      <div class="fin-acc"><label class="btn sec">${B.fondo ? "Cambiar arte" : "Subir arte"}<input type="file" accept="image/png,image/jpeg,image/webp" id="bfon" hidden></label>${B.fondo ? '<button class="btn sec" id="bfq">Quitar arte</button>' : ""}</div>
      <div class="total">Imagen horizontal, unos 1200 × 450 px. Ocupa todo el banner. Con arte, el título es solo el nombre del banner; si escribes un texto, sale abajo sobre una franja con el título.</div>
      <h3 class="bn-sec">Fechas y estado</h3>
      <div class="fila2"><div>${finCampo("bde", "Desde (opcional)", B.desde, "date")}</div><div>${finCampo("bha", "Hasta (opcional)", B.hasta, "date")}</div></div>
      <div class="total">Sin fechas se muestra siempre. Con fechas aparece y desaparece solo (por ejemplo, del 15 al 26 de diciembre).</div>
      ${finCampo("bor", "Orden (los menores van primero)", B.orden, "number", 'step="1"')}
      <label class="flab">¿Cómo se guarda?</label><div class="fin-acc" id="bbr"><button class="btn ${B.borrador ? "pri" : "sec"}" data-br="1">Borrador (no sale en la app)</button><button class="btn ${B.borrador ? "sec" : "pri"}" data-br="0">Publicar</button></div>
      <div class="total" id="bbrx"></div>
      <label class="fchk"><input type="checkbox" id="bac" ${B.activo ? "checked" : ""}> Activo (desmárcalo para pausarlo sin borrarlo)</label>
      ${b ? `<div style="margin-top:14px"><button class="btn sec" id="bbo2" style="color:#E5484D">Eliminar este banner</button></div>` : ""}`,
      async () => {
        Object.assign(B, { etiqueta: $("#bet").value, titulo: $("#btt").value.trim(), texto: $("#btx").value, boton: $("#bbo").value, enlace: $("#ben").value.trim(),
          desde: $("#bde").value, hasta: $("#bha").value, orden: Number($("#bor").value || 0), activo: $("#bac").checked,
          whatsapp: $("#bwa").value.trim(), whatsapp_texto: $("#bwt").value, pantalla: $("#bpn").value, codigo: $("#bcd").value.trim().toUpperCase(),
          zonas: leer("bzo"), franquicias: leer("bfr", true), tiendas: leer("bts", true),
          aliado_empresa: $("#bae").value.trim(), aliado_contacto: $("#bac2").value.trim(), aliado_telefono: $("#bat").value.trim(), aliado_correo: $("#bam").value.trim(),
          contrato_desde: $("#bcde").value, contrato_hasta: $("#bcha").value, aliado_monto_centavos: Math.round(Number($("#bmo").value || 0) * 100),
          ab: $("#bab").checked, titulo_b: $("#btb").value.trim(), texto_b: $("#bxb").value, boton_b: $("#bbb").value });
        if (B.destino === "whatsapp" && !B.whatsapp) throw new Error("Escribe el WhatsApp del aliado");
        if (B.destino === "pantalla" && !B.pantalla) throw new Error("Elige la pantalla de la app que abre el botón");
        if (B.destino === "codigo" && !B.codigo) throw new Error("Escribe el código promocional");
        if (B.ab && B.titulo_b.length < 2 && !B.texto_b && !B.boton_b) throw new Error("Escribe qué cambia en la versión B (título, texto o botón)");
        if (B.contrato_desde && B.contrato_hasta && B.contrato_hasta < B.contrato_desde) throw new Error("El contrato termina antes de empezar");
        if (B.titulo.length < 2 && !B.fondo) throw new Error("Escribe un título (o sube un arte)");
        if (B.titulo.length < 2) B.titulo = "Banner de temporada";
        if (B.desde && B.hasta && B.hasta < B.desde) throw new Error("La fecha «hasta» es anterior a «desde»");
        await api(b ? `/admin/banners/${b.id}` : "/admin/banners", { method: b ? "PUT" : "POST", body: { ...B, imagen: B.imagen || "", fondo: B.fondo || "" } });
      }, "Banners y aliados");
    const pinta = () => {
      Object.assign(B, { etiqueta: $("#bet").value, titulo: $("#btt").value, texto: $("#btx").value, boton: $("#bbo").value,
        titulo_b: $("#btb").value, texto_b: $("#bxb").value, boton_b: $("#bbb").value });
      const ab = $("#bab").checked;
      if (!ab) verB = false;
      $("#bnp").innerHTML = bannerHtml(verB ? { ...B, titulo: B.titulo_b || B.titulo, texto: B.texto_b || B.texto, boton: B.boton_b || B.boton } : B);
      $("#bnp").nextElementSibling.textContent = ab ? `Así se ve en la app · versión ${verB ? "B" : "A"}` : "Así se ve en la app";
      $("#bverb").textContent = verB ? "Ver la versión A" : "Ver la versión B";
      $("#bsoloali").hidden = $("#bsoloali2").hidden = $("#bsoloali3").hidden = $("#bsoloali4").hidden = B.tipo !== "aliado";
      $("#babx").hidden = !ab;
      $("#bclis").hidden = B.para === "tecnico";
      c.querySelectorAll("[data-dv]").forEach((x) => (x.hidden = x.dataset.dv !== B.destino));
      $("#bbrx").textContent = B.borrador ? "Queda guardado para seguir trabajándolo; nadie lo ve en la app hasta publicarlo."
        : $("#bde").value && $("#bde").value > hoyLocal() ? `Queda programado: aparece solo el ${$("#bde").value}.` : "Sale en la app al guardar (dentro de sus fechas).";
    };
    c.querySelectorAll("#bdst [data-d]").forEach((x) => (x.onclick = () => { B.destino = x.dataset.d; c.querySelectorAll("#bdst [data-d]").forEach((y) => (y.className = "btn " + (y === x ? "pri" : "sec"))); pinta(); }));
    c.querySelectorAll("#bcli [data-cl]").forEach((x) => (x.onclick = () => { B.clientes = x.dataset.cl; c.querySelectorAll("#bcli [data-cl]").forEach((y) => (y.className = "btn " + (y === x ? "pri" : "sec"))); }));
    c.querySelectorAll("#bbr [data-br]").forEach((x) => (x.onclick = () => { B.borrador = x.dataset.br === "1"; c.querySelectorAll("#bbr [data-br]").forEach((y) => (y.className = "btn " + (y === x ? "pri" : "sec"))); pinta(); }));
    $("#bverb").onclick = () => { verB = !verB; pinta(); };
    ["#btb", "#bxb", "#bbb", "#bde"].forEach((s) => ($(s).oninput = pinta));
    $("#bab").onchange = pinta;
    c.querySelectorAll("#bpa [data-p]").forEach((x) => (x.onclick = () => { B.para = x.dataset.p; c.querySelectorAll("#bpa [data-p]").forEach((y) => (y.className = "btn " + (y === x ? "pri" : "sec"))); pinta(); }));
    c.querySelectorAll("#bti [data-t]").forEach((x) => (x.onclick = () => { B.tipo = x.dataset.t; c.querySelectorAll("#bti [data-t]").forEach((y) => (y.className = "btn " + (y === x ? "pri" : "sec"))); pinta(); }));
    c.querySelectorAll("#bco [data-c]").forEach((x) => (x.onclick = () => { B.color = x.dataset.c; c.querySelectorAll("#bco [data-c]").forEach((y) => y.classList.toggle("on", y === x)); pinta(); }));
    ["#bet", "#btt", "#btx", "#bbo"].forEach((s) => ($(s).oninput = pinta));
    const archivo = (sel, campo) => { const i = $(sel); if (i) i.onchange = async () => { try { $("#ferr").textContent = "Subiendo…"; B[campo] = await subirImagen(i.files[0]); $("#ferr").textContent = ""; pinta(); } catch (e) { $("#ferr").textContent = e.message; } }; };
    archivo("#blogo", "imagen"); archivo("#bfon", "fondo");
    const q = (sel, campo) => { const x = $(sel); if (x) x.onclick = () => { B[campo] = ""; x.remove(); pinta(); }; };
    q("#blq", "imagen"); q("#bfq", "fondo");
    const del = $("#bbo2"); if (del) del.onclick = async () => { if (!confirm("¿Eliminar este banner? No se puede deshacer.")) return; await api(`/admin/banners/${b.id}`, { method: "DELETE" }); c.remove(); pintar(true); };
    pinta();
  }

  // ---------- Estadísticas de un banner: vistas, toques y CTR por día, prueba A/B e informe para el aliado ----------
  const numBn = (n) => Number(n || 0).toLocaleString("es-VE");
  const pctBn = (n) => String(Number(n || 0).toFixed(1)).replace(".", ",") + " %";
  // barras por día (una sola serie por gráfico, sin doble eje): las vistas en un gráfico y los toques en otro
  function barrasDia(dias, campo, color, alto = 110) {
    const max = Math.max(1, ...dias.map((d) => d[campo]));
    const n = dias.length, w = 100 / n;
    return `<div class="bn-graf" style="height:${alto}px">${dias.map((d, i) => {
      const h = d[campo] ? Math.max(3, (d[campo] / max) * (alto - 18)) : 0;
      return `<div class="bn-bar" style="left:${i * w}%;width:${w}%" data-tip="${d.dia.slice(8)}/${d.dia.slice(5, 7)} · ${numBn(d.vistas)} vistas · ${numBn(d.clics)} toques · CTR ${pctBn(d.ctr)}"><i style="height:${h}px;background:${color}"></i></div>`;
    }).join("")}<span class="bn-max">${numBn(max)}</span></div>
      <div class="bn-eje"><span>${dias[0].dia.slice(8)}/${dias[0].dia.slice(5, 7)}</span><span>${dias[n - 1].dia.slice(8)}/${dias[n - 1].dia.slice(5, 7)}</span></div>`;
  }
  async function estadisticasBanner(id, dias = 30) {
    const e = await api(`/admin/banners/${id}/estadisticas?dias=${dias}`);
    const b = e.banner, [cl, tx] = estadoBanner(b);
    const abHtml = e.ab ? `<h3 class="bn-sec">Prueba A/B</h3><table class="bn-tab"><thead><tr><th>Versión</th><th>Vistas</th><th>Toques</th><th>CTR</th><th></th></tr></thead><tbody>${["A", "B"].map((v) => {
        const x = e.ab[v], maxc = Math.max(0.1, e.ab.A.ctr, e.ab.B.ctr);
        return `<tr><td><b>${v}</b> <span class="total">${esc(v === "A" ? b.titulo : b.titulo_b || b.titulo)}</span>${e.ganador === v ? ' <span class="est ok">Ganadora</span>' : ""}</td><td>${numBn(x.vistas)}</td><td>${numBn(x.clics)}</td><td>${pctBn(x.ctr)}</td>
          <td style="width:30%"><span class="bn-ctr"><i style="width:${(x.ctr / maxc) * 100}%;background:${v === "A" ? "var(--marino, #21244D)" : "#2A78D6"}"></i></span></td></tr>`; }).join("")}</tbody></table>
        <div class="total">${e.ganador ? `La versión ${e.ganador} consigue más toques por cada vista. Puedes dejar solo esa: copia su texto a la A y quita la prueba.` : "Aún no hay ganadora: hacen falta al menos 30 vistas por versión."}</div>` : "";
    const c = cajonFin(`Estadísticas · ${esc(b.titulo)}`, `
      <div class="bn-chips" style="margin-bottom:10px"><span class="est ${cl}">${tx}</span><span class="est info">${PARA_BN[b.para] || "Clientes"}</span>${b.aliado_empresa ? `<span class="est info">${esc(b.aliado_empresa)}</span>` : ""}</div>
      <div class="fin-acc" id="bsd">${[7, 30, 90].map((d) => `<button class="btn ${d === dias ? "pri" : "sec"}" data-sd="${d}">${d} días</button>`).join("")}</div>
      <div class="bn-kpis"><div><span class="total">Vistas</span><b>${numBn(e.total.vistas)}</b></div><div><span class="total">Toques</span><b>${numBn(e.total.clics)}</b></div><div><span class="total">CTR</span><b>${pctBn(e.total.ctr)}</b></div></div>
      <div class="total" style="margin:-4px 0 10px">CTR: de cada 100 veces que se vio, cuántas lo tocaron. Toques desde que existe: ${numBn(e.clics_historicos)}.</div>
      <h3 class="bn-sec">Vistas por día</h3>${barrasDia(e.dias, "vistas", "#21244D")}
      <h3 class="bn-sec">Toques por día</h3>${barrasDia(e.dias, "clics", "#2A78D6", 80)}
      <details class="bn-det"><summary>Ver la tabla por día</summary><table class="bn-tab"><thead><tr><th>Día</th><th>Vistas</th><th>Toques</th><th>CTR</th></tr></thead>
        <tbody>${e.dias.slice().reverse().map((d) => `<tr><td>${d.dia}</td><td>${numBn(d.vistas)}</td><td>${numBn(d.clics)}</td><td>${pctBn(d.ctr)}</td></tr>`).join("")}</tbody></table></details>
      ${abHtml}
      ${b.tipo === "aliado" ? `<h3 class="bn-sec">Informe para el aliado</h3><div class="total">Un informe con la ficha del aliado y los resultados del periodo, listo para guardar como PDF y enviarlo.</div>
        <div class="fin-acc" style="margin-top:8px"><button class="btn pri" id="binf">Informe PDF</button></div>` : ""}
      <div class="bn-tip" id="btip" hidden></div>`, async () => {}, "Banners y aliados");
    $("#fg").hidden = true;
    c.querySelectorAll("[data-sd]").forEach((x) => (x.onclick = () => estadisticasBanner(id, Number(x.dataset.sd))));
    const tip = $("#btip");
    c.querySelectorAll(".bn-bar").forEach((x) => {
      x.onmouseenter = () => { tip.textContent = x.dataset.tip; tip.hidden = false; const r = x.getBoundingClientRect(), rc = c.getBoundingClientRect();
        tip.style.left = Math.min(rc.width - 220, Math.max(8, r.left - rc.left - 90)) + "px"; tip.style.top = (r.top - rc.top + c.scrollTop - 34) + "px"; };
      x.onmouseleave = () => (tip.hidden = true);
    });
    const inf = $("#binf"); if (inf) inf.onclick = () => informeBanner(e, dias);
  }
  // Informe del aliado: se arma en una ventana aparte y el navegador lo guarda como PDF (Imprimir → Guardar como PDF)
  function informeBanner(e, dias) {
    const b = e.banner, d0 = e.dias[0].dia, d1 = e.dias[e.dias.length - 1].dia;
    const fila = (k, v) => (v ? `<tr><th>${k}</th><td>${esc(v)}</td></tr>` : "");
    const max = Math.max(1, ...e.dias.map((d) => d.vistas));
    const barras = e.dias.map((d, i) => { const h = (d.vistas / max) * 120, w = 640 / e.dias.length;
      return `<rect x="${i * w + 1}" y="${130 - h}" width="${Math.max(1, w - 2)}" height="${h}" rx="2" fill="#21244D"><title>${d.dia}: ${d.vistas} vistas</title></rect>`; }).join("");
    const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Informe ${esc(b.aliado_empresa || b.titulo)} ${d0} a ${d1}</title>
      <style>body{font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#1d1f3a;margin:36px;font-size:13px}h1{font-size:22px;margin:0}h2{font-size:15px;margin:26px 0 8px;color:#21244D}
      .cab{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:3px solid #CFD72A;padding-bottom:12px}.marca{font-weight:900;font-size:18px;color:#21244D}.marca span{color:#8a8d00}
      table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #e3e4ee}th{color:#5b5e7a;font-weight:600;width:34%}
      .kpi{display:flex;gap:12px}.kpi div{flex:1;border:1px solid #e3e4ee;border-radius:12px;padding:12px}.kpi b{display:block;font-size:24px;color:#21244D}.kpi span{color:#5b5e7a}
      .pie{margin-top:30px;color:#8a8ca3;font-size:11px}.t td,.t th{width:auto;text-align:right}.t td:first-child,.t th:first-child{text-align:left}@media print{body{margin:18mm}button{display:none}}</style></head><body>
      <div class="cab"><div><div class="marca">AHA <span>HOME</span></div><h1>Informe de resultados del banner</h1><div>${esc(b.aliado_empresa || b.titulo)} · del ${d0} al ${d1} (${dias} días)</div></div>
        <button onclick="print()">Guardar como PDF</button></div>
      <h2>Ficha del aliado</h2><table>${fila("Empresa", b.aliado_empresa)}${fila("Contacto", b.aliado_contacto)}${fila("Teléfono", b.aliado_telefono)}${fila("Correo", b.aliado_correo)}
        ${fila("Contrato", b.contrato_desde || b.contrato_hasta ? `${b.contrato_desde || "—"} al ${b.contrato_hasta || "—"}` : "")}${b.aliado_monto_centavos ? fila("Monto de la campaña", usdBn(b.aliado_monto_centavos)) : ""}</table>
      <h2>Campaña</h2><table>${fila("Banner", b.titulo)}${fila("Texto", b.texto)}${fila("En la app", `${b.desde || "sin fecha de inicio"} al ${b.hasta || "sin fecha de fin"}`)}
        ${fila("Quién lo ve", [PARA_BN[b.para] || "Clientes", publicoBn(b)].filter(Boolean).join(" · "))}${fila("Botón", `${DEST_BN[b.destino] || "Página web"}${b.destino === "codigo" ? " · " + b.codigo : b.destino === "pantalla" ? "" : b.destino === "whatsapp" ? " · " + b.whatsapp : b.enlace ? " · " + b.enlace : ""}`)}</table>
      <h2>Resultados</h2><div class="kpi"><div><span>Vistas</span><b>${numBn(e.total.vistas)}</b></div><div><span>Toques</span><b>${numBn(e.total.clics)}</b></div><div><span>CTR</span><b>${pctBn(e.total.ctr)}</b></div>
        ${b.aliado_monto_centavos && e.total.clics ? `<div><span>Costo por toque</span><b>${usdBn(b.aliado_monto_centavos / e.total.clics)}</b></div>` : ""}</div>
      <h2>Vistas por día</h2><svg viewBox="0 0 640 140" width="100%" role="img" aria-label="Vistas por día">${barras}<line x1="0" y1="130.5" x2="640" y2="130.5" stroke="#c9cbdb"/></svg>
      ${e.ab ? `<h2>Prueba A/B</h2><table class="t"><tr><th>Versión</th><th>Vistas</th><th>Toques</th><th>CTR</th></tr>${["A", "B"].map((v) => `<tr><td>${v}${e.ganador === v ? " (ganadora)" : ""}</td><td>${numBn(e.ab[v].vistas)}</td><td>${numBn(e.ab[v].clics)}</td><td>${pctBn(e.ab[v].ctr)}</td></tr>`).join("")}</table>` : ""}
      <h2>Detalle por día</h2><table class="t"><tr><th>Día</th><th>Vistas</th><th>Toques</th><th>CTR</th></tr>${e.dias.filter((d) => d.vistas || d.clics).map((d) => `<tr><td>${d.dia}</td><td>${numBn(d.vistas)}</td><td>${numBn(d.clics)}</td><td>${pctBn(d.ctr)}</td></tr>`).join("") || '<tr><td colspan="4">Sin vistas en el periodo.</td></tr>'}</table>
      <div class="pie">Vistas: veces que el banner apareció en la pantalla de inicio de la app. Toques: veces que lo tocaron. CTR: toques por cada 100 vistas. Generado el ${new Date().toLocaleString("es-VE")} desde el panel de AHA HOME.</div>
      <script>setTimeout(()=>print(),400)<\/script></body></html>`;
    const w = window.open("", "_blank");
    if (!w) return alert("El navegador bloqueó la ventana del informe. Permite las ventanas emergentes para este panel.");
    w.document.write(html); w.document.close();
  }

  async function auditoria(main) {
    const [eq, act] = await Promise.all([api("/ceo/equipo"), api("/ceo/actividad?limite=200")]);
    main.innerHTML += `<div class="grid" style="grid-template-columns:1fr 2fr"><div class="card quieta"><div class="tit">Quién está dentro</div><div class="grande">${eq.en_linea} <span class="total">en línea de ${eq.total}</span></div>
      ${eq.equipo.map((p) => `<div class="fila" style="display:flex;gap:10px;padding:9px 0;border-bottom:1px solid var(--borde)"><span style="width:9px;height:9px;border-radius:5px;margin-top:6px;background:${p.en_linea ? "var(--verde)" : "var(--borde)"}"></span><span style="flex:1"><b>${esc(p.nombre)}</b> <span class="total">· ${esc(p.rol_texto)}</span><br><span class="total">${p.en_linea ? "En línea" : "Último acceso " + fmt("", p.ultimo_acceso)}${p.ultima_accion ? " · " + esc(p.ultima_accion) : ""}</span></span><span class="est pend">${p.acciones_hoy} hoy</span></div>`).join("")}</div>
      <div class="tabla"><div class="barra"><span style="flex:1;color:var(--suave)">Lo que hizo el equipo · ${act.length} acciones</span></div><table><thead><tr><th>Fecha</th><th>Quién</th><th>Rol</th><th>Acción</th><th>IP</th></tr></thead><tbody>${act.map((a) => `<tr><td>${fmt("", a.en)}</td><td class="nombre">${esc(a.quien)}</td><td>${esc(a.rol_texto)}</td><td style="${a.estado >= 400 ? "color:var(--rojo)" : ""}">${esc(a.accion)}</td><td>${esc(a.ip || "—")}</td></tr>`).join("")}</tbody></table></div></div>`;
  }

  // ---------- Negocio: tasa, tarifas y QR ----------
  const esSA = () => S.yo?.rol === "superadmin";
  const editaPrecios = () => esSA() && puedeHacer("precios"), editaTasa = () => esSA() && puedeHacer("tasa");
  // ---------- Asignaciones por aprobar (centro de control) ----------
  async function pagAsignaciones(main) {
    const [c, ruta] = await Promise.all([api("/supervisor/asignaciones"), api("/supervisor/en-camino")]);
    const caja = "width:100%;height:36px;border-radius:8px;border:1px solid var(--borde);background:var(--panel2);color:var(--texto);padding:0 10px";
    const ficha = (f) => (f ? `${esc(f.nombre)} <span class="total">· ${esc(f.tipo_perfil || "")} · ${esc(f.tienda)}</span>` : "—");
    const punto = (n) => `<span style="width:8px;height:8px;border-radius:50%;flex:none;background:${n === "falta" ? "#D64545" : "#E0A100"}"></span>`;
    const filas = c.pendientes.map((x) => `<tr><td class="nombre">${esc(x.codigo)}<div class="total">${esc(x.fecha)} ${esc(x.franja)} · ${esc(x.zona)}</div></td>
      <td>${esc(x.servicio)}<div class="total">${esc(x.direccion)}</div>${x.revision.map((a) => `<div style="font-size:12.5px;display:flex;gap:6px;align-items:baseline">${punto(a.nivel)}${esc(a.texto)}</div>`).join("")}</td>
      <td>${ficha(x.modo === "sugerir" ? x.sugerido : x.asignado)}${x.requiere_dos ? `<div><span class="est info">Van 2 personas</span></div>` : ""}</td>
      <td style="white-space:nowrap">${x.modo === "sugerir" ? `<button class="btn pri" data-ap="${x.orden_id}">Aprobar</button>` : `<button class="btn pri" data-vb="${x.orden_id}">Está bien</button>`}
        <button class="btn sec" data-co="${x.orden_id}">Elegir a otro</button></td></tr>`).join("");
    main.innerHTML += `<p class="total" style="margin-top:-6px">${c.activo ? `GOMO IA trabaja en modo <b>${esc(c.modo_texto)}</b>. Aquí apruebas lo que sugiere o corriges lo que asignó; cada corrección, con su motivo, le enseña.`
        : "<b>GOMO IA está apagada</b>: las órdenes se reparten solas con las reglas clásicas (guardia de la zona, menos trabajo y más cerca)."}</p>
      <div class="tabla"><div class="barra"><b style="flex:1">Por aprobar o revisar</b><span class="total">${c.pendientes.length}</span></div>
        <table><thead><tr><th>Orden</th><th>Servicio y revisión</th><th>Profesional</th><th></th></tr></thead><tbody>${filas || `<tr><td colspan="4" class="total">No hay nada pendiente.</td></tr>`}</tbody></table></div>
      <p class="error" id="ec"></p>
      <div class="tabla" style="margin-top:14px"><div class="barra"><b style="flex:1">Servicios de hoy: por salir, en camino y en la casa del cliente</b>
        <span class="total">${ruta.precision.porcentaje == null ? "Todavía sin viajes medidos" : `Llegan a tiempo: ${ruta.precision.porcentaje} % (meta ${ruta.precision.meta} %)`}</span></div>
        <table><thead><tr><th>Orden</th><th>Profesional</th><th>Llegada estimada</th><th>Vigilancia</th><th></th></tr></thead><tbody>
        ${ruta.ordenes.map((x) => { const l = x.llegada || {}, alerta = l.nivel === "alerta" || l.nivel === "atencion";
          return `<tr><td class="nombre">${esc(x.codigo)}<div class="total">${esc(x.franja)} · ${esc(x.zona)}</div></td><td>${x.tecnico ? esc(x.tecnico.nombre) : "—"}</td>
          <td>${l.eta_texto ? `<b>${esc(l.eta_texto)}</b><div class="total">${{ google: "con tráfico real (Google Maps)", aprendida: "aprendida de los viajes", base: "velocidad base de Caracas" }[l.fuente] || ""}</div>` : `<span class="total">${x.estado === "en_ruta" ? "calculando" : x.estado === "en_progreso" ? "ya llegó" : "por salir"}</span>`}</td>
          <td>${alerta ? `<span style="display:inline-flex;gap:6px;align-items:baseline"><span style="width:8px;height:8px;border-radius:50%;background:${l.nivel === "alerta" ? "#D64545" : "#E0A100"}"></span><b>${esc(l.texto)}</b></span>` : `<span class="total">${esc(l.texto || "Sin novedad")}</span>`}
            ${l.plan_b ? `<div class="total">Plan B: ${esc(l.plan_b.nombre)} · ${esc(l.plan_b.tienda)}</div>` : ""}</td>
          <td>${l.plan_b ? `<button class="btn sec" data-pb="${x.orden_id}">Usar plan B</button>` : ""}</td></tr>`; }).join("") || `<tr><td colspan="5" class="total">No hay servicios de hoy por salir ni en camino.</td></tr>`}</tbody></table></div>
      <div class="cmap" style="margin-top:14px"><div class="cmap-cab"><b>Caracas en vivo</b><span class="nuc-sua" id="vmap-info">toca un profesional para ver sus órdenes de hoy</span>
          <button class="btn sec" id="cmap-todo" type="button" style="padding:4px 10px;font-size:12px">Ver la Gran Caracas</button>
          <span class="cmap-ver" id="cmap-ver" aria-live="off"><i></i>Se actualiza cada 5 s</span></div>
        <div class="cmap-m" id="cmap" role="region" aria-label="Mapa de Caracas con los profesionales y las órdenes de hoy"></div>
        <div class="cmap-ley"><span><i class="mk g libre"></i>De guardia</span><span><i class="mk o"></i>Fuera de guardia</span><span><i class="mk g libre base"></i>Sin ubicación en vivo (punto de su parroquia)</span>
          <span><i class="ord ok"></i>Orden de hoy</span><span><i class="ord alerta"></i>Orden con alarma</span><span>★ Tienda</span><span><b style="color:#B8BF16">━━</b> En camino</span></div></div>`;
    mapaVentas().catch((x) => { const c = $("#cmap"); if (c) c.innerHTML = `<p class="nuc-sua" style="padding:14px">No se pudo cargar el mapa: ${esc(x.message)}</p>`; });
    main.querySelectorAll("[data-pb]").forEach((b) => (b.onclick = () => api(`/supervisor/ordenes/${b.dataset.pb}/plan-b`, { body: {} }).then(() => pintar()).catch((x) => ($("#ec").textContent = x.message))));
    const err = (x) => ($("#ec").textContent = x.message);
    main.querySelectorAll("[data-ap]").forEach((b) => (b.onclick = () => api(`/supervisor/ordenes/${b.dataset.ap}/aprobar`, { body: {} }).then(() => pintar()).catch(err)));
    main.querySelectorAll("[data-vb]").forEach((b) => (b.onclick = () => api(`/supervisor/ordenes/${b.dataset.vb}/visto-bueno`, { body: {} }).then(() => pintar()).catch(err)));
    main.querySelectorAll("[data-co]").forEach((b) => (b.onclick = () => {
      b.closest("td").innerHTML = `<input id="mt" placeholder="¿Por qué? (le enseña a GOMO IA)" style="${caja};margin-bottom:6px"><button class="btn pri" id="ok">Que el sistema elija otro</button>`;
      $("#ok").onclick = () => api(`/supervisor/ordenes/${b.dataset.co}/reasignar`, { body: { motivo: $("#mt").value } }).then(() => pintar()).catch(err);
    }));
  }

  // ---------- GOMO IA: solo el CEO, con su clave. ON/OFF, modo, aciertos y pesos ----------
  async function pagCerebro(main) {
    const cab = () => (S.llaveCerebro ? { "X-Cerebro": S.llaveCerebro } : {});
    const caja = "width:100%;height:42px;border-radius:10px;border:1px solid var(--borde);background:var(--panel2);color:var(--texto);padding:0 12px";
    let c = null;
    if (S.llaveCerebro) c = await api("/supervisor/cerebro", { headers: cab() }).catch(() => { S.llaveCerebro = null; return null; });
    if (!c) {
      const a = await api("/supervisor/cerebro/acceso");
      main.innerHTML += `<div class="card" style="max-width:440px;margin:30px auto;text-align:center">
        <div style="font-size:40px">🔒</div><div class="tit" style="margin:6px 0">${a.tiene_clave ? "Escribe tu clave de GOMO IA" : "Crea tu clave de GOMO IA"}</div>
        <p class="total">${a.tiene_clave ? "Solo el CEO entra aquí. Se cierra solo tras 15 minutos sin uso." : "Primera vez: elige una clave de al menos 6 caracteres. Solo tú la sabrás; no se la des a nadie."}</p>
        <form id="fc" style="display:grid;gap:8px;margin-top:10px"><input id="k1" type="password" autocomplete="off" placeholder="Clave" style="${caja}">
          ${a.tiene_clave ? "" : `<input id="k2" type="password" autocomplete="off" placeholder="Repite la clave" style="${caja}">`}
          <button class="btn pri" type="submit">${a.tiene_clave ? "Entrar" : "Crear clave y entrar"}</button></form><p class="error" id="ek"></p></div>`;
      $("#k1").focus();
      $("#fc").onsubmit = (ev) => {
        ev.preventDefault();
        const k = $("#k1").value;
        if (!a.tiene_clave && k !== $("#k2").value) { $("#ek").textContent = "Las dos claves no coinciden"; return; }
        api(a.tiene_clave ? "/supervisor/cerebro/abrir" : "/supervisor/cerebro/clave", { body: { clave: k } })
          .then((r) => { S.llaveCerebro = r.llave; pintar(); }).catch((x) => ($("#ek").textContent = x.message));
      };
      return;
    }
    const e = c.estadisticas, pct = e.porcentaje == null ? "—" : e.porcentaje + " %";
    main.innerHTML += `<div style="display:flex;gap:10px;align-items:center;margin:-6px 0 12px"><p class="total" style="flex:1;margin:0"><b>GOMO IA</b>, la inteligencia de GOMOTICA. Solo tú entras aquí. Desde aquí enciendes o apagas GOMO IA, eliges cómo trabaja y le enseñas.</p>
        <button class="btn sec" id="cc">🔒 Cerrar con clave</button></div>
      <div class="card" style="display:flex;gap:16px;align-items:center;margin-bottom:14px;min-height:0;border:2px solid ${c.activo ? "#1E8A4C" : "#D64545"}">
        <button id="onoff" role="switch" aria-checked="${c.activo}" aria-label="GOMO IA encendida o apagada" style="width:92px;height:46px;border-radius:999px;border:0;cursor:pointer;position:relative;flex:none;background:${c.activo ? "#1E8A4C" : "#8A8FA8"}">
          <span style="position:absolute;top:5px;${c.activo ? "right:5px" : "left:5px"};width:36px;height:36px;border-radius:50%;background:#fff"></span>
          <b style="position:absolute;top:13px;${c.activo ? "left:12px" : "right:10px"};color:#fff;font-size:14px">${c.activo ? "ON" : "OFF"}</b></button>
        <div style="flex:1"><b style="font-size:17px">${c.activo ? "GOMO IA encendida" : "GOMO IA apagada"}</b>
          <div class="total">${c.activo ? "Reparte las órdenes con su puntuación y su modo de trabajo." : "La app reparte sola con las reglas clásicas: guardia de la zona, quien tenga menos trabajo y quien esté más cerca. Sin puntuación ni IA."}</div></div>
        <input id="mo" placeholder="Motivo (opcional)" style="${caja};max-width:240px"></div>
      <div class="nuc" id="nuc"><div class="nuc-izq"><div class="nuc-esc"><canvas id="nuc-c" aria-label="Núcleo de GOMO IA: profesionales conectados en 3D; use la lista para elegir uno"></canvas><div id="nuc-etq"></div>
          <div class="nuc-ne" id="nuc-ne">GOMO IA<small>con Claude</small></div>
          <div class="nuc-ley"><span><i style="background:#CFD72A;box-shadow:0 0 8px #CFD72A"></i>De guardia (brilla)</span><span><i style="background:#3A3E66"></i>Fuera de guardia (apagado)</span><span><i style="background:#3DD68C"></i>Libre</span><span><i style="background:#F5B83D"></i>En camino</span><span><i style="background:#F2666A"></i>En servicio</span></div>
          <div class="nuc-aviso"><span id="nuc-msg" aria-live="polite">Cargando a los profesionales…</span></div></div>
        <div class="nuc-ctrl"><button class="btn pri" id="nuc-asig" type="button">Asignar una orden de prueba</button>
          <button class="btn sec" id="nuc-giro" type="button" aria-pressed="true">❚❚ Detener giro</button>
          <span class="nuc-sua">La orden de prueba no se crea ni avisa a nadie: sirve para ver si GOMO IA reparte equilibrado.</span></div></div>
        <div class="nuc-lado"><div class="nuc-card" id="nuc-ficha"><b>Ficha</b><p class="nuc-sua">Toca un profesional para ver su ficha y su puntaje.</p></div>
          <div class="nuc-card"><b>Profesionales <span class="nuc-sua" id="nuc-cuenta"></span></b><div class="nuc-lista" id="nuc-lista"></div></div></div></div>
      <div class="cmap"><div class="cmap-cab"><b>Caracas en vivo</b><span class="nuc-sua">los mismos profesionales del núcleo, en su ubicación · toca uno y se ilumina en los dos</span>
          <button class="btn sec" id="cmap-todo" type="button" style="padding:4px 10px;font-size:12px">Ver la Gran Caracas</button>
          <span class="cmap-ver" id="cmap-ver" aria-live="off"><i></i>GOMO IA verifica todo cada 5 s</span></div>
        <div class="cmap-m" id="cmap" role="region" aria-label="Mapa de Caracas con los profesionales y las órdenes de hoy"></div>
        <div class="cmap-ley"><span><i class="mk g libre"></i>De guardia</span><span><i class="mk o"></i>Fuera de guardia</span><span><i class="mk g libre base"></i>Sin ubicación en vivo (punto de su parroquia)</span>
          <span><i class="ord ok"></i>Orden de hoy</span><span><i class="ord alerta"></i>Orden con alarma</span><span>★ Tienda</span><span><b style="color:#B8BF16">━━</b> En camino</span></div></div>
      <div class="grid" style="grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:14px">
        <div class="card"><div class="tit">Aciertos · ${e.dias} días</div><div class="grande">${pct}</div><div class="total">meta ${e.meta} % · ${e.revisadas} revisadas</div></div>
        <div class="card"><div class="tit">Corregidas</div><div class="grande">${e.corregidas}</div><div class="total">${e.pendientes} por revisar</div></div>
        <div class="card"><div class="tit">Sin profesional</div><div class="grande">${e.sin_candidato}</div><div class="total">órdenes sin candidato</div></div>
        <div class="card"><div class="tit">Llegan a tiempo</div><div class="grande">${c.llegadas.porcentaje == null ? "—" : c.llegadas.porcentaje + " %"}</div><div class="total">meta ${c.llegadas.meta} % · ${c.llegadas.viajes} viajes${c.llegadas.error_promedio != null ? ` · error ±${c.llegadas.error_promedio} min` : ""}</div>
          <div class="total">${c.llegadas.google.activa ? `Google Maps: ${c.llegadas.google.usadas} de ${c.llegadas.google.tope} consultas este mes (2 por viaje: a los ${c.llegadas.google.minutos.join(" y ")} min)` : "Google Maps sin clave: usa lo aprendido"}</div></div></div>
      <div class="card" style="margin-bottom:14px;min-height:0"><b>${e.listo_para_subir ? "✓ " : ""}${esc(e.recomendacion)}</b>
        ${e.motivos_correccion.length ? `<div class="total" style="margin-top:8px">Por qué lo corrigen: ${e.motivos_correccion.map((m) => `${esc(m.motivo)} (${m.veces})`).join(" · ")}</div>` : ""}</div>
      <p class="error" id="ec"></p>
      <div class="grid" style="grid-template-columns:1fr 1.3fr;gap:12px;${c.activo ? "" : "opacity:.55"}">
        <div class="card"><div class="tit">Modo de trabajo</div>
          ${Object.entries(c.modos).map(([k, t]) => `<label style="display:flex;gap:8px;align-items:center;padding:6px 0"><input type="radio" name="modo" value="${k}" ${k === c.modo ? "checked" : ""}> ${esc(t)}</label>`).join("")}
          <button class="btn pri" id="gm" style="margin-top:8px">Cambiar modo</button></div>
        <div class="card"><div class="tit">Enseñar a GOMO IA: pesos de la decisión</div>
          ${Object.entries(c.pesos).map(([k, v]) => `<div style="display:grid;grid-template-columns:190px 1fr 44px;gap:10px;align-items:center;padding:4px 0"><span>${esc(c.pesos_texto[k])}</span>
            <input type="range" min="0" max="60" value="${v}" data-pk="${k}" aria-label="${esc(c.pesos_texto[k])}"><b data-pv="${k}">${v}</b></div>`).join("")}
          <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap"><button class="btn sec" id="sp">Probar con las órdenes de la semana</button><button class="btn pri" id="ap">Aplicar si mejora</button></div>
          <div id="rs" class="total" style="margin-top:10px">Antes de cambiar los pesos se prueban con las órdenes de los últimos 7 días. Solo se aplican si el resultado no empeora.</div></div></div>
      <div id="sup" style="margin-top:14px"><p class="total">GOMO IA está revisando los departamentos…</p></div>
      <div id="dot" style="margin-top:14px"><p class="total">Calculando cuánta gente hace falta…</p></div>
      <div id="apr" style="margin-top:14px"><p class="total">Cargando lo que GOMO IA va aprendiendo…</p></div>`;
    const err = (x) => { if (/clave/i.test(x.message)) { S.llaveCerebro = null; pintar(); } else $("#ec").textContent = x.message; };
    $("#cc").onclick = () => api("/supervisor/cerebro/cerrar", { body: {}, headers: cab() }).finally(() => { S.llaveCerebro = null; pintar(); });
    $("#onoff").onclick = () => api("/supervisor/cerebro/encendido", { method: "PUT", body: { activo: !c.activo, motivo: $("#mo").value }, headers: cab() }).then(() => pintar()).catch(err);
    const pesos = () => Object.fromEntries([...main.querySelectorAll("[data-pk]")].map((r) => [r.dataset.pk, Number(r.value)]));
    main.querySelectorAll("[data-pk]").forEach((r) => (r.oninput = () => (main.querySelector(`[data-pv="${r.dataset.pk}"]`).textContent = r.value)));
    const mostrar = (sim) => {
      const f = (x) => `${x.km_promedio} km de distancia promedio · desigualdad ${x.desigualdad} · ${x.sin_profesional} sin profesional`;
      $("#rs").innerHTML = `<b>${sim.mejora ? "✓" : "✕"} ${esc(sim.veredicto)}</b><div style="margin-top:6px">Ahora: ${f(sim.actual)}</div><div>Con los pesos nuevos: ${f(sim.nuevo)}</div><div>${sim.ordenes} órdenes probadas · cambian ${sim.cambian}</div>`;
    };
    $("#sp").onclick = () => api("/supervisor/cerebro/simular", { body: pesos(), headers: cab() }).then(mostrar).catch(err);
    $("#ap").onclick = () => api("/supervisor/cerebro/pesos", { method: "PUT", body: pesos(), headers: cab() }).then((r) => { mostrar(r.simulacion); setTimeout(pintar, 1500); }).catch(err);
    $("#gm").onclick = () => api("/supervisor/cerebro/modo", { method: "PUT", body: { modo: main.querySelector("[name=modo]:checked").value }, headers: cab() }).then(() => pintar()).catch(err);
    nucleo3d(cab, c.activo).catch((x) => ($("#nuc-msg").textContent = "No se pudo dibujar el núcleo 3D: " + x.message));
    aprendido(cab).catch((x) => ($("#apr").innerHTML = `<p class="error">${esc(x.message)}</p>`));
    dotacionCerebro(cab).catch((x) => ($("#dot").innerHTML = `<p class="error">${esc(x.message)}</p>`));
    supervisionDeptos(cab).catch((x) => ($("#sup").innerHTML = `<p class="error">${esc(x.message)}</p>`));
    chatCerebro();
  }

  // ---------- Supervisión de los departamentos (GOMO IA, solo el CEO) ----------
  async function supervisionDeptos(cab) {
    const r = await api("/supervisor/cerebro/supervision", { headers: cab() });
    const SEM = { bien: ["#1E8A4C", "Bien"], atencion: ["#B88A00", "Atención"], mal: ["#C23B3B", "Mal"] };
    $("#sup").innerHTML = `<div class="card" style="min-height:0;margin-bottom:12px"><b>GOMO IA supervisa los departamentos · ${esc(r.periodo)}</b>
        <div class="total">Toca un departamento para ver el análisis completo, o pregúntale en el chat: «¿cómo va finanzas hasta hoy?».</div></div>
      <div class="grid" style="grid-template-columns:repeat(3,1fr);gap:12px">${r.departamentos.map((d) => `<button type="button" class="card sup-d" data-dep="${d.clave}" style="text-align:left;cursor:pointer;border:2px solid ${SEM[d.nivel][0]};min-height:0">
        <div style="display:flex;gap:8px;align-items:center"><span style="width:12px;height:12px;border-radius:50%;background:${SEM[d.nivel][0]}"></span><b>${esc(d.nombre)}</b><span class="total" style="margin-left:auto">${SEM[d.nivel][1]}</span></div>
        <div class="total" style="margin-top:6px">${esc((d.mal[0] || d.atencion[0] || d.bien[0] || ""))}</div></button>`).join("")}</div>`;
    main_q("#sup").querySelectorAll("[data-dep]").forEach((b) => (b.onclick = () => abrirChat(`¿Cómo va ${{ finanzas: "finanzas", ventas: "ventas", profesionales: "los profesionales", control: "el centro de control", caja: "la caja", sistemas: "sistemas" }[b.dataset.dep]} hasta hoy?`)));
  }
  const main_q = (sel) => document.querySelector(sel);

  // ---------- Chat con GOMO IA (ventas y centro de control; en GOMO IA, el chat del CEO que supervisa todo) ----------
  let abrirChat = () => {};
  function chatCerebro() {
    const ceo = S.ruta === "cerebro" && !!S.llaveCerebro;
    const rutas = ["ventas", "asignaciones", "dotacion"], ya = $("#cc-btn");
    if (ya && ya.dataset.modo !== (ceo ? "ceo" : "ventas")) { ya.remove(); $("#cc-win")?.remove(); }
    if (!ceo && (!rutas.includes(S.ruta) || !puede("asignaciones"))) { $("#cc-btn")?.remove(); $("#cc-win")?.remove(); return; }
    if ($("#cc-btn")) return;
    const clave = ceo ? "ccHistCeo" : "ccHist";
    S[clave] = S[clave] || [{ de: "cerebro", t: ceo ? "Hola, soy GOMO IA. Supervisaré todos los departamentos por ti. Pregúntame, por ejemplo: «¿cómo va finanzas hasta hoy?» o «¿cómo vamos en todos los departamentos?»."
      : "Hola, soy GOMO IA. Pregúntame por guardias, órdenes, alarmas, zonas, personal o tiempos." }];
    const b = document.createElement("button"); b.id = "cc-btn"; b.type = "button"; b.className = "cc-btn"; b.dataset.modo = ceo ? "ceo" : "ventas";
    b.innerHTML = ceo ? "🤖 Hablar con GOMO IA" : "🤖 Preguntar a GOMO IA";
    document.body.appendChild(b);
    const ruta = ceo ? "/supervisor/cerebro/consultar" : "/supervisor/cerebro/preguntar";
    const cab = () => (ceo && S.llaveCerebro ? { "X-Cerebro": S.llaveCerebro } : {});
    const sug = ceo ? ["¿Cómo va finanzas hasta hoy?", "¿Cómo vamos en todos los departamentos?", "¿Cómo va ventas esta semana?", "¿Cómo van los profesionales?", "¿Cómo va la caja?"]
      : ["¿Quién está de guardia hoy?", "¿Hay alarmas?", "¿Cuánta gente necesito en Chacao?", "¿Quién está libre cerca de Catia?", "¿Está equilibrado el reparto?"];
    const pintarChat = () => {
      const w = $("#cc-win"); if (!w) return;
      w.querySelector(".cc-msgs").innerHTML = S[clave].map((m) => `<div class="cc-m ${m.de}">${esc(m.t)}</div>`).join("");
      w.querySelector(".cc-msgs").scrollTop = 1e6;
    };
    const abrir = () => {
      if ($("#cc-win")) return;
      const w = document.createElement("div"); w.id = "cc-win"; w.className = "cc-win"; w.setAttribute("role", "dialog"); w.setAttribute("aria-label", "Chat con GOMO IA");
      w.innerHTML = `<div class="cc-cab"><b>🤖 GOMO IA</b><span class="total">${ceo ? "supervisa todos los departamentos · solo tú" : "responde con los datos del sistema"}</span><span class="cc-motor" id="cc-motor"></span><button type="button" class="cc-x" aria-label="Cerrar">✕</button></div>
        <div class="cc-msgs" aria-live="polite"></div><div class="cc-sug">${sug.map((x) => `<button type="button">${esc(x)}</button>`).join("")}</div>
        <form class="cc-f"><input id="cc-in" placeholder="Escribe tu pregunta…" autocomplete="off" maxlength="500"><button class="btn pri" type="submit">Enviar</button></form>`;
      document.body.appendChild(w); pintarChat(); $("#cc-in").focus();
      api("/supervisor/cerebro/motor", { headers: cab() }).then((m) => { const e = $("#cc-motor"); if (!e) return;
        e.className = "cc-motor " + (m.claude ? "si" : "no"); e.textContent = m.claude ? "● Con Claude" : "Modo básico";
        const H0 = S[clave][0]; if (m.claude && H0 && H0.de === "cerebro" && S[clave].length === 1 && !H0.claude) { H0.claude = true; H0.t = ceo ? "Hola, soy GOMO IA, ahora con Claude. Pregúntame lo que necesites de cualquier departamento: lo reviso en los datos del sistema. Solo consulto; no cambio nada." : "Hola, soy GOMO IA, ahora con Claude. Pregúntame lo que necesites de órdenes, guardias, profesionales, zonas o tiempos, con tus palabras. Solo consulto; no cambio nada."; pintarChat(); }
        e.title = m.claude ? `Responde cualquier pregunta con los datos del sistema (solo consulta). Hoy: ${m.usadas_hoy} de ${m.tope_dia} preguntas.` : "Responde por palabras clave. Se conecta a Claude cuando la llave está guardada en AHASERVER."; }).catch(() => {});
      w.querySelector(".cc-x").onclick = () => w.remove();
      const enviar = async (texto) => {
        if (!texto.trim()) return;
        const H = S[clave];
        const historial = H.filter((m) => m.de === "yo" || m.de === "cerebro").slice(-10).map((m) => ({ de: m.de, t: String(m.t).slice(0, 4000) }));
        H.push({ de: "yo", t: texto }); H.push({ de: "cerebro pensando", t: "Revisando…" }); pintarChat();
        try { const r = await api(ruta, { body: { texto, historial }, headers: cab() }); H.pop(); H.push({ de: "cerebro", t: r.respuesta }); }
        catch (x) { H.pop(); H.push({ de: "cerebro", t: "No pude responder: " + x.message }); }
        pintarChat();
      };
      w._enviar = enviar;
      w.querySelector(".cc-f").onsubmit = (ev) => { ev.preventDefault(); const i = $("#cc-in"); const t = i.value; i.value = ""; enviar(t); };
      w.querySelectorAll(".cc-sug button").forEach((x) => (x.onclick = () => enviar(x.textContent)));
    };
    b.onclick = () => ($("#cc-win") ? $("#cc-win").remove() : abrir());
    abrirChat = (pregunta) => { abrir(); const w = $("#cc-win"); if (w && pregunta) w._enviar(pregunta); };
  }

  // ---------- Ventas: métricas por zona de Caracas y la calculadora de personal ----------
  async function pagDotacion(main) {
    const z = await api("/supervisor/dotacion/zonas");
    const fila = (x) => `<tr><td class="nombre">${esc(x.nombre)}${x.equipo_propio === false ? `<div class="total">sin equipo propio: la cubre la guardia de la tienda</div>` : ""}</td>
      <td>${x.ordenes}</td><td><span class="nuc-bar" style="display:inline-block;width:90px;vertical-align:middle"><i style="width:${x.porcentaje}%"></i></span> ${x.porcentaje} %</td>
      <td>${x.por_dia}</td><td>${x.pico}</td><td>${x.km_a_la_tienda == null ? "—" : x.km_a_la_tienda + " km"}</td><td><b>${x.de_guardia_normal}</b> · pico ${x.de_guardia_pico}</td></tr>`;
    const tabla = (t, filas) => `<div class="tabla"><div class="barra"><b style="flex:1">${t}</b></div><table><thead><tr><th>Lugar</th><th>Órdenes</th><th>Del total</th><th>Por día</th><th>Día pico</th><th>Distancia a la tienda</th><th>De guardia necesarios</th></tr></thead>
      <tbody>${filas.map(fila).join("")}</tbody></table></div>`;
    main.innerHTML += `<p class="total" style="margin-top:-6px">De dónde salen las órdenes de los clientes de ${esc(z.tienda)} en los últimos ${z.dias} días (${z.ordenes} órdenes en ${z.dias_con_ordenes} días) y cuánta gente hace falta para atender cada zona. Cada profesional rinde unas ${z.rinde_por_dia} órdenes al día.</p>
      <div style="display:grid;gap:12px;margin-bottom:14px">${tabla("Por zona", z.zonas)}${tabla("Por municipio", z.municipios)}</div>
      <p class="total">${esc(z.nota)}</p>
      <div id="dotv" style="margin-top:12px"><p class="total">Calculando…</p></div>`;
    await dotacionUI("#dotv", "/supervisor/dotacion", () => ({}));
  }

  // ---------- ¿Cuánta gente necesito? (dotación calculada con la base de datos de GOMO IA) ----------
  function dotacionCerebro(cab, valores) { return dotacionUI("#dot", "/supervisor/cerebro/dotacion", cab, valores); }
  async function dotacionUI(raiz, ruta, cab, valores) {
    const sel = valores?.sel || "";
    const filtro = sel.startsWith("z:") ? `zona=${encodeURIComponent(sel.slice(2))}` : sel.startsWith("m:") ? `municipio=${encodeURIComponent(sel.slice(2))}` : "";
    const qs = [valores && valores.n != null ? `ordenes_normal=${valores.n}&ordenes_pico=${valores.p}&margen=${valores.m}` : "", filtro].filter(Boolean).join("&");
    const r = await api(ruta + (qs ? "?" + qs : ""), { headers: cab() });
    const E = r.entradas, F = { datos: "de sus datos", escrito: "escrito por ti", falta: "sin datos todavía", aprendido: "aprendido", arranque: "valor de arranque" };
    const caja = "width:90px;height:36px;border-radius:8px;border:1px solid var(--borde);background:var(--panel2);color:var(--texto);padding:0 10px";
    const col = (t, d) => `<div class="card" style="min-height:0"><div class="tit">${t}</div><div class="grande">${d.equipo_total}</div>
        <div class="total">personas en total · <b>${d.de_guardia}</b> de guardia cada día (grupos A, B y C) + <b>${d.reten}</b> de retén</div>
        <div class="nuc-chips" style="margin-top:8px"><span>${d.mixtos} mixtos</span><span>${d.conductores} conductores</span><span>${d.instaladores} instaladores</span><span>${d.ayudantes} ayudantes por día</span></div></div>`;
    const TX = { traslado: "Traslado", instalacion: "Instalación", traslado_instalacion: "Traslado e instalación" };
    const act = r.actual, fal = r.faltan_para_pico;
    const OPC = [["", "Toda Caracas"], ["z:Oeste", "Zona Oeste"], ["z:Central", "Zona Centro"], ["z:Este", "Zona Este"],
      ["m:Libertador", "Libertador"], ["m:Chacao", "Chacao"], ["m:Baruta", "Baruta"], ["m:Sucre", "Sucre"], ["m:El Hatillo", "El Hatillo"],
      ["m:La Guaira (Vargas)", "La Guaira (Vargas)"], ["m:Plaza (Guarenas)", "Plaza (Guarenas)"], ["m:Zamora (Guatire)", "Zamora (Guatire)"],
      ["m:Los Salias", "Los Salias"], ["m:Carrizal", "Carrizal"], ["m:Guaicaipuro (Los Teques)", "Guaicaipuro (Los Teques)"]];
    $(raiz).innerHTML = `<div class="card" style="min-height:0;margin-bottom:12px"><b>¿Cuánta gente necesito? · ${esc(r.seleccion)} · clientes de ${esc(r.tienda)}</b>
        <div class="total" style="margin-top:4px">GOMO IA lo calcula con su base de datos. Elige una zona o un municipio, o escribe las órdenes por día que esperas.</div>
        <form id="dotf" style="display:flex;flex-wrap:wrap;gap:10px;align-items:end;margin-top:10px">
          <label class="total">Zona de Caracas<br><select id="dz" style="${caja};width:170px">${OPC.map(([k, t]) => `<option value="${k}" ${k === sel ? "selected" : ""}>${t}</option>`).join("")}</select></label>
          <label class="total">Órdenes en un día normal<br><input id="dn" type="number" min="0" max="500" step="1" value="${E.ordenes_normal.valor}" style="${caja}"></label>
          <label class="total">En un día pico<br><input id="dp" type="number" min="0" max="500" step="1" value="${E.ordenes_pico.valor}" style="${caja}"></label>
          <label class="total">Margen %<br><input id="dm" type="number" min="0" max="100" step="5" value="${E.margen}" style="${caja}"></label>
          <button class="btn pri" type="submit">Calcular</button><button class="btn sec" type="button" id="dr">Usar sus datos</button></form>
        <div class="total" style="margin-top:8px">Normal: ${esc(F[E.ordenes_normal.fuente])} · pico: ${esc(F[E.ordenes_pico.fuente])} (${E.dias_con_ordenes} días con órdenes) ·
          cada orden ocupa <b>${r.minutos_por_orden} min</b> (servicio + ${E.viaje.min} min de viaje, ${esc(F[E.viaje.fuente])} + ${E.retiro_tienda} min de retiro en la tienda) ·
          cada profesional rinde <b>${r.rinde_por_dia} órdenes</b> en ${E.jornada / 60} h (máximo ${E.tope_diario})</div>
        <div class="total">Mezcla: ${Object.entries(E.mezcla).map(([k, v]) => `${TX[k]} ${v} %`).join(" · ")} (${esc(F[E.mezcla_fuente] || E.mezcla_fuente)}) · 2 personas: ${E.dos_personas} % ·
          duraciones: ${Object.entries(E.duracion).map(([k, v]) => `${TX[k]} ${v.min} min (${esc(F[v.fuente])})`).join(" · ")}</div></div>
      <div class="grid" style="grid-template-columns:1fr 1fr 1.2fr;gap:12px">${col(`Día normal · ${E.ordenes_normal.valor} órdenes`, r.normal)}${col(`Día pico · ${E.ordenes_pico.valor} órdenes`, r.pico)}
        <div class="tabla"><div class="barra"><b style="flex:1">Equipo actual por grupo</b><span class="total">hoy alcanza para ~${r.hoy_alcanza_para} órdenes/día</span></div>
          <table><thead><tr><th>Grupo</th><th>Tiene</th><th>Le falta para un día pico</th></tr></thead><tbody>
          ${["A", "B", "C"].map((g) => `<tr><td class="nombre">Grupo ${g}</td><td>${act[g].total} <span class="total">(${act[g].mixtos} mixtos, ${act[g].conductores} cond., ${act[g].instaladores} inst., ${act[g].ayudantes} ayud.)</span></td>
            <td>${fal[g].profesionales || fal[g].ayudantes ? `<b>${fal[g].profesionales} profesional(es)</b>${fal[g].ayudantes ? ` y ${fal[g].ayudantes} ayudante(s)` : ""}` : `<span class="est ok">Completo</span>`}</td></tr>`).join("")}
          <tr><td class="nombre">Retén</td><td>${act.RETEN.total}</td><td>${act.RETEN.total >= r.pico.reten ? `<span class="est ok">Completo</span>` : `<b>${r.pico.reten - act.RETEN.total}</b>`}</td></tr></tbody></table></div></div>`;
    const fallo = (x) => $(raiz).insertAdjacentHTML("beforeend", `<p class="error">${esc(x.message)}</p>`);
    $("#dotf").onsubmit = (ev) => { ev.preventDefault(); dotacionUI(raiz, ruta, cab, { sel: $("#dz").value, n: Number($("#dn").value) || 0, p: Number($("#dp").value) || 0, m: Number($("#dm").value) || 0 }).catch(fallo); };
    $("#dz").onchange = () => dotacionUI(raiz, ruta, cab, { sel: $("#dz").value }).catch(fallo);  // al cambiar de zona, usa los datos de esa zona
    $("#dr").onclick = () => dotacionUI(raiz, ruta, cab, { sel: $("#dz").value }).catch(fallo);
  }

  // ---------- Lo que GOMO IA aprende en el camino: llegadas, cierres y tiempos ----------
  async function aprendido(cab) {
    const e = await api("/supervisor/cerebro/tiempos?dias=90", { headers: cab() });
    const usa = (u) => (u === "aprendida" ? `<span class="est ok">Aprendido</span>` : `<span class="est neutro">${u === "base" ? "Velocidad base" : "Valor de arranque"}</span>`);
    const min = (x) => (x == null ? "—" : `${x} min`);
    const L = e.llegadas, pc = L.total ? Math.round((L.detectadas * 100) / L.total) : null;
    $("#apr").innerHTML = `<div class="card" style="min-height:0;margin-bottom:12px"><b>Lo que GOMO IA va aprendiendo · últimos ${e.dias} días</b>
        <div class="total" style="margin-top:4px">Detecta la llegada por la ubicación y el cierre de cada servicio, y con eso calcula sus propios tiempos. Con 5 casos de un tipo deja los valores de arranque y usa lo aprendido.</div>
        <div class="total" style="margin-top:6px">Llegadas registradas: <b>${L.total}</b>${pc != null ? ` · ${pc} % detectadas solas por la ubicación (${L.detectadas}) y ${L.a_mano} marcadas a mano` : ""}${e.precision.porcentaje != null ? ` · llegan a tiempo el <b>${e.precision.porcentaje} %</b>` : ""}</div></div>
      <div class="grid" style="grid-template-columns:1fr 1fr;gap:12px">
        <div class="tabla"><div class="barra"><b style="flex:1">Duración del servicio en la casa del cliente</b></div>
          <table><thead><tr><th>Servicio</th><th>Casos</th><th>Normal</th><th>Rápido · lento</th><th></th></tr></thead><tbody>
          ${e.servicios.map((x) => `<tr><td class="nombre">${esc(x.texto)}${x.piso_alto_sin_ascensor ? `<div class="total">piso alto sin ascensor: ${x.piso_alto_sin_ascensor} min</div>` : ""}</td><td>${x.n}</td>
            <td><b>${x.normal} min</b>${x.usa !== "aprendida" ? `<div class="total">arranque: ${x.arranque} min</div>` : ""}</td><td>${x.n ? `${min(x.rapido)} · ${min(x.lento)}` : "—"}</td><td>${usa(x.usa)}</td></tr>`).join("")}</tbody></table></div>
        <div class="tabla"><div class="barra"><b style="flex:1">Viajes hacia el cliente</b></div>
          <table><thead><tr><th>Zona y horario</th><th>Viajes</th><th>Tiempo normal</th><th>Velocidad</th><th>A tiempo</th></tr></thead><tbody>
          ${e.viajes.map((x) => `<tr><td class="nombre">${esc(x.zona)}<div class="total">${esc(x.tramo)}</div></td><td>${x.n}</td><td>${min(x.mediana)}</td>
            <td>${x.velocidad ? `${x.velocidad} km/h` : "—"} ${usa(x.usa)}</td><td>${x.a_tiempo} %</td></tr>`).join("") || `<tr><td colspan="5" class="total">Todavía no hay viajes registrados: se llena solo con cada servicio.</td></tr>`}</tbody></table></div></div>
      ${e.profesionales.length ? `<div class="tabla" style="margin-top:12px"><div class="barra"><b style="flex:1">Ritmo de cada profesional</b><span class="total">100 = el tiempo normal · menos es más rápido</span></div>
        <table><thead><tr><th>Profesional</th><th>Servicios</th><th>Ritmo</th></tr></thead><tbody>
        ${e.profesionales.map((x) => `<tr><td class="nombre">${esc(x.nombre)}</td><td>${x.servicios}</td><td><b>${x.ritmo}</b> <span class="total">${x.ritmo <= 90 ? "más rápido" : x.ritmo >= 115 ? "más lento" : "normal"}</span></td></tr>`).join("")}</tbody></table></div>` : ""}`;
  }

  // ---------- Núcleo 3D: GOMO IA con Claude al centro; los profesionales en la circunferencia ----------
  // Cada alta nueva se agrega sola (se consulta cada 30 s). Brillan los de guardia activa; los demás quedan apagados.
  // Mapa de ventas y del centro de control: el mismo de GOMO IA, sin los puntajes de GOMO IA
  async function mapaVentas() {
    let red = null, ultima = 0;
    const mapa = await mapaCaracas((id) => {
      mapa.marcar(id); mapa.enfocar(id);
      const d = red && red.profesionales.find((x) => x.id === id), os = red ? red.ordenes.filter((o) => o.tecnico_id === id) : [];
      const va = os.find((o) => o.camino && o.camino.ruta && o.camino.ruta.va_por);
      if (d) $("#vmap-info").textContent = `${d.nombre} · ${d.de_guardia ? "de guardia" : "fuera de guardia"} · ${d.donde === "vivo" ? "ubicación en vivo" : "punto de su parroquia"} · ${os.length ? os.map((o) => `${o.codigo} (${o.estado_texto}${o.eta ? `, llega ${o.eta}` : ""})`).join(", ") : "sin órdenes hoy"}${va ? ` · va por ${va.camino.ruta.va_por}` : ""}`;
    });
    $("#cmap-todo").onclick = () => mapa.todo();
    const cargar = async () => { red = await api("/supervisor/mapa-vivo"); mapa.pintar(red); ultima = Date.now(); };
    await cargar();
    const caja = $("#cmap"), vivo = () => document.body.contains(caja);  // al salir de la pantalla se detiene
    const reloj = setInterval(() => (vivo() ? cargar().catch(() => {}) : clearInterval(reloj)), 5000);
    const tic = setInterval(() => { const v = $("#cmap-ver"); if (!vivo() || !v) return clearInterval(tic); const s = Math.round((Date.now() - ultima) / 1000);
      v.innerHTML = `<i class="${s < 2 ? "late" : ""}"></i>Se actualiza cada 5 s · última hace ${s} s`; }, 1000);
  }

  // ---------- Mapa de Caracas en vivo (Leaflet), sincronizado con el núcleo 3D ----------
  function cargarLeaflet() {
    if (window.L) return Promise.resolve();
    const css = document.createElement("link"); css.rel = "stylesheet"; css.href = window.AHA_LEAFLET_CSS || "/panel/leaflet.css"; document.head.appendChild(css);
    return new Promise((ok, mal) => { const sc = document.createElement("script"); sc.src = window.AHA_LEAFLET_JS || "/panel/leaflet.js"; sc.onload = ok; sc.onerror = () => mal(new Error("falta la librería del mapa")); document.head.appendChild(sc); });
  }
  // Mapa base: el del servidor de mapas (en vivo) o, en el enlace de prueba, imágenes guardadas (una amplia y una detallada)
  function baseMapa(L, m) {
    if (window.AHA_MAPA_BASE) {
      // Cada imagen se ve en su rango de zoom (amplia de lejos, detallada de cerca), como las capas de un mapa real
      const capas = (Array.isArray(window.AHA_MAPA_BASE) ? window.AHA_MAPA_BASE : [{ img: window.AHA_MAPA_BASE, lim: [[10.40, -67.09], [10.54, -66.715]] }])
        .map((x, i) => ({ x, capa: L.imageOverlay(x.img, x.lim, i ? {} : { attribution: "Mapa © colaboradores de OpenStreetMap" }) }));
      const ver = () => {
        const z = m.getZoom();
        capas.forEach(({ x, capa }) => { const si = z >= (x.zmin ?? 0) && z <= (x.zmax ?? 99); if (si && !m.hasLayer(capa)) capa.addTo(m); if (!si && m.hasLayer(capa)) m.removeLayer(capa); });
        capas.forEach(({ capa }) => { if (m.hasLayer(capa)) capa.bringToFront(); });  // la más detallada queda arriba
      };
      m.on("zoomend", ver); ver();
    }
    else L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© colaboradores de OpenStreetMap" }).addTo(m);
  }
  // Demarcación de los municipios de la Gran Caracas, con su color y su nombre
  const COLOR_LIM = { Libertador: "#3557E0", Chacao: "#D2347E", Baruta: "#16935A", Sucre: "#E07A10", "El Hatillo": "#7C4BD8", "La Guaira (Vargas)": "#0E8FA8",
    "Plaza (Guarenas)": "#B5651D", "Zamora (Guatire)": "#8A6F00", "Los Salias": "#5E8C31", Carrizal: "#A23B72", "Guaicaipuro (Los Teques)": "#4A5A8C" };
  let _limites = null;
  async function limitesCaracas(L, m) {
    try {
      _limites = _limites || await fetch(window.AHA_LIMITES || "/panel/caracas.geojson").then((r) => r.json());
      const capa = L.geoJSON(_limites, {
        style: (f) => ({ color: COLOR_LIM[f.properties.municipio] || "#21244D", weight: f.properties.distrito ? 2.6 : 1.8, opacity: 0.95,
          fillColor: COLOR_LIM[f.properties.municipio] || "#21244D", fillOpacity: f.properties.distrito ? 0.07 : 0.04, dashArray: f.properties.distrito ? null : "6 5" }),
        interactive: false,
      }).addTo(m);
      _limites.features.forEach((f) => { if (f.properties.centro) L.tooltip({ permanent: true, direction: "center", className: "lbl-muni", interactive: false })
        .setLatLng(f.properties.centro).setContent(esc(f.properties.municipio)).addTo(m); });
      m.attributionControl.addAttribution(esc(_limites.fuente || "Límites: geoBoundaries"));
      return capa.getBounds();
    } catch (e) { return null; }
  }
  async function mapaCaracas(alElegir) {
    await cargarLeaflet();
    const L = window.L, caja = $("#cmap"), lim = [[10.40, -67.09], [10.54, -66.715]];
    // Mapa normal (calles claras, nítidas): se acerca y aleja con la rueda, con dos toques o pellizcando, y se arrastra.
    // El zoom va en pasos enteros para que las calles no se vean borrosas.
    const m = L.map(caja, { zoomControl: true, attributionControl: true, scrollWheelZoom: true, doubleClickZoom: true, touchZoom: true,
      dragging: true, wheelPxPerZoomLevel: 120, zoomSnap: 1, zoomDelta: 1, minZoom: 9, maxZoom: window.AHA_MAPA_BASE ? 17 : 19 }).fitBounds(lim);
    baseMapa(L, m);
    const gran = await limitesCaracas(L, m);
    const capaOrd = L.layerGroup().addTo(m), pros = new Map();
    let tiendas = false, sel = null;
    const icono = (d) => L.divIcon({ className: "", iconSize: [22, 22], iconAnchor: [11, 11],
      html: `<span class="mk ${d.de_guardia ? "g" : "o"} ${d.estado} ${d.donde}${sel === d.id ? " sel" : ""}"></span>` });
    const api_ = {
      pintar(red) {
        if (!tiendas) { red.tiendas.forEach((t) => L.marker([t.lat, t.lng], { icon: L.divIcon({ className: "", iconSize: [24, 24], iconAnchor: [12, 12], html: '<span class="mk-tienda">★</span>' }) }).bindTooltip(esc(t.nombre)).addTo(m)); tiendas = true; }
        const vistos = new Set();
        red.profesionales.forEach((d) => {
          if (d.lat == null) return; vistos.add(d.id);
          let x = pros.get(d.id);
          if (!x) { x = { mk: L.marker([d.lat, d.lng], { icon: icono(d), zIndexOffset: d.de_guardia ? 500 : 0 }).addTo(m) }; x.mk.on("click", () => alElegir(d.id)); pros.set(d.id, x); }
          x.d = d; x.mk.setLatLng([d.lat, d.lng]); x.mk.setIcon(icono(d)); x.mk.setZIndexOffset(sel === d.id ? 1000 : d.de_guardia ? 500 : 0);
          x.mk.bindTooltip(`<b>${esc(d.nombre)}</b><br>${d.de_guardia ? "De guardia" : "Fuera de guardia"} · ${d.donde === "vivo" ? "ubicación en vivo" : "punto de su parroquia"}`, { direction: "top", offset: [0, -10] });
        });
        [...pros.keys()].forEach((id) => { if (!vistos.has(id)) { m.removeLayer(pros.get(id).mk); pros.delete(id); } });
        capaOrd.clearLayers();
        red.ordenes.forEach((o) => {
          const nivel = o.nivel === "alerta" ? "alerta" : o.nivel === "atencion" ? "atencion" : "ok";
          L.marker([o.lat, o.lng], { icon: L.divIcon({ className: "", iconSize: [16, 16], iconAnchor: [8, 8], html: `<span class="ord ${nivel}"></span>` }) })
            .bindTooltip(`<b>${esc(o.codigo)}</b> · ${esc(o.estado_texto)}<br>${esc(o.franja)}${o.eta ? ` · llega ${esc(o.eta)}` : ""}${o.alerta ? `<br>⚠ ${esc(o.alerta)}` : ""}${o.sugerida ? "<br>Sugerida, por aprobar" : ""}`).addTo(capaOrd);
          const p = o.tecnico_id && pros.get(o.tecnico_id);
          const c = o.camino, tenue = sel && sel !== o.tecnico_id;
          if (c && (c.recorrido.length > 1 || c.ruta)) {
            // Traslado en camino: lo que ya recorrió (azul marino) y la ruta por calles que le falta (verde lima)
            if (c.recorrido.length > 1) L.polyline(c.recorrido, { color: "#21244D", weight: 5, opacity: tenue ? 0.2 : 0.85, lineJoin: "round" }).addTo(capaOrd);
            if (c.ruta) {
              L.polyline(c.ruta.geometria, { color: "#21244D", weight: 9, opacity: tenue ? 0.1 : 0.55, lineJoin: "round" }).addTo(capaOrd);
              L.polyline(c.ruta.geometria, { color: "#CFD72A", weight: 5.5, opacity: tenue ? 0.25 : 1, lineJoin: "round", dashArray: "1 9", lineCap: "round" }).addTo(capaOrd);
              L.polyline(c.ruta.geometria, { color: "#CFD72A", weight: 4, opacity: tenue ? 0.2 : 0.75, lineJoin: "round" }).addTo(capaOrd);
            } else if (p) L.polyline([p.mk.getLatLng(), [o.lat, o.lng]], { color: "#CFD72A", weight: 3.5, opacity: tenue ? 0.15 : 0.9 }).addTo(capaOrd);
            if (c.desde && c.ruta && c.ruta.va_por) {
              const txt = `<b>${esc(c.tecnico)}</b> va por <b>${esc(c.ruta.va_por)}</b>${c.ruta.luego.length ? `<br>luego: ${c.ruta.luego.map(esc).join(" → ")}` : ""}<br>faltan ${c.ruta.km} km · unos ${c.ruta.min} min`;
              L.tooltip({ permanent: m.getZoom() >= 13 || sel === o.tecnico_id, direction: "right", offset: [14, 0], className: "lbl-ruta", interactive: false })
                .setLatLng(c.desde).setContent(txt).addTo(capaOrd);
            }
          } else if (p && ["tecnico_asignado", "cita_confirmada", "en_ruta", "solicitud_enviada"].includes(o.estado)) {
            L.polyline([p.mk.getLatLng(), [o.lat, o.lng]], { color: "#8A8FB8", weight: 2, dashArray: "4 6", opacity: tenue ? 0.15 : 0.9 }).addTo(capaOrd);
          }
        });
      },
      marcar(id) { sel = id; pros.forEach((x) => { x.mk.setIcon(icono(x.d)); x.mk.setZIndexOffset(sel === x.d.id ? 1000 : x.d.de_guardia ? 500 : 0); }); },
      enfocar(id) { const x = pros.get(id); if (x) m.setView(x.mk.getLatLng(), Math.max(m.getZoom(), 14), { animate: true }); },
      todo() { m.fitBounds(gran || lim); },
      prueba(lat, lng, id) {  // orden de prueba: marca que late y línea a quien elige GOMO IA (se borra sola)
        if (this._p) this._p.forEach((x) => m.removeLayer(x));
        const mk = L.marker([lat, lng], { icon: L.divIcon({ className: "", iconSize: [26, 26], iconAnchor: [13, 13], html: '<span class="ord-prueba">?</span>' }), zIndexOffset: 2000 }).bindTooltip("Orden de prueba").addTo(m);
        this._p = [mk];
        const x = id && pros.get(id);
        if (x) this._p.push(L.polyline([x.mk.getLatLng(), [lat, lng]], { color: "#F2A65A", weight: 4, dashArray: "8 8" }).addTo(m));
        m.setView([lat, lng], Math.max(m.getZoom(), 13), { animate: true });
        clearTimeout(this._t); this._t = setTimeout(() => (this._p || []).forEach((y) => m.removeLayer(y)), 30000);
      },
    };
    new ResizeObserver(() => m.invalidateSize()).observe(caja);
    let ultimaRed = null;
    const pintarOrig = api_.pintar;
    api_.pintar = (red) => { ultimaRed = red; pintarOrig(red); };
    m.on("zoomend", () => { if (ultimaRed) pintarOrig(ultimaRed); });
    return api_;
  }

  function cargarThree() {
    if (window.THREE) return Promise.resolve();
    return new Promise((ok, mal) => { const sc = document.createElement("script"); sc.src = "/panel/three.min.js"; sc.onload = ok; sc.onerror = () => mal(new Error("falta la librería 3D")); document.head.appendChild(sc); });
  }
  async function nucleo3d(cab, activo) {
    await cargarThree();
    const T = window.THREE, cv = $("#nuc-c"), caja = cv.parentElement, reducir = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const COL = { libre: 0x3DD68C, camino: 0xF5B83D, servicio: 0xF2666A, apagada: 0x8A8FB8 }, APAG = 0x3A3E66;
    const EST = { libre: "Libre", camino: "En camino", servicio: "En servicio", apagada: "Sin ubicación al día" };
    const NOM = { tiempo: "Tiempo de llegada", equidad: "Reparto justo", calidad: "Calificación", ruta: "Cercanía a su zona", experiencia: "Experiencia" };
    const r = new T.WebGLRenderer({ canvas: cv, antialias: true, alpha: true }); r.setPixelRatio(Math.min(2, devicePixelRatio || 1));
    const esc_ = new T.Scene(), cam = new T.PerspectiveCamera(45, 1, 0.1, 200);
    esc_.add(new T.AmbientLight(0x9AA0E0, 0.6));
    const luzL = new T.PointLight(0xCFD72A, activo ? 2.2 : 0.4, 30); esc_.add(luzL);
    const luzC = new T.PointLight(0xF2A65A, activo ? 1.4 : 0, 20); luzC.position.set(0, 1.5, 0); esc_.add(luzC);
    const dl = new T.DirectionalLight(0xffffff, 0.5); dl.position.set(5, 10, 8); esc_.add(dl);
    const mundo = new T.Group(); esc_.add(mundo);
    const nucleo = new T.Group(); esc_.add(nucleo);
    const cerebroM = new T.Mesh(new T.IcosahedronGeometry(1.9, 2), new T.MeshStandardMaterial({ color: activo ? 0xCFD72A : 0x5B6088, emissive: activo ? 0x4A4E08 : 0x111322, transparent: true, opacity: 0.28 }));
    const malla = new T.Mesh(new T.IcosahedronGeometry(1.95, 1), new T.MeshBasicMaterial({ color: 0xCFD72A, wireframe: true, transparent: true, opacity: activo ? 0.55 : 0.12 }));
    const claude = new T.Mesh(new T.OctahedronGeometry(0.75, 0), new T.MeshStandardMaterial({ color: 0xF2A65A, emissive: 0x9A5212 }));
    const o1 = new T.Mesh(new T.TorusGeometry(1.1, 0.03, 8, 64), new T.MeshBasicMaterial({ color: 0xF2A65A })), o2 = o1.clone(); o2.rotation.x = Math.PI / 2;
    nucleo.add(cerebroM, malla); if (activo) nucleo.add(claude, o1, o2);
    $("#nuc-ne").innerHTML = activo ? "GOMO IA<small>con Claude</small>" : "GOMO IA · OFF<small>reglas clásicas</small>";
    const R = 8.5;
    const aro = new T.Mesh(new T.TorusGeometry(R, 0.03, 8, 180), new T.MeshBasicMaterial({ color: 0x2A2F63 })); aro.rotation.x = Math.PI / 2; mundo.add(aro);
    const geoE = new T.SphereGeometry(0.42, 24, 18), geoH = new T.SphereGeometry(0.8, 24, 18), geoP = new T.SphereGeometry(0.13, 10, 8);
    const pros = new Map(), clic = [], pulsos = [];
    let sel = null, objetivo = null, ang = 0, alt = 0.42, dist = 24, arr = null, movido = false, giro = !reducir;

    function rama(p) {
      if (p.rama) { mundo.remove(p.rama); p.rama.geometry.dispose(); }
      const medio = p.dest.clone().multiplyScalar(0.5); medio.y += 1.6;
      p.curva = new T.QuadraticBezierCurve3(new T.Vector3(), medio, p.dest.clone());
      p.rama = new T.Mesh(new T.TubeGeometry(p.curva, 32, 0.03, 6, false), new T.MeshBasicMaterial({ transparent: true })); mundo.add(p.rama);
    }
    function estilo(p) {
      const g = p.d.de_guardia, on = sel === p, apagar = sel && !on;
      const c = g ? (p.d.estado === "apagada" ? 0xCFD72A : COL[p.d.estado]) : APAG;  // de guardia siempre brilla
      p.mat.color.setHex(c); p.mat.emissive.setHex(c);
      p.mat.emissiveIntensity = on ? 1.5 : apagar ? 0.06 : g ? 0.9 : 0.04;
      p.rama.material.color.setHex(on ? 0xCFD72A : g ? COL[p.d.estado] : APAG);
      p.rama.material.opacity = on ? 1 : apagar ? 0.05 : g ? 0.55 : 0.08;
      p.halo.material.color.setHex(0xCFD72A);
      p.etq.classList.toggle("on", on); p.etq.classList.toggle("tenue", apagar || (!g && !sel));
      p.btn.setAttribute("aria-pressed", String(on));
    }
    function colocar() {
      const lista = [...pros.values()], n = lista.length;
      lista.forEach((p, i) => { const a = (i / Math.max(n, 1)) * Math.PI * 2; p.dest = new T.Vector3(Math.cos(a) * R, Math.sin(a * 3) * 1.3, Math.sin(a) * R); rama(p); estilo(p); });
    }
    function ficha(p) {
      const d = p.d, ini = d.nombre.split(" ").filter(Boolean).map((x) => x[0]).slice(0, 2).join("");
      $("#nuc-ficha").innerHTML = `<div style="display:flex;gap:10px;align-items:center"><span class="nuc-av" style="background:${d.de_guardia ? "#CFD72A" : "#3A3E66"}">${esc(ini)}</span>
        <div><b>${esc(d.nombre)}</b><div class="nuc-sua">${esc(d.perfil)} · ${esc(d.codigo)}</div></div></div>
        <div class="nuc-chips"><span>${d.de_guardia ? "De guardia hoy" : "Fuera de guardia"}</span><span>${esc(EST[d.estado])}</span>${d.calificacion ? `<span>★ ${d.calificacion}</span>` : ""}<span>${d.servicios_hoy} servicio(s) hoy</span>${d.vehiculo ? `<span>${esc(d.vehiculo)}</span>` : ""}<span>Grupo ${esc(d.grupo || "—")}</span></div>
        <div class="nuc-sua">${esc([d.parroquia, d.municipio].filter(Boolean).join(", ") || d.tienda)} · ${d.jornada ? "confirmó su jornada" : "sin confirmar la jornada de hoy"}${d.verificado ? "" : " · sin verificar"}</div>
        <div style="display:flex;align-items:baseline;gap:8px"><b style="font-size:28px;color:#B8BF16">${d.puntos}</b><span class="nuc-sua">puntos para una orden cerca de su tienda</span></div>
        ${Object.keys(d.factores).map((k) => `<div class="nuc-fac"><span>${NOM[k]}</span><span class="nuc-bar"><i style="width:${d.factores[k]}%"></i></span><span>${d.factores[k]}</span></div>`).join("")}`;
    }
    let fichaFija = false;  // el resultado de la prueba de equilibrio queda a la vista hasta que se elija a alguien
    function elegir(p, traer) {
      sel = p; fichaFija = false; pros.forEach(estilo);
      if (mapa) mapa.marcar(p ? p.d.id : null);
      if (!p) { $("#nuc-ficha").innerHTML = `<b>Ficha</b><p class="nuc-sua">Toca un profesional para ver su ficha y su puntaje.</p>`; return; }
      ficha(p); for (let j = 0; j < 3; j++) setTimeout(() => pulso(p, 0xCFD72A, true), j * 250);
      $("#nuc-msg").textContent = `${p.d.nombre}: ${p.d.de_guardia ? "de guardia" : "fuera de guardia"}, ${EST[p.d.estado].toLowerCase()}, ${p.d.puntos} puntos.`;
      if (traer) objetivo = Math.atan2(p.dest.z, p.dest.x) - Math.PI / 2 + ang;
      if (mapa) mapa.enfocar(p.d.id);
    }
    function pulso(p, color, fuera) { if (!p.curva) return; const m = new T.Mesh(geoP, new T.MeshBasicMaterial({ color })); mundo.add(m); pulsos.push({ m, p, t: 0, fuera }); }
    function agregar(d, animar) {
      const p = { d, pos: new T.Vector3(0, 0, 0), escala: animar ? 0.01 : 1 };
      p.mat = new T.MeshStandardMaterial({ roughness: 0.35 });
      p.m = new T.Mesh(geoE, p.mat); p.m.userData.p = p; mundo.add(p.m); clic.push(p.m);
      p.halo = new T.Mesh(geoH, new T.MeshBasicMaterial({ transparent: true, opacity: 0 })); mundo.add(p.halo);
      p.etq = document.createElement("div"); p.etq.className = "nuc-etq"; const pa = d.nombre.split(" "); p.etq.textContent = pa[0] + (pa[1] ? " " + pa[1][0] + "." : "") + (d.nuevo ? " · nuevo" : "");
      $("#nuc-etq").appendChild(p.etq);
      p.btn = document.createElement("button"); p.btn.type = "button"; p.btn.className = "nuc-pro";
      p.btn.innerHTML = `<i style="background:${d.de_guardia ? "#CFD72A" : "#3A3E66"}"></i><span>${esc(d.nombre)} <small>· ${esc(d.perfil)}</small></span><small>${d.de_guardia ? "guardia" : "apagado"}</small>`;
      p.btn.onclick = () => elegir(p, true); $("#nuc-lista").appendChild(p.btn);
      pros.set(d.id, p);
      if (animar) $("#nuc-msg").textContent = `Nuevo profesional conectado a GOMO IA: ${d.nombre}.`;
    }
    async function refrescar(primera) {
      if (!document.body.contains(cv)) return;
      const red = await api("/supervisor/cerebro/red", { headers: cab() });
      let nuevos = 0;
      red.profesionales.forEach((d) => { const p = pros.get(d.id); if (p) p.d = d; else { agregar(d, !primera); nuevos++; } });
      [...pros.keys()].forEach((id) => { if (!red.profesionales.some((d) => d.id === id)) { const p = pros.get(id); mundo.remove(p.m, p.halo, p.rama); p.etq.remove(); p.btn.remove(); pros.delete(id); if (sel === p) sel = null; } });
      if (nuevos || primera) colocar(); else pros.forEach(estilo);
      if (sel && !fichaFija) ficha(sel);
      const g = red.profesionales.filter((d) => d.de_guardia).length;
      $("#nuc-cuenta").textContent = `· ${red.profesionales.length} conectados · ${g} de guardia (Grupo ${red.guardia_hoy})`;
      if (mapa) mapa.pintar(red);
      ultimaVez = Date.now();
      if (primera) $("#nuc-msg").textContent = red.profesionales.length ? `${g} de ${red.profesionales.length} profesionales de guardia hoy: brillan. Los demás quedan apagados.` : "Todavía no hay profesionales registrados: aparecerán aquí con cada alta.";
    }
    let ultimaVez = 0;
    const mapa = await mapaCaracas((id) => { const p = pros.get(id); if (p) elegir(p, true); }).catch((x) => { $("#cmap").innerHTML = `<p class="nuc-sua" style="padding:14px">No se pudo cargar el mapa: ${esc(x.message)}</p>`; return null; });
    if (mapa) $("#cmap-todo").onclick = () => mapa.todo();
    // Detener o reanudar el giro de la circunferencia
    const bGiro = $("#nuc-giro");
    const marcarGiro = () => { bGiro.textContent = giro ? "❚❚ Detener giro" : "▶ Girar"; bGiro.setAttribute("aria-pressed", String(giro)); };
    bGiro.onclick = () => { giro = !giro; marcarGiro(); }; marcarGiro();
    // Orden de prueba: GOMO IA real decide una orden inventada (no se crea nada ni se avisa a nadie)
    let probando = false;
    $("#nuc-asig").onclick = async () => {
      if (probando) return; probando = true; elegir(null, false);
      const msg = $("#nuc-msg");
      try {
        const r = await api("/supervisor/cerebro/prueba", { body: {}, headers: cab() });
        const o = r.orden;
        msg.textContent = `Orden de prueba · ${o.servicio} en ${o.parroquia} (${o.municipio})${o.piso ? `, piso ${o.piso} ${o.ascensor ? "con" : "sin"} ascensor` : ""}. GOMO IA consulta a los ${r.profesionales} profesionales…`;
        if (mapa) mapa.prueba(o.lat, o.lng, null);
        [...pros.values()].forEach((p, i) => setTimeout(() => pulso(p, 0xF2A65A, true), i * 40));
        await new Promise((ok) => setTimeout(ok, 1600));
        msg.textContent = `Descarta a ${r.descartados} (perfil, jornada, guardia, zona o ausencia). Compiten ${r.aptos.length}${r.nivel ? ` · ${r.nivel.toLowerCase()}` : ""}. Puntuando…`;
        pros.forEach((p) => { if (!r.aptos.includes(p.d.id)) { p.rama.material.opacity = 0.04; p.mat.emissiveIntensity = 0.04; p.etq.classList.add("tenue"); } else pulso(p, 0xCFD72A, false); });
        await new Promise((ok) => setTimeout(ok, 1800));
        const g = r.ganador && pros.get(r.ganador.id);
        if (g) {
          elegir(g, true); if (mapa) mapa.prueba(o.lat, o.lng, g.d.id);
          const t = r.top.map((x, i) => `${i + 1}. ${x.nombre} (${x.puntos} pts, ${x.km} km)`).join(" · ");
          msg.textContent = `${r.activo ? "GOMO IA" : "Reglas clásicas (GOMO IA en OFF)"} elige a ${g.d.nombre}. ${t}. Es una prueba: no se creó ninguna orden.`;
        } else msg.textContent = "Nadie podría tomar esta orden ahora: se avisaría al centro de control para activar la Guardia Retén. Es una prueba.";
        // Prueba de equilibrio: 30 órdenes repartidas en silencio por toda Caracas
        const e = r.equilibrio, mx = Math.max(1, ...e.reparto.map((x) => x.ordenes));
        fichaFija = true;
        $("#nuc-ficha").innerHTML = `<b>Prueba de equilibrio</b>
          <div style="display:flex;gap:10px;align-items:center"><span class="nuc-av" style="background:${e.equilibrado ? "#3DD68C" : "#F5B83D"}">${e.equilibrado ? "✓" : "!"}</span>
            <div><b>${e.equilibrado ? "Equilibrado" : "Revisar"}</b><div class="nuc-sua">un día normal: ${e.ordenes} órdenes de prueba de clientes de ${esc(e.tienda || "la tienda")} (más cerca, más órdenes) · nada se creó</div></div></div>
          <div class="nuc-sua">${esc(e.veredicto)}</div>
          <div class="nuc-chips"><span>${e.ordenes - e.sin_profesional} de ${e.ordenes} con profesional</span><span>capacidad ${e.capacidad} al día</span><span>diferencia ${e.diferencia}</span>${e.km_promedio != null ? `<span>${e.km_promedio} km promedio</span>` : ""}</div>
          ${e.reparto.map((x) => `<div class="nuc-fac"><span>${esc(x.nombre)}</span><span class="nuc-bar"><i style="width:${Math.round((x.ordenes / mx) * 100)}%"></i></span><span>${x.ordenes}</span></div>`).join("")}`;
      } catch (x) { msg.textContent = "No se pudo hacer la prueba: " + x.message; }
      probando = false;
    };
    await refrescar(true);
    // GOMO IA verifica todo cada 5 segundos: el núcleo y el mapa se actualizan juntos
    const reloj = setInterval(() => (document.body.contains(cv) ? refrescar(false).catch(() => {}) : clearInterval(reloj)), 5000);
    const tic = setInterval(() => {
      const v = $("#cmap-ver"); if (!v) return clearInterval(tic);
      const s = Math.max(0, Math.round((Date.now() - ultimaVez) / 1000));
      v.innerHTML = `<i class="${s < 2 ? "late" : ""}"></i>GOMO IA verifica todo cada 5 s · última hace ${s} s`;
    }, 1000);

    // Giro, selección y tamaño
    const ray = new T.Raycaster(), ms = new T.Vector2();
    const tocar = (e) => { const b = cv.getBoundingClientRect(); ms.set((e.clientX - b.left) / b.width * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1); ray.setFromCamera(ms, cam); const h = ray.intersectObjects(clic)[0]; return h ? h.object.userData.p : null; };
    cv.addEventListener("pointerdown", (e) => { arr = { x: e.clientX, y: e.clientY, a: ang, h: alt }; movido = false; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener("pointermove", (e) => { if (arr) { if (Math.abs(e.clientX - arr.x) + Math.abs(e.clientY - arr.y) > 5) movido = true; ang = arr.a + (e.clientX - arr.x) * 0.006; alt = Math.max(0.05, Math.min(1.3, arr.h + (e.clientY - arr.y) * 0.004)); objetivo = null; } else cv.style.cursor = tocar(e) ? "pointer" : "grab"; });
    cv.addEventListener("pointerup", (e) => { if (arr && !movido) elegir(tocar(e) || null, false); arr = null; });
    cv.addEventListener("wheel", (e) => { e.preventDefault(); dist = Math.max(14, Math.min(60, dist + e.deltaY * 0.02)); }, { passive: false });
    const medir = () => { const w = caja.clientWidth, h = caja.clientHeight; if (!w) return; r.setSize(w, h, false); cam.aspect = w / h; dist = Math.max(24, Math.min(60, (R + 1.6) / (Math.tan(22.5 * Math.PI / 180) * cam.aspect))); cam.updateProjectionMatrix(); };
    new ResizeObserver(medir).observe(caja); medir();
    const v = new T.Vector3(); let ult = performance.now();
    function cuadro(t) {
      if (!document.body.contains(cv)) { r.dispose(); return; }  // salió de la pestaña: se detiene
      const dt = Math.min(0.05, (t - ult) / 1000); ult = t;
      if (objetivo !== null) { const d = (((objetivo - mundo.rotation.y + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) - Math.PI; mundo.rotation.y += d * Math.min(1, dt * 3); if (Math.abs(d) < 0.002) objetivo = null; }
      else if (giro && !arr) mundo.rotation.y += dt * 0.12;
      cam.position.set(Math.sin(ang) * dist * Math.cos(alt), dist * Math.sin(alt), Math.cos(ang) * dist * Math.cos(alt)); cam.lookAt(0, 0, 0);
      if (!reducir) { malla.rotation.y += dt * (activo ? 0.25 : 0.04); cerebroM.rotation.y -= dt * 0.15; claude.rotation.y += dt * 1.1; o1.rotation.z += dt * 0.7; o2.rotation.y += dt * 0.6; }
      pros.forEach((p) => {
        p.pos.lerp(p.dest, Math.min(1, dt * 2.5)); p.escala += (1 - p.escala) * Math.min(1, dt * 2);
        p.m.position.copy(p.pos); p.halo.position.copy(p.pos);
        const brillo = p.d.de_guardia && activo;
        p.m.scale.setScalar(p.escala * (sel === p ? 1.5 : brillo ? 1.12 : 0.9));
        p.halo.material.opacity = sel === p ? 0.26 + Math.sin(t / 250) * 0.1 : brillo && !sel ? 0.12 + Math.sin(t / 700 + p.d.id) * 0.06 : 0;
        if (!reducir && brillo && !sel && p.d.estado !== "apagada" && Math.random() < dt * 0.25) pulso(p, COL[p.d.estado], Math.random() < 0.5);
      });
      for (let i = pulsos.length - 1; i >= 0; i--) { const u = pulsos[i]; u.t += dt * 0.9; if (u.t >= 1 || !u.p.curva) { mundo.remove(u.m); pulsos.splice(i, 1); continue; } u.m.position.copy(u.p.curva.getPoint(u.fuera ? u.t : 1 - u.t)); }
      const w = caja.clientWidth, h = caja.clientHeight;
      pros.forEach((p) => { p.m.getWorldPosition(v); v.y += 0.8; v.project(cam); p.etq.style.transform = `translate(${((v.x + 1) / 2) * w}px,${((1 - v.y) / 2) * h}px) translate(-50%,-100%)`; });
      v.set(0, 2.5, 0).project(cam); $("#nuc-ne").style.transform = `translate(${((v.x + 1) / 2) * w}px,${((1 - v.y) / 2) * h}px) translate(-50%,-100%)`;
      r.render(esc_, cam); requestAnimationFrame(cuadro);
    }
    requestAnimationFrame(cuadro);
  }

  async function pagTasa(main) {
    const [t, h, a] = await Promise.all([api("/tasa"), editaTasa() ? api("/admin/tasas") : Promise.resolve([]), editaTasa() ? api("/admin/tasa/automatica").catch(() => null) : Promise.resolve(null)]);
    const bsF = (v) => "Bs " + Number(v).toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const estT = { vigente: ["ok", "Vigente"], por_confirmar: ["amb", "Por confirmar"], descartada: ["neutro", "Descartada"] };
    const pc = a && a.por_confirmar;
    const auto = a ? `<div class="card" style="min-height:0;margin-bottom:14px"><div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
        <div style="flex:1;min-width:240px"><b>Tasa automática del BCV</b><div class="total">El servidor la busca en bcv.org.ve a las <b>4:30 p. m.</b> y otra vez a las <b>8:00 a. m.</b> (hora de Caracas) y la deja cargada con la «Fecha valor» del BCV. La carga manual sigue de respaldo.</div></div>
        <label class="total" style="display:flex;align-items:center;gap:8px;cursor:pointer"><input type="checkbox" id="ta" ${a.activa ? "checked" : ""}> ${a.activa ? "Activa" : "Apagada"}</label>
        <button class="btn pri" id="tb">Traer del BCV ahora</button></div>
      <div style="display:flex;gap:18px;flex-wrap:wrap;margin-top:10px" class="total">
        <span>Último intento: <b>${a.ultimo_intento ? fmt("", a.ultimo_intento) : "todavía no"}</b></span>
        <span>Resultado: ${a.ultimo_intento ? (a.ok ? `<span class="est ok">Bien</span>` : `<span class="est mal">Falló</span>`) : "—"}</span>
        ${a.ultima_leida ? `<span>Última leída: <b>${bsF(a.ultima_leida)}</b> · fecha valor ${esc(a.ultima_fecha)}</span>` : ""}</div>
      ${a.ok === false && a.error ? `<p class="error" style="margin-top:8px">${esc(a.error)}. La caja sigue cobrando con la última tasa; puedes cargarla a mano.</p>` : ""}
      <p class="total" id="tm" style="margin-top:6px"></p></div>` : "";
    const pend = pc ? `<div class="card" style="min-height:0;margin-bottom:14px;border:1px solid #f0b429"><b>⚠ Tasa por confirmar</b>
      <p class="total" style="margin:6px 0 10px">El BCV publicó <b>${bsF(pc.bs_por_usd)}</b> para el <b>${esc(pc.fecha)}</b>, que cambia más de un 10 % frente a la vigente${t.bs_por_usd ? ` (${bsF(t.bs_por_usd)})` : ""}. No se aplicó sola: confírmala si es correcta.</p>
      <button class="btn pri" id="tc">Confirmar y aplicar</button> <button class="btn pel" id="td">Descartar</button></div>` : "";
    main.innerHTML += `${pend}${auto}<div class="grid" style="grid-template-columns:1fr 1.4fr"><div class="card"><div class="tit">Tasa vigente</div>
      <div class="grande">${t.bs_por_usd ? bsF(t.bs_por_usd) : "Sin cargar"}</div><div class="total">${t.fecha ? `por USD · fecha valor ${t.fecha} · fuente <b>${esc(t.fuente)}</b>` : "Sin tasa la caja solo cobra en dólares."}</div>
      ${editaTasa() ? `<div class="total" style="margin-top:16px">Carga manual (respaldo)</div><div style="display:flex;gap:8px;margin-top:6px"><input id="nt" placeholder="Nueva tasa (Bs por USD)" style="flex:1;height:42px;border-radius:10px;border:1px solid var(--borde);background:var(--panel2);color:var(--texto);padding:0 12px"><button class="btn sec" id="gt">Guardar</button></div><p class="error" id="et"></p>` : ""}
      <p class="total" style="margin-top:10px">Cada cobro guarda la tasa del momento: si la tasa cambia, los cobros anteriores no se alteran.</p></div>
      <div class="tabla"><div class="barra">Historial</div><table><thead><tr><th>Fecha valor</th><th>Bs por USD</th><th>Fuente</th><th>Estado</th><th>Cargada</th></tr></thead><tbody>${h.map((x) => { const e = estT[x.estado] || estT.vigente;
        return `<tr><td>${esc(x.fecha)}</td><td class="nombre">${bsF(x.bs_por_usd)}</td><td>${x.por === "Automática" ? esc(x.fuente) : x.fuente === "BCV automático" ? `BCV automático<div class="total">confirmada por ${esc(x.por)}</div>` : `Carga manual<div class="total">${esc(x.por || "")}</div>`}</td><td><span class="est ${e[0]}">${e[1]}</span></td><td>${fmt("", x.creado)}</td></tr>`; }).join("")}</tbody></table></div></div>`;
    const recarga = () => { S.cache = {}; pintar(); };
    const gt = $("#gt"); if (gt) gt.onclick = () => api("/admin/tasa", { method: "PUT", body: { bs_por_usd: Number($("#nt").value.replace(/\./g, "").replace(",", ".")) } }).then(recarga).catch((e) => ($("#et").textContent = e.message));
    const ta = $("#ta"); if (ta) ta.onchange = () => api("/admin/tasa/automatica", { method: "PUT", body: { activa: ta.checked } }).then(recarga);
    const tb = $("#tb"); if (tb) tb.onclick = () => { tb.disabled = true; $("#tm").textContent = "Consultando bcv.org.ve…";
      api("/admin/tasa/traer", { body: {} }).then((r) => { $("#tm").textContent = r.texto; setTimeout(recarga, 1500); }).catch((e) => { $("#tm").textContent = e.message; tb.disabled = false; }); };
    if (pc) { $("#tc").onclick = () => api(`/admin/tasa/${pc.id}/confirmar`, { body: {} }).then(recarga); $("#td").onclick = () => api(`/admin/tasa/${pc.id}/descartar`, { body: {} }).then(recarga); }
  }
  async function pagTarifas(main) {
    const [ts, t, c] = await Promise.all([api("/admin/tarifas"), api("/tasa"), api("/inspeccion/costo")]);
    const bs = (v) => t.bs_por_usd && v ? "Bs " + (Number(v) * Number(t.bs_por_usd)).toLocaleString("es-VE", { minimumFractionDigits: 2 }) : "—";
    main.innerHTML += `<p class="total" style="margin-top:-6px">Precio de la instalación por tipo de artículo. Se cobra en caja junto con la compra. Sin precio, la caja lo registra como «precio por definir».</p>
      <div class="tabla"><table><thead><tr><th>Artículo</th><th>Precio USD</th><th>Equivale (tasa BCV)</th><th>Estado</th>${esSA() ? "<th></th>" : ""}</tr></thead><tbody>
      ${ts.map((x) => `<tr><td class="nombre">${esc(x.tipo_texto)}</td><td>${esSA() ? `<input data-p="${x.tipo}" value="${x.precio ?? ""}" placeholder="por definir" style="width:120px;height:34px;border-radius:8px;border:1px solid var(--borde);background:var(--panel2);color:var(--texto);padding:0 10px">` : x.precio ? usd(x.precio) : "por definir"}</td>
        <td>${bs(x.precio)}</td><td><span class="est ${x.activa ? "ok" : "neutro"}">${x.activa ? "Activa" : x.precio ? "Pausada" : "Por definir"}</span></td>${esSA() ? `<td><button class="btn sec" data-g="${x.tipo}">Guardar</button></td>` : ""}</tr>`).join("")}
      <tr><td class="nombre">Inspección del técnico</td><td>${usd(c.costo)}</td><td>${bs(c.costo)}</td><td><span class="est ok">Fija</span></td>${esSA() ? "<td class='total'>Se cambia en el servidor</td>" : ""}</tr></tbody></table></div><p class="error" id="ef"></p>`;
    main.querySelectorAll("[data-g]").forEach((b) => (b.onclick = () => {
      const v = Number(main.querySelector(`[data-p="${b.dataset.g}"]`).value.replace(",", "."));
      api(`/admin/tarifas/${b.dataset.g}`, { method: "PUT", body: { precio: v || 0, activa: v > 0 } }).then(() => pintar()).catch((e) => ($("#ef").textContent = e.message));
    }));
  }
  // Catálogo de productos (marca y modelo) que la caja busca al crear la orden. Se carga pegando desde Excel o subiendo un CSV;
  // lo que la caja escribe a mano llega como «propuesto» y se aprueba aquí.
  async function pagCatalogo(main) {
    S.catEstado = S.catEstado || "activos"; S.catQ = S.catQ || "";
    const r = await api(`/admin/productos?estado=${S.catEstado}&q=${encodeURIComponent(S.catQ)}`);
    const inpS = "height:38px;border-radius:10px;border:1px solid var(--borde);background:var(--panel2);color:var(--texto);padding:0 10px";
    const opcArt = (sel) => `<option value="">Sin precio todavía</option>` + r.articulos.map((a) => `<option value="${a.id}" ${a.id === sel ? "selected" : ""}>${esc(a.categoria)} · ${esc(a.nombre)}</option>`).join("");
    const plantilla = "data:text/csv;charset=utf-8," + encodeURIComponent("Categoría;Marca;Modelo;Descripción;Artículo\nRefrigeración;Samsung;RT38K5932SL;Nevera 2 puertas 14 pies;Nevera\nAires acondicionados;LG;S4-Q12JA3WF;Aire split 12.000 BTU inverter;Aire acondicionado 12.000 BTU\n");
    main.innerHTML += `<p class="total" style="margin-top:-6px">La lista de marcas y modelos que la caja busca en <b>Nueva orden</b>. La <b>foto del producto</b> se carga solo aquí: la caja ya no toma fotos y la orden lleva la del catálogo. Cada producto va enlazado a su artículo de la <a href="#precios" style="color:var(--acento)">tabulación de precios</a>: al elegirlo, la caja cobra sola. No depende de ninguna franquicia: se carga la lista de cada aliado y se suma.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:12px 0">
        ${[["activos", `En el catálogo · ${r.activos}`], ["propuestos", `Propuestos por la caja · ${r.propuestos}`], ["inactivos", "Quitados"]].map(([k, t]) => `<button class="btn ${S.catEstado === k ? "pri" : "sec"}" data-ce="${k}">${t}</button>`).join("")}
        <div class="esp"></div><input id="cq" placeholder="Buscar marca, modelo o producto" value="${esc(S.catQ)}" style="${inpS};width:300px">
      </div>
      ${editaPrecios() ? `<div class="card" style="min-height:0;margin-bottom:14px"><b>Cargar la lista amplia</b>
        <p class="total" style="margin:4px 0 8px">Copia las filas desde Excel (con los títulos) y pégalas aquí, o sube un archivo CSV. Columnas: <b>Categoría, Marca, Modelo, Descripción</b> y, opcional, <b>Artículo</b> (el nombre en la tabulación de precios). Si la marca y el modelo ya están, se actualizan. <a href="${plantilla}" download="plantilla-catalogo.csv" style="color:var(--acento)">Descargar plantilla</a></p>
        <textarea id="ct" rows="5" placeholder="Categoría&#9;Marca&#9;Modelo&#9;Descripción&#9;Artículo" style="width:100%;border-radius:10px;border:1px solid var(--borde);background:var(--panel2);color:var(--texto);padding:10px;font-family:ui-monospace,monospace;font-size:12.5px"></textarea>
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:8px"><button class="btn pri" id="ci">Cargar al catálogo</button><label class="btn sec" style="cursor:pointer">Subir CSV<input type="file" id="cf" accept=".csv,.txt,text/csv,text/plain" style="display:none"></label><span class="total" id="cm"></span></div>
        <div id="cerr"></div></div>
      <div class="card" style="min-height:0;margin-bottom:14px"><b id="cft">Agregar un producto</b>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin-top:8px">
          <input id="pm" placeholder="Marca" maxlength="60" style="${inpS}"><input id="pmo" placeholder="Modelo" maxlength="80" style="${inpS}">
          <input id="pn" placeholder="Descripción (ej. Nevera 14 pies)" maxlength="140" style="${inpS}"><input id="pc" placeholder="Categoría (opcional)" maxlength="40" style="${inpS}">
          <select id="pa" style="${inpS}">${opcArt(null)}</select></div>
        <div style="display:flex;gap:8px;margin-top:8px"><button class="btn pri" id="pg">Agregar</button><button class="btn sec" id="px" style="display:none">Cancelar edición</button></div></div>` : ""}
      <p class="error" id="ce"></p>
      <div class="tabla"><div class="barra"><b style="flex:1">${r.total} producto(s)${r.total > 500 ? " · se muestran 500: busca para afinar" : ""}</b></div><table><thead><tr><th>Foto</th><th>Marca</th><th>Modelo</th><th>Producto</th><th>Categoría</th><th>Artículo de precios</th>${S.catEstado === "propuestos" ? "<th>Propuesto por</th>" : ""}${editaPrecios() ? "<th></th>" : ""}</tr></thead><tbody>
      ${r.productos.map((x, i) => `<tr><td class="cat-foto">${x.foto ? `<img src="${esc(x.foto)}" alt="Foto de ${esc(x.marca)} ${esc(x.modelo)}">` : `<span class="cat-sinfoto">📦</span>`}
          ${editaPrecios() ? `<label class="cat-fbtn" title="La caja ya no toma fotos: la orden lleva esta">${x.foto ? "Cambiar" : "Subir foto"}<input type="file" accept="image/*" data-fo="${x.id}" style="display:none"></label>${x.foto ? `<button class="cat-fbtn" data-fq="${x.id}">Quitar</button>` : ""}` : ""}</td><td class="nombre">${esc(x.marca)}</td><td>${esc(x.modelo || "—")}</td><td>${esc(x.nombre)}</td><td>${esc(x.categoria)}</td><td>${x.precio_nombre ? esc(x.precio_nombre) : `<span class="est neutro">Sin precio</span>`}</td>
        ${S.catEstado === "propuestos" ? `<td>${esc(x.propuesto_por || "—")}</td>` : ""}
        ${editaPrecios() ? `<td style="white-space:nowrap">${x.propuesto ? `<button class="btn pri" data-ap="${x.id}">Aprobar</button> ` : ""}<button class="btn sec" data-ed="${i}">Editar</button> ${S.catEstado === "inactivos" ? `<button class="btn sec" data-re="${i}">Volver a activar</button>` : `<button class="btn ${x.propuesto ? "pel" : "sec"}" data-qu="${x.id}">${x.propuesto ? "Descartar" : "Quitar"}</button>`}</td>` : ""}</tr>`).join("")
        || `<tr><td colspan="8" class="total">${S.catEstado === "propuestos" ? "No hay productos propuestos por la caja." : "Nada por aquí."}</td></tr>`}
      </tbody></table></div>`;
    const err = (e) => ($("#ce").textContent = e.message);
    main.querySelectorAll("[data-ce]").forEach((b) => (b.onclick = () => { S.catEstado = b.dataset.ce; pintar(); }));
    let t = null; $("#cq").oninput = (e) => { clearTimeout(t); t = setTimeout(() => { S.catQ = e.target.value; pintar(); setTimeout(() => { const q = $("#cq"); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }, 50); }, 400); };
    main.querySelectorAll("[data-ap]").forEach((b) => (b.onclick = () => api(`/admin/productos/${b.dataset.ap}/aprobar`, { body: {} }).then(pintar).catch(err)));
    main.querySelectorAll("[data-qu]").forEach((b) => (b.onclick = () => api(`/admin/productos/${b.dataset.qu}`, { method: "DELETE" }).then(pintar).catch(err)));
    main.querySelectorAll("[data-re]").forEach((b) => (b.onclick = () => { const x = r.productos[b.dataset.re];
      api(`/admin/productos/${x.id}`, { method: "PUT", body: { marca: x.marca, modelo: x.modelo, nombre: x.nombre, categoria: x.categoria, precio_id: x.precio_id, activo: true } }).then(pintar).catch(err); }));
    if (!editaPrecios()) return;
    main.querySelectorAll("[data-fo]").forEach((inp) => (inp.onchange = async () => {
      const f = inp.files[0]; if (!f) return;
      try { const url = await subirImagen(f); await api(`/admin/productos/${inp.dataset.fo}/foto`, { method: "PUT", body: { foto: url } }); pintar(); } catch (e) { err(e); }
    }));
    main.querySelectorAll("[data-fq]").forEach((b) => (b.onclick = () => api(`/admin/productos/${b.dataset.fq}/foto`, { method: "PUT", body: { foto: "" } }).then(pintar).catch(err)));
    let editando = null;
    const val = (k) => $("#" + k).value.trim();
    main.querySelectorAll("[data-ed]").forEach((b) => (b.onclick = () => { const x = r.productos[b.dataset.ed]; editando = x;
      $("#pm").value = x.marca; $("#pmo").value = x.modelo; $("#pn").value = x.nombre; $("#pc").value = x.categoria; $("#pa").innerHTML = opcArt(x.precio_id);
      $("#cft").textContent = `Editar ${x.marca} ${x.modelo}`; $("#pg").textContent = x.propuesto ? "Guardar y aprobar" : "Guardar cambios"; $("#px").style.display = "";
      $("#pm").scrollIntoView({ behavior: "smooth", block: "center" }); }));
    $("#px").onclick = () => pintar();
    $("#pg").onclick = () => { const body = { marca: val("pm"), modelo: val("pmo"), nombre: val("pn"), categoria: val("pc"), precio_id: $("#pa").value ? Number($("#pa").value) : null, activo: true };
      (editando ? api(`/admin/productos/${editando.id}`, { method: "PUT", body }) : api("/admin/productos", { body })).then(pintar).catch(err); };
    const cargar = async (texto) => {
      $("#cm").textContent = "Cargando…"; $("#cerr").innerHTML = "";
      try {
        const x = await api("/admin/productos/importar", { body: { texto } });
        $("#cm").textContent = `Listo: ${x.nuevos} nuevo(s), ${x.actualizados} actualizado(s)${x.con_errores ? `, ${x.con_errores} fila(s) con aviso` : ""}.`;
        if (x.errores.length) $("#cerr").innerHTML = `<div class="total" style="margin-top:8px">${x.errores.map((e) => `Fila ${e.fila}: ${esc(e.motivo)}`).join("<br>")}</div>`;
        setTimeout(pintar, x.errores.length ? 4000 : 1200);
      } catch (e) { $("#cm").textContent = ""; err(e); }
    };
    $("#ci").onclick = () => { const v = $("#ct").value; if (v.trim()) cargar(v); };
    $("#cf").onchange = (e) => { const f = e.target.files[0]; if (!f) return; const lr = new FileReader(); lr.onload = () => cargar(String(lr.result)); lr.readAsText(f, "utf-8"); };
  }

  async function pagPrecios(main) {
    const [pr, t] = await Promise.all([api("/precios"), api("/tasa")]);
    S.verBs = S.verBs || false;
    const tasa = Number(t.bs_por_usd || 0);
    const mon = (v) => (v ? (S.verBs && tasa ? "Bs " + (Number(v) * tasa).toLocaleString("es-VE", { minimumFractionDigits: 2 }) : usd(v)) : "por definir");
    const cats = [...new Set(pr.items.map((i) => i.categoria))];
    const inp = (i, campo, v) => editaPrecios() ? `<input data-i="${i.id}" data-c="${campo}" value="${v ?? ""}" placeholder="por definir" inputmode="decimal" style="width:110px;height:34px;border-radius:8px;border:1px solid var(--borde);background:var(--panel2);color:var(--texto);padding:0 10px">` : mon(v);
    main.innerHTML += `<p class="total" style="margin-top:-6px">Precio por artículo y por servicio. <b>Traslado</b>: retiro en tienda y entrega en su caja. <b>Instalación</b>: desembalaje, conexión a tomas existentes y retiro de residuos (el equipo ya está en casa). <b>Traslado + instalación</b>: el servicio completo (si lo dejas vacío, se usa la suma de los dos).</p>
      <div style="display:flex;gap:10px;align-items:center;margin:14px 0">
        <div class="card" style="min-height:0;padding:12px 16px;display:flex;gap:12px;align-items:center"><b>🔍 Inspección del técnico</b>${editaPrecios() ? `<input id="pi" value="${pr.inspeccion}" style="width:90px;height:34px;border-radius:8px;border:1px solid var(--borde);background:var(--panel2);color:var(--texto);padding:0 10px"><button class="btn sec" id="gi">Guardar</button>` : `<span>${mon(pr.inspeccion)}</span>`}<span class="total">precio único, se cobra en caja</span></div>
        <div class="esp"></div>
        <div style="display:flex;background:var(--panel2);border:1px solid var(--borde);border-radius:12px;padding:3px">${[["usd", "$ Dólares"], ["bs", "Bs Bolívares"]].map(([k, l]) => `<button data-mon="${k}" class="btn" style="padding:8px 14px;${(k === "bs") === S.verBs ? "background:var(--acento);color:#06231A" : "background:none"}">${l}</button>`).join("")}</div>
        ${editaPrecios() ? `<button class="btn pri" id="gp">Guardar cambios</button>` : ""}</div>
      ${tasa ? `<p class="total">Tasa BCV: Bs ${tasa.toLocaleString("es-VE", { minimumFractionDigits: 2 })} por USD. Los precios se guardan en dólares; en bolívares se calculan con la tasa del día.</p>` : ""}
      ${cats.map((c) => `<div class="tabla" style="margin-bottom:16px"><div class="barra"><b style="flex:1">${esc(c)}</b></div><table><thead><tr><th>Artículo</th><th>Traslado</th><th>Instalación</th><th>Traslado + instalación</th><th>Estado</th></tr></thead><tbody>
        ${pr.items.filter((i) => i.categoria === c).map((i) => `<tr><td class="nombre">${esc(i.nombre)}</td>
          <td>${S.verBs ? mon(i.traslado) : inp(i, "traslado", i.traslado)}</td><td>${S.verBs ? mon(i.instalacion) : inp(i, "instalacion", i.instalacion)}</td>
          <td>${S.verBs ? mon(i.combo) : inp(i, "combo", i.combo_es_suma ? "" : i.combo)}${!S.verBs && i.combo_es_suma ? `<div class="total">suma: ${usd(i.combo)}</div>` : ""}</td>
          <td>${editaPrecios() ? `<button class="est ${i.activo ? "ok" : "neutro"}" data-act="${i.id}" style="border:0">${i.activo ? "Activo" : "Pausado"}</button>` : `<span class="est ${i.activo ? "ok" : "neutro"}">${i.activo ? "Activo" : "Pausado"}</span>`}</td></tr>`).join("")}</tbody></table></div>`).join("")}
      ${editaPrecios() ? `<div class="card" style="min-height:0;display:flex;gap:10px;align-items:center"><b>Agregar artículo de línea blanca</b><input id="nn" placeholder="Ej.: Enfriador de vinos" style="flex:1;height:38px;border-radius:10px;border:1px solid var(--borde);background:var(--panel2);color:var(--texto);padding:0 12px"><button class="btn sec" id="na">Agregar</button></div>` : ""}
      <p class="error" id="ep"></p><p class="total" id="okp" style="color:var(--verde)"></p>`;
    const err = (e) => ($("#ep").textContent = e.message);
    main.querySelectorAll("[data-mon]").forEach((b) => (b.onclick = () => { S.verBs = b.dataset.mon === "bs"; pintar(); }));
    const gi = $("#gi"); if (gi) gi.onclick = () => api("/admin/precios-inspeccion", { method: "PUT", body: { precio: Number($("#pi").value.replace(",", ".")) } }).then(() => { $("#okp").textContent = "Inspección actualizada."; }).catch(err);
    const gp = $("#gp"); if (gp) gp.onclick = async () => {
      const cambios = {};
      main.querySelectorAll("[data-i]").forEach((x) => { const v = x.value.trim().replace(",", "."); (cambios[x.dataset.i] = cambios[x.dataset.i] || {})[x.dataset.c] = v === "" ? 0 : Number(v); });
      try { for (const [id, b] of Object.entries(cambios)) await api(`/admin/precios/${id}`, { method: "PUT", body: b }); $("#okp").textContent = "Precios guardados."; setTimeout(pintar, 700); } catch (e) { err(e); }
    };
    main.querySelectorAll("[data-act]").forEach((b) => (b.onclick = () => api(`/admin/precios/${b.dataset.act}`, { method: "PUT", body: { activo: b.textContent.trim() !== "Activo" } }).then(() => pintar()).catch(err)));
    const na = $("#na"); if (na) na.onclick = () => api("/admin/precios", { body: { nombre: $("#nn").value } }).then(() => pintar()).catch(err);
  }
  async function pagQrs(main) {
    const d = await api("/admin/qrs"), papelera = S.qrPapelera === true, lista = papelera ? d.papelera : d.activos;
    main.querySelector("h1").insertAdjacentHTML("afterend", `<p class="total" style="margin-top:-8px">Cada QR tiene un nombre y un código únicos. Se imprime y se pega en la caja. El cliente lo escanea con el botón naranja de su app (o escribe el código de 6 caracteres que va debajo) para ver y aprobar su orden; el técnico lo escanea al llegar y la caja autoriza el retiro con un OK.</p>`);
    main.innerHTML += `<div class="qr-barra">${esSA() && !papelera ? `<button class="btn pri" id="qnuevo">＋ Nuevo QR</button>` : "<span></span>"}
        <div class="qr-vista"><button class="${papelera ? "" : "on"}" data-pap="0">Activos (${d.activos.length})</button><button class="${papelera ? "on" : ""}" data-pap="1">🗑 Papelera (${d.papelera.length})</button></div></div>
      ${lista.length ? `<div class="qr-grid">${lista.map((q) => `<div class="card qr-card"><div class="total">${q.codigo}${q.principal ? ` · <span class="est ok">Principal</span>` : ""}</div>
          <div class="qr-nom">${esc(q.nombre)}</div><div class="total">${esc(q.tienda)} · ${esc(q.zona)}</div>
          <img class="qr-img" data-qimg="${q.id}" alt="Código QR de ${esc(q.nombre)}"><div class="qr-man" title="El cliente lo escribe en su app si la cámara no lee el QR">${esc(q.codigo_manual || "")}</div><div class="total">${q.escaneos} escaneo(s)</div>
          <div class="total">Creado por ${esc(q.creado_por)} · ${fmt("", q.creado)}</div>
          ${esSA() ? `<div class="qr-acc">${papelera ? `<button class="btn sec" data-qrec="${q.id}">↺ Recuperar</button>`
            : `<button class="btn sec" data-qnom="${q.id}">✎ Nombre</button><button class="btn sec" data-qimp="${q.id}">🖨 Imprimir</button><button class="btn rojo" data-qdel="${q.id}">🗑 Eliminar</button>`}</div>` : ""}</div>`).join("")}</div>`
        : `<div class="fin-vacio">${papelera ? "La papelera está vacía." : "Todavía no hay QR. Crea el primero con «＋ Nuevo QR»."}</div>`}`;
    for (const q of lista) cargarQR(main.querySelector(`[data-qimg="${q.id}"]`), q.id);
    main.querySelectorAll("[data-pap]").forEach((b) => (b.onclick = () => { S.qrPapelera = b.dataset.pap === "1"; pintar(true); }));
    const n = $("#qnuevo"); if (n) n.onclick = () => cajonFin("Nuevo QR", finSel("qti", "Tienda", d.tiendas.map((t) => [t.id, t.nombre]), d.tiendas[0]?.id) +
      finCampo("qno", "Nombre del QR", "", "text", 'placeholder="Ej. Caja 1 – San Martín"'), () => api("/admin/qrs", { body: { tienda_id: Number($("#qti").value), nombre: $("#qno").value } }), "QR de las tiendas");
    main.querySelectorAll("[data-qnom]").forEach((b) => (b.onclick = () => { const q = lista.find((x) => x.id === Number(b.dataset.qnom));
      cajonFin("Cambiar nombre", finCampo("qno", "Nombre del QR", q.nombre), () => api(`/admin/qrs/${q.id}`, { method: "PUT", body: { nombre: $("#qno").value } }), "QR de las tiendas"); }));
    main.querySelectorAll("[data-qdel]").forEach((b) => (b.onclick = () => { const q = lista.find((x) => x.id === Number(b.dataset.qdel));
      cajonFin("Enviar a la papelera", `<p class="total">El QR «${esc(q.nombre)}» deja de servir en la caja hasta que lo recuperes de la papelera.</p>`, () => api(`/admin/qrs/${q.id}/papelera`, { body: {} }), "QR de las tiendas"); }));
    main.querySelectorAll("[data-qrec]").forEach((b) => (b.onclick = () => api(`/admin/qrs/${b.dataset.qrec}/recuperar`, { body: {} }).then(() => pintar(true))));
    main.querySelectorAll("[data-qimp]").forEach((b) => (b.onclick = () => { const q = lista.find((x) => x.id === Number(b.dataset.qimp)), img = main.querySelector(`[data-qimg="${q.id}"]`);
      const w = window.open(""); if (!w) return; w.document.write(`<div style="font-family:sans-serif;text-align:center"><h2>${esc(q.nombre)}</h2><p>${esc(q.tienda)} · ${q.codigo}</p><img src="${img.src}" style="width:70%"><p style="margin:4px 0 0;color:#555">Si la cámara no lee el QR, escribe este código en la app AHA HOME:</p><p style="font-size:40px;font-weight:900;letter-spacing:6px;margin:4px 0">${esc(q.codigo_manual || "")}</p></div><script>print()<\/script>`); }));
  }
  async function historial(main) {
    S.hTab = S.hTab || "actividad";
    if (!S.finHasta) { S.finPre = "30"; S.finHasta = hoyLocal(); S.finDesde = restaDias(S.finHasta, 29); }
    const F = (S.hFil = S.hFil || {}), ses = S.hTab === "sesiones";
    const datos = await api(`/ceo/${ses ? "sesiones" : "historial"}?desde=${S.finDesde}&hasta=${S.finHasta}`);
    main.querySelector("h1").insertAdjacentHTML("afterend", `<p class="total" style="margin-top:-8px">Todo lo que hacen los superadministradores y el centro de control en sus sesiones: ingresos, intentos fallidos, pantallas consultadas, cambios y descargas. No se guardan claves ni lo que escribieron, y nadie puede borrarlo desde el panel.</p>`);
    const uniq = (k) => [...new Set(datos.map((x) => x[k]))].filter(Boolean).sort();
    const sel = (k, todos, ops) => `<select class="sel" data-hf="${k}"><option value="">${todos}</option>${ops.map(([v, t]) => `<option value="${esc(v)}" ${F[k] === v ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>`;
    const q = (F.q || "").toLowerCase();
    const filas = datos.filter((x) => (!F.disp || x.dispositivo === F.disp) && (!F.quien || x.usuario === F.quien) && (!F.tipo || x.tipo === F.tipo) && (!F.sesion || x.sesion === F.sesion)
      && (!q || [x.texto, x.usuario, x.ip].some((v) => String(v || "").toLowerCase().includes(q))));
    const porPag = 30, paginas = Math.max(1, Math.ceil(filas.length / porPag)); S.hPag = Math.min(S.hPag || 1, paginas);
    const vista = filas.slice((S.hPag - 1) * porPag, S.hPag * porPag);
    const fh = (iso) => new Date(iso).toLocaleString("es-VE", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    const dur = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);
    const cuentas = {}; if (!ses) filas.forEach((x) => (cuentas[x.tipo_texto] = (cuentas[x.tipo_texto] || 0) + 1));
    main.innerHTML += `<div class="fin-desc"><div class="qr-vista"><button class="${ses ? "" : "on"}" data-ht="actividad">Actividad</button><button class="${ses ? "on" : ""}" data-ht="sesiones">Sesiones</button></div>
        <button class="btn sec" id="hcsv">⬇ Descargar Excel (CSV)</button></div>${finPeriodo()}
      <div class="fin-filtros">${ses ? "" : `<input class="finp fbus" id="hq" placeholder="⌕ Buscar actividad" value="${esc(F.q || "")}">`}
        ${sel("disp", "Todos los equipos", uniq("dispositivo").map((v) => [v, v]))}${sel("quien", "Todas las personas", uniq("usuario").map((v) => [v, v]))}
        ${ses ? "" : sel("tipo", "Toda la actividad", [["ingreso", "Ingreso"], ["ingreso_fallido", "Ingreso fallido"], ["consulta", "Consulta"], ["cambio", "Cambio"], ["descarga", "Descarga"], ["cierre_sesion", "Cierre de sesión"]])}
        ${F.sesion && !ses ? `<button class="btn sec" id="hsinses">Sesión ${esc(F.sesion)} ✕</button>` : ""}</div>
      <div class="tabla"><div class="fl-cab">${ses ? `${filas.length} sesión(es)` : `${filas.length} registro(s)${Object.keys(cuentas).length ? " · " + Object.entries(cuentas).map(([k, v]) => `${k}: ${v}`).join(" · ") : ""}`}</div>
      <table><thead><tr>${(ses ? ["Usuario", "Rol", "Inicio", "Última actividad", "Duración", "Actividades", "IP y dispositivo", "Estado", ""] : ["Fecha y hora", "Usuario", "Rol", "Tipo", "Actividad", "IP y dispositivo", "Sesión"]).map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>
      ${vista.length ? vista.map((x) => ses
        ? `<tr><td class="nombre">${esc(x.usuario)}</td><td>${esc(x.rol)}</td><td>${fmt("", x.inicio)}</td><td>${fmt("", x.ultima)}</td><td>${dur(x.minutos)}</td><td>${x.actividades}</td>
            <td>${esc(x.ip)}<br><small class="total">${esc(x.dispositivo)}</small></td><td><span class="est ${x.estado === "activa" ? "ok" : "neutro"}">${esc(x.estado)}</span></td><td><button class="btn sec" data-hses="${x.id}">Ver</button></td></tr>`
        : `<tr><td>${fh(x.en)}</td><td class="nombre">${esc(x.usuario)}</td><td>${esc(x.rol)}</td><td><span class="est ${x.tipo === "ingreso_fallido" ? "mal" : x.tipo === "cambio" ? "pend" : "neutro"}">${esc(x.tipo_texto)}</span></td>
            <td>${esc(x.texto)}</td><td>${esc(x.ip)}<br><small class="total">${esc(x.dispositivo)}</small></td><td class="nombre">${esc(x.sesion || "—")}</td></tr>`).join("")
        : `<tr><td colspan="9" class="total" style="text-align:center;padding:26px">No hay registros en este período.</td></tr>`}</tbody></table>
      <div class="pie"><span>Página ${S.hPag} de ${paginas}</span><span style="display:flex;gap:8px"><button id="hant" ${S.hPag <= 1 ? "disabled" : ""}>← Anterior</button><button id="hsig" ${S.hPag >= paginas ? "disabled" : ""}>Siguiente →</button></span></div></div>`;
    enlazarPeriodo(main);
    main.querySelectorAll("[data-ht]").forEach((b) => (b.onclick = () => { S.hTab = b.dataset.ht; S.hPag = 1; pintar(true); }));
    main.querySelectorAll("[data-hf]").forEach((s2) => (s2.onchange = () => { F[s2.dataset.hf] = s2.value; S.hPag = 1; pintar(true); }));
    main.querySelectorAll("[data-hses]").forEach((b) => (b.onclick = () => { S.hTab = "actividad"; F.sesion = b.dataset.hses; S.hPag = 1; pintar(true); }));
    const hs = $("#hsinses"); if (hs) hs.onclick = () => { F.sesion = ""; pintar(true); };
    const hq = $("#hq"); let reloj; if (hq) hq.oninput = (e) => { clearTimeout(reloj); reloj = setTimeout(() => { F.q = e.target.value; S.hPag = 1; pintar(true); }, 400); };
    $("#hant").onclick = () => { S.hPag--; pintar(true); }; $("#hsig").onclick = () => { S.hPag++; pintar(true); };
    $("#hcsv").onclick = () => {
      const cab = ses ? ["Usuario", "Rol", "Inicio", "Última actividad", "Minutos", "Actividades", "IP", "Dispositivo", "Estado"] : ["Fecha y hora", "Usuario", "Rol", "Tipo", "Actividad", "IP", "Dispositivo", "Sesión"];
      const csv = [cab].concat(filas.map((x) => ses ? [x.usuario, x.rol, x.inicio, x.ultima, x.minutos, x.actividades, x.ip, x.dispositivo, x.estado] : [fh(x.en), x.usuario, x.rol, x.tipo_texto, x.texto, x.ip, x.dispositivo, x.sesion]))
        .map((l) => l.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(";")).join("\n");
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv" })); a.download = `aha-home-historial-${S.hTab}-${S.finDesde}-a-${S.finHasta}.csv`; a.click();
      api("/panel-api/actividad", { body: { tipo: "descarga", texto: `Descargó el historial de ${S.hTab}` } }).catch(() => {});
    };
  }
  const LUZ = { ok: "#1FB57F", pend: "#F0B43C", mal: "#F2555A" };
  const ICO_SIS = { api: "🖥", base: "🗄", procesos: "⚙", tunel: "☁", correo: "✉", push: "📱", tasa: "💱", disco: "💽", publicador: "⇪", respaldo: "🗂" };
  const hace = (iso) => { if (!iso) return "—"; const s = Math.max(0, (Date.now() - new Date(iso)) / 1000); return s < 60 ? `hace ${Math.round(s)} s` : s < 3600 ? `hace ${Math.round(s / 60)} min` : fmt("", iso); };
  async function pagSistemas(main) {
    S.sisTab = S.sisTab || "estado";
    const e = await api("/sistemas/estado");
    main.querySelector("h1").insertAdjacentHTML("afterend", `<p class="total" style="margin-top:-8px">Estado de toda la aplicación, errores, funciones que no responden, accesos, publicaciones y respaldos. Se revisa solo cada 5 minutos y avisa cuando algo falla.</p>`);
    const TABS = [["estado", "Estado"], ["errores", `Errores${e.errores_abiertos ? ` (${e.errores_abiertos})` : ""}`], ["funciones", "Funciones"], ["accesos", `Accesos${e.accesos_alertas ? ` (${e.accesos_alertas})` : ""}`],
      ["publicaciones", "Publicaciones y respaldos"], ["actividad", "Actividad"], ["avisos", "Avisos y ajustes"]];
    main.innerHTML += `<div class="sis-banda ${e.nivel}"><span class="sis-luz" style="background:${LUZ[e.nivel]}"></span><b>${esc(e.texto)}</b><span class="total">${e.avisos.map(esc).join(" · ")}</span><span style="flex:1"></span><span class="total">Revisado ${hace(e.revisado_en)}</span></div>
      <div class="fin-barra"><div class="tabs">${TABS.map(([k, t]) => `<button class="${S.sisTab === k ? "on" : ""}" data-st="${k}">${t}</button>`).join("")}</div></div><div id="sis"></div>`;
    main.querySelectorAll("[data-st]").forEach((b) => (b.onclick = () => { S.sisTab = b.dataset.st; pintar(true); }));
    const d = $("#sis"), t = S.sisTab;
    const kpi = (ic, ti, v, n) => `<div class="fin-kpi"><div class="fk-t"><span class="fk-ic">${ic}</span>${ti}</div><div class="fk-v">${v}</div><div class="fk-n">${n}</div></div>`;
    const tabla = (cab, filas, vacio) => `<div class="tabla"><table><thead><tr>${cab.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${filas.length ? filas.join("") : `<tr><td colspan="${cab.length}" class="total" style="text-align:center;padding:22px">${vacio}</td></tr>`}</tbody></table></div>`;
    if (t === "estado") {
      d.innerHTML = `<div class="sis-grid">${e.estado.map((c) => `<div class="card sis-card quieta"><div class="sis-top"><span class="fk-ic">${ICO_SIS[c.clave] || "•"}</span><b>${esc(c.nombre)}</b><span class="sis-luz" style="background:${LUZ[c.nivel]}"></span></div>
          <div class="sis-v">${esc(c.valor)}</div><div class="total">${esc(c.detalle)}</div><div class="total sis-mini">${c.nivel !== "ok" ? `Así desde ${hace(c.desde)}` : `Revisado ${hace(c.en)}`}</div></div>`).join("")}</div>
        <div class="fin-sec-t">Procesos del servidor <small><button class="btn sec chico" id="sproc">⟳ Consultar al servidor</button></small></div><div id="sprocs"><div class="fin-vacio">Consultando…</div></div>`;
      const verProcesos = async () => {
        const box = $("#sprocs"); box.innerHTML = `<div class="fin-vacio">Consultando al servidor…</div>`;
        try {
          const p = await api("/sistemas/procesos");
          const seg = (ms) => (ms == null ? "—" : `${Math.round(ms / 1000)} s`);
          box.innerHTML = `<div class="fin-kpis tres">${kpi("⏱", "Panel en marcha desde", fmt("", p.en_marcha_desde), `Arrancó en ${seg(p.arranque_ms)}${p.arranque_lento ? " · lento" : ""}`)}
              ${kpi("↻", "Arranques hoy", p.arranques_hoy, "Veces que el panel se encendió")}${kpi("⚠", "Caídas hoy", p.caidas_hoy, p.caidas_hoy ? "Se detuvo y volvió a arrancar solo" : "Sin caídas")}</div>` +
            (p.disponible ? tabla(["", "Proceso", "Estado", "Corre con la cuenta", "Última vez que corrió", "Último resultado"], p.procesos.map((x) => `<tr><td><span class="sis-luz" style="background:${LUZ[x.nivel]}"></span></td>
                <td><b>${esc(x.nombre)}</b></td><td>${esc(x.estado)}</td><td>${esc(x.cuenta || "—")}</td><td>${x.ultima ? fmt("", x.ultima) : "—"}</td><td>${x.resultado === 0 ? "Correcto" : x.resultado == null ? "—" : "Código " + x.resultado}</td></tr>`), "Sin procesos.")
              : `<div class="fin-vacio">El estado de los procesos solo se puede leer en el servidor Windows (AHASERVER).</div>`);
        } catch (er) { box.innerHTML = `<p class="error">${esc(er.message)}</p>`; }
      };
      $("#sproc").onclick = verProcesos; verProcesos();
    } else if (t === "errores") {
      const es = await api("/sistemas/errores"), F = (S.sisFil = S.sisFil || {});
      const q = (F.q || "").toLowerCase();
      const fil = es.filter((x) => (!F.estado || x.estado === F.estado) && (!F.origen || x.origen === F.origen) && (!q || (x.mensaje + x.donde + x.usuario).toLowerCase().includes(q)));
      const ET = { nuevo: ["mal", "Nuevo"], revision: ["pend", "En revisión"], resuelto: ["ok", "Resuelto"] };
      d.innerHTML = `<div class="fin-filtros"><input class="finp fbus" id="sq" placeholder="⌕ Buscar error" value="${esc(F.q || "")}">
          <select class="sel" data-sf="estado"><option value="">Todos los estados</option>${Object.entries(ET).map(([k, [, tx]]) => `<option value="${k}" ${F.estado === k ? "selected" : ""}>${tx}</option>`).join("")}</select>
          <select class="sel" data-sf="origen"><option value="">Todas las partes</option>${[["servidor", "Servidor"], ["panel", "Panel"], ["app", "App"]].map(([k, tx]) => `<option value="${k}" ${F.origen === k ? "selected" : ""}>${tx}</option>`).join("")}</select></div>` +
        tabla(["Última vez", "Error", "Dónde", "Usuario", "Veces", "Estado", ""], fil.map((x) => `<tr><td>${fmt("", x.ultima)}</td><td><b>${esc(x.mensaje)}</b>${x.nota ? `<br><small class="total">${esc(x.nota)}${x.atendido_por ? " · " + esc(x.atendido_por) : ""}</small>` : ""}</td>
          <td>${esc(x.donde || x.origen)}</td><td>${esc(x.usuario)}</td><td style="text-align:center"><b>${x.veces}</b></td><td><span class="est ${ET[x.estado][0]}">${ET[x.estado][1]}</span></td>
          <td><button class="btn sec chico" data-ate="${x.id}">Atender</button></td></tr>`), "No hay errores registrados. 🎉") +
        `<p class="total">Los errores iguales se agrupan. Cada uno guarda la pantalla, el usuario y lo que estaba haciendo; nunca claves ni lo que escribió.</p>`;
      d.querySelectorAll("[data-sf]").forEach((x) => (x.onchange = () => { F[x.dataset.sf] = x.value; pintar(true); }));
      let rl; $("#sq").oninput = (ev) => { clearTimeout(rl); rl = setTimeout(() => { F.q = ev.target.value; pintar(true); }, 400); };
      d.querySelectorAll("[data-ate]").forEach((b) => (b.onclick = () => { const x = es.find((y) => y.id === Number(b.dataset.ate));
        cajonFin("Atender error", `<div class="card" style="min-height:0;margin-top:10px"><b>${esc(x.mensaje)}</b><div class="total">${esc(x.donde)} · ${x.veces} vez/veces · primera: ${fmt("", x.primera)}</div></div>` +
          finSel("aes", "Estado", Object.entries(ET).map(([k, [, tx]]) => [k, tx]), x.estado) + `<label class="flab">Nota</label><textarea id="ano" class="finp" rows="3" placeholder="Qué se hizo o qué falta">${esc(x.nota || "")}</textarea>`,
          () => api(`/sistemas/errores/${x.id}`, { method: "PUT", body: { estado: $("#aes").value, nota: $("#ano").value } }), "Departamento de sistemas"); }));
    } else if (t === "funciones") {
      const ok = e.funciones.filter((c) => c.nivel === "ok").length;
      d.innerHTML = `<div class="tabla"><div class="fl-cab"><span>Prueba automática cada 5 minutos · ${ok} de ${e.funciones.length} operativas</span><button class="btn sec chico" id="sprobar">Probar ahora</button></div>
        <table><thead><tr><th></th><th>Función</th><th>Estado</th><th>Detalle</th><th>Última prueba</th><th>Tardó</th></tr></thead><tbody>${e.funciones.map((c) => `<tr><td><span class="sis-luz" style="background:${LUZ[c.nivel]}"></span></td>
          <td><b>${esc(c.nombre)}</b></td><td><span class="est ${c.nivel}">${c.nivel === "ok" ? "Operativa" : "No operativa"}</span></td><td>${esc(c.detalle)}</td><td>${hace(c.en)}</td><td>${(c.ms / 1000).toFixed(1)} s</td></tr>`).join("")}</tbody></table></div>
        <p class="total">Las pruebas solo leen: no crean órdenes ni cobros de prueba.</p>`;
      $("#sprobar").onclick = async () => { $("#sprobar").textContent = "Probando…"; await api("/sistemas/probar", { body: {} }); pintar(true); };
    } else if (t === "accesos") {
      const a = await api("/sistemas/accesos");
      const TN = { mal: "mal", pend: "pend", info: "info", neutro: "neutro" };
      d.innerHTML = `<div class="fin-kpis tres">${kpi("●", "En línea ahora", a.en_linea, `de ${a.total} cuentas del equipo`)}${kpi("!", "Intentos fallidos (24 h)", a.fallidos_24h, a.fallidos_seguidos ? `${a.fallidos_seguidos} cuenta(s) con 5 seguidos` : "Ninguna cuenta con 5 seguidos")}
          ${kpi("⌂", "Equipos nuevos (7 días)", a.equipos_nuevos, "Primera entrada desde ese equipo")}${kpi("☾", "Entradas fuera de horario", a.fuera_horario, "Entre 10 p. m. y 6 a. m. (7 días)")}
          ${kpi("⏸", "Cuentas inactivas +30 días", a.inactivas, "Conviene pausarlas")}${kpi("🔑", "Claves temporales sin cambiar", a.claves_temporales, "Desde hace más de 1 día")}</div>
        <div class="fin-sec-t">Alertas de acceso</div>` + tabla(["Tipo", "Cuenta", "Detalle", "Cuándo", ""], a.alertas.map((x) => `<tr><td><span class="est ${TN[x.nivel]}">${esc(x.tipo_texto)}</span></td><td class="nombre">${esc(x.cuenta)}</td>
          <td>${esc(x.detalle)}</td><td>${fmt("", x.en)}</td><td>${x.accion === "pausar" && a.puede_pausar ? `<button class="btn sec chico" data-pau="${x.user_id}">Pausar cuenta</button>` : ""}</td></tr>`), "Sin alertas de acceso.") +
        `<div class="fin-sec-t">Quién está dentro ahora</div><p class="total" style="margin-top:-4px">En tiempo real: la sesión del panel se cierra sola a los ${a.inactividad_min || 15} minutos sin actividad (mouse, teclado o pantalla).</p>` + tabla(["Persona", "Rol", "Equipo", "IP", "Última actividad", ""], a.dentro.map((x) => `<tr><td><span class="sis-luz" style="background:#1FB57F"></span> <b class="nombre">${esc(x.nombre)}</b>${x.soy_yo ? ' <span class="est neutro">Tú</span>' : ""}</td>
          <td>${esc(x.rol)}</td><td>${esc(x.dispositivo)}</td><td>${esc(x.ip || "—")}</td><td>${hace(x.ultima)}</td><td>${x.soy_yo || x.principal || !x.sesion ? "" : `<button class="btn rojo chico" data-ces="${x.sesion}" data-nom="${esc(x.nombre)}">Cerrar sesión</button>`}</td></tr>`), "Nadie del equipo está dentro en este momento.") +
        `<p class="total">Los cambios sensibles (cuentas creadas, roles, permisos, claves restablecidas) se ven en Auditoría del equipo y en el Historial de actividad.</p>`;
      d.querySelectorAll("[data-ces]").forEach((b) => (b.onclick = () => cajonFin("Cerrar sesión a distancia", `<p class="total">Se cierran todas las sesiones abiertas de <b>${b.dataset.nom}</b>. Podrá volver a entrar con su clave.</p>`,
        () => api(`/sistemas/sesiones/${b.dataset.ces}/cerrar`, { body: {} }), "Departamento de sistemas")));
      d.querySelectorAll("[data-pau]").forEach((b) => (b.onclick = () => cajonFin("Pausar cuenta", `<p class="total">La persona no podrá entrar hasta que el CEO la vuelva a activar en Usuarios y permisos.</p>`,
        () => api(`/ceo/usuarios/${b.dataset.pau}`, { method: "PUT", body: { activo: false } }), "Departamento de sistemas")));
    } else if (t === "publicaciones") {
      const p = await api("/sistemas/publicaciones");
      d.innerHTML = `<div class="fin-kpis tres">${kpi("⇪", "Versión instalada", esc(p.version || "—"), p.publicaciones[0] ? `Última: ${esc(p.publicaciones[0].en)}` : "Sin registro")}
          ${kpi("⟳", "Revisa cambios", "Cada 5 min", "Rama produccion de GitHub")}${kpi("🗄", "Último respaldo", p.ultimo_respaldo ? esc(p.ultimo_respaldo.en) : "—", p.ultimo_respaldo ? `${p.ultimo_respaldo.tamano_kb} KB · ${p.ultimo_respaldo.tipo.toLowerCase()}` : "Sin respaldos")}</div>
        <div class="sis-dos"><div><div class="fin-sec-t">Publicaciones</div>${tabla(["Cuándo", "Versión", "Pruebas", "Resultado"], p.publicaciones.map((x) => `<tr><td>${esc(x.en)}</td><td><b>${esc(x.version)}</b></td><td>${esc(x.pruebas)}</td><td><span class="est ${x.nivel}">${esc(x.resultado)}</span></td></tr>`), "Sin publicaciones registradas.")}</div>
        <div><div class="fin-sec-t">Respaldos</div>${tabla(["Cuándo", "Tipo", "Tamaño", "Resultado"], p.respaldos.map((x) => `<tr><td>${esc(x.en)}</td><td>${esc(x.tipo)}</td><td>${x.tamano_kb} KB</td><td><span class="est ok">OK</span></td></tr>`)
          .concat(p.copia_externa ? [] : [`<tr><td>—</td><td>Copia externa (R2)</td><td>—</td><td><span class="est pend">Sin configurar</span></td></tr>`]), "Sin respaldos.")}</div></div>`;
    } else if (t === "actividad") {
      const a = await api("/sistemas/actividad"), mx = Math.max(1, ...a.por_hora);
      d.innerHTML = `<div class="fin-kpis tres">${kpi("👥", "Personas hoy", a.personas, "En el panel y la caja")}${kpi("▤", "Pantallas abiertas hoy", a.pantallas, a.pico != null ? `Pico a las ${a.pico}:00` : "Sin actividad todavía")}${kpi("🛒", "Órdenes hoy", a.ordenes, "Registradas en caja")}</div>
        <div class="sis-dos"><div class="card quieta"><div class="tit"><span>Uso por hora · hoy</span></div><div class="sis-barras">${a.por_hora.map((v, h) => `<div class="sis-bar" title="${h}:00 · ${v}"><i style="height:${Math.max(3, (v / mx) * 100)}%"></i><span>${h}</span></div>`).join("")}</div></div>
        <div class="card quieta"><div class="tit"><span>Pantallas más lentas</span></div>${a.lentas.length ? a.lentas.map((x) => `<div class="fm-fila"><span>${esc(x.pantalla)}</span><b>${(x.ms / 1000).toFixed(1)} s</b></div>`).join("") : `<div class="fin-vacio">Todavía no hay mediciones.</div>`}
          <p class="total">Promedio de carga de los últimos 7 días.</p></div></div>`;
    } else {
      const a = await api("/sistemas/ajustes");
      const chk = (id, on, txt) => `<label class="sis-regla"><input type="checkbox" id="${id}" ${on ? "checked" : ""}> ${txt}</label>`;
      d.innerHTML = `<div class="sis-dos"><div class="card quieta"><div class="tit"><span>A dónde llegan los avisos</span></div>
          ${chk("cc", a.canales.campanita, "Campanita del panel (rol Sistemas y CEO)")}${chk("ce", a.canales.correo, "Correo a las direcciones de abajo")}${chk("cr", a.canales.resumen, "Resumen diario por correo")}
          <label class="flab">Correos que reciben los avisos (uno por línea)</label><textarea id="scor" class="finp" rows="3">${esc(a.correos.join("\n"))}</textarea>
          <label class="flab">Hora del resumen diario</label><select class="sel" id="shora">${Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${h === a.hora_resumen ? "selected" : ""}>${h}:00</option>`).join("")}</select>
          <div style="margin-top:10px"><button class="btn sec chico" id="sres">Enviar el resumen ahora (prueba)</button> <span class="total" id="sresok"></span></div></div>
        <div class="card quieta"><div class="tit"><span>Cuándo avisar</span></div>${Object.entries(a.reglas_texto).map(([k, tx]) => chk("r-" + k, a.reglas[k], tx)).join("")}</div></div>
        <div class="card quieta" style="margin-top:14px;min-height:0"><div class="tit"><span>Cuánto tiempo se guarda</span></div><div class="fin-filtros" style="margin:8px 0 0">
          ${[["errores", "Errores"], ["accesos", "Accesos"], ["actividad", "Actividad"]].map(([k, tx]) => `<label class="total">${tx} <select class="sel" id="ret-${k}">${[30, 60, 90, 180, 365].map((n) => `<option value="${n}" ${n === a.retencion[k] ? "selected" : ""}>${n} días</option>`).join("")}</select></label>`).join("")}</div>
          <p class="total">Lo más viejo se borra solo una vez al día.</p><button class="btn pri" id="sguar">Guardar</button> <span class="total" id="sguarok"></span><p class="error" id="serr"></p></div>`;
      $("#sres").onclick = async () => { try { const r = await api("/sistemas/resumen", { body: {} }); $("#sresok").textContent = `Enviado a ${r.a.join(", ")}`; } catch (er) { $("#sresok").textContent = er.message; } };
      $("#sguar").onclick = async () => {
        try {
          await api("/sistemas/ajustes", { method: "PUT", body: { correos: $("#scor").value.split(/[\n,;]+/), canales: { campanita: $("#cc").checked, correo: $("#ce").checked, resumen: $("#cr").checked },
            hora_resumen: Number($("#shora").value), reglas: Object.fromEntries(Object.keys(a.reglas_texto).map((k) => [k, $("#r-" + k).checked])),
            retencion: { errores: Number($("#ret-errores").value), accesos: Number($("#ret-accesos").value), actividad: Number($("#ret-actividad").value) } } });
          $("#sguarok").textContent = "✓ Guardado"; $("#serr").textContent = "";
        } catch (er) { $("#serr").textContent = er.message; }
      };
    }
  }
  async function cargarQR(img, id) {
    // el servidor genera la imagen del QR
    if (!img) return;
    const r = await fetch(`/admin/qrs/${id}.png`, { headers: { Authorization: "Bearer " + S.token } });
    if (r.ok) img.src = URL.createObjectURL(await r.blob());
  }

  // ---------- Centro de mando: usuarios del personal, claves y limitaciones ----------
  // ---------- Finanzas y contabilidad ----------
  // 1.3.9: Finanzas (el dinero del negocio: resultados, cobros, reclamos y deudas) y Contabilidad (el registro: libro, gastos,
  // conciliación, cierre de caja, bancos y tipos de pago) son módulos separados, cada uno con su permiso
  const FIN_TABS = [["resumen", "Resumen", "Finanzas"], ["pagos", "Pagos recibidos", "Pagos recibidos"], ["reclamos", "Reclamos", "Reclamos"], ["pendientes", "Por cobrar y pagar", "Por cobrar y por pagar"],
    ["movimientos", "Movimientos", "Movimientos"], ["gastos", "Gastos", "Gastos"], ["cierre", "Cierre de caja", "Cierre de caja"],
    ["cuentas", "Bancos y cuentas", "Bancos y cuentas"], ["medios", "Tipos de pago", "Tipos de pago"]];
  const CONTA_TABS = ["movimientos", "gastos", "cierre", "cuentas", "medios"];
  const modFin = (k) => (CONTA_TABS.includes(k) ? "contabilidad" : "finanzas");
  const FIN_TEXTO = {
    movimientos: "Libro único de ingresos y gastos, con filtros y conciliación.",
    pagos: "Todo lo que entró: los cobros de la caja, los presupuestos y las penalidades llegan solos; los demás ingresos se registran con «＋ Ingreso».",
    gastos: "Pagos a técnicos, materiales, nómina, servidor, publicidad, comisiones, impuestos y reembolsos.",
    reclamos: "Reclamos de dinero de clientes o tiendas. Al marcar uno como «Reembolsado», el reembolso queda registrado como gasto.",
    pendientes: "Se arma solo con lo que ocurre en las aplicaciones y los gastos que registres. El sistema no mueve dinero: deja constancia de lo que ya pagaste o recibiste.",
    cierre: "Compara lo que el sistema dice que se cobró en la caja de la tienda con lo que se contó. No incluye presupuestos ni penalidades, que se confirman aparte.",
  };
  const GRAD = { zelle: "g-zelle", efectivo: "g-cash", banco_nacional: "g-nac", banco_internacional: "g-int", otro: "g-otro" };
  const ICONO_MEDIO = { zelle: "Z", efectivo: "$", banco_nacional: "🏦", banco_internacional: "🌎", otro: "＋" };
  const m2 = (x) => Number(x || 0).toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const dmy = (f) => (f ? String(f).slice(0, 10).split("-").reverse().join("/") : "—");
  const hoyLocal = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const restaDias = (iso, n) => { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };
  function lineas(a, b, alto = 150) {
    const n = Math.max(a.length, 2), max = Math.max(1, ...a, ...b), w = 600;
    const ruta = (serie) => serie.map((v, i) => `${i ? "L" : "M"}${((i * w) / (n - 1)).toFixed(1)} ${(alto - 10 - (v / max) * (alto - 30)).toFixed(1)}`).join(" ");
    return `<svg class="fin-lineas" viewBox="0 0 ${w} ${alto}" preserveAspectRatio="none">
      <defs><linearGradient id="gi" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
      <path d="${ruta(a)} L${w} ${alto} L0 ${alto} Z" fill="url(#gi)"/><path d="${ruta(a)}" fill="none" stroke="#fff" stroke-width="2.6" vector-effect="non-scaling-stroke"/>
      <path d="${ruta(b)}" fill="none" stroke="#FFC9A8" stroke-width="2" stroke-dasharray="6 5" vector-effect="non-scaling-stroke"/></svg>`;
  }
  function anillo(pc, color = "#fff") {
    const r = 26, c = 2 * Math.PI * r, v = Math.max(0, Math.min(100, pc || 0));
    return `<svg width="70" height="70" viewBox="0 0 70 70"><circle cx="35" cy="35" r="${r}" stroke="rgba(255,255,255,.22)" stroke-width="7" fill="none"/>
      <circle cx="35" cy="35" r="${r}" stroke="${color}" stroke-width="7" fill="none" stroke-linecap="round" stroke-dasharray="${(c * v) / 100} ${c}" transform="rotate(-90 35 35)"/>
      <text x="35" y="40" text-anchor="middle" font-size="15" font-weight="800" fill="#fff">${Math.round(v)}%</text></svg>`;
  }
  function barritas(vals) {
    const max = Math.max(1, ...vals);
    return `<div class="barritas">${vals.map((v) => `<i style="height:${Math.max(6, (v / max) * 100)}%"></i>`).join("")}</div>`;
  }
  // ---------- Período compartido (Marketing, Ventas, Finanzas e Historial): atajos y un desplegable para escribir desde/hasta ----------
  const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const fechaLarga = (iso) => { const [a, m, d] = String(iso).split("-").map(Number); return `${String(d).padStart(2, "0")} ${MESES[m - 1].slice(0, 3)} ${a}`; };
  const diasEntre = (a, b) => Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / 864e5) + 1;
  const isoDe = (a, m, d) => `${a}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  function periodoInicial() { if (!S.finHasta) { S.finPre = "30"; S.finHasta = hoyLocal(); S.finDesde = restaDias(S.finHasta, 29); } }
  function atajo(k) {
    const h = hoyLocal(), [a, m] = h.split("-").map(Number);
    if (k === "mes") return [isoDe(a, m, 1), h];
    if (k === "mes_pasado") { const pa = m === 1 ? a - 1 : a, pm = m === 1 ? 12 : m - 1; return [isoDe(pa, pm, 1), isoDe(pa, pm, new Date(pa, pm, 0).getDate())]; }
    if (k === "ano") return [isoDe(a, 1, 1), h];
    if (k === "ano_pasado") return [isoDe(a - 1, 1, 1), isoDe(a - 1, 12, 31)];
    const n = { hoy: 1, 7: 7, 30: 30, 90: 90, 365: 365 }[k]; return [restaDias(h, n - 1), h];
  }
  function finPeriodo() {
    periodoInicial();
    const pre = [["hoy", "Hoy"], ["7", "7 días"], ["30", "30 días"], ["90", "90 días"], ["mes", "Este mes"], ["ano", "Este año"]];
    const campos = (id, iso) => { const [a, m, d] = iso.split("-").map(Number);
      return `<div class="per-fila"><span class="per-et">${id === "d" ? "Desde" : "Hasta"}</span>
        <label><small>Día</small><input class="per-in per-dia" id="per-${id}d" inputmode="numeric" maxlength="2" value="${String(d).padStart(2, "0")}" aria-label="Día"></label>
        <label><small>Mes</small><select class="per-in per-mes" id="per-${id}m" aria-label="Mes">${MESES.map((x, i) => `<option value="${i + 1}" ${i + 1 === m ? "selected" : ""}>${x[0].toUpperCase() + x.slice(1)}</option>`).join("")}</select></label>
        <label><small>Año</small><input class="per-in per-ano" id="per-${id}a" inputmode="numeric" maxlength="4" value="${a}" aria-label="Año"></label></div>`; };
    const n = diasEntre(S.finDesde, S.finHasta);
    return `<div class="per"><div class="per-pre" role="group" aria-label="Atajos de período">${pre.map(([k, t]) => `<button class="${S.finPre === k ? "on" : ""}" data-pre="${k}">${t}</button>`).join("")}</div>
      <div class="per-sel"><button class="per-btn ${S.finPre ? "" : "on"}" id="per-btn" aria-haspopup="dialog" aria-expanded="false">
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 10h18M8 3v4M16 3v4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
          <span class="per-r"><b>${fechaLarga(S.finDesde)}</b><i>→</i><b>${fechaLarga(S.finHasta)}</b></span><span class="per-n">${n === 1 ? "1 día" : n + " días"}</span><span class="per-fl">${CHEV}</span></button>
        <div class="per-pop" id="per-pop" role="dialog" aria-label="Elegir período" hidden>
          <div class="per-tit">Elige el período</div>${campos("d", S.finDesde)}${campos("h", S.finHasta)}
          <div class="per-at">${[["mes_pasado", "Mes pasado"], ["mes", "Este mes"], ["ano_pasado", "Año pasado"], ["ano", "Este año"]].map(([k, t]) => `<button data-at="${k}">${t}</button>`).join("")}</div>
          <p class="per-err" id="per-err" role="alert"></p>
          <div class="per-acc"><button class="btn sec" id="per-no">Cancelar</button><button class="btn pri" id="per-si">Aplicar</button></div></div></div></div>`;
  }
  function enlazarPeriodo(raiz) {
    const aplicar = (d, h, pre = "") => { S.finDesde = d; S.finHasta = h; S.finPre = pre; S.finPag = 1; pintar(true); };
    raiz.querySelectorAll("[data-pre]").forEach((b) => (b.onclick = () => { const [d, h] = atajo(b.dataset.pre); aplicar(d, h, b.dataset.pre); }));
    const btn = raiz.querySelector("#per-btn"), pop = raiz.querySelector("#per-pop");
    if (!btn || !pop) return;
    const cerrar = () => { pop.hidden = true; btn.setAttribute("aria-expanded", "false"); document.removeEventListener("mousedown", fuera); document.removeEventListener("keydown", tecla); };
    const fuera = (e) => { if (!pop.contains(e.target) && !btn.contains(e.target)) cerrar(); };
    const tecla = (e) => { if (e.key === "Escape") { cerrar(); btn.focus(); } if (e.key === "Enter" && pop.contains(e.target)) { e.preventDefault(); listo(); } };
    btn.onclick = () => { if (!pop.hidden) return cerrar(); pop.hidden = false; btn.setAttribute("aria-expanded", "true"); pop.querySelector("#per-dd").select();
      setTimeout(() => { document.addEventListener("mousedown", fuera); document.addEventListener("keydown", tecla); }); };
    const leer = (id) => { const d = Number(pop.querySelector(`#per-${id}d`).value), m = Number(pop.querySelector(`#per-${id}m`).value), a = Number(pop.querySelector(`#per-${id}a`).value);
      if (!(a >= 2020 && a <= 2100) || !(d >= 1 && d <= new Date(a, m, 0).getDate())) return null; return isoDe(a, m, d); };
    const poner = (id, iso) => { const [a, m, d] = iso.split("-").map(Number); pop.querySelector(`#per-${id}d`).value = String(d).padStart(2, "0"); pop.querySelector(`#per-${id}m`).value = m; pop.querySelector(`#per-${id}a`).value = a; };
    pop.querySelectorAll("[data-at]").forEach((b) => (b.onclick = () => { const [d, h] = atajo(b.dataset.at); poner("d", d); poner("h", h); }));
    pop.querySelectorAll(".per-dia,.per-ano").forEach((x) => (x.oninput = () => { x.value = x.value.replace(/\D/g, ""); if (x.classList.contains("per-dia") && x.value.length === 2) x.closest(".per-fila").querySelector(".per-mes").focus(); }));
    const err = pop.querySelector("#per-err");
    const listo = () => { const d = leer("d"), h = leer("h");
      if (!d || !h) return (err.textContent = `Revisa ${!d ? "la fecha «Desde»" : "la fecha «Hasta»"}: ese día no existe.`);
      if (d > h) return (err.textContent = "«Desde» no puede ser después de «Hasta».");
      if (diasEntre(d, h) > 1100) return (err.textContent = "El período puede ser de hasta 3 años.");
      cerrar(); aplicar(d, h); };
    pop.querySelector("#per-si").onclick = listo; pop.querySelector("#per-no").onclick = cerrar;
  }

  async function finanzas(main, modo = "finanzas") {
    const TABS = FIN_TABS.filter(([k]) => modFin(k) === modo);
    if (!TABS.some(([k]) => k === S.finTab)) S.finTab = TABS[0][0];
    if (!S.finHasta) { S.finPre = "30"; S.finHasta = hoyLocal(); S.finDesde = restaDias(S.finHasta, 29); }
    const gen = S.pintaGen, cat = await api("/finanzas/catalogo");
    if (gen !== S.pintaGen) return;
    const edita = modo === "finanzas" ? cat.puede_editar : cat.puede_editar_conta, tab = TABS.find((x) => x[0] === S.finTab) || TABS[0];
    const modTxt = modo === "finanzas" ? "Finanzas" : "Contabilidad";
    main.querySelector(".migas").innerHTML = `${modTxt} › <b>${esc(tab[2])}</b>`; main.querySelector("h1").textContent = tab[2];
    main.innerHTML += `<div class="fin-barra"><div class="tabs">${TABS.map(([k, t]) => `<button class="${S.finTab === k ? "on" : ""}" data-ft="${k}">${t}</button>`).join("")}</div></div>
      ${edita ? `<div class="fin-acc"><button class="btn sec" data-nuevo="ingreso">＋ Ingreso</button>${modo === "finanzas" ? `<button class="btn pri" data-nuevo="reclamo">＋ Reclamo</button>` : `<button class="btn pri" data-nuevo="gasto">＋ Registrar gasto</button>`}</div>` : ""}<div id="fin"></div>`;
    main.querySelectorAll("[data-ft]").forEach((b) => (b.onclick = () => { S.finTab = b.dataset.ft; S.finPag = 1; S.finFil = {}; pintar(true); }));
    main.querySelectorAll("[data-nuevo]").forEach((b) => (b.onclick = () => (b.dataset.nuevo === "reclamo" ? fichaReclamo(cat, null) : fichaMovimiento(cat, b.dataset.nuevo))));
    const fin = $("#fin");
    if (S.finTab === "resumen") return finResumen(fin, cat);
    if (["movimientos", "pagos", "gastos"].includes(S.finTab)) return finLibro(fin, cat);
    if (S.finTab === "reclamos") return finReclamos(fin, cat);
    if (S.finTab === "pendientes") return finPendientes(fin, cat);
    if (S.finTab === "cierre") return finCierre(fin, cat);
    if (S.finTab === "cuentas") return finCuentas(fin, cat);
    return finMedios(fin, cat);
  }
  const pctVs = (v, malo) => v === null || v === undefined ? `<span class="fk-vs">Sin período anterior</span>`
    : `<span class="fk-vs ${(v >= 0) !== !!malo ? "sube" : "baja"}">${v >= 0 ? "↗" : "↘"} ${m2(Math.abs(v))}% vs. anterior</span>`;
  function barrasLista(items, total) {
    const max = Math.max(1, ...items.map((x) => Number(x.usd)));
    return items.length ? items.map((x) => `<div class="fb-fila"><div class="fb-t"><span>${esc(x.nombre)}</span><b>$${m2(x.usd)}</b></div><i style="width:${(Number(x.usd) * 100) / max}%"></i></div>`).join("")
      : `<div class="fin-vacio">Nada en este período.</div>`;
  }
  async function finResumen(fin, cat) {
    const [r, recl] = await Promise.all([api(`/finanzas/tablero?desde=${S.finDesde}&hasta=${S.finHasta}`), api("/finanzas/reclamos")]);
    const abiertos = recl.filter((x) => ["abierto", "en_revision"].includes(x.estado)).slice(0, 3);
    const ing = Number(r.ingresos_usd), gas = Number(r.gastos_usd), res = Number(r.resultado_usd);
    const tile = (ic, t, v, nota, serie) => `<div class="fin-kpi"><div class="fk-t"><span class="fk-ic">${ic}</span>${t}</div><div class="fk-v">${v}</div><div class="fk-n">${nota}</div>${serie ? spark(serie, 30) : ""}</div>`;
    fin.innerHTML = finPeriodo() + `<div class="fin-kpis tres">
        ${tile("↗", "Ingresos", "$" + m2(ing), pctVs(r.var_ingresos), r.serie_ingresos)}
        ${tile("↘", "Gastos", "$" + m2(gas), pctVs(r.var_gastos, true), r.serie_gastos)}
        ${tile("≈", "Resultado", (res < 0 ? "−$" : "$") + m2(Math.abs(res)), pctVs(r.var_resultado))}
        ${tile("%", "Margen", r.margen === null ? "—" : r.margen + "%", "Resultado sobre ingresos")}
        ${tile("!", "Reclamos abiertos", r.reclamos_abiertos, "$" + m2(r.reclamos_monto_usd) + " en disputa")}
        ${tile("Bs", "Tasa BCV", r.tasa ? m2(r.tasa) : "—", r.tasa ? "Bs por USD" : "Sin cargar")}
        ${tile("←", "Por cobrar", "$" + m2(r.por_cobrar_usd), `${r.por_cobrar_n} cuenta(s) · ${r.por_confirmar_n} pago(s) por confirmar ($${m2(r.por_confirmar_usd)})`)}
        ${tile("→", "Por pagar", "$" + m2(r.por_pagar_usd), `${r.por_pagar_n} cuenta(s) · incluye $${m2(r.propinas_por_pagar_usd)} de propinas`)}
        ${tile("✓", "Sin conciliar", r.sin_conciliar, "Movimientos por comprobar en el banco o la caja")}</div>
      <div class="fin-medio">
        <div class="fin-lado"><div class="fin-lado-t">⚑ Reclamos por atender <a href="#" data-ir="reclamos">Ver todos</a></div>
          ${abiertos.length ? abiertos.map((x, i) => `<div class="mini-grad mg${i}" data-rec="${x.id}"><span class="chip-est">${esc(x.estado_texto)}</span><b>$${m2(x.monto_usd)}</b>
            <div class="mg-t">${esc(x.cliente)}</div><div class="mg-s">${esc(x.motivo)}${x.orden ? " · " + esc(x.orden) : ""}</div><span class="mg-ir">›</span></div>`).join("")
            : `<div class="fin-vacio">Sin reclamos abiertos.</div>`}
          <div class="fin-lado-t" style="margin-top:12px">⇄ Bancos y cuentas <a href="#" data-ir="cuentas">Ver todas</a></div>
          ${r.cuentas.length ? r.cuentas.slice(0, 3).map((c) => `<div class="cta-mini"><span class="fk-ic">${ICONO_MEDIO[c.categoria] || "🏦"}</span><div><b>${esc(c.nombre)}</b><small>${esc(c.categoria_texto)}${c.identificador ? " · " + esc(c.identificador) : ""}</small></div><span>${c.moneda === "Bs" ? "Bs" : "$"} ${m2(c.saldo)}</span></div>`).join("")
            : `<div class="fin-vacio">Agrega tus bancos en «Bancos y cuentas».</div>`}
        </div>
        <div class="fin-hero"><div class="fh-top"><span class="chip-est">💼 Estado del negocio</span><span class="chip-est">${dmy(r.desde)} al ${dmy(r.hasta)}</span></div>
          <div class="fh-tit">${res < 0 ? "Pérdida" : "Ganancia"} del período</div><div class="fh-num">${res < 0 ? "−" : ""}$${m2(Math.abs(res))}</div>
          <div class="fh-sub">Entraron <b>$${m2(ing)}</b> y salieron <b>$${m2(gas)}</b> · <span class="ley"><i></i>Ingresos</span> <span class="ley l2"><i></i>Gastos</span></div>
          ${lineas(r.serie_ingresos, r.serie_gastos)}
          <div class="fh-acc"><button class="btn blanco" data-ir="pagos">▸ Ver pagos</button><button class="btn vidrio" id="fexp">⇩ Exportar</button></div></div>
      </div>
      <div class="fin-sec-t">Ingresos por tipo de pago <small>$${m2(ing)} en el período</small></div>
      <div class="fin-grads">${r.por_tipo_pago.map((x) => `<div class="grad ${GRAD[x.categoria]}"><div class="gr-top"><span class="chip-est">${x.pct ? x.pct + "%" : "—"}</span><span class="gr-ic">${ICONO_MEDIO[x.categoria]}</span></div>
          <div class="gr-c">${anillo(x.pct)}</div><div class="gr-t">${esc(x.nombre)}</div><div class="gr-v">$${m2(x.usd)}</div></div>`).join("")}</div>
      <div class="card fin-bloque"><div class="tit"><span>Ingresos por concepto</span></div>${barrasLista(r.por_concepto)}</div>
      <div class="card fin-bloque"><div class="tit"><span>Gastos por categoría</span></div>${barrasLista(r.por_gasto)}</div>
      <div class="card fin-bloque"><div class="tit"><span>Ingresos por tienda</span></div>${barrasLista(r.por_tienda)}</div>
      <div class="card fin-bloque"><div class="tit"><span>Ingresos por método</span><span class="total">USD: $${m2(r.metodo_usd)} · Bs: $${m2(r.metodo_bs)}</span></div>
        ${r.por_metodo.length ? r.por_metodo.map((m) => `<div class="fm-fila"><div><span>${esc(m.metodo)} (${m.cobros})</span>${m.bs ? `<small>Bs ${m2(m.bs)}</small>` : ""}</div><b>$${m2(m.usd)}</b></div>`).join("") : `<div class="fin-vacio">Nada en este período.</div>`}</div>
      <p class="total fin-nota">Solo cuenta lo confirmado. Las propinas no son ingreso ni gasto de AHA HOME: pertenecen a los técnicos. Los montos en bolívares usan la tasa BCV guardada en cada cobro.</p>`;
    enlazarPeriodo(fin);
    fin.querySelectorAll("[data-ir]").forEach((a) => (a.onclick = (e) => { e.preventDefault(); S.finTab = a.dataset.ir; S.finPag = 1; S.finFil = {};
      if (modFin(a.dataset.ir) === S.ruta) pintar(true); else location.hash = modFin(a.dataset.ir); }));
    fin.querySelectorAll("[data-rec]").forEach((d) => (d.onclick = () => fichaReclamo(cat, recl.find((x) => x.id === Number(d.dataset.rec)))));
    $("#fexp").onclick = async () => { const l = await api(`/finanzas/libro?desde=${S.finDesde}&hasta=${S.finHasta}`); descargarLibro(l.filas, "finanzas"); };
  }
  function descargarLibro(filas, nombre) {
    const csv = [["Fecha", "Tipo", "Concepto", "Detalle", "Orden", "Cliente o beneficiario", "Tipo de pago", "Referencia", "Cuenta", "Monto USD", "Monto Bs", "Estado", "Conciliado", "Tienda"]]
      .concat(filas.map((f) => [f.fecha, f.tipo === "ingreso" ? "Ingreso" : "Gasto", f.concepto, f.detalle, f.orden, f.cliente, f.medio, f.referencia, f.cuenta,
        (f.tipo === "gasto" ? "-" : "") + f.monto_usd, f.monto_bs || "", f.estado, f.conciliado ? "Sí" : "No", f.tienda]))
      .map((l) => l.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(";")).join("\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv" }));
    a.download = `aha-home-${nombre}-${S.finDesde}-a-${S.finHasta}.csv`; a.click();
    api("/panel-api/actividad", { body: { tipo: "descarga", texto: `Descargó ${nombre} (${dmy(S.finDesde)} al ${dmy(S.finHasta)})` } }).catch(() => {});
  }
  function tablaFin(cols, filas, acc) {
    return `<div class="tabla"><table><thead><tr>${cols.map(([, t]) => `<th>${t}</th>`).join("")}${acc ? "<th></th>" : ""}</tr></thead><tbody>
      ${filas.length ? filas.map((f, i) => `<tr>${cols.map(([k]) => `<td>${f[k] ?? "—"}</td>`).join("")}${acc ? `<td>${acc(f, i)}</td>` : ""}</tr>`).join("") : `<tr><td colspan="${cols.length + 1}" class="total" style="text-align:center;padding:26px">Todavía no hay registros.</td></tr>`}</tbody></table></div>`;
  }
  const estFin = (e) => `<span class="est ${{ cobrado: "ok", confirmado: "ok", conciliado: "ok", reembolsado: "ok", registrado: "neutro", abierto: "pend", en_revision: "pend", "por confirmar": "pend", "por pagar": "info", anulado: "mal", rechazado: "mal" }[e] || "neutro"}">${esc(String(e).replace("_", " "))}</span>`;
  async function finLibro(fin, cat) {
    const l = await api(`/finanzas/libro?desde=${S.finDesde}&hasta=${S.finHasta}`);
    const F = (S.finFil = S.finFil || {}), tab = S.finTab;
    const base = l.filas.filter((f) => tab === "movimientos" || (tab === "pagos" ? f.tipo === "ingreso" : f.tipo === "gasto"));
    const q = (F.q || "").toLowerCase();
    const filas = base.filter((f) => (!F.tipo || f.tipo === F.tipo) && (!F.concepto || f.concepto === F.concepto) && (!F.medio || f.medio === F.medio) && (!F.estado || f.estado === F.estado)
      && (!F.tienda || f.tienda === F.tienda) && (!F.conc || (F.conc === "si" ? f.conciliado : !f.conciliado))
      && (!q || [f.orden, f.cliente, f.referencia, f.concepto, f.detalle].some((v) => String(v || "").toLowerCase().includes(q))));
    const cuenta = (f) => f.estado === "confirmado" && !f.propina;
    const entra = filas.filter((f) => cuenta(f) && f.tipo === "ingreso").reduce((a, f) => a + Number(f.monto_usd), 0);
    const sale = filas.filter((f) => cuenta(f) && f.tipo === "gasto").reduce((a, f) => a + Number(f.monto_usd), 0);
    const porPag = 25, paginas = Math.max(1, Math.ceil(filas.length / porPag)); S.finPag = Math.min(S.finPag || 1, paginas);
    const vista = filas.slice((S.finPag - 1) * porPag, S.finPag * porPag);
    const sel = (k, todos, ops) => `<select class="sel" data-fil="${k}"><option value="">${todos}</option>${ops.map(([v, t]) => `<option value="${esc(v)}" ${F[k] === v ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>`;
    const uniq = (k) => [...new Set(base.map((f) => f[k]))].filter(Boolean).sort().map((v) => [v, v]);
    fin.innerHTML = `<div class="fin-desc"><p class="total">${FIN_TEXTO[tab]}</p><button class="btn sec" id="fcsv">⬇ Descargar Excel (CSV)</button></div>` + finPeriodo() +
      `<div class="fin-filtros"><input class="finp fbus" id="fq" placeholder="⌕ Orden, cliente, referencia" value="${esc(F.q || "")}">
        ${tab === "movimientos" ? sel("tipo", "Ingresos y gastos", [["ingreso", "Solo ingresos"], ["gasto", "Solo gastos"]]) : ""}
        ${sel("concepto", "Todos los conceptos", uniq("concepto"))}${sel("medio", "Todos los tipos de pago", uniq("medio"))}
        ${sel("estado", "Todos los estados", [["confirmado", "Confirmado"], ["por confirmar", "Por confirmar"], ["por pagar", "Por pagar"], ["anulado", "Anulado"]])}
        ${sel("tienda", "Todas las tiendas", uniq("tienda"))}${sel("conc", "Conciliación", [["si", "Conciliado"], ["no", "Sin conciliar"]])}</div>
      <div class="tabla fin-libro"><div class="fl-cab"><span>${filas.length} movimiento(s) · confirmado: entra <b class="sube">$${m2(entra)}</b> · sale <b class="baja">$${m2(sale)}</b></span></div>
      <table><thead><tr><th>Fecha</th><th>Concepto</th><th>Orden</th><th>Cliente o beneficiario</th><th>Tipo de pago</th><th style="text-align:right">Monto</th><th>Estado</th><th>Conciliado</th><th></th></tr></thead><tbody>
      ${vista.length ? vista.map((f) => `<tr class="${f.estado === "anulado" ? "anulada" : ""}"><td>${dmy(f.fecha)}</td>
        <td><b>${esc(f.concepto)}</b>${f.detalle ? `<br><small class="total">${esc(f.detalle)}</small>` : ""}</td><td>${esc(f.orden || "—")}</td><td>${esc(f.cliente || "—")}</td>
        <td>${f.medio && f.medio !== "—" ? esc(f.medio) : "—"}${f.referencia || f.cuenta ? `<br><small class="total">${esc([f.referencia, f.cuenta].filter(Boolean).join(" · "))}</small>` : ""}</td>
        <td class="fl-monto ${f.tipo === "ingreso" ? "sube" : "baja"}"><b>${f.tipo === "ingreso" ? "+" : "−"}$${m2(f.monto_usd)}</b>${f.monto_bs ? `<br><small class="total">Bs ${m2(f.monto_bs)}</small>` : ""}</td>
        <td>${estFin(f.estado)}</td>
        <td>${f.estado === "confirmado" ? `<label class="fl-conc"><input type="checkbox" data-conc="${f.clave}" ${f.conciliado ? "checked" : ""} ${cat.puede_editar ? "" : "disabled"}> ${f.conciliado ? "Sí" : "No"}</label>` : "—"}</td>
        <td><div class="acc"><button title="Ver" data-ver="${f.clave}">👁</button>${cat.puede_editar && f.mov_id && f.estado !== "anulado" ? `<button title="Anular" data-anu="${f.mov_id}">⊘</button>` : ""}</div></td></tr>`).join("")
        : `<tr><td colspan="9" class="total" style="text-align:center;padding:26px">No hay movimientos con estos filtros.</td></tr>`}</tbody></table>
      <div class="pie"><span>Página ${S.finPag} de ${paginas}</span><span style="display:flex;gap:8px"><button id="fant" ${S.finPag <= 1 ? "disabled" : ""}>← Anterior</button><button id="fsig" ${S.finPag >= paginas ? "disabled" : ""}>Siguiente →</button></span></div></div>`;
    enlazarPeriodo(fin);
    fin.querySelectorAll("[data-fil]").forEach((s) => (s.onchange = () => { F[s.dataset.fil] = s.value; S.finPag = 1; pintar(true); }));
    let reloj; $("#fq").oninput = (e) => { clearTimeout(reloj); reloj = setTimeout(() => { F.q = e.target.value; S.finPag = 1; pintar(true).then?.(() => { const i = $("#fq"); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }); }, 400); };
    $("#fant").onclick = () => { S.finPag--; pintar(true); }; $("#fsig").onclick = () => { S.finPag++; pintar(true); };
    $("#fcsv").onclick = () => descargarLibro(filas, tab);
    fin.querySelectorAll("[data-conc]").forEach((c) => (c.onchange = () => api("/finanzas/conciliar", { body: { clave: c.dataset.conc, conciliado: c.checked } }).then(() => pintar(true)).catch(() => pintar(true))));
    fin.querySelectorAll("[data-ver]").forEach((b) => (b.onclick = () => verMovimiento(filas.find((f) => f.clave === b.dataset.ver))));
    fin.querySelectorAll("[data-anu]").forEach((b) => (b.onclick = () => cajonFin("Anular movimiento", `<p class="total">El movimiento deja de contar en los totales. No se puede deshacer.</p><label class="flab">Motivo</label><textarea id="amo" class="finp" rows="3" placeholder="Ej. registrado dos veces"></textarea>`,
      () => api(`/finanzas/movimientos/${b.dataset.anu}`, { method: "PUT", body: { estado: "anulado", motivo: $("#amo").value } }))));
  }
  function verMovimiento(f) {
    const fila = (t, v) => v ? `<div class="fv-fila"><span>${t}</span><b>${v}</b></div>` : "";
    const c = cajonFin(esc(f.concepto), `<div class="fv">${fila("Fecha", dmy(f.fecha))}${fila("Tipo", f.tipo === "ingreso" ? "Ingreso" : "Gasto")}${fila("Detalle", esc(f.detalle))}
      ${fila("Orden", esc(f.orden))}${fila("Cliente o beneficiario", esc(f.cliente))}${fila("Tienda", esc(f.tienda))}${fila("Tipo de pago", esc(f.medio))}${fila("Referencia", esc(f.referencia))}
      ${fila("Cuenta", esc(f.cuenta))}${fila("Monto", (f.tipo === "ingreso" ? "+" : "−") + "$" + m2(f.monto_usd))}${fila("Monto en bolívares", f.monto_bs ? "Bs " + m2(f.monto_bs) : "")}
      ${fila("Estado", estFin(f.estado))}${fila("Conciliado", f.estado === "confirmado" ? (f.conciliado ? "Sí" : "No") : "")}${fila("Motivo de anulación", esc(f.motivo_anulacion || ""))}
      ${fila("Origen", { caja: "Caja de la tienda", presupuesto: "Presupuesto", penalidad: "Penalidad", propina: "Propina (es del técnico)", materiales: "Materiales al técnico", manual: "Registro manual" }[f.origen])}</div>`, async () => {});
    c.querySelector("#fg").hidden = true;
  }
  async function finPendientes(fin, cat) {
    const p = await api("/finanzas/pendientes");
    const dias = (n) => `<span class="est ${n >= 7 ? "mal" : "info"}">${n} día(s)</span>`;
    const bloque = (t, sub, total, cols, filas, vacio) => `<div class="tabla fin-pend"><div class="fl-cab"><span><b>${t}</b> · ${filas.length} · ${sub}</span><b>$${m2(total)}</b></div>
      <table><thead><tr>${cols.map(([, h]) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${filas.length ? filas.map((f) => `<tr>${cols.map(([k]) => `<td>${f[k] ?? "—"}</td>`).join("")}</tr>`).join("")
        : `<tr><td colspan="${cols.length}" class="total">${vacio}</td></tr>`}</tbody></table></div>`;
    fin.innerHTML = `<p class="total">${FIN_TEXTO.pendientes}</p>` +
      bloque("Pagos por confirmar", "el cliente dice que pagó", p.confirmar_total, [["concepto", "Concepto"], ["orden", "Orden"], ["cliente", "Cliente"], ["pago", "Pago"], ["dias", "Antigüedad"], ["monto", "Monto"]],
        p.confirmar.map((x) => ({ ...x, concepto: `<b>${esc(x.concepto)}</b>`, cliente: esc(x.cliente), pago: esc(x.pago), dias: dias(x.dias), monto: `<b>$${m2(x.monto_usd)}</b>` })), "Nada pendiente.") +
      bloque("Por cobrar", "falta que el cliente pague", p.cobrar_total, [["concepto", "Concepto"], ["orden", "Orden"], ["cliente", "Cliente"], ["dias", "Antigüedad"], ["monto", "Monto"]],
        p.cobrar.map((x) => ({ ...x, concepto: `<b>${esc(x.concepto)}</b>`, cliente: esc(x.cliente), dias: dias(x.dias), monto: `<b>$${m2(x.monto_usd)}</b>` })), "Nada por cobrar.") +
      bloque("Por pagar", "técnicos, reembolsos y gastos", p.pagar_total, [["concepto", "Concepto"], ["orden", "Orden"], ["quien", "A quién"], ["dias", "Antigüedad"], ["monto", "Monto"], ["acc", ""]],
        p.pagar.map((x) => ({ ...x, concepto: `<b>${esc(x.concepto)}</b>`, quien: esc(x.quien), dias: dias(x.dias), monto: `<b>$${m2(x.monto_usd)}</b>`,
          acc: cat.puede_editar ? `<button class="btn sec" data-pagar="${x.clave}">Registrar pago</button>` : "" })), "Nada por pagar.");
    fin.querySelectorAll("[data-pagar]").forEach((b) => (b.onclick = () => { const x = p.pagar.find((y) => y.clave === b.dataset.pagar);
      cajonFin("Registrar pago", `<div class="card" style="min-height:0;margin-top:10px"><b>${esc(x.concepto)}</b>${x.orden && x.orden !== "—" ? " · " + esc(x.orden) : ""}<div class="total">Para ${esc(x.quien)}</div><div class="grande">$${m2(x.monto_usd)}</div></div>
        ${finSel("pmp", "Tipo de pago", [["", "Elige el tipo de pago"]].concat(cat.medios.filter((m) => m.activo).map((m) => [m.id, m.nombre])), "")}
        ${finSel("pct", "Cuenta (opcional)", [["", "Ninguna"]].concat(cat.cuentas.filter((c) => c.activo).map((c) => [c.id, `${c.nombre} · ${c.moneda}`])), "")}
        ${finCampo("prf", "Referencia", "")}<div class="total">Obligatoria si no es efectivo. El sistema no mueve dinero: deja constancia de lo que ya pagaste.</div>`,
        () => api("/finanzas/pendientes/pagar", { body: { clave: x.clave, medio_id: $("#pmp").value ? Number($("#pmp").value) : null, cuenta_id: $("#pct").value ? Number($("#pct").value) : null, referencia: $("#prf").value } })); }));
  }
  async function finCierre(fin, cat) {
    const tiendas = (await api("/admin/tiendas").catch(() => [])) || [];
    S.cierreTienda = S.cierreTienda || tiendas[0]?.id; S.cierreDia = S.cierreDia || hoyLocal();
    if (!S.cierreTienda) { fin.innerHTML = `<div class="fin-vacio">No hay tiendas registradas.</div>`; return; }
    const [c, hist] = await Promise.all([api(`/finanzas/cierre?tienda_id=${S.cierreTienda}&dia=${S.cierreDia}`), api("/finanzas/cierres")]);
    const mon = (m, v) => (m === "Bs" ? "Bs " : "$") + m2(v);
    const cerrado = c.cerrado;
    fin.innerHTML = `<p class="total">${FIN_TEXTO.cierre}</p>
      <div class="tabla fin-cierre"><div class="fl-cab"><b>${cerrado ? "Caja cerrada" : "Cerrar caja"}</b><span class="fc-sel"><select class="sel" id="ctienda">${c.tiendas.map((t) => `<option value="${t.id}" ${t.id === Number(S.cierreTienda) ? "selected" : ""}>${esc(t.nombre)}</option>`).join("")}</select>
        <input type="date" id="cdia" value="${S.cierreDia}" max="${hoyLocal()}"></span></div>
      <table><thead><tr><th>Método</th><th>Cobros</th><th style="text-align:right">Según el sistema</th><th>Contado</th><th style="text-align:right">Diferencia</th></tr></thead><tbody>
      ${(cerrado ? cerrado.detalle : c.metodos).map((m) => `<tr><td><b>${esc(m.texto)}</b></td><td>${m.cobros}</td><td style="text-align:right"><b>${mon(m.moneda, m.sistema)}</b></td>
        <td>${cerrado ? mon(m.moneda, m.contado) : `<input class="finp fc-in" type="number" step="0.01" min="0" data-cont="${m.metodo}" data-sis="${m.sistema}" data-mon="${m.moneda}" placeholder="0,00">`}</td>
        <td style="text-align:right" class="fc-dif" data-dif="${m.metodo}">${cerrado ? (Number(m.diferencia) ? `<b class="baja">${mon(m.moneda, m.diferencia)}</b>` : "—") : "—"}</td></tr>`).join("")}</tbody></table>
      ${cerrado ? `<div class="fc-pie"><span class="est ${cerrado.cuadra ? "ok" : "mal"}">${cerrado.cuadra ? "Cuadra" : "Con diferencias"}</span> <span class="total">Cerrada por ${esc(cerrado.cerrado_por)} · ${fmt("", cerrado.cerrado_en)}${cerrado.nota ? " · " + esc(cerrado.nota) : ""}</span></div>`
        : cat.puede_editar ? `<div class="fc-pie"><input class="finp" id="cnota" placeholder="Nota (obligatoria si hay diferencias)"><button class="btn pri" id="ccerrar">Cerrar caja</button></div><p class="error" id="cerr"></p>` : ""}</div>
      <div class="fin-sec-t">Cierres anteriores</div>
      ${tablaFin([["dia", "Día"], ["tienda", "Tienda"], ["res", "Resultado"], ["por", "Cerrado por"], ["nota", "Nota"]], hist.map((h) => ({ dia: dmy(h.dia), tienda: `<b class="acento">${esc(h.tienda)}</b>`,
        res: `<span class="est ${h.cuadra ? "ok" : "mal"}">${h.abierto ? "Reabierto" : h.cuadra ? "Cuadra" : "Con diferencias"}</span>${h.diferencias.length ? `<br><small class="total">${h.diferencias.map(esc).join("<br>")}</small>` : ""}`,
        por: `${esc(h.cerrado_por)}<br><small class="total">${fmt("", h.cerrado_en)}</small>`, nota: esc(h.nota || "—"), _h: h })),
        cat.puede_editar ? (f) => (f._h.abierto ? "" : `<button class="btn sec" data-reabrir="${f._h.id}">Reabrir</button>`) : null)}`;
    $("#ctienda").onchange = (e) => { S.cierreTienda = e.target.value; pintar(true); };
    $("#cdia").onchange = (e) => { S.cierreDia = e.target.value; pintar(true); };
    fin.querySelectorAll("[data-cont]").forEach((i) => (i.oninput = () => { const d = Number(i.value || 0) - Number(i.dataset.sis), td = fin.querySelector(`[data-dif="${i.dataset.cont}"]`);
      td.innerHTML = i.value === "" ? "—" : Math.abs(d) < 0.005 ? `<span class="sube">Cuadra</span>` : `<b class="baja">${d > 0 ? "+" : "−"}${mon(i.dataset.mon, Math.abs(d))}</b>`; }));
    const cc = $("#ccerrar"); if (cc) cc.onclick = async () => {
      const contado = {}; fin.querySelectorAll("[data-cont]").forEach((i) => (contado[i.dataset.cont] = Number(i.value || 0)));
      try { await api("/finanzas/cierres", { body: { tienda_id: Number(S.cierreTienda), dia: S.cierreDia, contado, nota: $("#cnota").value } }); pintar(true); }
      catch (e) { $("#cerr").textContent = e.message; } };
    fin.querySelectorAll("[data-reabrir]").forEach((b) => (b.onclick = () => api(`/finanzas/cierres/${b.dataset.reabrir}/reabrir`, { body: {} }).then(() => pintar(true))));
  }
  async function finReclamos(fin, cat) {
    const rs = await api("/finanzas/reclamos");
    fin.innerHTML = `<p class="total">Reclamos de dinero de clientes o tiendas. Al marcar uno como «Reembolsado», el reembolso queda registrado como gasto.</p>` +
      tablaFin([["codigo", "Código"], ["cliente", "Cliente"], ["orden", "Orden"], ["motivo", "Motivo"], ["monto", "Monto"], ["est", "Estado"]],
        rs.map((x) => ({ codigo: `<b>${x.codigo}</b>`, cliente: esc(x.cliente), orden: esc(x.orden || "—"), motivo: esc(x.motivo), monto: "$" + m2(x.monto_usd), est: estFin(x.estado), _x: x })),
        cat.puede_editar ? (f) => `<div class="acc"><button title="Atender" data-rc="${f._x.id}">✎</button></div>` : null);
    fin.querySelectorAll("[data-rc]").forEach((b) => (b.onclick = () => fichaReclamo(cat, rs.find((x) => x.id === Number(b.dataset.rc)))));
  }
  async function finCuentas(fin, cat) {
    const cs = await api("/finanzas/cuentas");
    fin.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><p class="total">Bancos nacionales e internacionales, Zelle y cajas de efectivo donde entra o sale el dinero.</p>
      ${cat.puede_editar ? `<button class="btn pri" id="ncta">＋ Agregar banco o cuenta</button>` : ""}</div>
      <div class="fin-grads">${cs.length ? cs.map((c, i) => `<div class="grad ${({ zelle: "g-zelle", efectivo: "g-cash", banco_nacional: "g-nac", banco_internacional: "g-int" })[c.categoria] || "g-otro"} ${c.activo ? "" : "apagada"}" data-cta="${i}">
          <div class="gr-top"><span class="chip-est">${esc(c.categoria_texto)}</span><span class="gr-ic">${ICONO_MEDIO[c.categoria] || "🏦"}</span></div>
          <div class="gr-t" style="margin-top:22px">${esc(c.nombre)}</div><div class="total" style="color:rgba(255,255,255,.8)">${esc(c.banco || "")} ${esc(c.identificador || "")}</div>
          <div class="gr-v">${c.moneda === "Bs" ? "Bs" : "$"} ${m2(c.saldo ?? c.saldo_inicial)}</div><div class="total" style="color:rgba(255,255,255,.75)">${c.activo ? "Saldo según registros" : "Pausada"}</div></div>`).join("")
        : `<div class="fin-vacio">Todavía no hay cuentas. Agrega tu primer banco.</div>`}</div>`;
    const n = $("#ncta"); if (n) n.onclick = () => fichaCuenta(cat, null);
    if (cat.puede_editar) fin.querySelectorAll("[data-cta]").forEach((d) => (d.onclick = () => fichaCuenta(cat, cs[d.dataset.cta])));
  }
  async function finMedios(fin, cat) {
    fin.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><p class="total">Tipos de pago que acepta AHA HOME. Los de la caja vienen del sistema; puedes agregar otros (por ejemplo Binance, PayPal o cheque).</p>
      ${cat.puede_editar ? `<button class="btn pri" id="nmed">＋ Agregar tipo de pago</button>` : ""}</div>` +
      tablaFin([["nombre", "Tipo de pago"], ["cat", "Categoría"], ["moneda", "Moneda"], ["origen", "Origen"], ["est", "Estado"]],
        cat.medios.map((m) => ({ nombre: `<span class="fk-ic">${ICONO_MEDIO[m.categoria] || "＋"}</span> <b>${esc(m.nombre)}</b>`, cat: esc(m.categoria_texto), moneda: m.moneda,
          origen: m.del_sistema ? '<span class="est neutro">Caja</span>' : '<span class="est pend">Agregado</span>', est: m.activo ? '<span class="est ok">Activo</span>' : '<span class="est mal">Pausado</span>', _m: m })),
        cat.puede_editar ? (f) => `<div class="acc"><button title="Editar" data-med="${f._m.id}">✎</button></div>` : null);
    const n = $("#nmed"); if (n) n.onclick = () => fichaMedio(cat, null);
    fin.querySelectorAll("[data-med]").forEach((b) => (b.onclick = () => fichaMedio(cat, cat.medios.find((m) => m.id === Number(b.dataset.med)))));
  }
  function cajonFin(titulo, cuerpo, alGuardar, seccion = "Finanzas") {
    document.querySelector(".cajon")?.remove();
    const c = document.createElement("div"); c.className = "cajon";
    c.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center"><span class="total">${esc(seccion)}</span><button class="btn sec" id="cer">✕</button></div>
      <h2 style="margin-top:8px">${titulo}</h2>${cuerpo}<div style="margin-top:18px"><button class="btn pri" id="fg">Guardar</button></div><p class="error" id="ferr"></p>`;
    document.body.appendChild(c); $("#cer").onclick = () => c.remove();
    $("#fg").onclick = async () => { try { await alGuardar(); c.remove(); pintar(true); } catch (e) { $("#ferr").textContent = e.message; } };
    return c;
  }
  const finCampo = (id, l, v = "", t = "text", extra = "") => `<label class="flab">${l}</label><input id="${id}" type="${t}" value="${esc(v)}" class="finp" ${extra}>`;
  const finSel = (id, l, ops, v) => `<label class="flab">${l}</label><select id="${id}" class="finp">${ops.map(([k, t]) => `<option value="${k}" ${String(k) === String(v) ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>`;
  function fichaMovimiento(cat, tipo) {
    const cats = Object.entries(tipo === "gasto" ? cat.gastos : cat.ingresos);
    cajonFin(tipo === "gasto" ? "Registrar gasto" : "Registrar ingreso",
      finSel("mc", "Categoría", cats, cats[0][0]) + finCampo("md", "Descripción", "", "text", 'placeholder="Ej. pago semanal grupo A"') +
      finCampo("mb", tipo === "gasto" ? "Beneficiario" : "Cliente o pagador", "", "text", 'placeholder="Opcional"') +
      (tipo === "gasto" ? `<label class="fchk"><input type="checkbox" id="mpp"> Todavía no se ha pagado (dejar por pagar)</label>` : "") +
      finCampo("mf", "Fecha", hoyLocal(), "date") +
      `<div class="fila2"><div>${finCampo("mm", "Monto", "", "number", 'step="0.01" min="0"')}</div><div>${finSel("mo", "Moneda", [["USD", "Dólares"], ["Bs", "Bolívares"]], "USD")}</div></div>
       <div class="total" id="mconv"></div>` +
      finSel("mp", "Tipo de pago", [["", "Elige el tipo de pago"]].concat(cat.medios.filter((m) => m.activo).map((m) => [m.id, m.nombre])), "") +
      finSel("mk", "Cuenta (opcional)", [["", "Ninguna"]].concat(cat.cuentas.filter((c) => c.activo).map((c) => [c.id, `${c.nombre} · ${c.moneda}`])), "") +
      finCampo("mr", "Referencia", "") + `<div class="total">Obligatoria si no es efectivo. Cada cuenta solo recibe pagos de su moneda.</div>` +
      finCampo("mn", "Orden (opcional)", "", "text", 'placeholder="ORD-2612-000123"'),
      () => api("/finanzas/movimientos", { body: { tipo, categoria: $("#mc").value, descripcion: $("#md").value, fecha: $("#mf").value, monto: Number($("#mm").value), moneda: $("#mo").value,
        medio_id: $("#mp").value ? Number($("#mp").value) : null, cuenta_id: $("#mk").value ? Number($("#mk").value) : null, referencia: $("#mr").value, orden: $("#mn").value,
        beneficiario: $("#mb").value, por_pagar: !!$("#mpp")?.checked } }));
    const conv = () => { const v = Number($("#mm").value || 0); $("#mconv").textContent = $("#mo").value === "Bs" && cat.tasa ? `≈ $${m2(v / cat.tasa)} a la tasa BCV de Bs ${m2(cat.tasa)}` : ""; };
    $("#mm").oninput = conv; $("#mo").onchange = conv;
  }
  function fichaReclamo(cat, x) {
    if (!x) return cajonFin("Nuevo reclamo", finCampo("rcl", "Cliente o tienda") + finCampo("ror", "Orden (opcional)", "", "text", 'placeholder="ORD-2612-000123"') +
      `<label class="flab">Motivo</label><textarea id="rmo" class="finp" rows="3" placeholder="Ej. cobro doble en caja"></textarea>` + finCampo("rmn", "Monto en disputa (USD)", "", "number", 'step="0.01" min="0"'),
      () => api("/finanzas/reclamos", { body: { cliente: $("#rcl").value, orden: $("#ror").value, motivo: $("#rmo").value, monto: Number($("#rmn").value || 0) } }));
    if (x.estado === "reembolsado") {
      const c = cajonFin(`Reclamo ${x.codigo}`, `<div class="card" style="min-height:0;margin-top:10px"><b>${esc(x.cliente)}</b>${x.orden ? " · " + esc(x.orden) : ""}<div class="total">${esc(x.motivo)}</div><div class="grande">$${m2(x.monto_usd)}</div></div>
        <div class="aviso-ok" style="margin-top:12px">✓ Reembolsado${x.medio ? " por " + esc(x.medio) : ""}. Un reclamo reembolsado no se reabre ni se paga de nuevo.</div>${x.resolucion ? `<p class="total">${esc(x.resolucion)}</p>` : ""}`, async () => {});
      c.querySelector("#fg").hidden = true; return;
    }
    cajonFin(`Reclamo ${x.codigo}`, `<div class="card" style="min-height:0;margin-top:10px"><b>${esc(x.cliente)}</b>${x.orden ? " · " + esc(x.orden) : ""}<div class="total">${esc(x.motivo)}</div><div class="grande">$${m2(x.monto_usd)}</div></div>` +
      finSel("res", "Estado", Object.entries(cat.estados_reclamo), x.estado) + `<label class="flab">Resolución</label><textarea id="rrs" class="finp" rows="3">${esc(x.resolucion || "")}</textarea>` +
      `<div class="fila2"><div>${finSel("rmp", "Tipo de pago", [["", "Elige"]].concat(cat.medios.filter((m) => m.activo).map((m) => [m.id, m.nombre])), "")}</div>
       <div>${finSel("rct", "Cuenta (opcional)", [["", "Ninguna"]].concat(cat.cuentas.filter((c) => c.activo && c.moneda === "USD").map((c) => [c.id, c.nombre])), "")}</div></div>` +
      finCampo("rrf", "Referencia", "") +
      `<div class="total" style="margin-top:8px">Obligatoria si no es efectivo. Al marcarlo «Reembolsado» el sistema no mueve dinero: deja constancia de lo que ya devolviste y lo suma a los gastos. No puede superar lo pagado en la orden.</div>`,
      () => api(`/finanzas/reclamos/${x.id}`, { method: "PUT", body: { estado: $("#res").value, resolucion: $("#rrs").value, medio_id: $("#rmp").value ? Number($("#rmp").value) : null,
        cuenta_id: $("#rct").value ? Number($("#rct").value) : null, referencia: $("#rrf").value } }));
  }
  function fichaCuenta(cat, c) {
    cajonFin(c ? esc(c.nombre) : "Agregar banco o cuenta",
      finCampo("cn", "Nombre", c?.nombre, "text", 'placeholder="Ej. Banesco operativa"') + finSel("cc", "Tipo", Object.entries(cat.categorias_medio), c?.categoria || "banco_nacional") +
      finCampo("cb", "Banco", c?.banco, "text", 'placeholder="Ej. Banesco, Mercantil, Bank of America"') + finSel("cm", "Moneda", [["Bs", "Bolívares"], ["USD", "Dólares"]], c?.moneda || "Bs") +
      finCampo("ct", "Titular", c?.titular, "text", 'placeholder="Onyxa LLC"') + finCampo("ci", "Número de cuenta, teléfono o correo Zelle", c?.identificador) +
      finCampo("cs", "Saldo inicial", c?.saldo_inicial ?? "0", "number", 'step="0.01"') + (c ? `<label class="flab"><input type="checkbox" id="ca" ${c.activo ? "checked" : ""}> Activa</label>` : ""),
      () => api(c ? `/finanzas/cuentas/${c.id}` : "/finanzas/cuentas", { method: c ? "PUT" : "POST", body: { nombre: $("#cn").value, categoria: $("#cc").value, banco: $("#cb").value, moneda: $("#cm").value,
        titular: $("#ct").value, identificador: $("#ci").value, saldo_inicial: Number($("#cs").value || 0), activo: c ? $("#ca").checked : true } }));
  }
  function fichaMedio(cat, m) {
    cajonFin(m ? esc(m.nombre) : "Agregar tipo de pago",
      finCampo("pn", "Nombre", m?.nombre, "text", 'placeholder="Ej. Binance Pay, PayPal, cheque"') +
      (m?.del_sistema ? `<div class="total" style="margin-top:8px">Este tipo de pago lo usa la caja: solo puedes cambiarle el nombre o pausarlo.</div>` :
        finSel("pc", "Categoría", Object.entries(cat.categorias_medio), m?.categoria || "otro") + finSel("pm", "Moneda", [["USD", "Dólares"], ["Bs", "Bolívares"]], m?.moneda || "USD")) +
      (m ? `<label class="flab"><input type="checkbox" id="pa" ${m.activo ? "checked" : ""}> Activo</label>` : ""),
      () => api(m ? `/finanzas/medios/${m.id}` : "/finanzas/medios", { method: m ? "PUT" : "POST", body: { nombre: $("#pn").value, categoria: $("#pc") ? $("#pc").value : m.categoria,
        moneda: $("#pm") ? $("#pm").value : m.moneda, activo: m ? $("#pa").checked : true } }));
  }

  // ---------- Diseño de la app: el panel controla colores, textos, menús y avisos ----------
  const ICO_MENU = { inicio: "🏠", pedidos: "🧾", mensajes: "💬", cuenta: "👤", avisos: "🔔", soporte: "🎧", ordenes: "📄", mapa: "📍", perfil: "👤" };
  const MENUS_NOMBRE = { cliente: "Cliente · menú de abajo", cliente_lateral: "Cliente · menú ☰ (bandeja lateral)", tecnico: "Técnico · menú de abajo" };
  const VISTAS = [["portada", "Portada"], ["cliente", "Inicio del cliente"], ["cliente_lateral", "Menú ☰ del cliente"], ["tecnico", "Inicio del técnico"], ["caja", "Inicio de la caja"], ["push", "Notificación"]];
  async function diseno(main) {
    S.dis = S.dis || await api("/admin/interfaz");
    S.disBanners = await api("/admin/banners").catch(() => []);
    S.disVista = S.disVista || "portada"; S.disSec = S.disSec || "marca";
    const D = S.dis.borrador;
    const sec = (k, t) => `<button class="${S.disSec === k ? "on" : ""}" data-ds="${k}">${t}</button>`;
    const R = S.dis.revision || {}, ap = S.dis.puede_aprobar, hora = (x) => x ? new Date(x).toLocaleString("es-VE", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";
    // Flujo de aprobación (1.3.9): Marketing prepara y envía; el CEO (o quien él designe) aprueba, devuelve o programa
    const revBar = R.estado === "pendiente" ? `<div class="dis-rev pend"><span class="dr-ic">⏳</span><div><b>${esc(R.enviado_por || "Marketing")} envió «${esc(R.nota)}» para aprobar</b><small>${R.programada_para ? "Pide publicarlo el " + hora(R.programada_para) : "Pide publicarlo al aprobarlo"} · enviado ${fmt("", R.enviado_en)}</small></div>
        ${ap ? `<input class="finp" id="drmot" placeholder="Qué cambiar, si lo devuelves"><button class="btn sec" id="drno">Devolver</button><button class="btn pri" id="drsi">✓ Aprobar${R.programada_para ? " y programar" : " y publicar"}</button>` : `<span class="total">Esperando al CEO</span>`}</div>`
      : R.estado === "aprobada" ? `<div class="dis-rev ok"><span class="dr-ic">🗓</span><div><b>Programado: «${esc(R.nota)}» sale en la app el ${hora(R.programada_para)}</b><small>Aprobó ${esc(R.revisado_por || "")}. Si cambias el borrador, hay que volver a aprobarlo.</small></div>${ap ? `<button class="btn sec" id="drcan">Cancelar programación</button>` : ""}</div>`
      : R.motivo ? `<div class="dis-rev mal"><span class="dr-ic">↩</span><div><b>Te lo devolvieron con cambios</b><small>${esc(R.revisado_por || "")}: ${esc(R.motivo)}</small></div></div>` : "";
    main.innerHTML += revBar + `<div class="dis-estado ${S.dis.hay_cambios ? "pend" : ""}">
        <div><b>${S.dis.hay_cambios ? "● Tienes cambios sin publicar" : "✓ La app muestra la versión publicada"}</b><span class="total"> · ${S.dis.version ? "Versión publicada #" + S.dis.version : "La app usa el diseño de fábrica"}. Los cambios llegan a la app al publicarlos, sin publicar una app nueva.</span>${S.dis.tema_hoy ? `<div class="tm-hoy">${(DECOR[S.dis.tema_hoy.decoracion] || DECOR.ninguna)[1]} Hoy la app muestra el tema <b>${esc(S.dis.tema_hoy.nombre)}</b> (hasta el ${fechaCorta(S.dis.tema_hoy.cada_ano ? S.dis.tema_hoy.hasta.slice(5) : S.dis.tema_hoy.hasta)})</div>` : ""}</div>
        <div class="fin-acc"><button class="btn sec" id="dgu">Guardar borrador</button>${S.dis.hay_cambios ? `<button class="btn sec" id="dde">Descartar cambios</button>` : ""}<button class="btn pri" id="dpu" ${S.dis.hay_cambios && R.estado !== "pendiente" ? "" : "disabled"}>${ap ? "Publicar o programar…" : "Enviar a aprobación…"}</button></div></div>
      <div class="dis">
        <div class="dis-edit">
          <div class="tabs">${sec("marca", "Marca y colores")}${sec("portada", "Portada")}${sec("menus", "Menús")}${sec("inicio", "Inicio")}${sec("temas", "Temas de temporada")}${sec("push", "Notificaciones push")}${sec("aviso", "Aviso")}${sec("calendario", "📅 Calendario")}${sec("plantillas", "✨ Plantillas")}${sec("historial", "Historial")}</div>
          <div id="dform"></div>
        </div>
        <div class="dis-prev"><div class="tabs chica">${VISTAS.map(([k, t]) => `<button class="${S.disVista === k ? "on" : ""}" data-dv="${k}">${t}</button>`).join("")}</div>
          <div class="telefono"><div class="tel-isla"></div><div class="tel-pantalla" id="dprev"></div></div>
          <div class="total" style="text-align:center;margin-top:8px">Vista previa del borrador · se actualiza mientras escribes</div><div class="total" id="dprevtema" style="text-align:center;margin-top:4px"></div>
          <button class="btn sec" id="dtres" style="margin:10px auto 0;display:block">📱📱📱 Ver cliente, profesional y caja a la vez</button>
          <div id="dcontraste"></div></div>
      </div>`;
    main.querySelectorAll("[data-ds]").forEach((b) => (b.onclick = () => { S.disSec = b.dataset.ds; if (b.dataset.ds === "menus" && !["cliente", "cliente_lateral", "tecnico"].includes(S.disVista)) S.disVista = "cliente"; if (b.dataset.ds === "portada") S.disVista = "portada"; if (b.dataset.ds === "push") S.disVista = "push"; else if (S.disVista === "push") S.disVista = "cliente"; pintar(true); }));
    main.querySelectorAll("[data-dv]").forEach((b) => (b.onclick = () => { S.disVista = b.dataset.dv; vistaPrevia(D); main.querySelectorAll("[data-dv]").forEach((x) => x.classList.toggle("on", x === b)); }));
    const guardar = async () => { S.dis = await api("/admin/interfaz/borrador", { method: "PUT", body: { datos: D } }); };
    $("#dgu").onclick = async () => { await guardar(); pintar(true); };
    const de = $("#dde"); if (de) de.onclick = async () => { S.dis = await api("/admin/interfaz/descartar", { body: {} }); pintar(true); };
    $("#dpu").onclick = () => publicarDiseno(guardar);
    $("#dtres").onclick = () => tresApps(D);
    if ($("#drsi")) { $("#drsi").onclick = async () => { await guardar(); S.dis = await api("/admin/interfaz/aprobar", { body: {} }); toastPush("Aprobado"); pintar(true); };
      $("#drno").onclick = async () => { const motivo = $("#drmot").value.trim(); if (!motivo) { $("#drmot").focus(); $("#drmot").placeholder = "Escribe qué hay que cambiar"; return; } S.dis = await api("/admin/interfaz/rechazar", { body: { motivo } }); pintar(true); }; }
    if ($("#drcan")) $("#drcan").onclick = async () => { S.dis = await api("/admin/interfaz/rechazar", { body: { motivo: "Se canceló la publicación programada" } }); pintar(true); };
    formDiseno(D, () => { S.dis.hay_cambios = true; $("#dpu").disabled = false; $(".dis-estado").classList.add("pend"); $(".dis-estado b").textContent = "● Tienes cambios sin publicar"; vistaPrevia(D); });
    vistaPrevia(D);
  }
  function publicarDiseno(guardar) {
    document.querySelector(".cajon")?.remove();
    const ap = S.dis.puede_aprobar, hoy = S.dis.hoy || hoyLocal();
    const c = document.createElement("div"); c.className = "cajon";
    c.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center"><span class="total">Diseño de la app</span><button class="btn sec" id="cer">✕</button></div>
      <h2 style="margin-top:8px">${ap ? "Publicar en la app" : "Enviar a aprobación"}</h2>
      <div class="total">${ap ? "La próxima vez que cada persona abra la app verá el diseño nuevo. Queda en el historial y puedes volver atrás cuando quieras." : "El CEO (o la persona que él designó) lo revisa: si lo aprueba sale en la app en la fecha que pidas; si no, te lo devuelve con lo que hay que cambiar."}</div>
      <label class="flab">¿Qué cambiaste? (para el historial)</label><input id="dnota" class="finp" placeholder="Ej. Tema de Navidad y aviso de feriado">
      <label class="flab">¿Cuándo sale en la app?</label>
      <div class="fin-acc"><label class="chipsel"><input type="radio" name="dcu" value="ya" checked> ${ap ? "Ahora mismo" : "Apenas lo aprueben"}</label><label class="chipsel"><input type="radio" name="dcu" value="prog"> En una fecha y hora</label></div>
      <div id="dprog" class="fila2" hidden><input type="date" class="finp" id="dfe" min="${hoy}" value="${hoy}"><input type="time" class="finp" id="dho" value="08:00"></div>
      <div class="total" id="dprogt" hidden>Se publica sola a esa hora (hora de Caracas). Ideal para que el tema de temporada salga justo el día.</div>
      <div style="margin-top:18px;display:flex;gap:8px"><button class="btn pri" id="dok">${ap ? "Publicar" : "Enviar a aprobación"}</button><button class="btn sec" id="dno">Cancelar</button></div><p class="error" id="derr"></p>`;
    document.body.appendChild(c);
    c.querySelectorAll('[name="dcu"]').forEach((r) => (r.onchange = () => { const prog = c.querySelector('[name="dcu"]:checked').value === "prog"; $("#dprog").hidden = $("#dprogt").hidden = !prog;
      $("#dok").textContent = ap ? (prog ? "Programar" : "Publicar") : "Enviar a aprobación"; }));
    $("#cer").onclick = $("#dno").onclick = () => c.remove();
    $("#dok").onclick = async () => {
      const prog = c.querySelector('[name="dcu"]:checked').value === "prog", cuando = prog ? `${$("#dfe").value}T${$("#dho").value}` : "";
      try { await guardar(); S.dis = await api(ap ? "/admin/interfaz/publicar" : "/admin/interfaz/enviar", { body: { nota: $("#dnota").value, cuando } }); c.remove();
        toastPush(ap ? (prog ? "Programado" : "Publicado en la app") : "Enviado: te avisamos cuando lo aprueben"); pintar(true); } catch (e) { $("#derr").textContent = e.message; }
    };
  }
  // ---------- Contraste de colores (1.3.9): que los textos se lean bien con los colores elegidos ----------
  function luminancia(hex) {
    const v = String(hex || "#000000").replace("#", ""); const ch = [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  }
  const contraste = (a, b) => { const [x, y] = [luminancia(a), luminancia(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  function contrasteHTML(c, titulo) {
    const pares = [["Texto blanco sobre el azul principal", "#FFFFFF", c.marino, "encabezados y botones azules"], ["Azul sobre el acento lima", c.marino, c.lima, "botones lima y etiquetas"],
      ["Texto blanco sobre el naranja", "#FFFFFF", c.naranja, "botones de acción"], ["Azul sobre el fondo", c.marino, c.fondo, "títulos de las pantallas"], ["Texto blanco sobre tarjetas oscuras", "#FFFFFF", c.oscuro, "tarjetas del profesional"]];
    const filas = pares.map(([t, fg, bg, uso]) => { const r = contraste(fg, bg), [cl, tx] = r >= 4.5 ? ["ok", "Se lee bien"] : r >= 3 ? ["pend", "Solo para letras grandes"] : ["mal", "Poco legible"];
      return `<div class="ct-f"><span class="ct-m" style="background:${bg};color:${fg}">Aa</span><div><b>${t}</b><small>${uso}</small></div><span class="est ${cl}">${tx} · ${r.toFixed(1)}:1</span></div>`; });
    const malos = pares.filter(([, fg, bg]) => contraste(fg, bg) < 3).length;
    return `<div class="contraste"><div class="ct-cab"><b>Contraste${titulo ? " · " + esc(titulo) : ""}</b><span class="total">${malos ? `⚠ ${malos} combinación(es) difícil(es) de leer` : "✓ Todo se lee bien"}</span></div>${filas.join("")}
      <div class="total" style="margin-top:6px">Se mide como lo pide la norma de accesibilidad WCAG: 4,5:1 o más para textos normales y 3:1 para letras grandes.</div></div>`;
  }
  // ---------- Las tres apps a la vez: cliente, profesional y caja con el borrador ----------
  function tresApps(D) {
    document.querySelector(".tres-velo")?.remove();
    const v = document.createElement("div"); v.className = "tres-velo";
    v.innerHTML = `<div class="tres"><div class="tres-cab"><b>Así se verá en las tres apps</b><span class="total">Borrador${S.disTemaVer ? " · con el tema que estás viendo" : ""}</span><button class="btn sec" id="trx">✕ Cerrar</button></div>
      <div class="tres-tels">${[["cliente", "App del cliente"], ["tecnico", "App del profesional"], ["caja", "Estación de caja"]].map(([k, t]) => `<div><div class="telefono"><div class="tel-isla"></div><div class="tel-pantalla" id="tres-${k}"></div></div><div class="tres-t">${t}</div></div>`).join("")}</div></div>`;
    document.body.appendChild(v);
    ["cliente", "tecnico", "caja"].forEach((k) => vistaPrevia(D, k, $("#tres-" + k)));
    const cerrar = () => { v.remove(); document.removeEventListener("keydown", esc_); };
    const esc_ = (e) => { if (e.key === "Escape") cerrar(); };
    document.addEventListener("keydown", esc_);
    $("#trx").onclick = cerrar; v.onclick = (e) => { if (e.target === v) cerrar(); };
  }
  // emojis completos (banderas y emojis con variante no se parten)
  const grafemas = (t) => (window.Intl?.Segmenter ? [...new Intl.Segmenter("es", { granularity: "grapheme" }).segment(t)].map((x) => x.segment) : [...t]).filter((x) => x.trim() && x !== "\uFE0F");
  // ---------- Temas de temporada: se activan solos entre sus fechas ----------
  const DECOR = { ninguna: ["Sin adornos", ""], navidad: ["Navidad", "🎄❄️🎁"], ano_nuevo: ["Año nuevo", "🎆🥂✨"], carnaval: ["Carnaval", "🎭🎊🎉"],
    san_valentin: ["San Valentín", "❤️💝🌹"], madres: ["Día de las madres", "💐🌷💖"], padres: ["Día del padre", "👔🛠️💙"], patria: ["Fiestas patrias", "🇻🇪⭐🎉"],
    halloween: ["Halloween", "🎃🦇👻"], black_friday: ["Black Friday", "🏷️🛍️💥"], aniversario: ["Aniversario", "🎂🎉🥳"], fiesta: ["Celebración", "🎉🎊✨"] };
  // n-ésimo día de la semana de un mes (0 = domingo): Día de las madres = 2.º domingo de mayo; del padre = 3.º domingo de junio; Black Friday = 4.º viernes de noviembre
  // Domingo de Pascua (cálculo gregoriano); el carnaval es el lunes y martes 48 y 47 días antes
  const pascua = (y) => { const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3),
    h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    return new Date(y, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1); };
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const carnaval = (y, n) => { const p = pascua(y); p.setDate(p.getDate() - n); return iso(p); };
  const nesimo = (y, m, dia, n) => { const d = new Date(y, m - 1, 1); const pri = (7 + dia - d.getDay()) % 7 + 1; return `${y}-${String(m).padStart(2, "0")}-${String(pri + 7 * (n - 1)).padStart(2, "0")}`; };
  function presetsTema() {
    const hoy = S.dis?.hoy || hoyLocal(), y = Number(hoy.slice(0, 4)), md = hoy.slice(5);
    const anio = (mmdd) => (mmdd < md ? y + 1 : y);  // la próxima vez que llega esa fecha
    const fijo = (d, h) => ({ desde: `${anio(h)}-${d}`, hasta: `${anio(h)}-${h}`, cada_ano: true });
    const dia = (f) => ({ desde: f, hasta: f, cada_ano: false });
    const prox = (fn) => { const a = fn(y); return a < hoy ? fn(y + 1) : a; };
    return [
      { id: "navidad", nombre: "Navidad", ...fijo("12-15", "12-26"), colores: { marino: "#0F3D2E", lima: "#E8C547", naranja: "#C8102E", fondo: "#F6F3EC", oscuro: "#0A2A20" }, saludo: "¡Feliz Navidad! Gracias por confiar en AHA HOME" },
      { id: "ano_nuevo", nombre: "Año nuevo", desde: `${y}-12-31`, hasta: `${y + 1}-01-01`, cada_ano: true, colores: { marino: "#14142B", lima: "#E6C65C", naranja: "#B8860B", fondo: "#F5F4F0", oscuro: "#0C0C1C" }, saludo: "¡Feliz Año Nuevo! Te esperamos en " + (y + 1) },
      { id: "carnaval", nombre: "Carnaval", desde: prox((a) => carnaval(a, 48)), hasta: prox((a) => carnaval(a, 47)), cada_ano: false, colores: { marino: "#4A1A6B", lima: "#FFC93C", naranja: "#FF4F79", fondo: "#F8F4FB", oscuro: "#2E0F44" }, saludo: "¡Felices carnavales! Viaja tranquilo, nosotros instalamos" },
      { id: "san_valentin", nombre: "San Valentín", ...fijo("02-14", "02-14"), colores: { marino: "#5A1A3A", lima: "#F7B2C4", naranja: "#D7263D", fondo: "#FBF4F6", oscuro: "#3A0F25" }, saludo: "Feliz Día del Amor y la Amistad" },
      { id: "madres", nombre: "Día de las madres", ...dia(prox((a) => nesimo(a, 5, 0, 2))), colores: { marino: "#5B2A55", lima: "#F4B6C2", naranja: "#D94F70", fondo: "#FBF5F8", oscuro: "#3B1837" }, saludo: "¡Feliz Día de las Madres!" },
      { id: "padres", nombre: "Día del padre", ...dia(prox((a) => nesimo(a, 6, 0, 3))), colores: { marino: "#1D3557", lima: "#A8DADC", naranja: "#E76F51", fondo: "#F3F6F9", oscuro: "#11223A" }, saludo: "¡Feliz Día del Padre!" },
      { id: "patria", nombre: "5 de julio", ...fijo("07-05", "07-05"), colores: { marino: "#00247D", lima: "#FFCC00", naranja: "#CF142B", fondo: "#F4F6FB", oscuro: "#001650" }, saludo: "¡Feliz Día de la Independencia!" },
      { id: "halloween", nombre: "Halloween", ...fijo("10-31", "10-31"), colores: { marino: "#1B1B2F", lima: "#FF9F1C", naranja: "#7B2CBF", fondo: "#F5F3F7", oscuro: "#101020" }, saludo: "¡Feliz Halloween!" },
      { id: "black_friday", nombre: "Black Friday", ...dia(prox((a) => nesimo(a, 11, 5, 4))), colores: { marino: "#111111", lima: "#F5D90A", naranja: "#E63946", fondo: "#F4F4F4", oscuro: "#000000" }, saludo: "Black Friday: aprovecha y pide tu instalación" },
      { id: "aniversario", nombre: "Aniversario AHA HOME", ...dia(hoy), colores: {}, saludo: "¡Celebramos un año más contigo!" },
    ].map((t) => ({ activo: true, estilo: "", decoracion: t.id === "aniversario" ? "aniversario" : t.id, para: ["cliente", "tecnico"], usar_colores: Object.keys(t.colores).length > 0, ...t }));
  }
  function estadoTema(t) {
    const hoy = S.dis?.hoy || hoyLocal();
    if (!t.activo) return ["neutro", "Pausado"];
    if (S.dis?.tema_hoy?.id === t.id && JSON.stringify(S.dis.publicada.temas || []).includes(`"id":"${t.id}"`)) return ["ok", "En la app hoy"];
    const toca = t.cada_ano ? (() => { const a = t.desde.slice(5), b = t.hasta.slice(5), m = hoy.slice(5); return a <= b ? a <= m && m <= b : m >= a || m <= b; })() : t.desde <= hoy && hoy <= t.hasta;
    if (toca) return ["pend", "Toca hoy · falta publicar"];
    if (!t.cada_ano && t.hasta < hoy) return ["mal", "Ya pasó"];
    return ["info", t.cada_ano ? "Cada año" : "Programado"];
  }
  const fechaCorta = (f) => { const p = f.split("-"), [y, m, d] = p.length === 2 ? ["", ...p] : p; return `${Number(d)} ${["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"][Number(m) - 1]}${y ? " " + y : ""}`; };
  function formTemas(D, cambio, f) {
    D.temas = D.temas || [];
    const ed = S.disTemaEd != null ? D.temas[S.disTemaEd] : null;
    if (!ed) {
      f.innerHTML = `<div class="total" style="margin:4px 0 10px">Un tema cambia la app solo entre sus fechas: colores, estilo, adornos y un saludo en el inicio. Al terminar, vuelve el diseño de siempre. Publica para que la app lo tenga.</div>
        <div class="tm-lista">${D.temas.length ? D.temas.map((t, i) => { const [cl, tx] = estadoTema(t);
          return `<div class="tm-item"><span class="tm-deco">${(DECOR[t.decoracion] || DECOR.ninguna)[1] || "🎨"}</span><div style="flex:1;min-width:0"><b>${esc(t.nombre)}</b>
            <span class="total">${fechaCorta(t.cada_ano ? t.desde.slice(5) : t.desde)}${t.hasta !== t.desde ? " – " + fechaCorta(t.cada_ano ? t.hasta.slice(5) : t.hasta) : ""}${t.cada_ano ? " · cada año" : ""} · ${t.para.map((p) => (p === "cliente" ? "Clientes" : "Profesionales")).join(" y ")}</span>
            <div style="display:flex;gap:4px;margin-top:4px;align-items:center"><span class="est ${cl}">${tx}</span>${t.usar_colores ? Object.values(t.colores).slice(0, 4).map((c) => `<i class="tm-pt" style="background:${c}"></i>`).join("") : ""}</div></div>
            <button class="btn sec" data-tv="${i}" title="Ver en la vista previa">👁</button><button class="btn sec" data-te="${i}">Editar</button></div>`; }).join("") : `<div class="fin-vacio">Todavía no hay temas. Empieza con uno de estos:</div>`}</div>
        <label class="flab">Agregar un tema</label><div class="tm-presets">${presetsTema().map((p) => `<button class="tm-pre" data-tp="${p.id}"><span>${DECOR[p.decoracion][1]}</span>${esc(p.nombre)}</button>`).join("")}<button class="tm-pre" data-tp="">＋ En blanco</button></div>`;
      f.querySelectorAll("[data-te]").forEach((x) => (x.onclick = () => { S.disTemaEd = Number(x.dataset.te); S.disTemaVer = D.temas[S.disTemaEd].id; if (!["cliente", "tecnico"].includes(S.disVista)) S.disVista = "cliente"; formDiseno(D, cambio); vistaPrevia(D); }));
      f.querySelectorAll("[data-tv]").forEach((x) => (x.onclick = () => { const id = D.temas[Number(x.dataset.tv)].id; S.disTemaVer = S.disTemaVer === id ? null : id; if (!["cliente", "tecnico"].includes(S.disVista)) S.disVista = "cliente"; vistaPrevia(D); }));
      f.querySelectorAll("[data-tp]").forEach((x) => (x.onclick = () => {
        const base = presetsTema().find((p) => p.id === x.dataset.tp) || { nombre: "Tema nuevo", ...{ desde: S.dis?.hoy || hoyLocal(), hasta: S.dis?.hoy || hoyLocal() }, cada_ano: false, colores: {}, usar_colores: false, estilo: "", decoracion: "fiesta", saludo: "", para: ["cliente", "tecnico"], activo: true };
        let id = base.id || "tema"; while (D.temas.some((t) => t.id === id)) id += "-2";
        D.temas.push({ ...base, id }); S.disTemaEd = D.temas.length - 1; S.disTemaVer = id; if (!["cliente", "tecnico"].includes(S.disVista)) S.disVista = "cliente"; formDiseno(D, cambio); cambio();
      }));
      return;
    }
    const col = { ...D.marca.colores, ...ed.colores };
    f.innerHTML = `<button class="enlace" id="tvo">‹ Todos los temas</button>
      ${`<label class="flab">Nombre</label><input class="finp" id="tno" value="${esc(ed.nombre)}" maxlength="40">`}
      <div class="fila2"><div><label class="flab">Desde</label><input class="finp" type="date" id="tde" value="${ed.desde}"></div><div><label class="flab">Hasta</label><input class="finp" type="date" id="tha" value="${ed.hasta}"></div></div>
      <label class="fchk"><input type="checkbox" id="tca" ${ed.cada_ano ? "checked" : ""}> Repetir cada año en estas fechas</label>
      <label class="flab">Adornos</label><select class="finp" id="tdc">${Object.entries(DECOR).map(([k, [t, e]]) => `<option value="${k}" ${ed.decoracion === k ? "selected" : ""}>${e ? e + "  " : ""}${t}</option>`).join("")}</select>
      <label class="flab">Saludo en el inicio</label><input class="finp" id="tsa" value="${esc(ed.saludo)}" maxlength="80" placeholder="¡Feliz Navidad!">
      <label class="flab">¿Quién lo ve?</label><div class="fin-acc">${[["cliente", "App del cliente"], ["tecnico", "App del profesional"]].map(([k, t]) => `<label class="chipsel"><input type="checkbox" data-tpa="${k}" ${ed.para.includes(k) ? "checked" : ""}> ${t}</label>`).join("")}</div>
      <label class="flab" style="display:flex;gap:10px;align-items:center"><span class="sw"><input type="checkbox" id="tuc" ${ed.usar_colores ? "checked" : ""}><i></i></span> Cambiar los colores durante el tema</label>
      <div class="colores" id="tcols" ${ed.usar_colores ? "" : "hidden"}>${[["marino", "Principal"], ["lima", "Acento"], ["naranja", "Botones de acción"], ["fondo", "Fondo"], ["oscuro", "Tarjetas oscuras"]].map(([k, t]) => `<div class="color"><input type="color" data-tc="${k}" value="${col[k] || "#000000"}" aria-label="${t}"><span><b>${t}</b><small>${col[k] || ""}</small></span></div>`).join("")}</div>
      <label class="flab">Estilo durante el tema</label><div class="fin-acc">${[["", "El de siempre"], ["clasico", "Clásico"], ["glass", "Glass"]].map(([k, t]) => `<button class="btn ${ed.estilo === k ? "pri" : "sec"}" data-tes="${k}">${t}</button>`).join("")}</div>
      <label class="fchk"><input type="checkbox" id="tac" ${ed.activo ? "checked" : ""}> Activo (si lo apagas, no se muestra aunque sea la fecha)</label>
      <div class="total" style="margin-top:6px">Para un arte de temporada en el carrusel, crea un banner con fechas en <a href="#anuncios">Banners y aliados</a>.</div>
      <div style="margin-top:12px"><button class="btn sec" id="tbo" style="color:#E5484D">Eliminar este tema</button></div>`;
    const set = (k, v) => { ed[k] = v; cambio(); };
    $("#tvo").onclick = () => { S.disTemaEd = null; formDiseno(D, cambio); };
    $("#tno").oninput = (e) => set("nombre", e.target.value);
    $("#tde").onchange = (e) => { set("desde", e.target.value); if (ed.hasta < ed.desde) { ed.hasta = ed.desde; $("#tha").value = ed.desde; } };
    $("#tha").onchange = (e) => set("hasta", e.target.value);
    $("#tca").onchange = (e) => set("cada_ano", e.target.checked);
    $("#tdc").onchange = (e) => set("decoracion", e.target.value);
    $("#tsa").oninput = (e) => set("saludo", e.target.value);
    $("#tac").onchange = (e) => set("activo", e.target.checked);
    $("#tuc").onchange = (e) => { ed.usar_colores = e.target.checked; if (ed.usar_colores && !Object.keys(ed.colores).length) ed.colores = { ...D.marca.colores }; formDiseno(D, cambio); cambio(); };
    f.querySelectorAll("[data-tc]").forEach((x) => (x.oninput = () => { ed.colores = { ...ed.colores, [x.dataset.tc]: x.value.toUpperCase() }; x.nextElementSibling.querySelector("small").textContent = x.value.toUpperCase(); cambio(); }));
    f.querySelectorAll("[data-tpa]").forEach((x) => (x.onchange = () => set("para", [...f.querySelectorAll("[data-tpa]:checked")].map((y) => y.dataset.tpa))));
    f.querySelectorAll("[data-tes]").forEach((x) => (x.onclick = () => { ed.estilo = x.dataset.tes; formDiseno(D, cambio); cambio(); }));
    $("#tbo").onclick = () => { if (!confirm(`¿Eliminar el tema «${ed.nombre}»?`)) return; D.temas.splice(S.disTemaEd, 1); S.disTemaEd = null; S.disTemaVer = null; formDiseno(D, cambio); cambio(); };
  }
  // ---------- Notificaciones push: enviar o programar, textos de los avisos automáticos y horario silencioso ----------
  const PARA_PUSH = [["cliente", "Clientes"], ["tecnico", "Profesionales"], ["todos", "Todos"]];
  const DESTINO_PUSH = [["avisos", "Abre Avisos (la campana)"], ["inicio", "Abre el inicio"], ["enlace", "Abre un enlace"]];
  const PRESETS_PUSH = [
    { n: "🎄 Navidad", t: "¡Feliz Navidad! 🎄", x: "Todo el equipo de AHA HOME te desea una feliz Navidad junto a los tuyos." },
    { n: "🎆 Año nuevo", t: "¡Feliz año nuevo! 🎆", x: "Gracias por confiar en AHA HOME. Que este año llegue lleno de cosas buenas a tu casa." },
    { n: "🏷️ Promoción", t: "Beneficio para ti 🏷️", x: "Revisa en la app las promociones de nuestros aliados de esta semana." },
    { n: "📅 Feriado", t: "Horario de feriado", x: "Este día no hay instalaciones. Tus servicios programados se mantienen para el siguiente día hábil." },
    { n: "⭐ Califica", t: "¿Cómo te fue? ⭐", x: "Cuéntanos cómo fue tu último servicio. Tu opinión nos ayuda a mejorar." },
    { n: "🛠️ Profesionales", t: "Novedades para tu cuadrilla 🛠️", x: "Revisa en tu app las novedades de esta semana.", p: "tecnico" },
  ];
  const TIPOS_PUSH = [["aha", "📣", "Mensaje de AHA HOME"], ["aliado", "🤝", "Publicidad de aliado"], ["promo", "🎟️", "Código promocional"], ["otro", "✉️", "Otro"]];
  const tipoPush = (k) => TIPOS_PUSH.find((x) => x[0] === k) || TIPOS_PUSH[3];
  const cuerpoPush = (B) => { let t = B.texto; if (B.tipo === "promo" && B.codigo) { t += ` Código: ${B.codigo.toUpperCase()}`; if (B.vence) t += ` (válido hasta el ${fmt("", B.vence)})`; t += "."; } return t; };
  const ESTADO_PUSH = { por_aprobar: ["pend", "Por aprobar"], programada: ["pend", "Programada"], enviada: ["ok", "Enviada"], cancelada: ["", "Cancelada"], rechazada: ["mal", "Devuelta"] };
  const nPers = (n) => `${n} ${n === 1 ? "persona" : "personas"}`, nTel = (n) => `${n} ${n === 1 ? "teléfono" : "teléfonos"}`;
  const ahoraCaracas = () => new Date(Date.now() - 4 * 3600e3).toISOString();
  function borradorPush() {
    if (!S.pushB) { const a = ahoraCaracas(); S.pushB = { tipo: "aha", aliado_id: null, codigo: "", vence: "", titulo: "", texto: "", para: "cliente", destino: "avisos", enlace: "", programar: false, fecha: a.slice(0, 10), hora: "10:00" }; }
    return S.pushB;
  }
  async function formPush(D, cambio, f) {
    S.pushSub = S.pushSub || "enviar";
    D.push = D.push || JSON.parse(JSON.stringify(S.dis.defecto.push));
    if (!S.push) { f.innerHTML = `<div class="total">Cargando…</div>`; try { S.push = await api("/admin/push"); } catch (e) { f.innerHTML = `<p class="error">${esc(e.message)}</p>`; return; } }
    const sub = (k, t) => `<button class="${S.pushSub === k ? "on" : ""}" data-ps="${k}">${t}</button>`;
    const cab = `<div class="tabs chica" style="margin-bottom:10px">${sub("enviar", "Enviar")}${sub("enviadas", "Enviadas y programadas" + ((S.push?.campanas || []).filter((c) => c.estado === "por_aprobar").length ? ` <span class="cuenta">${S.push.campanas.filter((c) => c.estado === "por_aprobar").length} por aprobar</span>` : ""))}${sub("avisos", "Avisos automáticos")}${sub("ajustes", "Horario y sonido")}</div>`;
    const repintar = () => { formPush(D, cambio, f); vistaPrevia(D); };
    if (S.pushSub === "enviar") pushEnviar(D, f, cab, repintar);
    else if (S.pushSub === "enviadas") pushEnviadas(f, cab, repintar);
    else if (S.pushSub === "avisos") pushAvisos(D, f, cab, cambio);
    else pushAjustes(D, f, cab, cambio, repintar);
    f.querySelectorAll("[data-ps]").forEach((x) => (x.onclick = () => { S.pushSub = x.dataset.ps; S.pushAv = null; repintar(); }));
  }
  function pushEnviar(D, f, cab, repintar) {
    const B = borradorPush(), al = S.push.alcance[B.para], sil = D.push.silencio;
    const temas = (D.temas || []).filter((t) => t.activo && t.saludo);
    const aliados = (S.disBanners || []).filter((b) => b.tipo === "aliado"), ali = aliados.find((b) => b.id === B.aliado_id);
    f.innerHTML = cab + `<div class="total" style="margin-bottom:8px">Llega al teléfono de quienes tienen los avisos activados y queda en la campana (Avisos) de todos. Se envía al momento: <b>no</b> depende de «Publicar en la app».</div>
      <label class="flab">¿Qué vas a enviar?</label><div class="ps-tipos">${TIPOS_PUSH.map(([k, i, t]) => `<button class="ps-tipo ${B.tipo === k ? "on" : ""}" data-pk="${k}"><span>${i}</span>${t}</button>`).join("")}</div>
      ${B.tipo === "aliado" ? (aliados.length ? `<label class="flab">Aliado</label><select class="finp" id="pal"><option value="">Elige el aliado…</option>${aliados.map((b) => `<option value="${b.id}" ${b.id === B.aliado_id ? "selected" : ""}>${esc(b.titulo)}${b.activo ? "" : " (pausado)"}</option>`).join("")}</select>
          <div class="total">Al elegirlo se llena el texto y el enlace con los de su banner; puedes cambiarlos.</div>` : `<div class="fin-vacio">Primero crea el aliado en <a href="#anuncios">Banners y aliados</a>.</div>`) : ""}
      ${B.tipo === "promo" ? `<div class="fila2"><div><label class="flab">Código promocional</label><input class="finp" id="pco" maxlength="30" value="${esc(B.codigo)}" placeholder="NAVIDAD20" style="text-transform:uppercase"></div><div><label class="flab">Válido hasta <span class="total">(opcional)</span></label><input class="finp" type="date" id="pve" value="${B.vence}"></div></div>
          <div class="total">El código se agrega al final del texto, así queda en la notificación y en la campana.</div>` : ""}
      <label class="flab">Empieza con</label><div class="tm-presets">${PRESETS_PUSH.map((p, i) => `<button class="tm-pre" data-pp="${i}">${esc(p.n)}</button>`).join("")}${temas.map((t, i) => `<button class="tm-pre" data-pt="${i}">${(DECOR[t.decoracion] || DECOR.ninguna)[1].slice(0, 2) || "🎉"} Saludo de «${esc(t.nombre)}»</button>`).join("")}</div>
      <label class="flab">Título <span class="total" id="pnt">${B.titulo.length}/60</span></label><input class="finp" id="pti" maxlength="60" value="${esc(B.titulo)}" placeholder="¡Feliz Navidad! 🎄">
      <label class="flab">Texto <span class="total" id="pnx">${B.texto.length}/180</span></label><textarea class="finp" rows="3" id="ptx" maxlength="180" placeholder="Lo que dice la notificación">${esc(B.texto)}</textarea>
      <label class="flab">¿A quién?</label><div class="fin-acc">${PARA_PUSH.map(([k, t]) => `<button class="btn ${B.para === k ? "pri" : "sec"}" data-pa="${k}">${t}</button>`).join("")}</div>
      <div class="total" style="margin-top:4px">👥 ${nPers(al.personas)} · 📱 ${al.telefonos} con avisos activados en su teléfono</div>
      <label class="flab">Al tocarla</label><select class="finp" id="pde">${DESTINO_PUSH.map(([k, t]) => `<option value="${k}" ${B.destino === k ? "selected" : ""}>${t}</option>`).join("")}</select>
      ${B.destino === "enlace" ? `<input class="finp" id="pen" value="${esc(B.enlace)}" maxlength="300" placeholder="https://…" style="margin-top:6px">` : ""}
      <label class="flab">¿Cuándo?</label><div class="fin-acc"><button class="btn ${B.programar ? "sec" : "pri"}" data-pg="0">Ahora</button><button class="btn ${B.programar ? "pri" : "sec"}" data-pg="1">Programar</button></div>
      ${B.programar ? `<div class="fila2" style="margin-top:6px"><input class="finp" type="date" id="pfe" value="${B.fecha}" min="${ahoraCaracas().slice(0, 10)}"><input class="finp" type="time" id="pho" value="${B.hora}"></div><div class="total">Hora de Venezuela.</div>` : ""}
      ${sil.activo ? `<div class="total" style="margin-top:6px">🌙 Horario silencioso de ${sil.desde} a ${sil.hasta}: lo que caiga en ese horario se envía a las ${sil.hasta}.</div>` : ""}
      <div class="fin-acc" style="margin-top:14px"><button class="btn pri" id="pok">${B.programar ? "Programar notificación" : "Enviar ahora"}</button><button class="btn sec" id="ppr">Probar en un teléfono</button></div><p class="error" id="perr"></p>`;
    const val = () => { B.titulo = $("#pti").value; B.texto = $("#ptx").value; $("#pnt").textContent = `${B.titulo.length}/60`; $("#pnx").textContent = `${B.texto.length}/180`; vistaPrevia(D); };
    $("#pti").oninput = $("#ptx").oninput = val;
    f.querySelectorAll("[data-pk]").forEach((x) => (x.onclick = () => { B.tipo = x.dataset.pk; repintar(); }));
    const pal = $("#pal"); if (pal) pal.onchange = (e) => { const b = aliados.find((y) => y.id === Number(e.target.value)); B.aliado_id = b ? b.id : null;
      if (b) Object.assign(B, { titulo: B.titulo || `${b.titulo} 🤝`.slice(0, 60), texto: B.texto || (b.texto || `Conoce los beneficios de ${b.titulo} para clientes AHA HOME.`).slice(0, 180), ...(b.enlace ? { destino: "enlace", enlace: b.enlace } : {}) }); repintar(); };
    const pco = $("#pco"); if (pco) { pco.oninput = (e) => { B.codigo = e.target.value.toUpperCase(); vistaPrevia(D); }; $("#pve").onchange = (e) => { B.vence = e.target.value; vistaPrevia(D); }; }
    f.querySelectorAll("[data-pp]").forEach((x) => (x.onclick = () => { const p = PRESETS_PUSH[x.dataset.pp]; Object.assign(B, { titulo: p.t, texto: p.x, para: p.p || B.para }); repintar(); }));
    f.querySelectorAll("[data-pt]").forEach((x) => (x.onclick = () => { const t = temas[x.dataset.pt]; Object.assign(B, { titulo: t.nombre, texto: t.saludo, para: t.para.length > 1 ? "todos" : t.para[0] || "cliente", programar: true, fecha: t.cada_ano ? ahoraCaracas().slice(0, 4) + t.desde.slice(4) : t.desde }); repintar(); }));
    f.querySelectorAll("[data-pa]").forEach((x) => (x.onclick = () => { B.para = x.dataset.pa; repintar(); }));
    f.querySelectorAll("[data-pg]").forEach((x) => (x.onclick = () => { B.programar = x.dataset.pg === "1"; repintar(); }));
    $("#pde").onchange = (e) => { B.destino = e.target.value; repintar(); };
    const en = $("#pen"); if (en) en.oninput = (e) => { B.enlace = e.target.value; };
    const fe = $("#pfe"); if (fe) { fe.onchange = (e) => { B.fecha = e.target.value; }; $("#pho").onchange = (e) => { B.hora = e.target.value; }; }
    const err = (m) => { $("#perr").textContent = m; };
    $("#pok").onclick = async () => {
      if (!B.titulo.trim() || !B.texto.trim()) return err("Escribe el título y el texto.");
      if (B.tipo === "aliado" && !B.aliado_id) return err("Elige el aliado.");
      if (B.tipo === "promo" && !B.codigo.trim()) return err("Escribe el código promocional.");
      const quien = PARA_PUSH.find(([k]) => k === B.para)[1].toLowerCase();
      if (!S.dis?.puede_aprobar ? !confirm("¿Enviarla a aprobación? Sale cuando el CEO (o quien él designe) la apruebe.") : !confirm(B.programar ? `¿Programar para el ${fmt("", B.fecha)} a las ${B.hora}, a ${al.personas} ${quien}?` : `¿Enviar ahora a ${al.personas} ${quien}? (${al.telefonos} la reciben en el teléfono)`)) return;
      try {
        S.push = await api("/admin/push/campanas", { body: { tipo: B.tipo, aliado_id: B.tipo === "aliado" ? B.aliado_id : null, codigo: B.tipo === "promo" ? B.codigo : "", vence: B.tipo === "promo" ? B.vence : "", titulo: B.titulo, texto: B.texto, para: B.para, destino: B.destino, enlace: B.enlace, cuando: B.programar ? `${B.fecha}T${B.hora}` : "" } });
        const c = S.push.campanas[0]; S.pushB = null; S.pushSub = "enviadas"; repintar();
        toastPush(c.estado === "por_aprobar" ? "✓ Enviada a aprobación: sale cuando el CEO la apruebe" : c.estado === "enviada" ? `✓ Enviada a ${nPers(c.personas)} (${nTel(c.telefonos)})` : `✓ Programada${c.nota ? " · " + c.nota : ""}`);
      } catch (e) { err(e.message); }
    };
    $("#ppr").onclick = async () => {
      if (!B.titulo.trim() || !B.texto.trim()) return err("Escribe el título y el texto.");
      const ced = prompt("Cédula de la cuenta que recibe la prueba (déjalo vacío para tu propio teléfono):", S.pushCed || ""); if (ced === null) return;
      S.pushCed = ced.trim();
      try { await api("/admin/push/prueba", { body: { titulo: B.titulo, texto: cuerpoPush(B).slice(0, 180), cedula: S.pushCed } }); err(""); toastPush("✓ Prueba enviada: debe llegar en unos segundos"); } catch (e) { err(e.message); }
    };
  }
  function toastPush(t) { const d = document.createElement("div"); d.className = "ps-toast"; d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), 4200); }
  function pushEnviadas(f, cab, repintar) {
    S.pushFil = S.pushFil || "";
    const cs = S.push.campanas.filter((c) => !S.pushFil || c.tipo === S.pushFil);
    f.innerHTML = cab + `<div class="fin-acc" style="margin-bottom:10px"><button class="btn ${S.pushFil ? "sec" : "pri"}" data-pf="">Todas</button>${TIPOS_PUSH.map(([k, i, t]) => `<button class="btn ${S.pushFil === k ? "pri" : "sec"}" data-pf="${k}">${i} ${t}</button>`).join("")}</div>` + (cs.length ? `<div class="tm-lista">${cs.map((c) => { const [cl, tx] = ESTADO_PUSH[c.estado] || ["", c.estado];
      return `<div class="tm-item"><div style="flex:1;min-width:0"><span class="total">${tipoPush(c.tipo)[1]} ${tipoPush(c.tipo)[2]}${c.aliado ? " · " + esc(c.aliado) : ""}</span><b>${esc(c.titulo)}</b><span class="total">${esc(c.cuerpo || c.texto)}</span>
        <div style="display:flex;gap:6px;margin-top:5px;align-items:center;flex-wrap:wrap"><span class="est ${cl}">${tx}</span><span class="total">${PARA_PUSH.find(([k]) => k === c.para)?.[1]} · ${c.estado === "enviada" ? fmt("", c.enviada_en) + ` · 👥 ${c.personas} · 📱 ${c.telefonos} · 👆 ${c.abiertas} abiertas${c.errores ? ` · ${c.errores} no llegaron` : ""}` : fmt("", c.programada_para)} · ${esc(c.por)}</span></div>
        ${c.nota && c.estado === "programada" ? `<span class="total">🌙 ${esc(c.nota)}</span>` : ""}</div>
        <div style="display:flex;flex-direction:column;gap:6px"><button class="btn sec" data-pv="${c.id}" title="Ver en la vista previa">👁</button><button class="btn sec" data-pc="${c.id}" title="Usar como base para una nueva">Copiar</button>${c.estado === "por_aprobar" && S.dis?.puede_aprobar ? `<button class="btn pri" data-pap="${c.id}">✓ Aprobar</button><button class="btn sec" data-prc="${c.id}">Devolver</button>` : ""}${c.estado === "rechazada" && c.nota ? `<span class="total">↩ ${esc(c.nota)}</span>` : ""}${["programada", "por_aprobar"].includes(c.estado) ? `<button class="btn sec" data-px="${c.id}" style="color:#E5484D">Cancelar</button>` : ""}</div></div>`; }).join("")}</div>`
      : `<div class="fin-vacio">Todavía no se ha enviado ninguna notificación desde el panel.</div>`) +
      `<div class="total" style="margin-top:10px">«No llegaron»: teléfonos donde ya no está la app o se quitaron los avisos. Igual les queda en la campana al entrar.</div>`;
    const por = (id) => cs.find((c) => c.id === Number(id));
    f.querySelectorAll("[data-pf]").forEach((x) => (x.onclick = () => { S.pushFil = x.dataset.pf; repintar(); }));
    f.querySelectorAll("[data-pv]").forEach((x) => (x.onclick = () => { S.pushVer = por(x.dataset.pv); S.disVista = "push"; vistaPrevia(null); }));
    f.querySelectorAll("[data-pc]").forEach((x) => (x.onclick = () => { const c = por(x.dataset.pc); S.pushB = null; Object.assign(borradorPush(), { tipo: c.tipo, aliado_id: c.aliado_id, codigo: c.codigo, vence: c.vence, titulo: c.titulo, texto: c.texto, para: c.para, destino: c.destino, enlace: c.enlace }); S.pushSub = "enviar"; S.pushVer = null; repintar(); }));
    f.querySelectorAll("[data-pap]").forEach((x) => (x.onclick = async () => { S.push = await api(`/admin/push/campanas/${x.dataset.pap}/aprobar`, { body: {} }); toastPush("Aprobada: queda programada"); repintar(); }));
    f.querySelectorAll("[data-prc]").forEach((x) => (x.onclick = async () => { const motivo = prompt("¿Qué hay que cambiar? (se lo enviamos a quien la preparó)"); if (!motivo) return; S.push = await api(`/admin/push/campanas/${x.dataset.prc}/rechazar`, { body: { motivo } }); repintar(); }));
    f.querySelectorAll("[data-px]").forEach((x) => (x.onclick = async () => { if (!confirm("¿Cancelar esta notificación programada?")) return; S.push = await api(`/admin/push/campanas/${x.dataset.px}/cancelar`, { body: {} }); repintar(); }));
  }
  const rellenarPush = (t, ej) => String(t || "").replace(/\{(\w+)\}/g, (m, k) => (k in ej ? ej[k] : m));
  function pushAvisos(D, f, cab, cambio) {
    const cat = S.dis.avisos_push || [], A = D.push.avisos;
    const fila = (a) => { const v = A[a.clave] || {}, cambiado = v.titulo || v.texto;
      return `<div class="dis-menu ps-av ${S.pushAv === a.clave ? "on" : ""}" data-av="${a.clave}"><div class="dm-t" style="display:flex;justify-content:space-between;gap:8px"><span>${esc(a.nombre)}${cambiado ? ' <span class="est pend">Cambiado</span>' : ""}</span>${cambiado ? `<button class="enlace" data-ar="${a.clave}">Volver al de fábrica</button>` : ""}</div>
        <div class="total">${esc(a.cuando)}</div>
        <label class="flab">Título</label><input class="finp" data-at="${a.clave}" maxlength="60" value="${esc(v.titulo || a.titulo)}">
        <label class="flab">Texto</label><textarea class="finp" rows="2" data-ax="${a.clave}" maxlength="180">${esc(v.texto || a.texto)}</textarea>
        <div class="ps-vars">${a.vars.map((x) => `<button class="ps-var" data-ins="${a.clave}" data-v="${x}" title="Ejemplo: ${esc(a.ejemplos[x])}">{${x}}</button>`).join("")}</div></div>`; };
    f.innerHTML = cab + `<div class="total" style="margin-bottom:8px">Los avisos que la app envía sola en cada servicio. Cambia el título o el texto; lo que está entre llaves se reemplaza por el dato real (toca una para insertarla). Estos cambios llegan al <b>publicar</b> el diseño. Los avisos de seguridad (códigos de cierre, contraseñas, cuentas) no se pueden cambiar.</div>
      <div class="dm-t" style="margin:6px 0">📱 App del cliente</div>${cat.filter((a) => a.para === "cliente").map(fila).join("")}
      <div class="dm-t" style="margin:12px 0 6px">🛠️ App del profesional</div>${cat.filter((a) => a.para === "tecnico").map(fila).join("")}`;
    let ultimo = null;
    const guardar = (k) => { const a = cat.find((x) => x.clave === k), t = f.querySelector(`[data-at="${k}"]`).value, x = f.querySelector(`[data-ax="${k}"]`).value;
      const v = { titulo: t === a.titulo ? "" : t, texto: x === a.texto ? "" : x }; if (v.titulo || v.texto) A[k] = v; else delete A[k]; S.pushAv = k; S.disVista = "push"; cambio(); };
    f.querySelectorAll("[data-at],[data-ax]").forEach((x) => { x.onfocus = () => { ultimo = x; S.pushAv = x.dataset.at || x.dataset.ax; S.pushVer = null; S.disVista = "push"; vistaPrevia(D); f.querySelectorAll(".ps-av").forEach((y) => y.classList.toggle("on", y.dataset.av === S.pushAv)); }; x.oninput = () => guardar(x.dataset.at || x.dataset.ax); });
    f.querySelectorAll("[data-ins]").forEach((b) => { b.onmousedown = (e) => e.preventDefault(); b.onclick = () => {
      const k = b.dataset.ins, el = ultimo && (ultimo.dataset.at || ultimo.dataset.ax) === k ? ultimo : f.querySelector(`[data-ax="${k}"]`), ins = `{${b.dataset.v}}`;
      const i = el.selectionStart ?? el.value.length; el.value = el.value.slice(0, i) + ins + el.value.slice(el.selectionEnd ?? i); el.focus(); el.selectionStart = el.selectionEnd = i + ins.length; guardar(k); }; });
    f.querySelectorAll("[data-ar]").forEach((b) => (b.onclick = () => { delete A[b.dataset.ar]; S.pushAv = b.dataset.ar; pushAvisos(D, f, cab, cambio); cambio(); f.querySelectorAll("[data-ps]").forEach((x) => (x.onclick = () => { S.pushSub = x.dataset.ps; S.pushAv = null; formPush(D, cambio, f); vistaPrevia(D); })); }));
  }
  function pushAjustes(D, f, cab, cambio, repintar) {
    const P = D.push, s = P.silencio;
    const sw = (id, v, t) => `<label class="flab" style="display:flex;gap:10px;align-items:center"><span class="sw"><input type="checkbox" id="${id}" ${v ? "checked" : ""}><i></i></span> ${t}</label>`;
    f.innerHTML = cab + `<div class="dis-menu"><div class="dm-t">🌙 Horario silencioso</div>
        ${sw("psa", s.activo, "No enviar notificaciones del panel de noche")}
        <div class="fila2"><div><label class="flab">Desde</label><input class="finp" type="time" id="psd" value="${s.desde}"></div><div><label class="flab">Hasta</label><input class="finp" type="time" id="psh" value="${s.hasta}"></div></div>
        <div class="total">Lo que se envíe o programe en ese horario sale a la hora en que termina. Los avisos de los servicios (va en camino, llegamos…) siempre llegan al momento.</div></div>
      <div class="dis-menu"><div class="dm-t">🔔 Sonido</div>${sw("pso", P.sonido, "Las notificaciones del panel suenan al llegar")}
        <div class="total">Si lo apagas, llegan en silencio (solo vibran o aparecen). En Android van en el canal «Novedades y promociones», que cada persona puede silenciar sin perder los avisos de sus servicios.</div></div>
      <div class="total">Estos ajustes llegan al <b>publicar</b> el diseño.</div>`;
    $("#psa").onchange = (e) => { s.activo = e.target.checked; cambio(); };
    $("#psd").onchange = (e) => { if (e.target.value) s.desde = e.target.value; cambio(); };
    $("#psh").onchange = (e) => { if (e.target.value) s.hasta = e.target.value; cambio(); };
    $("#pso").onchange = (e) => { P.sonido = e.target.checked; cambio(); vistaPrevia(D); };
  }
  // Vista previa: la pantalla bloqueada del teléfono con la notificación y, debajo, cómo queda en la campana de la app
  function vistaPush(D, c) {
    let t, x, quien;
    if (S.pushSub === "avisos" && S.pushAv && D) {
      const a = (S.dis.avisos_push || []).find((y) => y.clave === S.pushAv), v = (D.push.avisos || {})[S.pushAv] || {};
      t = rellenarPush(v.titulo || a.titulo, a.ejemplos); x = rellenarPush(v.texto || a.texto, a.ejemplos); quien = a.para;
    } else if (S.pushSub === "enviadas" && (S.pushVer || S.push?.campanas?.[0])) { const v = S.pushVer || S.push.campanas[0]; t = v.titulo; x = v.cuerpo || v.texto; quien = v.para; }
    else { const B = borradorPush(); t = B.titulo || "Título de la notificación"; x = B.texto ? cuerpoPush(B) : "Aquí va el texto que leerá la persona."; quien = B.para; }
    const nom = D ? D.marca.nombre : S.dis.borrador.marca.nombre, d = new Date(), dia = d.toLocaleDateString("es-VE", { weekday: "long", day: "numeric", month: "long" });
    const noti = (cl) => `<div class="ps-noti ${cl}"><div class="ps-ic"><svg width="22" height="22" viewBox="0 0 100 100"><use href="#logo"/></svg></div><div style="flex:1;min-width:0"><div class="ps-cab"><b>${esc(nom)}</b><span>ahora</span></div><b class="ps-t">${esc(t)}</b><div class="ps-x">${esc(x)}</div></div></div>`;
    return `<div class="ps-lock" style="--m:${c.marino};--l:${c.lima}"><div class="ps-hora">9:41</div><div class="ps-dia">${esc(dia)}</div>${noti("")}
      <div class="ps-para">${quien === "todos" ? "Clientes y profesionales" : quien === "tecnico" ? "App del profesional" : "App del cliente"}</div>
      <div class="ps-camp"><div class="ps-cab2">🔔 Avisos</div>${noti("claro")}</div></div>`;
  }
  function formInicio(D, f, cambio) {
    D.inicio = D.inicio || JSON.parse(JSON.stringify(S.dis.defecto.inicio));
    const ic = D.inicio.cliente, it = D.inicio.tecnico;
    const sw = (id, v, t) => `<label class="flab" style="display:flex;gap:10px;align-items:center"><span class="sw"><input type="checkbox" id="${id}" ${v ? "checked" : ""}><i></i></span> ${t}</label>`;
    f.innerHTML = `<div class="dis-menu"><div class="dm-t">Inicio del cliente</div>
        <label class="flab">Texto debajo de «Hola, nombre»</label><input class="finp" id="ics" value="${esc(ic.saludo)}" maxlength="50">
        ${sw("icb", ic.banners, "Mostrar el carrusel de mensajes de AHA HOME")}${sw("ica", ic.aliados, "Mostrar los aliados y promociones")}
        <label class="flab">Título de la sección de aliados</label><input class="finp" id="ict" value="${esc(ic.titulo_aliados)}" maxlength="40"></div>
      <div class="dis-menu"><div class="dm-t">Inicio del profesional</div>
        ${sw("itb", it.banners, "Mostrar los banners para profesionales")}
        <label class="flab">Título de la sección</label><input class="finp" id="itt" value="${esc(it.titulo_banners)}" maxlength="40"></div>
      <div class="total" style="margin-top:8px">Los banners se crean y se programan en <a href="#anuncios">Banners y aliados</a>, eligiendo si los ve el cliente, el profesional o ambos.</div>`;
    $("#ics").oninput = (e) => { ic.saludo = e.target.value; S.disVista = "cliente"; cambio(); };
    $("#ict").oninput = (e) => { ic.titulo_aliados = e.target.value; S.disVista = "cliente"; cambio(); };
    $("#icb").onchange = (e) => { ic.banners = e.target.checked; S.disVista = "cliente"; cambio(); };
    $("#ica").onchange = (e) => { ic.aliados = e.target.checked; S.disVista = "cliente"; cambio(); };
    $("#itb").onchange = (e) => { it.banners = e.target.checked; S.disVista = "tecnico"; cambio(); };
    $("#itt").oninput = (e) => { it.titulo_banners = e.target.value; S.disVista = "tecnico"; cambio(); };
  }
  function formDiseno(D, cambio) {
    const f = $("#dform");
    const inp = (ruta, l, v, extra = "") => `<label class="flab">${l}</label><input class="finp" data-r="${ruta}" value="${esc(v)}" ${extra}>`;
    if (S.disSec === "marca") {
      f.innerHTML = inp("marca.nombre", "Nombre de la app", D.marca.nombre, 'maxlength="30"') + inp("marca.eslogan", "Eslogan", D.marca.eslogan, 'maxlength="60"') + `<div class="total" style="margin:-4px 0 8px">Por ahora la app no muestra el eslogan en ninguna pantalla.</div>` +
        `<label class="flab">Estilo</label><div class="fin-acc">${[["clasico", "Clásico"], ["glass", "Glass (vidrio)"]].map(([k, t]) => `<button class="btn ${(D.marca.estilo || "clasico") === k ? "pri" : "sec"}" data-est="${k}">${t}</button>`).join("")}</div>
        <div class="total" style="margin:2px 0 8px">Glass: tarjetas translúcidas, menú de abajo flotante y encabezado redondeado. Lo muestran las apps desde la versión 1.2.6.</div>` +
        `<label class="flab">Colores</label><div class="colores">${[["marino", "Principal (azul marino)"], ["lima", "Acento (lima)"], ["naranja", "Botones de acción (naranja)"], ["fondo", "Fondo de pantallas"], ["oscuro", "Tarjetas oscuras (respaldo del profesional)"]]
          .map(([k, t]) => `<div class="color"><input type="color" data-c="${k}" value="${D.marca.colores[k]}" title="Elegir el color en la paleta" aria-label="${t}: elegir en la paleta"><span><b>${t}</b><input class="hex" data-hex="${k}" value="${D.marca.colores[k]}" maxlength="7" spellcheck="false" autocomplete="off" aria-label="${t}: código del color" placeholder="#RRGGBB"></span></div>`).join("")}</div>
        <div class="total" style="margin:2px 0 6px">Toca el cuadro para elegir en la paleta o escribe el código (por ejemplo #21244D).</div>
        <button class="enlace" id="dfab" style="align-self:flex-start">Volver a los colores de fábrica</button>`;
      f.querySelectorAll("[data-c]").forEach((x) => (x.oninput = () => { const v = x.value.toUpperCase(), h = f.querySelector(`[data-hex="${x.dataset.c}"]`); D.marca.colores[x.dataset.c] = v; h.value = v; h.classList.remove("malo"); cambio(); }));
      // Código escrito a mano: acepta «21244d», «#21244D» o la forma corta «#abc»; se aplica apenas es válido
      const hexValido = (t) => { let v = t.trim().replace(/^#?/, "#").toUpperCase(); if (/^#[0-9A-F]{3}$/.test(v)) v = "#" + [...v.slice(1)].map((c) => c + c).join(""); return /^#[0-9A-F]{6}$/.test(v) ? v : null; };
      f.querySelectorAll("[data-hex]").forEach((h) => {
        const k = h.dataset.hex, paleta = f.querySelector(`[data-c="${k}"]`);
        h.oninput = () => { const v = hexValido(h.value); h.classList.toggle("malo", !v && h.value.trim() !== ""); if (v && /^#?[0-9A-Fa-f]{6}$/.test(h.value.trim())) { D.marca.colores[k] = v; paleta.value = v; cambio(); } };
        h.onchange = h.onblur = () => { const v = hexValido(h.value); if (v) { D.marca.colores[k] = v; paleta.value = v; h.value = v; cambio(); } else h.value = D.marca.colores[k]; h.classList.remove("malo"); };
        h.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); h.blur(); } };
      });
      f.querySelectorAll("[data-est]").forEach((x) => (x.onclick = () => { D.marca.estilo = x.dataset.est; formDiseno(D, cambio); cambio(); }));
      $("#dfab").onclick = () => { D.marca.colores = { ...S.dis.defecto.marca.colores }; formDiseno(D, cambio); cambio(); };
    } else if (S.disSec === "portada") {
      f.innerHTML = inp("portada.titulo", "Título", D.portada.titulo, 'maxlength="60"') + `<label class="flab">Texto debajo del título</label><textarea class="finp" rows="3" data-r="portada.subtitulo" maxlength="180">${esc(D.portada.subtitulo)}</textarea>` +
        `<label class="flab">Los 4 pasos</label>` + D.portada.pasos.map((p, i) => `<div class="fila2">${`<input class="finp" data-r="portada.pasos.${i}.titulo" value="${esc(p.titulo)}" maxlength="40">`}${`<input class="finp" data-r="portada.pasos.${i}.detalle" value="${esc(p.detalle)}" maxlength="50">`}</div>`).join("") +
        inp("portada.boton_crear", "Botón naranja", D.portada.boton_crear, 'maxlength="30"') + inp("portada.boton_entrar", "Botón azul", D.portada.boton_entrar, 'maxlength="34"');
    } else if (S.disSec === "menus") {
      f.innerHTML = Object.keys(MENUS_NOMBRE).map((m) => `<div class="dis-menu"><div class="dm-t">${MENUS_NOMBRE[m]}</div>${D.menus[m].map((it, i) => `<div class="dm-fila">
          <span class="dm-ic">${ICO_MENU[it.id] || "•"}</span><input class="finp" data-m="${m}" data-i="${i}" value="${esc(it.texto)}" maxlength="22">
          <label class="sw" title="${it.id === "inicio" ? "Inicio siempre se muestra" : "Mostrar u ocultar"}"><input type="checkbox" data-mv="${m}" data-i="${i}" ${it.visible ? "checked" : ""} ${it.id === "inicio" ? "disabled" : ""}><i></i></label>
          <button class="dm-b" data-sube="${m}" data-i="${i}" ${i === 0 ? "disabled" : ""}>↑</button><button class="dm-b" data-baja="${m}" data-i="${i}" ${i === D.menus[m].length - 1 ? "disabled" : ""}>↓</button></div>`).join("")}</div>`).join("") +
        `<div class="total">Cambia el nombre, el orden (↑ ↓) o apaga los botones que no quieras mostrar. «Inicio» siempre queda visible.</div>`;
      f.querySelectorAll("[data-m]").forEach((x) => (x.oninput = () => { D.menus[x.dataset.m][x.dataset.i].texto = x.value; S.disVista = x.dataset.m; cambio(); }));
      f.querySelectorAll("[data-mv]").forEach((x) => (x.onchange = () => { D.menus[x.dataset.mv][x.dataset.i].visible = x.checked; S.disVista = x.dataset.mv; cambio(); }));
      const mover = (m, i, d) => { const a = D.menus[m]; [a[i], a[i + d]] = [a[i + d], a[i]]; S.disVista = m; formDiseno(D, cambio); cambio(); };
      f.querySelectorAll("[data-sube]").forEach((x) => (x.onclick = () => mover(x.dataset.sube, Number(x.dataset.i), -1)));
      f.querySelectorAll("[data-baja]").forEach((x) => (x.onclick = () => mover(x.dataset.baja, Number(x.dataset.i), 1)));
    } else if (S.disSec === "inicio") {
      formInicio(D, f, cambio);
    } else if (S.disSec === "temas") {
      formTemas(D, cambio, f);
    } else if (S.disSec === "push") {
      formPush(D, cambio, f);
    } else if (S.disSec === "calendario") {
      formCalendario(f);
    } else if (S.disSec === "plantillas") {
      formPlantillas(f);
    } else if (S.disSec === "aviso") {
      const A = D.aviso;
      f.innerHTML = `<label class="flab" style="display:flex;gap:10px;align-items:center"><span class="sw"><input type="checkbox" id="aact" ${A.activo ? "checked" : ""}><i></i></span> Mostrar un aviso arriba del inicio</label>
        <label class="flab">Texto del aviso</label><textarea class="finp" rows="3" id="atx" maxlength="160" placeholder="Ej. El 24 de diciembre no hay servicio de instalación.">${esc(A.texto)}</textarea>
        <label class="flab">Color</label><div class="fin-acc">${[["info", "Informativo"], ["ok", "Buena noticia"], ["alerta", "Importante"]].map(([k, t]) => `<button class="btn ${A.tono === k ? "pri" : "sec"}" data-at="${k}">${t}</button>`).join("")}</div>
        <label class="flab">¿Quién lo ve?</label><div class="fin-acc">${[["cliente", "Clientes"], ["tecnico", "Técnicos"], ["agente", "Caja"]].map(([k, t]) => `<label class="chipsel"><input type="checkbox" data-ap="${k}" ${A.para.includes(k) ? "checked" : ""}> ${t}</label>`).join("")}</div>`;
      $("#aact").onchange = (e) => { A.activo = e.target.checked; cambio(); };
      $("#atx").oninput = (e) => { A.texto = e.target.value; if (A.texto && !A.activo) { A.activo = true; $("#aact").checked = true; } cambio(); };
      f.querySelectorAll("[data-at]").forEach((x) => (x.onclick = () => { A.tono = x.dataset.at; formDiseno(D, cambio); cambio(); }));
      f.querySelectorAll("[data-ap]").forEach((x) => (x.onchange = () => { A.para = [...f.querySelectorAll("[data-ap]:checked")].map((y) => y.dataset.ap); cambio(); }));
      if (!["cliente", "tecnico", "caja"].includes(S.disVista)) S.disVista = "cliente";
    } else {
      f.innerHTML = `<div class="dis-hist">${S.dis.historial.length ? S.dis.historial.map((h) => `<div class="dh-f"><div><b>#${h.id} · ${esc(h.nota || "Cambios de diseño")}</b><small>${esc(h.por)} · ${fmt("", h.en)}</small></div>
          ${h.estado === "publicada" ? '<span class="est ok">En la app</span>' : `<button class="btn sec" data-res="${h.id}">Volver a esta versión</button>`}</div>`).join("") : `<div class="fin-vacio">Todavía no has publicado cambios: la app usa el diseño de fábrica.</div>`}</div>
        <div class="total" style="margin-top:10px">«Volver a esta versión» la copia al borrador para que la revises y la publiques.</div>`;
      f.querySelectorAll("[data-res]").forEach((x) => (x.onclick = async () => { S.dis = await api(`/admin/interfaz/restaurar/${x.dataset.res}`, { body: {} }); S.disSec = "marca"; pintar(true); }));
    }
    f.querySelectorAll("[data-r]").forEach((x) => (x.oninput = () => { const k = x.dataset.r.split("."); let o = D; while (k.length > 1) o = o[k.shift()]; o[k[0]] = x.value; if (x.dataset.r.startsWith("portada")) S.disVista = "portada"; cambio(); }));
  }
  // ---------- Calendario de campañas (1.3.9): temas, banners, notificaciones y diseño programado en una línea de tiempo ----------
  const CAL_TIPO = { tema: ["🎨", "Tema de temporada", "cal-tema"], banner: ["🖼", "Banner", "cal-banner"], push: ["🔔", "Notificación push", "cal-push"], diseno: ["🗓", "Diseño programado", "cal-diseno"] };
  async function formCalendario(f) {
    const hoy = S.dis?.hoy || hoyLocal();
    S.calMes = S.calMes || hoy.slice(0, 7);
    f.innerHTML = `<div class="fin-vacio">Cargando el calendario…</div>`;
    const r = await api(`/admin/calendario?mes=${S.calMes}`);
    const [y, m] = S.calMes.split("-").map(Number), dias = new Date(y, m, 0).getDate();
    const nombreMes = new Date(y, m - 1, 1).toLocaleDateString("es-VE", { month: "long", year: "numeric" });
    const mover = (d) => { const x = new Date(y, m - 1 + d, 1); S.calMes = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}`; formCalendario(f); };
    const col = (fecha) => Math.min(dias, Math.max(1, fecha < r.desde ? 1 : fecha > r.hasta ? dias : Number(fecha.slice(8))));
    const cabDias = Array.from({ length: dias }, (_, i) => { const d = new Date(y, m - 1, i + 1), f2 = iso(d); return `<span class="${f2 === hoy ? "hoy" : ""} ${[0, 6].includes(d.getDay()) ? "fin" : ""}">${i + 1}</span>`; }).join("");
    const fila = (x) => { const [ic, , cl] = CAL_TIPO[x.tipo], a = col(x.desde), b = col(x.hasta);
      return `<div class="cal-f"><div class="cal-n" title="${esc(x.titulo)}"><span>${ic}</span>${esc(x.titulo)}</div><div class="cal-pista" style="--d:${dias}">
        <i class="cal-barra ${cl} e-${String(x.estado).replace(/\s/g, "_")}" style="grid-column:${a} / ${b + 1}" title="${esc(x.titulo)} · ${esc(x.estado)}${x.hora ? " · " + x.hora : ""}">${x.hora ? x.hora + " · " : ""}${esc(x.estado)}</i></div></div>`; };
    f.innerHTML = `<div class="cal-cab"><button class="btn sec" id="calp">‹</button><b>${nombreMes[0].toUpperCase() + nombreMes.slice(1)}</b><button class="btn sec" id="caln">›</button><button class="enlace" id="calh">Hoy</button></div>
      <div class="cal-ley">${Object.values(CAL_TIPO).map(([ic, t, cl]) => `<span><i class="${cl}"></i>${ic} ${t}</span>`).join("")}</div>
      ${r.avisos.length ? `<div class="cal-avisos">${r.avisos.map((a) => `<div>⚠ ${esc(a)}</div>`).join("")}</div>` : ""}
      <div class="cal"><div class="cal-f cal-dias"><div class="cal-n"></div><div class="cal-pista" style="--d:${dias}">${cabDias}</div></div>
        ${r.items.length ? r.items.map(fila).join("") : `<div class="fin-vacio">Nada programado este mes. Usa ✨ Plantillas para armar una campaña en un paso.</div>`}</div>
      <div class="total" style="margin-top:8px">Barras con borde punteado: todavía en borrador o por aprobar. Los temas «cada año» se muestran en las fechas de este año.</div>`;
    $("#calp").onclick = () => mover(-1); $("#caln").onclick = () => mover(1); $("#calh").onclick = () => { S.calMes = hoy.slice(0, 7); formCalendario(f); };
  }
  // ---------- Plantillas de campaña (1.3.9): tema + banner + notificación push en un solo paso ----------
  async function formPlantillas(f) {
    f.innerHTML = `<div class="fin-vacio">Cargando…</div>`;
    const ps = await api("/admin/plantillas");
    f.innerHTML = `<div class="total" style="margin-bottom:10px">Cada plantilla prepara la campaña completa: el <b>tema de temporada</b> (colores, adornos y saludo) en el borrador, el <b>banner</b> con sus fechas (apagado, para que lo revises en Banners y aliados) y la <b>notificación push</b> del primer día, por aprobar.</div>
      <div class="plt">${ps.map((p) => `<div class="plt-c"><div class="plt-t"><span class="plt-ic" style="background:${p.tema.colores.marino || "var(--acento)"}">${p.icono}</span><div><b>${esc(p.nombre)}</b><small>${esc(p.tema.saludo)}</small></div></div>
        <div class="plt-col">${Object.values(p.tema.colores).map((c) => `<i style="background:${c}"></i>`).join("") || `<span class="total">Usa los colores de la marca</span>`}</div>
        <div class="plt-i"><span>🖼</span><div><b>${esc(p.banner.titulo)}</b><small>${esc(p.banner.texto)}</small></div></div>
        <div class="plt-i"><span>🔔</span><div><b>${esc(p.push.titulo)}</b><small>${esc(p.push.texto)} · ${p.push.hora}</small></div></div>
        <div class="fila2"><label><span class="total">Desde</span><input type="date" class="finp" data-pd="${p.clave}" value="${p.desde}"></label><label><span class="total">Hasta</span><input type="date" class="finp" data-ph="${p.clave}" value="${p.hasta}"></label></div>
        <select class="sel" data-pp="${p.clave}"><option value="cliente">Para los clientes</option><option value="todos">Para clientes y profesionales</option><option value="tecnico">Para los profesionales</option></select>
        <button class="btn pri" data-pu="${p.clave}">✨ Usar esta plantilla</button></div>`).join("")}</div>`;
    f.querySelectorAll("[data-pu]").forEach((b) => (b.onclick = async () => {
      const k = b.dataset.pu; b.disabled = true;
      try {
        const r = await api("/admin/plantillas/aplicar", { body: { clave: k, desde: f.querySelector(`[data-pd="${k}"]`).value, hasta: f.querySelector(`[data-ph="${k}"]`).value, para: f.querySelector(`[data-pp="${k}"]`).value } });
        S.dis = await api("/admin/interfaz"); S.push = null; S.disTemaVer = r.tema; S.disSec = "calendario"; S.calMes = r.desde.slice(0, 7);
        toastPush("Campaña lista: " + r.pendiente); pintar(true);
      } catch (e) { b.disabled = false; alert(e.message); }
    }));
  }
  function vistaPrevia(D, vista, destino) {
    const v = vista || S.disVista, el = destino || $("#dprev"); if (!el) return;
    // con 👁 en Temas, la vista previa muestra la app como se verá durante ese tema
    const tv = S.disTemaVer ? (D.temas || []).find((t) => t.id === S.disTemaVer) : null;
    const c = tv && tv.usar_colores ? { ...D.marca.colores, ...tv.colores } : D.marca.colores;
    const ini = D.inicio || S.dis.defecto.inicio;
    const nota = $("#dprevtema"); if (nota) nota.innerHTML = tv ? `Viendo con el tema <b>${esc(tv.nombre)}</b> · <button class="enlace" id="dqt">Quitar</button>` : "";
    const qt = $("#dqt"); if (qt) qt.onclick = () => { S.disTemaVer = null; vistaPrevia(D); };
    const temaDe = (rol) => (tv && tv.para.includes(rol) ? tv : null);
    const adornos = (rol) => { const t = temaDe(rol), e = t ? grafemas((DECOR[t.decoracion] || DECOR.ninguna)[1]) : []; return e.length ? `<div class="tp-deco">${[0, 1, 2, 3, 4, 5].map((i) => `<span class="d${i}">${e[i % e.length]}</span>`).join("")}</div>` : ""; };
    const saludo = (rol) => { const t = temaDe(rol); return t && t.saludo ? `<div class="tp-tema" style="background:${c.marino}"><span>${grafemas((DECOR[t.decoracion] || DECOR.ninguna)[1] || "🎉")[0]}</span><div><i style="color:${c.lima}">${esc(t.nombre.toUpperCase())}</i><b>${esc(t.saludo)}</b></div></div>` : ""; };
    const hoyP = S.dis.hoy || hoyLocal();
    const bnDe = (rol, tipo) => (S.disBanners || []).filter((b) => b.activo && b.tipo === tipo && (b.para === rol || b.para === "todos") && (!b.desde || b.desde <= hoyP) && (!b.hasta || b.hasta >= hoyP));
    if (!destino) {
      document.querySelectorAll("[data-dv]").forEach((x) => x.classList.toggle("on", x.dataset.dv === v));
      const ct = $("#dcontraste"); if (ct && D) ct.innerHTML = contrasteHTML(c, tv ? tv.nombre : "");
    }
    el.style.setProperty("--m", c.marino); el.style.setProperty("--l", c.lima); el.style.setProperty("--n", c.naranja); el.style.setProperty("--f", c.fondo);
    const logo = (px) => `<svg width="${px}" height="${px}" viewBox="0 0 100 100"><use href="#logo"/></svg>`;
    const aviso = (rol) => D.aviso.activo && D.aviso.texto && D.aviso.para.includes(rol) ? `<div class="tp-aviso ${D.aviso.tono}">${esc(D.aviso.texto)}</div>` : "";
    const cab = (t, s) => `<div class="tp-cab"><span>☰</span><div><b>${esc(t)}</b><small>${esc(s)}</small></div><span>🔔</span></div>`;
    const tarjetas = `<div class="tp-card"><b>Tu servicio</b><small>Traslado e instalación · Aire 12.000 BTU</small><div class="tp-barra"><i></i></div></div><div class="tp-card"><b>Mis equipos</b><small>Nevera · Lavadora</small></div>`;
    const vis = (m) => D.menus[m].filter((x) => x.visible);
    if (v === "portada") {
      el.innerHTML = `<div class="tp tp-portada">${logo(78)}<div class="tp-nom">${esc(D.marca.nombre)}</div><div class="tp-tit">${esc(D.portada.titulo)}</div><div class="tp-sub">${esc(D.portada.subtitulo)}</div>
        <div class="tp-pasos">${D.portada.pasos.map((p, i) => `<div class="tp-paso ${i === 0 || i === 3 ? "osc" : ""}"><span>${["🏬", "🚚", "🛠", "♻"][i]}</span><i>0${i + 1}</i><div><b>${esc(p.titulo)}</b><small>${esc(p.detalle)}</small></div></div>`).join("")}</div>
        <div class="tp-btn n">${esc(D.portada.boton_crear)}</div><div class="tp-btn m">${esc(D.portada.boton_entrar)}</div></div>`;
    } else if (v === "cliente") {
      const it = vis("cliente"), mitad = Math.ceil(it.length / 2), b = (x, i) => `<div class="tp-tab ${i === 0 ? "on" : ""}"><span>${ICO_MENU[x.id]}</span>${esc(x.texto)}</div>`;
      const aha = ini.cliente.banners ? bnDe("cliente", "aha")[0] : null, ali = ini.cliente.aliados ? bnDe("cliente", "aliado")[0] : null;
      el.innerHTML = `<div class="tp">${adornos("cliente")}${cab("Hola, María", ini.cliente.saludo)}${saludo("cliente")}${aviso("cliente")}${tarjetas}
        ${aha ? `<div class="tp-bn">${bannerHtml(aha, c)}</div>` : ""}${ali ? `<b class="tp-bt">${esc(ini.cliente.titulo_aliados)}</b><div class="tp-bn">${bannerHtml(ali, c)}</div>` : ""}
        <div class="tp-flot">${it.slice(0, mitad).map(b).join("")}<div class="tp-hueco"></div>${it.slice(mitad).map((x) => b(x, 9)).join("")}<div class="tp-centro">🚗</div></div></div>`;
    } else if (v === "push") {
      el.innerHTML = vistaPush(D, c);
    } else if (v === "cliente_lateral") {
      el.innerHTML = `<div class="tp tp-lat"><div class="tp-lat-c">${logo(40)}<b>${esc(D.marca.nombre)}</b></div>${vis("cliente_lateral").map((x) => `<div class="tp-lat-i"><span>${ICO_MENU[x.id]}</span>${esc(x.texto)}</div>`).join("")}<div class="tp-lat-i rojo"><span>↩</span>Cerrar sesión</div></div>`;
    } else if (v === "tecnico") {
      const bp = ini.tecnico.banners ? [...bnDe("tecnico", "aha"), ...bnDe("tecnico", "aliado")][0] : null;
      el.innerHTML = `<div class="tp">${adornos("tecnico")}${cab(D.marca.nombre + " Técnico", "Tienda San Martín")}${saludo("tecnico")}${aviso("tecnico")}<div class="tp-card"><b>Guardia de hoy · Grupo A</b><small>2 órdenes asignadas</small></div><div class="tp-card"><b>ORD-2612-000123 · En ruta</b><small>Av. Urdaneta · Instalación</small></div>
        ${bp ? `<b class="tp-bt">${esc(ini.tecnico.titulo_banners.toUpperCase())}</b><div class="tp-bn">${bannerHtml(bp, c)}</div>` : ""}
        <div class="tp-bar">${vis("tecnico").map((x, i) => `<div class="tp-tab ${i === 0 ? "on" : ""}"><span>${ICO_MENU[x.id]}</span>${esc(x.texto)}</div>`).join("")}</div></div>`;
    } else {
      el.innerHTML = `<div class="tp">${cab(D.marca.nombre + " · Caja", "Tienda San Martín")}${aviso("agente")}<div class="tp-btn l">＋ Nueva orden de servicio</div><div class="tp-card"><b>Precios · Bs o $</b><small>Tasa BCV del día y tabla de precios</small></div><div class="tp-card"><b>Órdenes de la tienda</b><small>Hoy: 3</small></div></div>`;
    }
  }

  // ---------- Campana: avisos al momento (cada servicio nuevo de la caja, cancelaciones, reprogramaciones…) ----------
  const ICO_VENTA = { "Nuevo servicio": "🛒", "Servicio cancelado": "✕", "Servicio reprogramado": "↻", "Entrega fallida": "⚠", "Servicio completado": "✓" };
  const CLASE_VENTA = { nuevo: "v-nuevo", cancelado: "v-cancel", reprogramado: "v-reprog", fallido: "v-fallido", completado: "v-comp" };
  const icoNoti = (t) => ICO_VENTA[Object.keys(ICO_VENTA).find((k) => t.startsWith(k))] || "🔔";
  const claseNoti = (t) => t.startsWith("Nuevo") ? "v-nuevo" : t.startsWith("Servicio cancelado") ? "v-cancel" : t.startsWith("Servicio reprogramado") ? "v-reprog" : t.startsWith("Entrega fallida") ? "v-fallido" : t.startsWith("Servicio completado") ? "v-comp" : "";
  async function revisarCampana(inicio) {
    if (!S.token || !$("#camn")) return;
    try {
      const ns = await api("/notificaciones"); S.notis = ns;
      const sin = ns.filter((n) => !n.leida), b = $("#camn"), total = sin.length + pendientesCampana().reduce((t, x) => t + x.n, 0);
      b.hidden = !total; b.textContent = total > 9 ? "9+" : total;
      const vistos = S.notiVistas || new Set(ns.map((n) => n.id));
      const llegaron = inicio ? [] : sin.filter((n) => !vistos.has(n.id));
      llegaron.slice(0, 3).reverse().forEach(brindis);
      if (llegaron.length && S.ruta === "ventas" && !document.querySelector(".cajon")) pintar(true);  // Ventas se actualiza sola
      S.notiVistas = new Set(ns.map((n) => n.id));
      if (!$("#camm").hidden) pintarCampana();
    } catch { /* sin conexión */ }
    clearTimeout(S.camT); S.camT = setTimeout(() => revisarCampana(false), 15000);
  }
  function brindis(n) {
    let pila = document.querySelector(".brindis-pila"); if (!pila) { pila = document.createElement("div"); pila.className = "brindis-pila"; document.body.appendChild(pila); }
    const d = document.createElement("div"); d.className = "brindis " + claseNoti(n.titulo);
    d.innerHTML = `<span class="bz-ic">${icoNoti(n.titulo)}</span><div><b>${esc(n.titulo)}</b><small>${esc(n.texto)}</small></div>`;
    d.onclick = () => { d.remove(); if (puede("ventas")) location.hash = "ventas"; };
    pila.appendChild(d); setTimeout(() => d.classList.add("fuera"), 9000); setTimeout(() => d.remove(), 9500);
  }
  function pendientesCampana() {
    const c = S.cuentas || {}, l = [];
    if (c.verif && puede("verificaciones")) l.push({ n: c.verif, t: "Verificaciones de técnicos por revisar", r: "verificaciones_tecnicos", i: "👷" });
    if (c.rep && puede("reportes")) l.push({ n: c.rep, t: "Reportes abiertos", r: "reportes", i: "⚠" });
    return l;
  }
  // A dónde lleva cada aviso de la campana: al módulo que lo atiende (y filtrado por la orden o la persona cuando se puede)
  function destinoNoti(n) {
    const t = String(n.titulo || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const cod = (String(n.titulo || "") + " " + String(n.texto || "")).match(/\b[A-Z]{2,4}-\d{3,}\b/)?.[0] || "";
    const nombre = String(n.texto || "").split(/ \(|:/)[0].trim();
    const orden = () => (puede("ordenes") ? { ir: "ordenes", q: cod } : { ir: "inicio" });
    const ficha = () => (n.orden_id && puede("finanzas") ? { ir: "orden-" + n.orden_id } : orden());
    const o = (k, extra = {}) => (puede(k) ? { ir: k, ...extra } : orden());
    const VEN = [["nuevo servicio", "nuevo"], ["servicio cancelado", "cancelado"], ["servicio reprogramado", "reprogramado"], ["entrega fallida", "fallido"], ["servicio completado", "completado"]];
    if (t.startsWith("sistemas ·")) return S.yo?.es_ceo || S.yo?.rol === "sistemas" ? { ir: "sistemas" } : { ir: "inicio" };
    if (t.includes("emergencia") || t.startsWith("mensaje de soporte")) return o("mensajeria");
    if (t.startsWith("incidencia")) return o("reportes", { q: cod || "Incidencia" });
    if (t.startsWith("resena de")) return o("resenas");
    if (/^(diseno de la app por aprobar|diseno aprobado|diseno devuelto)/.test(t)) return puede("diseno") ? { ir: "diseno" } : { ir: "inicio" };
    if (/^notificacion push (por aprobar|aprobada|devuelta)/.test(t)) { S.disSec = "push"; S.pushSub = "enviadas"; S.push = null; return puede("diseno") ? { ir: "diseno" } : { ir: "inicio" }; }
    if (t.startsWith("foto de perfil por aprobar")) return o("tecnicos", { q: String(n.texto || "").split(" subió")[0] });
    if (t.includes("por dar de alta")) return o("verificaciones_tecnicos", { q: nombre });
    if (t.startsWith("ayudante por registrar") || t.startsWith("ayudante retirado")) return o("tecnicos");
    if (t.startsWith("documento vencido") || t.startsWith("documento por vencer")) return o("tecnicos", { q: nombre });
    if (t.startsWith("tecnico de respaldo") || t.startsWith("falta un tecnico")) return puede("dotacion") ? { ir: "dotacion" } : o("tecnicos");
    if (t.startsWith("gomo ia ")) return S.yo?.es_ceo ? { ir: "cerebro" } : o("asignaciones");
    if (/^(aprobar|revisar) asignacion|sin profesional|^⚠/.test(t)) return o("asignaciones");
    const v = VEN.find(([x]) => t.startsWith(x));
    if (v) return puede("ventas") ? { ir: "ventas", ven: v[1] } : orden();
    if (/^(pago|penalidad) por confirmar/.test(t)) return puede("finanzas") ? { ir: "finanzas", fin: "pendientes" } : ficha();
    if (/presupuesto|pagar materiales|propina|inspeccion/.test(t)) return ficha();
    return cod ? orden() : { ir: "inicio" };
  }
  function irA(d) {
    if (d.fin) { S.finTab = d.fin; S.finPag = 1; S.finFil = {}; }
    if (d.ven) S.venTab = d.ven;
    if (d.q !== undefined && S.tabla) S.tabla[d.ir] = { q: d.q, pagina: 1, dir: "desc", estado: "" };
    if (location.hash.slice(1) === d.ir) pintar(true); else location.hash = d.ir;
  }
  // Cierra la bandeja deslizándola de izquierda a derecha (la misma animación con la que entra, al revés)
  function cerrarCampana() {
    const m = document.getElementById("camm");
    if (!m || m.hidden || m.classList.contains("saliendo")) return;
    const v = m.nextElementSibling && m.nextElementSibling.classList.contains("cam-velo") ? m.nextElementSibling : null;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || m.parentElement !== document.body) { m.hidden = true; return; }
    m.classList.add("saliendo"); if (v) v.classList.add("saliendo");
    let hecho = false;
    const fin = () => { if (hecho) return; hecho = true; m.classList.remove("saliendo"); if (v) v.classList.remove("saliendo"); m.hidden = true; };
    m.addEventListener("animationend", fin, { once: true }); setTimeout(fin, 450);
  }
  // Bandeja 1.3.9 (la misma de la app): filtros por tipo con su contador, avisos agrupados por día, ícono y color por tipo,
  // destacados arriba, botones dentro del aviso (Abrir · Leída · Archivar) y «Deshacer» después de leer o archivar.
  const CAM_FIL = [["todas", "Todas"], ["sin", "Sin leer"], ["orden", "Órdenes"], ["pago", "Cobros"], ["alerta", "Alertas"], ["equipo", "Personal"], ["cuenta", "Cuenta"]];
  const CAM_TIPO = { orden: ["🚚", "t-orden"], pago: ["💳", "t-pago"], alerta: ["⚠", "t-alerta"], promo: ["🏷", "t-promo"], cuenta: ["🔒", "t-cuenta"], equipo: ["👥", "t-equipo"] };
  const CAM_GRUPOS = ["Hoy", "Ayer", "Esta semana", "Anteriores"];
  const camDia = (f) => { const a = new Date(), b = new Date(f); const d = Math.round((new Date(a.getFullYear(), a.getMonth(), a.getDate()) - new Date(b.getFullYear(), b.getMonth(), b.getDate())) / 864e5); return d <= 0 ? 0 : d === 1 ? 1 : d < 7 ? 2 : 3; };
  function camCuando(f) {
    const d = new Date(f), m = Math.round((Date.now() - d) / 6e4), g = camDia(f), h = d.toLocaleTimeString("es-VE", { hour: "numeric", minute: "2-digit" });
    return g === 0 ? (m < 1 ? "ahora" : m < 60 ? `hace ${m} min` : `hace ${Math.round(m / 60)} h`) : g === 1 ? `ayer ${h}` : g === 2 ? d.toLocaleDateString("es-VE", { weekday: "long" }) + " " + h : d.toLocaleDateString("es-VE", { day: "numeric", month: "short" });
  }
  function camDeshacer(texto, volver) {
    S.camToast = { texto, volver }; clearTimeout(S.camToastT);
    S.camToastT = setTimeout(() => { S.camToast = null; $("#camm")?.querySelector(".cm-toast")?.remove(); }, 6000);
    camPintarToast();
  }
  // El «Deshacer» queda a la vista aunque la bandeja se vuelva a pintar (se refresca sola cada 15 s)
  function camPintarToast() {
    const m = $("#camm"), d = S.camToast; if (!m || !d) return; m.querySelector(".cm-toast")?.remove();
    const t = document.createElement("div"); t.className = "cm-toast"; t.innerHTML = `<span>${esc(d.texto)}</span><button class="enlace">Deshacer</button>`;
    t.querySelector("button").onclick = async (e) => { e.stopPropagation(); S.camToast = null; t.remove(); await d.volver(); revisarCampana(true); };
    m.appendChild(t);
  }
  function pintarCampana() {
    const m = $("#camm"), ns = S.notis || [], fil = S.camFil || "todas", pend = pendientesCampana();
    const tipo = (n) => n.tipo || "orden", nuevas = ns.filter((n) => !n.leida);
    const cuenta = (k) => k === "todas" ? nuevas.length : k === "sin" ? nuevas.length : nuevas.filter((n) => tipo(n) === k).length;
    const chips = CAM_FIL.filter(([k]) => ["todas", "sin"].includes(k) || ns.some((n) => tipo(n) === k));
    const lista = ns.filter((n) => fil === "todas" ? true : fil === "sin" ? !n.leida : tipo(n) === fil);
    lista.sort((x, y) => new Date(y.fecha) - new Date(x.fecha));
    const dest = lista.filter((n) => n.destacada && !n.leida), resto = lista.filter((n) => !(n.destacada && !n.leida));
    const item = (n) => { const [ic, cl] = CAM_TIPO[tipo(n)] || CAM_TIPO.orden;
      return `<div class="cm-i ${n.leida ? "" : "nueva"} ${n.destacada && !n.leida ? "dest" : ""}" data-n="${n.id}" tabindex="0">
        <span class="cm-ic ${cl}">${ic}</span>
        <div class="cm-cu"><div class="cm-t"><b>${esc(n.titulo)}</b><em>${camCuando(n.fecha)}</em></div><small>${esc(n.texto)}</small>
          ${n.codigo ? `<div class="cm-cod">${esc(n.codigo)}</div>` : ""}
          <div class="cm-bt"><button class="cm-b si" data-ab="${n.id}">${n.orden_codigo ? "Ver " + esc(n.orden_codigo) : "Abrir"}</button>
            ${n.leida ? `<button class="cm-b" data-nl="${n.id}">Marcar no leída</button>` : `<button class="cm-b" data-le="${n.id}">✓ Leída</button>`}
            <button class="cm-b" data-ar="${n.id}">Archivar</button></div></div></div>`; };
    let cuerpo = "";
    if (fil === "todas" && pend.length) cuerpo += `<div class="cm-sec">PENDIENTES POR ATENDER</div>` + pend.map((x) => `<a class="cm-i nueva pend" href="#${x.r}"><span class="cm-ic t-alerta">${x.i}</span><div class="cm-cu"><div class="cm-t"><b>${x.t}</b></div><small>${x.n} pendiente(s) · toca para ir</small></div></a>`).join("");
    if (dest.length) cuerpo += `<div class="cm-sec">DESTACADOS</div>` + dest.map(item).join("");
    CAM_GRUPOS.forEach((g, gi) => { const del = resto.filter((n) => camDia(n.fecha) === gi).slice(0, 40); if (del.length) cuerpo += `<div class="cm-sec">${g.toUpperCase()}</div>` + del.map(item).join(""); });
    if (!lista.length && !(fil === "todas" && pend.length)) cuerpo += `<div class="cm-vacio"><div>🔔</div><b>${fil === "sin" ? "Estás al día" : "Nada por aquí"}</b><small>${fil === "sin" ? "No tienes avisos sin leer." : "Cuando llegue un aviso de este tipo lo verás aquí."}</small></div>`;
    m.innerHTML = `<div class="cm-cab"><b>Notificaciones</b><span class="cm-acc">${nuevas.length ? `<button class="enlace" id="cmtodas">Leer todo</button>` : ""}<button class="cm-cerrar" id="cmx" title="Cerrar" aria-label="Cerrar notificaciones">✕</button></span></div>
      <div class="cm-chips">${chips.map(([k, t]) => { const c = cuenta(k); return `<button class="${fil === k ? "on" : ""}" data-cf="${k}">${t}${c && k !== "todas" ? `<span>${c}</span>` : ""}</button>`; }).join("")}</div>
      <div class="cm-lista">${cuerpo}</div>
      ${puede("ventas") ? `<a class="cm-pie" href="#ventas">Ver todo en Ventas ›</a>` : ""}`;
    const nota = (id) => (S.notis || []).find((y) => String(y.id) === String(id)) || {};
    const local = (id, cambio) => { Object.assign(nota(id), cambio); if (cambio.archivada) S.notis = S.notis.filter((y) => String(y.id) !== String(id)); };
    const abrir = async (id) => { const n = nota(id); await api(`/notificaciones/${id}/leer`, { body: {} }).catch(() => {}); cerrarCampana(); irA(destinoNoti(n)); revisarCampana(true); };
    m.querySelectorAll("[data-cf]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); S.camFil = b.dataset.cf; pintarCampana(); }));
    m.querySelectorAll("a.cm-i").forEach((a) => (a.onclick = () => cerrarCampana()));
    $("#cmx").onclick = (e) => { e.stopPropagation(); cerrarCampana(); };
    const t = $("#cmtodas"); if (t) t.onclick = async (e) => { e.stopPropagation(); const ids = nuevas.map((n) => n.id);
      await api("/notificaciones/leer", { body: {} }); ids.forEach((id) => local(id, { leida: true })); pintarCampana(); revisarCampana(false);
      camDeshacer(`${ids.length} aviso(s) marcados como leídos`, () => Promise.all(ids.map((id) => api(`/notificaciones/${id}/no-leida`, { body: {} }).catch(() => {})))); };
    m.querySelectorAll("[data-n]").forEach((x) => { x.onclick = (e) => { if (!e.target.closest("button")) abrir(x.dataset.n); }; x.onkeydown = (e) => { if (e.key === "Enter") abrir(x.dataset.n); }; });
    m.querySelectorAll("[data-ab]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); abrir(b.dataset.ab); }));
    m.querySelectorAll("[data-le]").forEach((b) => (b.onclick = async (e) => { e.stopPropagation(); const id = b.dataset.le;
      await api(`/notificaciones/${id}/leer`, { body: {} }).catch(() => {}); local(id, { leida: true }); pintarCampana(); revisarCampana(false);
      camDeshacer("Marcado como leído", () => api(`/notificaciones/${id}/no-leida`, { body: {} })); }));
    m.querySelectorAll("[data-nl]").forEach((b) => (b.onclick = async (e) => { e.stopPropagation(); const id = b.dataset.nl;
      await api(`/notificaciones/${id}/no-leida`, { body: {} }).catch(() => {}); local(id, { leida: false }); pintarCampana(); revisarCampana(false); }));
    m.querySelectorAll("[data-ar]").forEach((b) => (b.onclick = async (e) => { e.stopPropagation(); const id = b.dataset.ar;
      await api(`/notificaciones/${id}/archivar`, { body: { archivada: true } }).catch(() => {}); local(id, { archivada: true }); pintarCampana(); revisarCampana(false);
      camDeshacer("Aviso archivado", () => api(`/notificaciones/${id}/archivar`, { body: { archivada: false } })); }));
    camPintarToast();
  }
  document.addEventListener("click", (e) => { const m = document.getElementById("camm"); if (m && !m.hidden && !e.target.closest(".campana, .cam-menu")) cerrarCampana(); });
  document.addEventListener("keydown", (e) => { const m = document.getElementById("camm"); if (e.key === "Escape" && m && !m.hidden) cerrarCampana(); });

  // ---------- Departamento de ventas ----------
  const VEN_TABS = [["resumen", "Resumen"], ["nuevo", "Nuevos"], ["cancelado", "Cancelados"], ["reprogramado", "Reprogramados"], ["fallido", "Entregas fallidas"], ["completado", "Completados"]];
  async function ventasPag(main) {
    S.venTab = S.venTab || "resumen"; periodoInicial();
    const rq = `desde=${S.finDesde}&hasta=${S.finHasta}`;
    main.innerHTML += `<div class="fin-barra"><div class="tabs">${VEN_TABS.map(([k, t]) => `<button class="${S.venTab === k ? "on" : ""}" data-vt="${k}">${t}</button>`).join("")}</div></div>
      ${finPeriodo()}<div id="ven"></div>`;
    main.querySelectorAll("[data-vt]").forEach((b) => (b.onclick = () => { S.venTab = b.dataset.vt; pintar(true); }));
    enlazarPeriodo(main);
    const v = $("#ven");
    if (S.venTab !== "resumen") {
      const ms = await api(`/ventas/movimientos?tipo=${S.venTab}&${rq}`);
      v.innerHTML = tablaFin([["en", "Cuándo"], ["orden", "Orden"], ["cliente", "Cliente"], ["tienda", "Tienda"], ["cajero", "Caja"], ["servicio", "Servicio"], ["monto", "Monto"], ["nota", "Detalle"]],
        ms.map((m) => ({ en: fmt("", m.en), orden: `<b>${esc(m.orden)}</b>`, cliente: esc(m.cliente), tienda: esc(m.tienda), cajero: esc(m.cajero), servicio: `${esc(m.servicio)}<br><small class="total">${m.articulos} artículo(s) · cita ${esc(m.cita)}</small>`,
          monto: `$${m2(m.monto_usd)}<br><small class="total">${esc(m.pago)}</small>`, nota: `<small>${esc(m.nota)}</small><br><small class="total">por ${esc(m.por)}</small>` })));
      return;
    }
    const r = await api(`/ventas/resumen?${rq}`);
    const tile = (ic, t, val, nota, cls = "") => `<div class="fin-kpi ${cls}"><div class="fk-t"><span class="fk-ic">${ic}</span>${t}</div><div class="fk-v">${val}</div><div class="fk-n">${nota}</div></div>`;
    const maxT = Math.max(1, ...Object.values(r.por_tienda));
    v.innerHTML = `<div class="fin-kpis tres">
        ${tile("🛒", "Servicios nuevos", r.nuevos, r.dias === 1 ? dmy(r.desde) : `${dmy(r.desde)} al ${dmy(r.hasta)}`)}
        ${tile("✕", "Cancelados", r.cancelados, r.tasa_cancelacion === null ? "—" : `${r.tasa_cancelacion}% de los nuevos`)}
        ${tile("↻", "Reprogramados", r.reprogramados, "Cambio de fecha")}
        ${tile("⚠", "Entregas fallidas", r.fallidos, "Con penalidad")}
        ${tile("✓", "Completados", r.completados, `${r.en_curso} en curso ahora`)}
        ${tile("$", "Ticket promedio", "$" + m2(r.ticket_usd), "Por servicio nuevo")}</div>
      <div class="fin-medio">
        <div class="fin-lado"><div class="fin-lado-t">⚡ Lo último <a href="#" data-vir="nuevo">Ver todo</a></div>
          ${r.ultimos.length ? r.ultimos.slice(0, 6).map((m) => `<div class="v-item ${CLASE_VENTA[m.tipo]}"><span class="bz-ic">${icoNoti(m.tipo_texto)}</span><div><b>${esc(m.tipo_texto)} · ${esc(m.orden)}</b>
            <small>${esc(m.cliente)} · ${esc(m.tienda)}</small><em>${fmt("", m.en)}</em></div><span class="v-m">$${m2(m.monto_usd)}</span></div>`).join("") : `<div class="fin-vacio">Todavía no hay movimientos.</div>`}</div>
        <div class="fin-hero v-hero"><div class="fh-top"><span class="chip-est">📈 Departamento de ventas</span></div>
          <div class="fh-tit">Vendido en caja en el período</div><div class="fh-num">$${m2(r.vendido_usd)}</div>
          <div class="fh-sub"><b>${r.nuevos}</b> servicios nuevos · <span class="ley"><i></i>Nuevos</span> <span class="ley l2"><i></i>Cancelados y fallidos</span></div>
          ${lineas(r.serie_nuevos, r.serie_bajas)}
          <div class="fh-acc"><button class="btn blanco" data-vir="nuevo">▸ Ver servicios nuevos</button><button class="btn vidrio" data-vir="cancelado">Ver cancelados</button></div></div>
      </div>
      <div class="fin-dos">
        <div class="card"><div class="tit"><span>Servicios nuevos por tienda</span><span class="total">${r.nuevos}</span></div>${Object.keys(r.por_tienda).length ? `<div class="barras-h">${Object.entries(r.por_tienda).map(([k, n]) => `<div><span>${esc(k)}</span><i style="width:${(n * 100) / maxT}%"></i><b>${n}</b></div>`).join("")}</div>` : `<div class="fin-vacio">Sin servicios en el período.</div>`}
          <div class="tit" style="margin-top:18px"><span>Ranking de cajas</span></div>${r.por_cajero.length ? r.por_cajero.slice(0, 5).map((c, i) => `<div class="cta-mini"><span class="fk-ic">${i + 1}</span><div><b>${esc(c.cajero)}</b><small>${c.servicios} servicio(s)</small></div><span>$${m2(c.monto_usd)}</span></div>`).join("") : ""}</div>
        <div class="card"><div class="tit"><span>Por tipo de servicio</span><span class="total">${r.nuevos}</span></div>${dona(r.por_servicio)}</div>
      </div>`;
    v.querySelectorAll("[data-vir]").forEach((a) => (a.onclick = (e) => { e.preventDefault(); S.venTab = a.dataset.vir; pintar(true); }));
  }

  // ---------- Marketing › Trazabilidad: el recorrido de cada cliente hasta AHA HOME ----------
  const ETAPA_TONO = ["neutro", "pend", "ok", "ok", "ok"];
  const ICONO_EV = { registro: "📱", orden: "🛒", qr: "✅", rechazo: "✕", completado: "🏁", calificacion: "★", cancelado: "⚠" };
  async function trazabilidadMk(v, f, h) {
    S.tz = S.tz || { canal: "", etapa: "", q: "" };
    const z = S.tz, q = new URLSearchParams({ desde: S.finDesde, hasta: S.finHasta });
    if (f.tienda) q.set("tienda_id", f.tienda); if (f.franquicia) q.set("franquicia_id", f.franquicia); if (f.zona) q.set("zona", f.zona);
    if (z.canal !== "") q.set("canal", z.canal); if (z.etapa !== "") q.set("etapa", z.etapa); if (z.q) q.set("q", z.q);
    v.innerHTML = `<div class="fin-vacio">Cargando el recorrido de los clientes…</div>`;
    let t; try { t = await api("/marketing/trazabilidad?" + q); } catch (e) { v.innerHTML = `<p class="error">${esc(e.message)}</p>`; return; }
    const tt = t.total, n0 = Math.max(1, tt.clientes);
    const desde = (i) => t.etapas.slice(i).reduce((s, x) => s + x.n, 0);  // llegaron al menos hasta esa etapa
    const paso = (i, txt) => { const n = desde(i); return `<div class="tz-paso"><div class="tz-n">${n}</div><div class="tz-t">${esc(txt)}</div><div class="tz-b"><i style="width:${(n * 100) / n0}%"></i></div>
      <small>${i === 0 ? "Todos los que llegaron" : `${h.pc(Math.round((n * 100) / n0))} de los que llegaron`}</small></div>`; };
    v.innerHTML = `<div class="fin-kpis">
        ${h.tile("👤", "Clientes que llegaron", tt.clientes, "Primer contacto en el período")}
        ${h.tile("🛒", "Hicieron su primera orden", h.pc(tt.pct_primera), `${tt.primera_orden} cliente(s)`)}
        ${h.tile("🏁", "Completaron un servicio", h.pc(tt.pct_completado), `${tt.completado} cliente(s)`)}
        ${h.tile("↻", "Volvieron a comprar", h.pc(tt.pct_recompra), `${tt.recompra} cliente(s)`)}
        ${h.tile("⏱", "Días hasta la primera orden", tt.dias_a_primera === null ? "—" : tt.dias_a_primera, "Promedio desde el primer contacto")}</div>
      <div class="fin-dos">
        ${h.card("Recorrido de los clientes del período", `<div class="tz-embudo">${t.etapas.map((e, i) => paso(i, e.texto)).join("")}</div>`, `${tt.clientes} clientes`)}
        ${h.card("Embudo por canal", h.tabla([["canal_texto", "Canal"], ["clientes", "Clientes"], ["pct_primera", "1.ª orden", (x) => h.pc(x.pct_primera)], ["pct_completado", "Completaron", (x) => h.pc(x.pct_completado)],
          ["pct_recompra", "Recompra", (x) => h.pc(x.pct_recompra)], ["dias_a_primera", "Días a 1.ª orden", (x) => x.dias_a_primera ?? "—"], ["vendido_usd", "Vendido", (x) => "$" + m2(x.vendido_usd)]], t.canales) || h.vacio(), "¿Cómo nos conociste?")}
      </div>
      <div class="card"><div class="tit"><span>Cliente por cliente</span><span class="total">${t.encontrados > t.mostrados ? `${t.mostrados} de ${t.encontrados}` : t.encontrados}</span></div>
        <div class="ch-fil" style="margin-bottom:10px"><select class="sel" id="tzc"><option value="">Todos los canales</option>${t.opciones_canal.map((o) => `<option value="${esc(o.clave)}">${esc(o.texto)}</option>`).join("")}</select>
          <select class="sel" id="tze"><option value="">Todas las etapas</option>${t.etapas.map((e) => `<option value="${e.etapa}">${esc(e.texto)} (${e.n})</option>`).join("")}</select>
          <input id="tzq" placeholder="⌕ Nombre, código, tienda o código promocional" value="${esc(z.q)}"></div>
        ${h.tabla([["nombre", "Cliente", (x) => `<b class="nombre">${esc(x.nombre)}</b> <span class="total">${esc(x.codigo || x.telefono)}</span>`], ["canal_texto", "Canal"], ["origen_texto", "Cómo llegó"],
          ["primer_contacto", "Primer contacto", (x) => fmt("", x.primer_contacto)], ["tienda", "Tienda"], ["codigo_promo", "Código", (x) => esc(x.codigo_promo || "—")],
          ["dias_a_primera", "Días a 1.ª orden", (x) => x.dias_a_primera ?? "—"], ["etapa_texto", "Etapa", (x) => `<span class="est ${ETAPA_TONO[x.etapa]}">${esc(x.etapa_texto)}</span>`],
          ["ordenes", "Órdenes"], ["vendido_usd", "Vendido", (x) => "$" + m2(x.vendido_usd)], ["clave", "", (x) => `<button class="btn sec chico" data-tz="${esc(x.clave)}">Ver recorrido</button>`]], t.clientes)
          || h.vacio("Ningún cliente con estos filtros.")}</div>`;
    $("#tzc").value = z.canal; $("#tze").value = z.etapa;
    $("#tzc").onchange = (e) => { z.canal = e.target.value; pintar(true); };
    $("#tze").onchange = (e) => { z.etapa = e.target.value; pintar(true); };
    let tq; $("#tzq").oninput = (e) => { clearTimeout(tq); tq = setTimeout(() => { z.q = e.target.value; pintar(true); }, 500); };
    v.querySelectorAll("[data-tz]").forEach((b) => (b.onclick = () => recorridoCliente(b.dataset.tz)));
  }
  async function recorridoCliente(clave) {
    let d; try { d = await api(`/marketing/trazabilidad/${encodeURIComponent(clave)}`); } catch (e) { alert(e.message); return; }
    document.querySelector(".cajon")?.remove();
    const c = document.createElement("div"); c.className = "cajon";
    c.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center"><span class="total">Marketing · Trazabilidad</span><button class="btn sec" id="cer">✕</button></div>
      <h2 style="margin-top:8px">${esc(d.nombre)}</h2><div class="total">${esc(d.codigo || d.telefono)}</div>
      <div class="fila"><span>Canal</span><span>${esc(d.canal_texto)}</span></div><div class="fila"><span>Cómo llegó</span><span>${esc(d.origen_texto)}</span></div>
      <div class="fila"><span>Tienda donde llegó</span><span>${esc(d.tienda || "—")}</span></div><div class="fila"><span>Código promocional</span><span>${esc(d.codigo_promo || "—")}</span></div>
      <div class="fila"><span>Etapa</span><span class="est ${ETAPA_TONO[d.etapa]}">${esc(d.etapa_texto)}</span></div><div class="fila"><span>Órdenes · vendido</span><span>${d.ordenes} · $${m2(d.vendido_usd)}</span></div>
      <h3 style="margin:18px 0 8px">Línea de tiempo</h3><div class="tz-linea">${d.eventos.map((e) => `<div class="tz-ev tz-${e.tipo}"><span class="tz-ic">${ICONO_EV[e.tipo] || "•"}</span><div><b>${esc(e.titulo)}</b>${e.detalle ? `<small>${esc(e.detalle)}</small>` : ""}<em>${fmt("", e.en)}</em></div></div>`).join("") || `<div class="total">Sin pasos registrados.</div>`}</div>`;
    document.body.appendChild(c); $("#cer").onclick = () => c.remove();
  }

  // ---------- Marketing y mercadeo: captación, ventas, campañas, satisfacción y franquicias ----------
  // 1.3.9: Marketing (atraer y conservar clientes) y Mercadeo (lo que se vende y dónde, para el personal de ventas) van separados
  const MK_TABS = [["captacion", "Captación"], ["campanas", "Campañas"], ["satisfaccion", "Satisfacción"], ["roi", "CAC y ROI"], ["trazabilidad", "Trazabilidad"]];
  const MC_TABS = [["ventas", "Ventas"], ["franquicias", "Franquicias y tiendas"]];
  async function marketingPag(main, modo = "marketing") {
    const TABS = modo === "mercadeo" ? MC_TABS : MK_TABS;
    S.mk = S.mk || { tienda: "", franquicia: "", zona: "" };
    const f = S.mk; periodoInicial();
    f.tab = (f["tab_" + modo] = TABS.some(([k]) => k === f["tab_" + modo]) ? f["tab_" + modo] : TABS[0][0]);
    const q = new URLSearchParams({ desde: S.finDesde, hasta: S.finHasta }); if (f.tienda) q.set("tienda_id", f.tienda); if (f.franquicia) q.set("franquicia_id", f.franquicia); if (f.zona) q.set("zona", f.zona);
    const r = await api("/marketing/resumen?" + q);
    const o = r.opciones, sel = (id, v, ops, todo) => `<select class="sel" id="${id}"><option value="">${todo}</option>${ops.map(([k, t]) => `<option value="${k}" ${String(k) === String(v) ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>`;
    main.innerHTML += `<div class="fin-barra mk-barra"><div class="tabs">${TABS.map(([k, t]) => `<button class="${f.tab === k ? "on" : ""}" data-mt="${k}">${t}</button>`).join("")}</div>
      <div class="mk-filtros">${sel("mfr", f.franquicia, o.franquicias.map((x) => [x.id, x.nombre]), "Todas las franquicias")}
      ${sel("mti", f.tienda, o.tiendas.filter((t) => !f.franquicia || String(t.franquicia_id) === String(f.franquicia)).map((x) => [x.id, x.nombre]), "Todas las tiendas")}
      ${sel("mzo", f.zona, o.zonas.map((z) => [z, z]), "Todas las zonas")}</div></div>${finPeriodo()}<div id="mk"></div>`;
    enlazarPeriodo(main);
    main.querySelectorAll("[data-mt]").forEach((b) => (b.onclick = () => { f["tab_" + modo] = b.dataset.mt; pintar(true); }));
    $("#mfr").onchange = (e) => { f.franquicia = e.target.value; f.tienda = ""; pintar(true); };
    $("#mti").onchange = (e) => { f.tienda = e.target.value; pintar(true); };
    $("#mzo").onchange = (e) => { f.zona = e.target.value; pintar(true); };
    const tile = (ic, t, val, nota) => `<div class="fin-kpi"><div class="fk-t"><span class="fk-ic">${ic}</span>${t}</div><div class="fk-v">${val}</div><div class="fk-n">${nota}</div></div>`;
    const pc = (x) => (x === null || x === undefined ? "—" : x + "%");
    const vacio = (t = "Sin datos en este período.") => `<div class="fin-vacio">${t}</div>`;
    const barras = (lista, k, v = "n", fmtV = (x) => x) => { const max = Math.max(1, ...lista.map((x) => Number(x[v]) || 0));
      return lista.length ? `<div class="barras-h">${lista.map((x) => `<div><span title="${esc(x[k])}">${esc(x[k])}</span><i style="width:${((Number(x[v]) || 0) * 100) / max}%"></i><b>${fmtV(x[v])}</b></div>`).join("")}</div>` : vacio(); };
    const columnas = (lista, k) => { const max = Math.max(1, ...lista.map((x) => x.n));
      return `<div class="mk-cols">${lista.map((x) => `<div><b>${x.n || ""}</b><i style="height:${Math.max(3, (x.n * 100) / max)}%"></i><span>${esc(String(x[k]))}</span></div>`).join("")}</div>`; };
    const card = (tit, cuerpo, extra = "") => `<div class="card"><div class="tit"><span>${tit}</span><span class="total">${extra}</span></div>${cuerpo}</div>`;
    const estrellas = (n) => n === null || n === undefined ? "—" : `${Number(n).toFixed(1)} ★`;
    const barrasNota = (lista) => lista.length ? `<div class="barras-h">${lista.map((x) => `<div><span title="${esc(x.nombre)}">${esc(x.nombre)}</span><i style="width:${Math.max(3, ((x.promedio - 1) * 100) / 4)}%"></i><b>${estrellas(x.promedio)} <small class="total">(${x.n})</small></b></div>`).join("")}</div>` : vacio();
    const tabla = (cols, filas) => filas.length ? `<div class="tabla mk-tabla"><table><thead><tr>${cols.map((c) => `<th>${c[1]}</th>`).join("")}</tr></thead><tbody>${filas.map((x) => `<tr>${cols.map((c) => `<td>${c[2] ? c[2](x) : esc(x[c[0]] ?? "—")}</td>`).join("")}</tr>`).join("")}</tbody></table></div>` : vacio();
    const v = $("#mk"), per = r.dias === 1 ? dmy(r.desde) : `${dmy(r.desde)} al ${dmy(r.hasta)}`;
    if (f.tab === "trazabilidad") return trazabilidadMk(v, f, { tile, pc, vacio, card, tabla });
    if (f.tab === "captacion") {
      const c = r.captacion, e = c.embudo, e0 = Math.max(1, e[0].n);
      const maxC = Math.max(1, ...c.calor.filas.flatMap((x) => x.valores));
      v.innerHTML = `<div class="fin-kpis">
          ${tile("👤", "Clientes nuevos", c.nuevos, c.variacion === null ? per : `${c.variacion >= 0 ? "▲" : "▼"} ${Math.abs(c.variacion)}% vs. el período anterior`)}
          ${tile("📱", "Por la app", (c.origen.find((x) => x.clave === "app") || { n: 0 }).n, "Se registraron solos")}
          ${tile("🏬", "Por la caja", (c.origen.find((x) => x.clave === "caja") || { n: 0 }).n, "Primera compra en tienda")}
          ${tile("▦", "QR aprobados", c.qr.aprobadas, `${pc(c.qr.tasa_aprobacion)} de ${c.qr.enviadas} enviados`)}
          ${tile("✕", "QR rechazados", c.qr.rechazadas, `${c.qr.sin_respuesta} sin respuesta`)}
          ${tile("★", "Calificaron", e[3].n, `${pc(Math.round((e[3].n * 100) / e0))} de los nuevos`)}</div>
        <div class="fin-dos">${card("Clientes nuevos por día", columnas(c.serie.map((x) => ({ n: x.n, d: x.dia.slice(8) })), "d"), per)}
          ${card("¿Cómo nos conociste?", c.canales.length ? dona(Object.fromEntries(c.canales.map((x) => [x.canal, x.n]))) : vacio(), "Lo responden al registrarse en la app")}</div>
        <div class="fin-dos">${card("Embudo del cliente nuevo", `<div class="mk-embudo">${e.map((x, i) => `<div><span>${x.paso}</span><i style="width:${Math.max(4, (x.n * 100) / e0)}%"></i><b>${x.n}</b><small>${i ? pc(Math.round((x.n * 100) / Math.max(1, e[i - 1].n))) + " del paso anterior" : ""}</small></div>`).join("")}</div>`, "Registro → primera orden → completado → calificación")}
          ${card("Motivos de rechazo del QR", barras(c.qr.motivos, "motivo"), `${c.qr.rechazadas} rechazo(s)`)}</div>
        <div class="fin-dos">${card("Mapa de calor: órdenes por municipio y día", c.calor.filas.length ? `<div class="mk-calor" style="grid-template-columns:minmax(120px,1.4fr) repeat(7,1fr)"><span></span>${c.calor.dias.map((d) => `<span class="mk-d">${d}</span>`).join("")}
            ${c.calor.filas.map((x) => `<span class="mk-m">${esc(x.municipio)}</span>${x.valores.map((n) => `<i style="--a:${n ? 0.15 + (0.85 * n) / maxC : 0}" title="${n}">${n || ""}</i>`).join("")}`).join("")}</div>` : vacio(), "Según la dirección de la orden")}
          ${card("Órdenes por tienda", barras(c.por_tienda, "tienda"), per)}</div>`;
    } else if (f.tab === "ventas") {
      const x = r.ventas, rc = x.recurrentes, vc = x.venta_cruzada;
      v.innerHTML = `<div class="fin-kpis">
          ${tile("🛒", "Órdenes", x.ordenes, `${x.ordenes_prev} en el período anterior`)}
          ${tile("$", "Vendido", "$" + m2(x.vendido_usd), "Instalación + inspección")}
          ${tile("🎟", "Ticket promedio", x.ticket_usd ? "$" + m2(x.ticket_usd) : "—", x.ticket_bs ? "Bs " + m2(x.ticket_bs) + " cuando pagan en Bs" : "Sin cobros en Bs")}
          ${tile("🔧", "Venta cruzada", pc(vc.tasa), `${vc.con_instalacion} de ${vc.con_traslado} traslados sumaron instalación`)}
          ${tile("↻", "Clientes que repiten", pc(rc.tasa), `${rc.repiten} de ${rc.clientes} clientes`)}
          ${tile("⏱", "Frecuencia", rc.dias_entre_ordenes === null ? "—" : Number(rc.dias_entre_ordenes).toLocaleString("es-VE", { maximumFractionDigits: 1 }) + " días", rc.ordenes_por_cliente ? `${Number(rc.ordenes_por_cliente).toLocaleString("es-VE")} órdenes por cliente` : "Entre una orden y la siguiente")}</div>
        <div class="fin-dos">${card("Por tipo de servicio", barras(x.por_servicio, "servicio", "n"), x.ordenes + " órdenes")}
          ${card("Vendido por tipo de servicio", barras(x.por_servicio, "servicio", "monto_usd", (m) => "$" + m2(m)), "USD")}</div>
        <div class="mk-tres">${card("Artículos más vendidos", barras(x.top_articulos, "nombre"))}${card("Marcas", barras(x.top_marcas, "nombre"))}${card("Modelos", barras(x.top_modelos, "nombre"))}</div>
        <div class="fin-dos">${card("Días de más venta", columnas(x.por_dia_semana, "dia"), "Hora de Caracas")}
          ${card("Horas de más venta", columnas(x.por_hora.filter((h) => h.hora >= 7 && h.hora <= 21).map((h) => ({ n: h.n, h: h.hora + "h" })), "h"), "De 7 a. m. a 9 p. m.")}</div>`;
    } else if (f.tab === "campanas") {
      const c = r.campanas, p = c.push;
      v.innerHTML = `<div class="fin-kpis tres">
          ${tile("📣", "Push enviadas", p.enviadas, per)}
          ${tile("👥", "Personas alcanzadas", p.personas.toLocaleString("es-VE"), "Les quedó en la bandeja")}
          ${tile("👆", "Tasa de apertura", pc(p.tasa_apertura), `${p.abiertas} apertura(s)`)}</div>
        ${card("Notificaciones push", tabla([["titulo", "Campaña"], ["enviada", "Enviada", (x) => fmt("", x.enviada)], ["personas", "Personas"], ["abiertas", "Abiertas"], ["tasa", "Apertura", (x) => pc(x.tasa)], ["codigo", "Código", (x) => x.codigo ? `<b>${esc(x.codigo)}</b>` : "—"]], p.lista), per)}
        <div class="fin-dos">${card("Clics en banners y aliados", barras(c.banners, "titulo", "clics"), "Total desde que se publicaron")}
          ${card("Códigos promocionales", tabla([["codigo", "Código", (x) => `<b>${esc(x.codigo)}</b>`], ["usos", "Usos"], ["descuento_usd", "Costo del descuento", (x) => "$" + m2(x.descuento_usd)], ["ventas_usd", "Ventas", (x) => "$" + m2(x.ventas_usd)]], c.codigos), per)}</div>
        ${card("Temas de temporada frente a días normales", tabla([["periodo", "Período", (x) => `<b>${esc(x.periodo)}</b>`], ["dias", "Días"], ["ordenes", "Órdenes"], ["por_dia", "Órdenes por día"], ["ticket_usd", "Ticket", (x) => x.ticket_usd ? "$" + m2(x.ticket_usd) : "—"]], c.temporada), "Según el tema de la app activo cada día")}`;
    } else if (f.tab === "satisfaccion") {
      const s = r.satisfaccion, n = s.nps, cc = s.cancelaciones, maxE = Math.max(1, ...s.estrellas.map((e) => e.n));
      const motivos = (k, t) => `<div class="tit" style="margin-top:14px"><span>${t}</span></div>${barras(cc.motivos[k], "motivo")}`;
      v.innerHTML = `<div class="fin-kpis">
          ${tile("★", "Calificación promedio", estrellas(s.promedio), `${s.calificadas} de ${s.completadas} completadas`)}
          ${tile("♥", "NPS", n.nps === null ? "—" : (n.nps > 0 ? "+" : "") + n.nps, "5★ promotores · 1–3★ detractores")}
          ${tile("😀", "Promotores", n.promotores, "Calificaron 5 estrellas")}
          ${tile("😞", "Detractores", n.detractores, "Calificaron 1 a 3")}
          ${tile("✕", "Cancelados", cc.cancelados, pc(cc.tasa) + " de las órdenes")}
          ${tile("↻", "Reprogramados", cc.reprogramados, `${cc.fallidos} entrega(s) fallida(s)`)}</div>
        <div class="mk-tres">${card("Por tienda", barrasNota(s.por_tienda))}${card("Por profesional", barrasNota(s.por_profesional))}${card("Por servicio", barrasNota(s.por_servicio))}</div>
        <div class="fin-dos">${card("Estrellas", `<div class="barras-h">${s.estrellas.map((e) => `<div><span>${"★".repeat(e.estrellas)}</span><i style="width:${(e.n * 100) / maxE}%"></i><b>${e.n}</b></div>`).join("")}</div>`)}
          ${card("Cancelaciones y reprogramaciones", motivos("cancelado", "Motivos de cancelación") + motivos("reprogramado", "Motivos de reprogramación"))}</div>
        ${card("Reseñas recientes", s.resenas.length ? `<div class="mk-resenas">${s.resenas.map((x) => `<div><div class="mk-est">${"★".repeat(x.estrellas)}<span>${"★".repeat(5 - x.estrellas)}</span></div><p>«${esc(x.comentario)}»</p><small>${esc(x.cliente)} · ${esc(x.tienda)} · ${esc(x.orden)} · ${fmt("", x.fecha)}</small></div>`).join("")}</div>` : vacio("Todavía no hay reseñas con comentario."))}`;
    } else if (f.tab === "roi") {
      const x = r.rentabilidad;
      const num = (t) => { t = String(t || "").trim().replace(/[^\d.,-]/g, ""); if (t.includes(",")) t = t.replace(/\./g, "").replace(",", "."); return Number(t) || 0; };
      const usdF = (n) => "$" + m2(n), pctF = (n) => (n === null ? "—" : (n > 0 ? "+" : "") + Number(n).toLocaleString("es-VE", { maximumFractionDigits: 1 }) + " %");
      S.mkRoi = S.mkRoi && S.mkRoi.clave === r.desde + r.hasta + q ? S.mkRoi : { clave: r.desde + r.hasta + q, inv: Number(x.inversion_usd), base: "nuevos", canales: {} };
      const C = S.mkRoi;
      v.innerHTML = `<div class="fin-kpis" id="roi-kpis"></div>
        <div class="fin-dos"><div class="card roi-calc"><div class="tit"><span>Calculadora de CAC y ROI</span><span class="total">${per}</span></div>
            <div class="roi-campos">
              <label><small>Inversión en marketing (USD)</small><input class="finp" id="roi-inv" inputmode="decimal" value="${m2(C.inv)}"></label>
              <label><small>Ingresos generados</small><select class="finp" id="roi-base"><option value="nuevos" ${C.base === "nuevos" ? "selected" : ""}>De los clientes nuevos del período · ${usdF(x.ingresos_nuevos_usd)}</option>
                <option value="total" ${C.base === "total" ? "selected" : ""}>Todas las ventas del período · ${usdF(x.ingresos_total_usd)}</option><option value="otro" ${C.base === "otro" ? "selected" : ""}>Escribir otra cifra</option></select></label>
              <label id="roi-otro-l" ${C.base === "otro" ? "" : "hidden"}><small>Ingresos (USD)</small><input class="finp" id="roi-otro" inputmode="decimal" value="${m2(C.otro ?? x.ingresos_nuevos_usd)}"></label>
            </div>
            <div class="roi-formulas" id="roi-formulas"></div>
            <div class="roi-pie"><span class="total">${Number(x.inversion_usd) ? `La inversión viene de <b>Finanzas</b>: gastos con la categoría «Publicidad y marketing» del período.` : `No hay gastos de «Publicidad y marketing» en Finanzas en este período: escribe la inversión para calcular.`} Cambiar las cifras aquí no guarda nada.</span>
              <button class="btn sec" id="roi-reset">Volver a las cifras del sistema</button></div></div>
          <div class="card"><div class="tit"><span>CAC por canal</span><span class="total">Según «¿Cómo nos conociste?»</span></div>
            ${x.por_canal.length ? `<div class="tabla mk-tabla"><table><thead><tr><th>Canal</th><th>Clientes nuevos</th><th>Inversión (USD)</th><th>CAC</th></tr></thead><tbody>
              ${x.por_canal.map((c) => `<tr><td><b>${esc(c.canal)}</b></td><td>${c.clientes}</td><td><input class="finp roi-c" data-c="${esc(c.clave)}" inputmode="decimal" placeholder="0,00" value="${C.canales[c.clave] ? m2(C.canales[c.clave]) : ""}"></td><td class="roi-cac" data-cac="${esc(c.clave)}">—</td></tr>`).join("")}
              <tr class="roi-tot"><td><b>Total</b></td><td>${x.por_canal.reduce((a, c) => a + c.clientes, 0)}</td><td id="roi-ctot">—</td><td id="roi-ccac">—</td></tr></tbody></table></div>
              <p class="total" style="margin-top:8px">Escribe cuánto invertiste en cada canal y el CAC sale solo. Solo cuentan los clientes que se registraron en la app y respondieron la pregunta.</p>` : vacio("Todavía no hay clientes nuevos que hayan respondido «¿Cómo nos conociste?» en este período.")}</div></div>
        ${card("Gastos de marketing en Finanzas", x.ve_gastos ? (x.gastos.length ? tabla([["fecha", "Fecha", (g) => dmy(g.fecha)], ["descripcion", "Concepto", (g) => `<b>${esc(g.descripcion)}</b>${g.beneficiario ? `<div class="total">${esc(g.beneficiario)}</div>` : ""}`],
            ["monto", "Monto", (g) => g.moneda === "Bs" ? "Bs " + m2(g.monto) : "$" + m2(g.monto)], ["monto_usd", "En USD", (g) => "$" + m2(g.monto_usd)]], x.gastos) : vacio("Sin gastos de «Publicidad y marketing» en este período.")) + `<p class="total" style="margin-top:10px">Para que cuente, regístralo en <a href="#finanzas" style="color:var(--acento)">Finanzas</a> como gasto con la categoría «Publicidad y marketing».</p>`
          : `<p class="total">El detalle de los gastos lo ve quien tiene permiso de Finanzas. Aquí solo se usa el total.</p>`, "Inversión del período")}`;
      const pintarRoi = () => {
        const inv = C.inv, ing = C.base === "total" ? Number(x.ingresos_total_usd) : C.base === "otro" ? (C.otro ?? Number(x.ingresos_nuevos_usd)) : Number(x.ingresos_nuevos_usd);
        const n = x.clientes_nuevos, cac = inv && n ? inv / n : null, roiV = inv ? ((ing - inv) / inv) * 100 : null, gan = ing - inv;
        $("#roi-kpis").innerHTML = `${tile("📣", "Inversión en marketing", usdF(inv), Number(x.inversion_usd) === inv ? "Registrada en Finanzas" : "Cifra escrita a mano")}
          ${tile("👤", "Clientes nuevos", n, per)}
          ${tile("🎯", "CAC", cac === null ? "—" : usdF(cac), "Costo por cliente nuevo")}
          ${tile("$", "Ingresos generados", usdF(ing), { nuevos: "De los clientes nuevos", total: "Todas las ventas", otro: "Cifra escrita a mano" }[C.base])}
          ${tile(roiV === null || roiV >= 0 ? "▲" : "▼", "ROI", `<span class="${roiV === null ? "" : roiV >= 0 ? "roi-pos" : "roi-neg"}">${pctF(roiV === null ? null : Math.round(roiV * 10) / 10)}</span>`, roiV === null ? "Falta la inversión" : `${gan >= 0 ? "Ganancia" : "Pérdida"} de ${usdF(Math.abs(gan))}`)}
          ${tile("🎟", "Ticket del cliente nuevo", x.ticket_nuevo_usd ? usdF(x.ticket_nuevo_usd) : "—", cac && x.ticket_nuevo_usd ? `Recupera el CAC en ${Math.max(1, Math.ceil(cac / Number(x.ticket_nuevo_usd)))} compra(s)` : "Promedio por cliente nuevo")}`;
        $("#roi-formulas").innerHTML = `<div class="roi-f"><div class="roi-fn">CAC</div><div class="roi-fx">Inversión ÷ Clientes nuevos</div><div class="roi-fx num">${usdF(inv)} ÷ ${n}</div><div class="roi-fr">${cac === null ? "—" : usdF(cac)}</div></div>
          <div class="roi-f"><div class="roi-fn">ROI</div><div class="roi-fx">[(Ingresos − Inversión) ÷ Inversión] × 100</div><div class="roi-fx num">[(${usdF(ing)} − ${usdF(inv)}) ÷ ${usdF(inv)}] × 100</div><div class="roi-fr ${roiV === null ? "" : roiV >= 0 ? "roi-pos" : "roi-neg"}">${roiV === null ? "—" : pctF(Math.round(roiV * 10) / 10)}</div></div>`;
        let tot = 0, cli = 0;
        x.por_canal.forEach((c) => { const iv = C.canales[c.clave] || 0, el = v.querySelector(`[data-cac="${CSS.escape(c.clave)}"]`); tot += iv; if (iv) cli += c.clientes; if (el) el.textContent = iv && c.clientes ? usdF(iv / c.clientes) : "—"; });
        if ($("#roi-ctot")) { $("#roi-ctot").textContent = tot ? usdF(tot) : "—"; $("#roi-ccac").textContent = tot && cli ? usdF(tot / cli) : "—"; }
      };
      $("#roi-inv").oninput = (e) => { C.inv = num(e.target.value); pintarRoi(); };
      $("#roi-base").onchange = (e) => { C.base = e.target.value; $("#roi-otro-l").hidden = C.base !== "otro"; pintarRoi(); };
      $("#roi-otro").oninput = (e) => { C.otro = num(e.target.value); pintarRoi(); };
      v.querySelectorAll(".roi-c").forEach((i) => (i.oninput = () => { C.canales[i.dataset.c] = num(i.value); pintarRoi(); }));
      $("#roi-reset").onclick = () => { S.mkRoi = null; pintar(true); };
      pintarRoi();
    } else {
      const x = r.franquicias;
      v.innerHTML = `<div class="fin-dos">${card("Participación por franquicia", x.participacion.length ? dona(Object.fromEntries(x.participacion.map((p) => [p.franquicia, Number(p.vendido_usd)]))) : vacio(), "Sobre lo vendido")}
          ${card("Franquicias", tabla([["franquicia", "Franquicia", (p) => `<b>${esc(p.franquicia)}</b>`], ["tiendas", "Tiendas"], ["ordenes", "Órdenes"], ["pct_ordenes", "% órdenes", (p) => pc(p.pct_ordenes)], ["vendido_usd", "Vendido", (p) => "$" + m2(p.vendido_usd)], ["pct_ventas", "% ventas", (p) => pc(p.pct_ventas)]], x.participacion), per)}</div>
        ${card("Ranking de tiendas", tabla([["n", "#", (t) => `<b>${x.ranking.indexOf(t) + 1}</b>`], ["tienda", "Tienda", (t) => `<b>${esc(t.tienda)}</b><div class="total">${esc(t.franquicia)} · ${esc(t.zona)}</div>`], ["ordenes", "Órdenes"],
          ["vendido_usd", "Vendido", (t) => "$" + m2(t.vendido_usd)], ["participacion", "Participación", (t) => `<div class="mk-part"><i style="width:${t.participacion || 0}%"></i></div>${pc(t.participacion)}`], ["calificacion", "Calificación", (t) => estrellas(t.calificacion)], ["cancelaciones", "Cancelaciones"]], x.ranking), per)}`;
    }
  }

  async function usuarios(main) {
    const [cat, us, ts, cc] = await Promise.all([api("/ceo/permisos"), api("/ceo/usuarios"), api("/admin/tiendas"), api("/ceo/correos")]);
    S.dominio = cc.dominio;
    main.innerHTML += `<p class="total" style="margin-top:-6px">Aquí creas las cuentas de las personas que entran al superadministrador, al centro de control y a la caja: su usuario, su clave y lo que pueden ver o hacer. Todo queda en la auditoría.</p>
      <div style="margin:14px 0;display:flex;gap:10px;flex-wrap:wrap"><button class="btn pri" id="nu">＋ Nuevo usuario</button><button class="btn sec" id="nceo">＋ Agregar otro CEO</button></div>
      <div class="tabla"><table><thead><tr><th>Nombre</th><th>Rol</th><th>Usuario (correo)</th><th>Tienda</th><th>Permisos</th><th>Clave</th><th>Último acceso</th><th>Estado</th><th></th></tr></thead><tbody>
      ${us.map((u, i) => `<tr><td class="nombre">${esc(u.nombre)}${u.soy_yo ? ' <span class="est neutro">Tú</span>' : ""}</td><td>${esc(u.rol_texto)}${u.principal ? ' <span class="est ok">Principal</span>' : ""}</td><td>${esc(u.email || "—")}</td><td>${esc(u.tienda || "—")}</td>
        <td>${u.es_ceo ? "Todos" : `${u.permisos.length} de ${cat.permisos.length}${u.personalizados ? " · personalizados" : " · los del rol"}`}</td>
        <td>${u.clave_temporal ? '<span class="est pend">Temporal</span>' : '<span class="est ok">Propia</span>'}</td><td>${fmt("", u.ultimo_acceso)}</td>
        <td><span class="est ${u.activo ? "ok" : "mal"}">${u.activo ? "Activo" : "Inactivo"}</span></td><td>${u.principal && !u.soy_yo ? "" : `<div class="acc"><button title="Editar" data-u="${i}">✎</button></div>`}</td></tr>`).join("")}</tbody></table></div>`;
    $("#nu").onclick = () => fichaUsuario(cat, ts, null);
    $("#nceo").onclick = () => fichaUsuario(cat, ts, null, "ceo");
    main.querySelectorAll("[data-u]").forEach((b) => (b.onclick = () => fichaUsuario(cat, ts, us[b.dataset.u])));
    // Cuentas de prueba: clientes y profesionales que pueden entrar aunque siga el modo equipo
    const cp = await api("/ceo/cuentas-prueba").catch(() => null);
    if (!cp) return;
    main.insertAdjacentHTML("beforeend", `<div class="card quieta" style="margin-top:16px;padding:18px 20px">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap"><b style="font-size:16px">Cuentas de prueba</b>
        <span class="est ${cp.modo_equipo ? "pend" : "ok"}">${cp.modo_equipo ? "Modo equipo activo" : "App abierta a todos"}</span></div>
      <p class="total" style="margin:6px 0 10px">Mientras siga el modo equipo, solo estos clientes y profesionales pueden registrarse y entrar a la app, para hacer pruebas reales con teléfonos. Escribe un correo o un teléfono por línea.</p>
      <textarea id="cp-lista" class="finp" rows="5" style="width:100%;font-family:inherit" placeholder="cliente.prueba@gmail.com&#10;0414-1234567">${esc(cp.lista.join("\n"))}</textarea>
      <div style="display:flex;gap:10px;align-items:center;margin-top:10px"><button class="btn pri" id="cp-g">Guardar cuentas de prueba</button><span class="total" id="cp-m"></span></div></div>`);
    $("#cp-g").onclick = async () => {
      try {
        const r = await api("/ceo/cuentas-prueba", { method: "PUT", body: { lista: $("#cp-lista").value.split("\n") } });
        $("#cp-lista").value = r.lista.join("\n"); $("#cp-m").textContent = `Guardado: ${r.lista.length} cuenta(s) de prueba.`;
      } catch (e) { $("#cp-m").textContent = e.message; }
    };
  }
  function fichaUsuario(cat, ts, u, rolPedido) {
    document.querySelector(".cajon")?.remove();
    const c = document.createElement("div"); c.className = "cajon";
    const rolIni = u?.rol_panel || rolPedido || "supervisor";
    const marcados = new Set(u ? u.permisos : cat.por_rol[rolIni]);
    const grupos = ["Ver", "Editar"];
    const campo = (id, l, v = "", t = "text") => `<label style="display:block;font-size:13px;font-weight:700;margin-top:10px">${l}</label><input id="${id}" type="${t}" value="${esc(v)}" ${u && id === "fe" && u.principal ? "disabled" : ""} style="width:100%;height:40px;border-radius:10px;border:1px solid var(--borde);background:var(--panel2);color:var(--texto);padding:0 12px">`;
    c.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center"><span class="total">Centro de mando · Usuarios</span><button class="btn sec" id="cer">✕</button></div>
      <h2 style="margin-top:8px">${u ? esc(u.nombre) : rolPedido === "ceo" ? "Nuevo CEO" : "Nuevo usuario"}</h2>
      ${campo("fn", "Nombre y apellido", u?.nombre)}${campo("fe", "Usuario (correo)", u?.email)}${u?.principal ? `<div class="total">El correo de la cuenta principal no se cambia desde el panel.</div>` : u ? `<div class="total">Es el usuario con el que entra. Si lo cambias, avísale: desde ahora entra con el correo nuevo.</div>` : ""}${campo("ft", "Teléfono (opcional)", u?.telefono || "")}
      <label style="display:block;font-size:13px;font-weight:700;margin-top:10px">Rol</label><select id="fr" class="sel" style="width:100%;height:40px">${Object.entries(cat.roles).map(([k, t]) => `<option value="${k}" ${k === rolIni ? "selected" : ""}>${t}</option>`).join("")}</select>
      <div id="ftw"><label style="display:block;font-size:13px;font-weight:700;margin-top:10px">Franquicia</label><select id="ffq" class="sel" style="width:100%;height:40px"></select>
        <label style="display:block;font-size:13px;font-weight:700;margin-top:10px">Tienda</label><select id="fti" class="sel" style="width:100%;height:40px"></select>
        <div class="total" id="ftw-ayuda" style="margin-top:4px"></div></div>
      ${u ? "" : `${campo("fc", "Clave (vacía = la genera el sistema)")}<div class="total">Mínimo 8 caracteres, una letra y un número. La persona deberá cambiarla al entrar.</div>`}
      <div id="avceo" class="card" style="min-height:0;margin-top:16px;border-color:var(--acento2)"><b>Acceso total, igual que tú</b><div class="total" style="margin-top:4px">Un CEO ve y hace todo: Centro de mando, usuarios y permisos, correos corporativos y auditoría. Puede crear y quitar otros CEO, pero nunca puede cambiar ni desactivar tu cuenta principal.</div></div>
      <div id="lims"><h3 style="margin:18px 0 4px">Limitaciones · qué puede ver y hacer</h3><div class="total">Marca lo que permites. <a href="#" id="dr" style="color:var(--acento)">Usar los del rol</a></div>
      ${grupos.map((g) => `<div style="margin-top:10px;font-weight:800;color:var(--suave);font-size:12px;letter-spacing:.06em">${g.toUpperCase()}</div>${cat.permisos.filter((p) => p.grupo === g).map((p) => `<label style="display:flex;gap:8px;align-items:center;padding:6px 0;border-bottom:1px solid var(--borde)"><input type="checkbox" data-p="${p.clave}" ${marcados.has(p.clave) ? "checked" : ""}> ${esc(p.texto)}</label>`).join("")}`).join("")}
      </div><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:18px"><button class="btn pri" id="gu">${u ? "Guardar cambios" : "Crear usuario"}</button>
        ${u ? `<button class="btn sec" id="rc">Restablecer clave</button><button class="btn ${u.activo ? "pel" : "sec"}" id="ac">${u.activo ? "Desactivar" : "Activar"}</button>` : ""}</div>
      <div id="clv"></div><p class="error" id="err"></p>`;
    document.body.appendChild(c);
    // Franquicia y tienda: con tienda asignada la caja entra directo a su estación; «sin tienda fija» la elige al entrar.
    const fqs = [...new Map(ts.map((t) => [t.franquicia || "Sin franquicia", t.franquicia || "Sin franquicia"])).keys()].sort();
    const tiendaU = ts.find((t) => t.id === u?.tienda_id);
    $("#ffq").innerHTML = fqs.map((f) => `<option ${(tiendaU ? (tiendaU.franquicia || "Sin franquicia") === f : false) ? "selected" : ""}>${esc(f)}</option>`).join("");
    const pintarTiendas = () => {
      const caja = $("#fr").value === "agente", f = $("#ffq").value;
      $("#fti").innerHTML = (caja ? `<option value="">Sin tienda fija · la elige al entrar a caja</option>` : "")
        + ts.filter((t) => (t.franquicia || "Sin franquicia") === f).map((t) => `<option value="${t.id}" ${u?.tienda_id === t.id ? "selected" : ""}>${esc(t.nombre)} · ${esc(t.zona)}</option>`).join("");
            $("#ftw-ayuda").textContent = caja ? ($("#fti").value ? "Entra directo a la estación de caja de esta tienda, sin elegir nada." : "Al entrar, elige en qué franquicia y tienda está trabajando.") : "";
    };
    $("#ffq").onchange = pintarTiendas; $("#fti").onchange = pintarTiendas;
    const verTienda = () => { pintarTiendas(); $("#ftw").style.display = ["agente", "tecnico_supervisor"].includes($("#fr").value) ? "block" : "none";
      const esCeo = $("#fr").value === "ceo"; $("#avceo").style.display = esCeo ? "block" : "none"; $("#lims").style.display = esCeo ? "none" : "block"; };
    verTienda();
    if (u?.soy_yo) { $("#fr").disabled = true; $("#ac")?.remove(); }
    if (!u) {  // sugiere el correo corporativo nombre.apellido@aha-go.com
      let tocado = false;
      $("#fe").placeholder = `nombre.apellido@${S.dominio}`;
      $("#fe").oninput = () => (tocado = true);
      $("#fn").oninput = () => { if (tocado) return; const w = $("#fn").value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z ]/g, "").trim().split(/\s+/).filter(Boolean);
        $("#fe").value = w.length ? `${w[0]}${w[1] ? "." + w[1] : ""}@${S.dominio}` : ""; };
    }
    $("#fr").onchange = () => { verTienda(); if (!u) c.querySelectorAll("[data-p]").forEach((x) => (x.checked = cat.por_rol[$("#fr").value].includes(x.dataset.p))); };
    let delRol = false;
    $("#dr").onclick = (e) => { e.preventDefault(); delRol = true; c.querySelectorAll("[data-p]").forEach((x) => (x.checked = cat.por_rol[$("#fr").value].includes(x.dataset.p))); };
    c.querySelectorAll("[data-p]").forEach((x) => (x.onchange = () => (delRol = false)));
    $("#cer").onclick = () => c.remove();
    const err = (e) => ($("#err").textContent = e.message);
    const mostrarClave = (cl, quien) => ($("#clv").innerHTML = `<div class="card" style="min-height:0;margin-top:14px;border-color:var(--acento)"><b>Clave de ${esc(quien)}</b><div class="grande" style="font-size:26px;letter-spacing:2px">${esc(cl)}</div><div class="total">Se muestra una sola vez. Entrégasela en persona; deberá cambiarla al entrar.</div></div>`);
    const permisos = () => [...c.querySelectorAll("[data-p]")].filter((x) => x.checked).map((x) => x.dataset.p);
    $("#gu").onclick = async () => {
      const tienda = $("#fti").value ? Number($("#fti").value) : null;
      const sinTienda = $("#fr").value === "agente" && !tienda;
      try {
        if (u) { await api(`/ceo/usuarios/${u.id}`, { method: "PUT", body: { nombre: $("#fn").value, email: $("#fe").value, telefono: $("#ft").value, rol: $("#fr").value, tienda_id: tienda, sin_tienda: sinTienda,
            ...(delRol ? { usar_permisos_del_rol: true } : { permisos: permisos() }) } }); c.remove(); if (u.soy_yo) S.yo = null; pintar(); }
        else { const r = await api("/ceo/usuarios", { body: { nombre: $("#fn").value, email: $("#fe").value, telefono: $("#ft").value, rol: $("#fr").value, tienda_id: tienda, clave: $("#fc").value, permisos: delRol ? null : permisos() } });
          mostrarClave(r.clave, r.nombre); $("#gu").remove(); pintar(true); }
      } catch (e) { err(e); }
    };
    const rc = $("#rc"); if (rc) rc.onclick = () => api(`/ceo/usuarios/${u.id}/clave`, { body: {} }).then((r) => mostrarClave(r.clave, u.nombre)).catch(err);
    const ac = $("#ac"); if (ac) ac.onclick = () => api(`/ceo/usuarios/${u.id}`, { method: "PUT", body: { activo: !u.activo } }).then(() => { c.remove(); pintar(); }).catch(err);
  }

  // ---------- Correos corporativos (solo CEO) ----------
  async function correos(main) {
    const r = await api("/ceo/correos");
    const TIPO = { persona: ["Persona", "ok"], area: ["Área", "neutro"], sistema: ["Sistema", "pend"] };
    const n = (t) => r.correos.filter((c) => c.tipo === t).length;
    main.innerHTML += `<p class="total" style="margin-top:-6px">Base de datos de los correos @${esc(r.dominio)}: el de cada persona del equipo, el de cada área y los que usa la app para escribir. Cuando creas un usuario con correo @${esc(r.dominio)}, se agrega aquí solo.</p>
      <div class="tarjetas" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin:14px 0">
        ${[["Personas", n("persona")], ["Áreas", n("area")], ["Sistema", n("sistema")], ["Total", r.correos.length]].map(([t, v]) => `<div class="card" style="min-height:0"><div class="total">${t}</div><div class="grande">${v}</div></div>`).join("")}</div>
      <div style="margin:14px 0"><button class="btn pri" id="nc">＋ Nuevo correo</button></div>
      <div class="tabla"><table><thead><tr><th>Correo</th><th>Tipo</th><th>Para qué / quién</th><th>Persona del equipo</th><th>Llega a (reenvío)</th><th>Estado</th><th></th></tr></thead><tbody>
      ${r.correos.map((c, i) => `<tr><td class="nombre">${esc(c.direccion)}</td><td><span class="est ${TIPO[c.tipo][1]}">${TIPO[c.tipo][0]}</span></td><td>${esc(c.descripcion || "—")}</td>
        <td>${c.persona ? `${esc(c.persona)}<br><small class="total">${esc(c.rol_texto)}</small>` : "—"}</td><td>${esc(c.reenviar_a || "—")}</td>
        <td><span class="est ${c.activo ? "ok" : "mal"}">${c.activo ? "Activo" : "Inactivo"}</span></td><td><div class="acc"><button title="Editar" data-c="${i}">✎</button></div></td></tr>`).join("")}</tbody></table></div>`;
    $("#nc").onclick = () => fichaCorreo(r.dominio, null);
    main.querySelectorAll("[data-c]").forEach((b) => (b.onclick = () => fichaCorreo(r.dominio, r.correos[b.dataset.c])));
  }
  function fichaCorreo(dom, k) {
    document.querySelector(".cajon")?.remove();
    const c = document.createElement("div"); c.className = "cajon";
    const est = "width:100%;height:40px;border-radius:10px;border:1px solid var(--borde);background:var(--panel2);color:var(--texto);padding:0 12px";
    const lab = (t) => `<label style="display:block;font-size:13px;font-weight:700;margin-top:10px">${t}</label>`;
    c.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center"><span class="total">Centro de mando · Correos</span><button class="btn sec" id="cer">✕</button></div>
      <h2 style="margin-top:8px">${k ? esc(k.direccion) : "Nuevo correo corporativo"}</h2>
      ${k ? "" : `${lab("Correo")}<div style="display:flex;align-items:center;gap:6px"><input id="cu" placeholder="ventas" style="${est}"><b>@${esc(dom)}</b></div>`}
      ${lab("Tipo")}<select id="ct" class="sel" style="width:100%;height:40px">${[["persona", "Persona del equipo"], ["area", "Área (lo leen varias personas)"], ["sistema", "Sistema (lo usa la app)"]].map(([v, t]) => `<option value="${v}" ${(k?.tipo || "area") === v ? "selected" : ""}>${t}</option>`).join("")}</select>
      ${lab("Para qué / quién")}<input id="cd" value="${esc(k?.descripcion || "")}" style="${est}">
      ${lab("Llega a (reenvío)")}<input id="cr" value="${esc(k?.reenviar_a || "")}" placeholder="buzón donde se lee, separados por coma" style="${est}">
      <div class="total">Opcional: a qué buzón(es) llega este correo. Se configura igual en Cloudflare › Email Routing.</div>
      <label style="display:flex;gap:8px;align-items:center;margin-top:12px"><input type="checkbox" id="ca" ${k?.activo === false ? "" : "checked"}> Activo</label>
      <div style="margin-top:18px"><button class="btn pri" id="cg">${k ? "Guardar cambios" : "Agregar correo"}</button></div><p class="error" id="err"></p>`;
    document.body.appendChild(c);
    $("#cer").onclick = () => c.remove();
    $("#cg").onclick = async () => {
      const body = { usuario: k ? "" : $("#cu").value, tipo: $("#ct").value, descripcion: $("#cd").value, reenviar_a: $("#cr").value, activo: $("#ca").checked };
      try { await api(k ? `/ceo/correos/${k.id}` : "/ceo/correos", k ? { method: "PUT", body } : { body }); c.remove(); pintar(true); }
      catch (e) { $("#err").textContent = e.message; }
    };
  }

  function cambioObligatorio(app) {
    app.innerHTML = `<div class="login"><form id="f">${logo3D(110)}<div style="text-align:center"><b style="font-size:24px;letter-spacing:-.02em">AHA HOME</b></div>
      <div style="font-size:20px;font-weight:800">Crea tu propia clave</div><div class="total" style="margin-top:-6px">Hola ${esc(S.yo.nombre)}. Tu cuenta la creó el CEO con una clave temporal: cámbiala para continuar.</div>
      <label>Clave temporal</label><input id="a" type="password" required><label>Clave nueva</label><input id="n" type="password" required><label>Repite la clave nueva</label><input id="r" type="password" required>
      <div class="total">Mínimo 8 caracteres, una letra y un número.</div><p class="error" id="e"></p><button class="btn pri" style="height:48px">Guardar y entrar</button>
      <button type="button" class="btn sec" id="sal2">Cerrar sesión</button></form></div>`;
    $("#sal2").onclick = () => salir(true);
    $("#f").onsubmit = async (ev) => {
      ev.preventDefault();
      try { await api("/yo/contrasena", { body: { actual: $("#a").value, nueva: $("#n").value, repetir: $("#r").value } }); S.yo = null; pintar(); }
      catch (e) { $("#e").textContent = e.message; }
    };
  }

  // ---------- Armado ----------
  async function pintar(soloContenido) {
    S.pintaGen = (S.pintaGen || 0) + 1;  // si llega otro pintado mientras este espera datos, el viejo no agrega nada
    S.t0 = performance.now();
    const app = $("#app");
    const tokenClave = new URLSearchParams(location.search).get("restablecer");
    if (tokenClave) return restablecer(app, tokenClave);
    if (!S.token) return login(app);
    if (!S.yo) {
      try { S.yo = await api("/yo"); } catch { return; }
      if (!["supervisor", "superadmin", "ventas", "marketing", "finanzas", "contabilidad", "sistemas"].includes(S.yo.rol)) { salir(); alert("El panel es solo para el equipo de oficina (superadmin, centro de control, ventas, marketing, finanzas, contabilidad y sistemas). La caja usa la app."); return; }
    }
    if (S.yo.clave_temporal) return cambioObligatorio(app);
    if (!puede(S.ruta) && !(S.ruta === "usuarios" && S.yo.es_ceo) && !(S.ruta === "auditoria" && S.yo.es_ceo) && !(S.ruta === "correos" && S.yo.es_ceo) && !(S.ruta === "historial" && S.yo.es_ceo) && !(S.ruta === "cerebro" && S.yo.es_ceo)) {
      const primera = ["inicio", "ventas", "marketing", "finanzas", "contabilidad", ...Object.keys(PERM_RUTA)].find((k) => puede(k)); /* cada departamento entra a su panel */ S.ruta = S.yo.rol === "sistemas" ? "sistemas" : primera || "sinpermisos"; location.hash = S.ruta;
    }
    if (puedeHacer("ver_tablero")) try { const r = await datos(30); S.cuentas = { verif: r.verificaciones_pendientes, verifTec: r.verif_tecnicos, verifTra: r.verif_transportistas, rep: r.reportes_abiertos }; S.notif = r.verificaciones_pendientes + r.reportes_abiertos; } catch { /* sin datos */ }
    if (puede("asignaciones")) try { const a = await api("/supervisor/asignaciones/cuenta"); S.cuentas = { ...(S.cuentas || {}), asig: a.pendientes }; S.notif = (S.notif || 0) + a.pendientes; } catch { /* sin datos */ }
    const [g, t] = TITULOS[S.ruta] || ["", S.ruta];
    if (!soloContenido || !$(".main")) {
      app.innerHTML = `<div class="top"><button class="hamb" id="hamb">☰</button><div class="marca"><svg><use href="#logo"/></svg>AHA HOME</div>
        <div class="buscar"><input id="bg" placeholder="Busca lo que sea · presiona /" autocomplete="off" aria-label="Buscar en todo el panel"><div class="resultados" id="rg" style="display:none"></div></div><div class="esp"></div>
        <button class="ico-btn" id="tema" title="Tema claro u oscuro">${document.documentElement.dataset.tema === "oscuro" ? "☀" : "☾"}</button>
        <div class="campana"><button class="ico-btn" id="cam" title="Notificaciones">🔔<span class="badge" id="camn" hidden></span></button><div class="cam-menu" id="camm" hidden></div></div>
        <div class="usuario"><button class="ico-btn usr-btn" id="um" title="${esc(S.yo.nombre)}" aria-haspopup="menu" aria-expanded="false"><span class="usr-ini">${esc(String(S.yo.nombre || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase())}</span><span class="usr-nom">${esc(S.yo.nombre)}</span><span class="usr-fl">${CHEV}</span></button><div class="menu" id="umm" style="display:none"><button disabled>${S.yo.es_ceo ? "CEO" : S.yo.rol === "superadmin" ? "Superadministrador" : ({ ventas: "Departamento de ventas", marketing: "Marketing", finanzas: "Finanzas", contabilidad: "Contabilidad", sistemas: "Departamento de sistemas" })[S.yo.rol] || "Centro de control"}</button><button id="mic">🔑 Cambiar mi clave</button><button id="sal">Cerrar sesión</button></div></div></div>
        <div class="cuerpo"><nav class="lat ${S.latOculta ? "oculto" : ""}">${menuHTML()}</nav><main class="main"></main></div>`;
      $("#hamb").onclick = () => { S.latOculta = !S.latOculta; $(".lat").classList.toggle("oculto"); };
      $("#tema").onclick = () => { const n = document.documentElement.dataset.tema === "oscuro" ? "claro" : "oscuro"; document.documentElement.dataset.tema = n; localStorage.setItem("ahahome.panel.tema", n); pintar(); };
      $("#cam").onclick = (e) => {
        e.stopPropagation(); const m = $("#camm");
        // La bandeja se desliza desde el borde: va directo en <body> para que la barra superior (vidrio) no la recorte
        if (m.parentElement !== document.body) {
          document.querySelectorAll("body > .cam-menu, body > .cam-velo").forEach((x) => x.remove());
          const v = document.createElement("div"); v.className = "cam-velo"; v.onclick = () => cerrarCampana();
          document.body.append(m, v);
        }
        if (!m.hidden) { cerrarCampana(); return; }
        m.classList.remove("saliendo"); m.hidden = false; pintarCampana();
      };
      revisarCampana(true);
      $("#um").onclick = (e) => { e.stopPropagation(); const m = $("#umm"), abre = m.style.display === "none"; m.style.display = abre ? "block" : "none"; $("#um").setAttribute("aria-expanded", abre); $("#um").classList.toggle("abierto", abre); };
      $("#sal").onclick = () => salir(true);
      $("#mic").onclick = () => { $("#umm").style.display = "none"; miClave(); };
      const bg = $("#bg"), rg = $("#rg"); let tm;
      // Buscador: primero las pantallas del panel (al instante), luego todo lo que hay dentro (servidor)
      const sinAc = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      const pantallas = () => {
        const l = [];
        for (const m of MENU) {
          if (m.sec) continue;
          if (m.k) { if (m.ceo ? S.yo?.es_ceo : m.sis ? S.yo?.es_ceo || S.yo?.rol === "sistemas" : puede(m.k)) l.push([m.k, m.t, (TITULOS[m.k] || [""])[0], m.i]); }
          else m.hijos.filter(hijoVisible).forEach(([k, t]) => l.push([k, t, m.g, m.i]));
        }
        FIN_TABS.forEach(([k, t]) => { const m = modFin(k); if (puede(m)) l.push([m, t, m === "finanzas" ? "Finanzas" : "Contabilidad", m === "finanzas" ? "💼" : "🧮", k]); });
        return l;
      };
      const cerrarRg = () => { rg.style.display = "none"; bg.value = ""; bg.blur(); };
      const pinta = (pant, rs) => {
        const filas = pant.map(([k, t, g, i, ft]) => ({ tipo: "Pantalla", titulo: `${i} ${t}`, sub: g, ir: k, fin: ft }))
          .concat(rs.map((x) => ({ ...x, ir: x.ir || (x.tecnico_id ? "profesional-" + x.tecnico_id : x.tabla === "clientes" ? "cliente-" + x.id : x.tabla), q: x.q === undefined && !x.tecnico_id && x.tabla !== "clientes" ? x.titulo : x.q })));
        rg.innerHTML = filas.length ? filas.map((x, n) => `<a href="#${esc(x.ir)}" data-r="${n}"><span class="est neutro">${esc(x.tipo)}</span><span>${esc(x.titulo)}<br><small>${esc(x.sub || "")}</small></span></a>`).join("") : `<a>Sin resultados</a>`;
        rg.style.display = "block";
        rg.querySelectorAll("a[data-r]").forEach((a) => (a.onclick = () => {
          const x = filas[a.dataset.r];
          if (x.fin) { S.finTab = x.fin; S.finPag = 1; S.finFil = x.q ? { q: x.q } : {}; }
          else if (x.q && S.tabla) S.tabla[x.ir] = { q: x.q, pagina: 1, dir: "desc", estado: "" };
          cerrarRg();
          if (location.hash.slice(1) === x.ir) pintar(true);
        }));
      };
      bg.oninput = () => { clearTimeout(tm); tm = setTimeout(async () => {
        const q = bg.value.trim();
        if (q.length < 2) { rg.style.display = "none"; return; }
        const palabras = sinAc(q).split(/\s+/);
        const pant = pantallas().filter(([k, t, g]) => palabras.every((p) => sinAc(`${t} ${g} ${k}`).includes(p))).slice(0, 6);
        pinta(pant, []);
        const rs = await api(`/panel-api/buscar?q=${encodeURIComponent(q)}`).catch(() => []);
        if (bg.value.trim() === q) pinta(pant, Array.isArray(rs) ? rs : []);
      }, 250); };
      bg.onkeydown = (e) => { if (e.key === "Escape") cerrarRg(); else if (e.key === "Enter") { const a = rg.querySelector("a[data-r]"); if (a) { e.preventDefault(); a.click(); } } };
    } else {
      $(".lat").innerHTML = menuHTML();
    }
    const main = $(".main");
    main.onclick = null;
    main.innerHTML = `<div class="migas">${esc(g)} › <b>${esc(t)}</b></div><h1>${esc(t)}</h1>`;
    try {
      if (S.ruta === "sinpermisos") main.innerHTML += `<p class="total">Tu cuenta todavía no tiene permisos. Pídeselos al CEO.</p>`;
      else if (S.ruta === "usuarios") await usuarios(main);
      else if (S.ruta === "correos") await correos(main);
      else if (S.ruta === "finanzas") await finanzas(main, "finanzas");
      else if (S.ruta === "contabilidad") await finanzas(main, "contabilidad");
      else if (S.ruta === "diseno") await diseno(main);
      else if (S.ruta === "ventas") await ventasPag(main);
      else if (S.ruta === "marketing") await marketingPag(main, "marketing");
      else if (S.ruta === "mercadeo") await marketingPag(main, "mercadeo");
      else if (S.ruta === "inicio") await inicio(main);
      else if (S.ruta === "anuncios") await anuncios(main);
      else if (S.ruta === "auditoria") await auditoria(main);
      else if (S.ruta === "tasa") await pagTasa(main);
      else if (S.ruta === "cerebro") await pagCerebro(main);
      else if (S.ruta === "asignaciones") await pagAsignaciones(main);
      else if (S.ruta === "dotacion") await pagDotacion(main);
      else if (S.ruta === "tarifas") await pagTarifas(main);
      else if (S.ruta === "precios") await pagPrecios(main);
      else if (S.ruta === "catalogo") await pagCatalogo(main);
      else if (S.ruta === "qrs") await pagQrs(main);
      else if (S.ruta === "historial") await historial(main);
      else if (S.ruta === "sistemas") await pagSistemas(main);
      else if (/^profesional-\d+$/.test(S.ruta)) await perfilProfesional(main, Number(S.ruta.split("-")[1]));
      else if (/^cliente-\d+$/.test(S.ruta)) await perfilCliente(main, Number(S.ruta.split("-")[1]));
      else if (/^empresa-\d+$/.test(S.ruta)) await perfilEmpresa(main, Number(S.ruta.split("-")[1]));
      else if (/^orden-\d+$/.test(S.ruta)) await fichaOrden(main, Number(S.ruta.split("-")[1]));
      else if (/^gestion-\d+$/.test(S.ruta)) await gestionOrden(main, Number(S.ruta.split("-")[1]));
      else if (S.ruta === "liquidaciones") await pagLiquidaciones(main);
      else if (S.ruta === "mensajeria") await mensajeria(main);
      else if (S.ruta === "reportes") await pagReportes(main);
      else if (S.ruta === "resenas") await pagResenas(main);
      else await tabla(main, S.ruta);
    } catch (e) { main.innerHTML += `<p class="error">${esc(e.message)}</p>`; }
    chatCerebro();  // ventana de chat con GOMO IA en las pantallas de ventas
    anotarConsulta(main);
  }

  // ---------- Centro de soporte › Reportes y Reseñas (1.3.9) ----------
  const tileSp = (ic, t, val, nota, cls = "") => `<div class="fin-kpi ${cls}"><div class="fk-t"><span class="fk-ic">${ic}</span>${t}</div><div class="fk-v">${val}</div><div class="fk-n">${nota}</div></div>`;
  const EST_REP = { recibido: ["pend", "Recibido"], en_proceso: ["neutro", "En proceso"], resuelto: ["ok", "Resuelto"] };
  async function pagReportes(main) {
    const st = (S.rep = S.rep || { filtro: "abiertos", tipo: "" });
    const q = (S.tabla?.reportes?.q || "").trim(); if (S.tabla?.reportes) S.tabla.reportes.q = "";
    if (q) st.q = q;
    const r = await api("/panel-api/soporte/reportes"), k = r.kpis;
    const busca = (st.q || "").toLowerCase();
    const lista = r.items.filter((x) => (st.filtro === "abiertos" ? x.estado !== "resuelto" : st.filtro === "resueltos" ? x.estado === "resuelto" : true)
      && (!st.tipo || x.tipo === st.tipo) && (!busca || [x.orden, x.quien, x.texto, x.tipo_texto].join(" ").toLowerCase().includes(busca)));
    const ICO = { incidencia: "🛠", reclamo: "⚠", emergencia: "🚨" };
    const tarjeta = (x) => {
      const [c, t] = EST_REP[x.estado] || EST_REP.recibido;
      const ir = x.quien_id ? `#profesional-${x.quien_id}` : x.hilo_id ? `#cliente-${x.hilo_id}` : "";
      return `<div class="card sp-rep ${x.tipo === "emergencia" && x.estado !== "resuelto" ? "sp-urg" : ""}" data-id="${esc(x.id)}">
        <div class="sp-cab"><span class="sp-ico">${ICO[x.tipo] || "•"}</span><div class="sp-quien"><b>${esc(x.tipo_texto)}${x.orden ? ` · <a class="enlace" href="#orden-${x.orden_id}">${esc(x.orden)}</a>` : ""}</b>
          <small class="total">${ir ? `<a class="enlace" href="${ir}">${esc(x.quien)}</a>` : esc(x.quien)} · ${esc(x.quien_rol)} · ${fmt("", x.creado)}</small></div><span class="est ${c}">${t}</span></div>
        <p class="sp-texto">${esc(x.texto)}</p>
        ${x.nota ? `<div class="sp-nota">📝 ${esc(x.nota)}<small class="total"> — ${esc(x.atendido_por || "")} · ${fmt("", x.atendido_en)}</small></div>` : ""}
        ${x.estado !== "resuelto" ? `<div class="sp-acc"><input class="finp" maxlength="300" placeholder="Nota: qué se hizo o cómo se resolvió" data-nota>
          ${x.estado === "recibido" ? `<button class="btn sec chico" data-est="en_proceso">Atender</button>` : ""}<button class="btn pri chico" data-est="resuelto">Resolver</button>
          ${x.hilo_id ? `<a class="btn sec chico" href="#mensajeria" data-chat="${x.hilo_id}">Responder</a>` : ""}</div>`
        : `<div class="sp-acc"><button class="btn sec chico" data-est="en_proceso">Reabrir</button></div>`}</div>`;
    };
    main.innerHTML += `<div class="fin-kpis">${tileSp("⚠", "Abiertos", k.abiertos, `${k.en_proceso} en proceso`)}${tileSp("🚨", "Emergencias abiertas", k.emergencias, k.emergencias ? "Atender primero" : "Ninguna", k.emergencias ? "sp-alerta" : "")}
        ${tileSp("✓", "Resueltos (30 días)", k.resueltos_30, "Con nota de cierre")}${tileSp("⏱", "Tiempo para resolver", k.horas_resolver === null ? "—" : k.horas_resolver + " h", "Promedio")}</div>
      <div class="fin-barra"><div class="tabs">${[["abiertos", "Abiertos"], ["resueltos", "Resueltos"], ["todos", "Todos"]].map(([v, t]) => `<button class="${st.filtro === v ? "on" : ""}" data-f="${v}">${t}</button>`).join("")}</div>
        <div class="sp-filtros"><select class="sel" id="rep-tipo"><option value="">Todos los tipos</option>${[["incidencia", "Incidencias de profesionales"], ["reclamo", "Reclamos de clientes"], ["emergencia", "Emergencias"]].map(([v, t]) => `<option value="${v}" ${st.tipo === v ? "selected" : ""}>${t}</option>`).join("")}</select>
        <input class="finp" id="rep-q" placeholder="Buscar orden, persona o texto" value="${esc(st.q || "")}"></div></div>
      <div class="sp-lista">${lista.map(tarjeta).join("") || `<div class="fin-vacio">${st.filtro === "abiertos" ? "No hay reportes abiertos. 🎉" : "No hay reportes con ese filtro."}</div>`}</div>`;
    main.querySelectorAll("[data-f]").forEach((b) => (b.onclick = () => { st.filtro = b.dataset.f; pintar(true); }));
    $("#rep-tipo").onchange = (e) => { st.tipo = e.target.value; pintar(true); };
    $("#rep-q").onchange = (e) => { st.q = e.target.value; pintar(true); };
    main.querySelectorAll("[data-chat]").forEach((a) => (a.onclick = () => { S.msgTab = "directos"; S.dm.sel = Number(a.dataset.chat); }));
    main.querySelectorAll(".sp-rep [data-est]").forEach((b) => (b.onclick = async () => {
      const card = b.closest(".sp-rep"), nota = card.querySelector("[data-nota]")?.value || "";
      if (b.dataset.est === "resuelto" && !nota.trim()) { const i = card.querySelector("[data-nota]"); i.classList.add("sp-falta"); i.focus(); i.placeholder = "Escribe cómo se resolvió para cerrarlo"; return; }
      b.disabled = true;
      try { await api(`/panel-api/soporte/reportes/${card.dataset.id}/estado`, { body: { estado: b.dataset.est, nota } }); pintar(true); }
      catch (e) { b.disabled = false; toastPush(e.message); }
    }));
  }

  async function pagResenas(main) {
    const st = (S.res = S.res || { dias: 90, filtro: "todas" });
    const r = await api("/panel-api/soporte/resenas?dias=" + st.dias), k = r.kpis;
    const est = (n) => `<span class="sp-est">${"★".repeat(n)}<i>${"★".repeat(5 - n)}</i></span>`;
    const max = Math.max(1, ...r.estrellas.map((x) => x.n));
    const notas = (l) => l.length ? `<div class="barras-h">${l.slice(0, 8).map((x) => `<div><span title="${esc(x.nombre)}">${esc(x.nombre)}</span><i style="width:${Math.max(3, ((x.promedio - 1) * 100) / 4)}%"></i><b>${x.promedio.toFixed(1)} ★ <small class="total">(${x.n})</small></b></div>`).join("")}</div>` : `<div class="fin-vacio">Sin reseñas en este período.</div>`;
    const lista = r.lista.filter((x) => (st.filtro === "bajas" ? x.baja : st.filtro === "pendientes" ? x.baja && !x.atendida : st.filtro === "comentario" ? x.comentario : true));
    const fila = (x) => `<div class="card sp-res ${x.baja && !x.atendida ? "sp-urg" : ""}" data-o="${x.orden_id}">
      <div class="sp-cab">${est(x.estrellas)}<div class="sp-quien"><b>${esc(x.cliente)} · <a class="enlace" href="#orden-${x.orden_id}">${esc(x.orden)}</a></b>
        <small class="total">${x.tecnico_id ? `<a class="enlace" href="#profesional-${x.tecnico_id}">${esc(x.tecnico)}</a>` : esc(x.tecnico)} · ${esc(x.tienda)} · ${fmt("", x.fecha)}</small></div>
        ${x.baja ? `<span class="est ${x.atendida ? "ok" : "mal"}">${x.atendida ? "Atendida" : "Por atender"}</span>` : ""}</div>
      ${x.comentario ? `<p class="sp-texto">«${esc(x.comentario)}»</p>` : `<p class="sp-texto total">Sin comentario.</p>`}
      ${x.etiquetas?.length ? `<div class="bn-chips">${x.etiquetas.map((t) => `<span class="est ${x.estrellas <= 3 ? "mal" : "ok"}">${esc(t)}</span>`).join("")}</div>` : ""}
      ${x.nota ? `<div class="sp-nota">📝 ${esc(x.nota)}</div>` : ""}
      ${x.baja && !x.atendida ? `<div class="sp-acc"><input class="finp" maxlength="280" placeholder="Qué se hizo: llamamos al cliente, se reprogramó…" data-nota><button class="btn pri chico" data-seg>Registrar seguimiento</button>
        ${x.cliente_id ? `<a class="btn sec chico" href="#cliente-${x.cliente_id}">Ver cliente</a>` : ""}</div>` : ""}</div>`;
    main.innerHTML += `<div class="fin-barra"><div class="tabs">${[[7, "7 días"], [30, "30 días"], [90, "90 días"], [365, "1 año"]].map(([v, t]) => `<button class="${st.dias === v ? "on" : ""}" data-d="${v}">${t}</button>`).join("")}</div></div>
      <div class="fin-kpis">${tileSp("★", "Promedio", k.promedio === null ? "—" : k.promedio.toFixed(2), `${k.total} reseña(s)`)}${tileSp("😊", "Cinco estrellas", k.cinco === null ? "—" : k.cinco + "%", "Del total")}
        ${tileSp("💬", "Con comentario", k.con_comentario, "Lo que escribió el cliente")}${tileSp("⚠", "Bajas por atender", k.por_atender, `${k.bajas} de 1 a 3 ★`, k.por_atender ? "sp-alerta" : "")}</div>
      <div class="fin-dos"><div class="card"><div class="tit"><span>Distribución</span></div><div class="barras-h">${r.estrellas.map((x) => `<div><span>${"★".repeat(x.estrellas)}</span><i style="width:${(x.n * 100) / max}%"></i><b>${x.n}</b></div>`).join("")}</div></div>
        <div class="card"><div class="tit"><span>Por profesional</span><span class="total">mejor primero</span></div>${notas(r.por_tecnico)}</div></div>
      <div class="card"><div class="tit"><span>Por tienda</span></div>${notas(r.por_tienda)}</div>
      <div class="fin-barra"><div class="tabs">${[["todas", "Todas"], ["pendientes", `Por atender (${k.por_atender})`], ["bajas", "1 a 3 ★"], ["comentario", "Con comentario"]].map(([v, t]) => `<button class="${st.filtro === v ? "on" : ""}" data-rf="${v}">${t}</button>`).join("")}</div></div>
      <div class="sp-lista">${lista.map(fila).join("") || `<div class="fin-vacio">No hay reseñas con ese filtro.</div>`}</div>`;
    main.querySelectorAll("[data-d]").forEach((b) => (b.onclick = () => { st.dias = Number(b.dataset.d); pintar(true); }));
    main.querySelectorAll("[data-rf]").forEach((b) => (b.onclick = () => { st.filtro = b.dataset.rf; pintar(true); }));
    main.querySelectorAll("[data-seg]").forEach((b) => (b.onclick = async () => {
      const card = b.closest(".sp-res"), i = card.querySelector("[data-nota]");
      if (i.value.trim().length < 3) { i.classList.add("sp-falta"); i.focus(); return; }
      b.disabled = true;
      try { await api(`/panel-api/soporte/resenas/${card.dataset.o}/seguimiento`, { body: { nota: i.value } }); pintar(true); }
      catch (e) { b.disabled = false; toastPush(e.message); }
    }));
  }

  // ---------- Gestión de una orden: datos, cuadrilla asignada a mano, fecha, cancelación e historial ----------
  const FRANJAS_ORD = ["8:00-10:00", "10:00-12:00", "13:00-15:00", "15:00-17:00"];
  const ABIERTA = (e) => ["solicitud_enviada", "tecnico_asignado", "cita_confirmada"].includes(e);
  const sinAcO = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const iniciales = (n) => esc(String(n || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join("").toUpperCase());
  async function gestionOrden(main, id) {
    const o = await api(`/ordenes/${id}`);
    const rol = S.yo?.rol, staff = ["supervisor", "superadmin"].includes(rol);
    const asigna = staff || ["tecnico_supervisor", "ventas"].includes(rol);
    const edita = asigna && (rol === "tecnico_supervisor" || puedeHacer("editar_ordenes"));
    const fechaCita = staff || rol === "agente";
    const cerrada = ["completado", "cancelado"].includes(o.estado), abierta = ABIERTA(o.estado);
    const c = o.cliente, chip = (t, x) => `<span class="est ${t}">${esc(x)}</span>`;
    const fila = (a, b) => `<div class="fila"><span>${a}</span><span>${b}</span></div>`;
    const persona = (p, extra = "") => p ? `<div class="go-per"><span class="go-av">${iniciales(p.nombre)}</span><span><b>${esc(p.nombre)}</b> <span class="total">${esc(p.codigo || "")}</span>
      <div class="total">${esc(p.tipo_perfil || (p.rol === "ayudante" ? "Ayudante" : ""))} · ${esc(p.tienda || "")}${p.grupo ? " · grupo " + esc(p.grupo) : ""}</div></span>${extra}</div>` : "";
    const evs = (o.eventos || []).slice().reverse();
    main.innerHTML = `<div class="migas">Operación › <a href="#ordenes">Órdenes</a> › <b>${esc(o.codigo)}</b></div>
      <div class="fo-tit"><h1>Orden ${esc(o.codigo)}</h1>${chip(ESTADO_TONO(o.estado_texto || o.estado), o.estado_texto || o.estado)}${o.requiere_dos ? chip("info", "Van 2 personas") : ""}
        <span class="esp"></span>${puede("finanzas") ? `<a class="btn sec" href="#orden-${id}">🧾 Ficha financiera</a>` : ""}<button class="btn sec" id="go-volver">‹ Volver</button></div>
      <p class="total" style="margin:-4px 0 12px">${esc(o.tipo_servicio_texto || "")} · cita ${esc(fmt("", o.fecha))} ${esc(o.franja)} · ${esc(o.tienda.nombre)}</p>
      ${cerrada ? `<div class="go-aviso">Esta orden está ${esc((o.estado_texto || o.estado).toLowerCase())}: ya no se puede editar ni cambiar la cuadrilla.</div>`
        : !abierta ? `<div class="go-aviso">La cuadrilla ya salió o está en la casa del cliente: los datos se pueden corregir, pero la cuadrilla y la fecha ya no se cambian desde aquí.</div>` : ""}
      <div class="fo-grid">
        <div class="card quieta fo-b"><div class="fo-bt">Cuadrilla${abierta && asigna ? `<span class="esp"></span>` : ""}</div>
          ${o.tecnico ? persona(o.tecnico, `<span class="go-rol">${o.instalador ? "Conductor · entrega" : o.tecnico.conduce && o.tecnico.instala ? "Conduce e instala" : o.tecnico.conduce ? "Conductor" : "Instalador"}</span>`)
            : `<p class="total">Todavía no tiene profesional asignado.</p>`}
          ${o.ayudantes.map((a) => persona(a, `<span class="go-rol">Ayudante</span>`)).join("")}
          ${o.instalador ? persona(o.instalador, `<span class="go-rol">Técnico · instala después</span>`)
            + `<p class="total">${o.division?.fase === "instalacion" ? "El conductor ya entregó: ahora va el técnico a instalar." : "El conductor entrega primero; el técnico llega después a instalar."} Cada uno cobra su parte.</p>` : ""}
          ${o.cerebro?.sugerido && !o.tecnico ? `<p class="total">GOMO IA sugiere: <b>${esc(o.cerebro.sugerido.nombre)}</b></p>` : ""}
          ${(abierta || o.division?.fase === "instalacion") && asigna ? `<div class="go-acc"><button class="btn pri" id="go-mano">👷 Asignar a mano</button><button class="btn sec" id="go-sis">Que el sistema elija</button></div>` : ""}</div>
        <div class="card quieta fo-b"><div class="fo-bt">Cliente</div>
          ${fila("Nombre", `<b>${esc(c.nombre)}</b>`)}${fila("Teléfono", esc(c.telefono || "—"))}
          ${fila("Dirección", `<span style="white-space:normal">${esc(c.direccion)}${c.ubicacion_confirmada ? "" : ` <span class="est amb">pin por confirmar</span>`}</span>`)}
          ${c.referencia ? fila("Referencia", `<span style="white-space:normal">${esc(c.referencia)}</span>`) : ""}
          ${fila("Inmueble", esc([c.tipo_inmueble_texto, c.tipo_inmueble === "casa" ? "" : c.piso != null ? `piso ${c.piso}` : "", c.tipo_inmueble === "casa" ? "" : c.ascensor ? "con ascensor" : "sin ascensor"].filter(Boolean).join(" · ") || "—"))}
          ${fila("Camión", esc(c.acceso_camion_texto || "—"))}${o.residuos.aplica ? fila("Empaque", o.residuos.retirar ? "Se lo llevan" : "Se queda con el cliente") : ""}
          ${!cerrada && edita ? `<div class="go-acc"><button class="btn sec" id="go-edit">✎ Editar datos</button></div>` : ""}</div>
      </div>
      <div class="fo-grid">
        <div class="card quieta fo-b"><div class="fo-bt">Cita</div>
          ${fila("Fecha", `<b>${esc(fmt("", o.fecha))}</b>`)}${fila("Franja", esc(o.franja))}${fila("Servicio", esc(o.tipo_servicio_texto || ""))}
          ${o.inspeccion?.requerida ? fila("Inspección", esc(`${o.inspeccion.fecha || ""} ${o.inspeccion.franja || ""}`)) : ""}
          ${fila("Pago de la instalación", o.pago_instalacion.pagado ? "✓ Pagado" : "Pendiente")}
          ${!cerrada && fechaCita ? `<div class="go-acc">${abierta || o.estado === "entrega_fallida" ? `<button class="btn sec" id="go-fecha">📅 Cambiar fecha</button>` : ""}<button class="btn rojo" id="go-cancel">Cancelar orden</button></div>` : ""}</div>
        <div class="card quieta fo-b"><div class="fo-bt">Artículos</div>
          ${(o.articulos || []).map((a) => fila(`<b>${esc(a.nombre || a.tipo_texto || "Artículo")}</b>${a.marca || a.modelo ? `<div class="total">${esc([a.marca, a.modelo].filter(Boolean).join(" "))}</div>` : ""}`, esc(a.servicio_texto || (a.instalar ? "Instalación" : "")))).join("") || `<p class="total">Sin artículos.</p>`}</div>
      </div>
      <div class="card quieta fo-b"><div class="fo-bt">Historial de la orden <span class="total">quién hizo qué, y cuándo</span></div>
        <ol class="go-hist">${evs.map((e) => `<li><span class="go-pt ${ESTADO_TONO(e.texto || e.estado)}"></span><div><b>${esc(e.texto || e.estado)}</b> <span class="total">${esc(fmt("creado", e.fecha))}</span>${e.nota ? `<div class="go-nota">${esc(e.nota)}</div>` : ""}</div></li>`).join("") || `<li class="total">Sin movimientos.</li>`}</ol></div>
      <p class="error" id="go-err"></p>`;
    $("#go-volver").onclick = () => (history.length > 1 ? history.back() : (location.hash = "ordenes"));
    const err = (x) => ($("#go-err").textContent = x.message);
    const b = (sel, fn) => { const el = $(sel); if (el) el.onclick = fn; };
    b("#go-sis", () => cajonFin("Que el sistema elija", `<p class="total">GOMO IA busca de nuevo la mejor cuadrilla para ${esc(o.codigo)} (grupo de guardia, carga del día y distancia). ${o.tecnico ? `Sale ${esc(o.tecnico.nombre)}.` : ""}</p>`
      + `<label class="flab">¿Por qué? <span class="total">(opcional, le enseña a GOMO IA)</span></label><textarea id="gs-mot" class="finp" rows="2" maxlength="300"></textarea>`,
      () => api(`/supervisor/ordenes/${id}/reasignar`, { body: { motivo: $("#gs-mot").value } }), "Cuadrilla").querySelector("#fg").textContent = "Buscar otra cuadrilla");
    b("#go-mano", () => asignarAMano(o).catch(err));
    b("#go-edit", () => {
      const cj = cajonFin(`Editar ${esc(o.codigo)}`, finCampo("ge-nom", "Nombre del cliente", c.nombre) + finCampo("ge-tel", "Teléfono", c.telefono || "", "tel")
        + `<label class="flab">Dirección</label><textarea id="ge-dir" class="finp" rows="2">${esc(c.direccion)}</textarea><div class="total">Si cambias la dirección, el cliente o la cuadrilla tendrán que confirmar el pin de nuevo.</div>`
        + finCampo("ge-ref", "Punto de referencia", c.referencia || "")
        + `<div class="fila2"><div>${finSel("ge-inm", "Inmueble", [["casa", "Casa"], ["edificio", "Edificio"], ["oficina", "Oficina"]], c.tipo_inmueble || "casa")}</div><div>${finCampo("ge-piso", "Piso", c.piso ?? "", "number", 'min="0" max="80"')}</div></div>`
        + `<label class="fchk"><input type="checkbox" id="ge-asc" ${c.ascensor ? "checked" : ""}> Tiene ascensor</label>`
        + finSel("ge-cam", "Acceso del camión", [["si", "Llega a la puerta"], ["no", "No llega a la puerta"], ["limitado", "Acceso limitado"]], c.acceso_camion || "si")
        + (o.residuos.aplica ? `<label class="fchk"><input type="checkbox" id="ge-res" ${o.residuos.retirar ? "checked" : ""}> La cuadrilla se lleva el empaque</label>` : "")
        + `<label class="flab">Motivo del cambio <span class="total">(queda en el historial)</span></label><input id="ge-mot" class="finp" maxlength="200" placeholder="Ej. el cliente corrigió el piso">`,
        () => { const piso = $("#ge-piso").value;
          return api(`/supervisor/ordenes/${id}/editar`, { method: "PUT", body: { cliente_nombre: $("#ge-nom").value, cliente_telefono: $("#ge-tel").value, direccion: $("#ge-dir").value,
            referencia: $("#ge-ref").value, tipo_inmueble: $("#ge-inm").value, piso: piso === "" ? null : Number(piso), ascensor: $("#ge-asc").checked, acceso_camion: $("#ge-cam").value,
            ...($("#ge-res") ? { retirar_residuos: $("#ge-res").checked } : {}), motivo: $("#ge-mot").value } }); }, "Orden");
      const casa = () => { const es = cj.querySelector("#ge-inm").value === "casa"; cj.querySelector("#ge-piso").disabled = es; cj.querySelector("#ge-asc").disabled = es; };
      cj.querySelector("#ge-inm").onchange = casa; casa();
    });
    b("#go-fecha", () => {
      const hoy = hoyLocal();
      const cj = cajonFin(`Cambiar la fecha de ${esc(o.codigo)}`, finCampo("gf-f", "Nueva fecha", o.fecha >= hoy ? o.fecha : hoy, "date", `min="${hoy}"`)
        + `<label class="flab">Franja</label><div class="per-pre go-fr">${FRANJAS_ORD.map((f) => `<button type="button" class="${f.replace(/^0/, "") === o.franja.replace(/^0/, "") ? "on" : ""}" data-fr="${f}">${f.replace("-", " – ")}</button>`).join("")}</div>`
        + `<label class="flab">Motivo</label><input id="gf-mot" class="finp" maxlength="120" placeholder="Ej. el cliente no estará en casa">`
        + `<p class="total">Al cambiar la fecha, el sistema vuelve a elegir la cuadrilla para ese día y le avisa a quien salga de la ruta.</p>`,
        () => api(`/ordenes/${id}/reprogramar`, { body: { fecha: $("#gf-f").value, franja: cj.querySelector(".go-fr .on")?.dataset.fr || o.franja, motivo: $("#gf-mot").value } }), "Orden");
      cj.querySelectorAll("[data-fr]").forEach((x) => (x.onclick = () => { cj.querySelectorAll("[data-fr]").forEach((y) => y.classList.toggle("on", y === x)); }));
      cj.querySelector("#fg").textContent = "Cambiar fecha";
    });
    b("#go-cancel", () => {
      const cj = cajonFin(`Cancelar ${esc(o.codigo)}`, `<p class="total">La orden se cierra y se le avisa al cliente y a la cuadrilla. No se puede deshacer.</p>`
        + `<label class="flab">Motivo</label><textarea id="gc-mot" class="finp" rows="3" maxlength="300" placeholder="Obligatorio"></textarea>`,
        () => { if ($("#gc-mot").value.trim().length < 3) throw new Error("Escribe el motivo de la cancelación"); return api(`/ordenes/${id}/cancelar`, { body: { motivo: $("#gc-mot").value } }); }, "Orden");
      const g = cj.querySelector("#fg"); g.textContent = "Cancelar la orden"; g.className = "btn rojo";
    });
  }

  async function asignarAMano(o) {
    const d = await api(`/supervisor/ordenes/${o.id}/candidatos`);
    const od = d.orden;
    // Traslado e instalación: puede ir un conductor que entrega y un técnico que instala después (cada uno con su parte y su pago)
    const st = { sel: od.tecnico_id, inst: od.instalador_id, dividir: !!od.instalador_id, q: "", fil: "todos" };
    const soloInst = od.entregada;  // el conductor ya entregó: solo se cambia quién instala
    const necesita = () => o.tipo_servicio === "traslado" ? "conductor" : o.tipo_servicio === "instalacion" ? "instalador" : st.dividir ? "conductor y un técnico instalador" : "conductor que instale";
    const cj = cajonFin(`Asignar a mano · ${esc(o.codigo)}`, `<p class="total" id="am-nec"></p>
      ${od.puede_dividir && !soloInst ? `<label class="am-div"><input type="checkbox" id="am-dv" ${st.dividir ? "checked" : ""}> <span><b>Conductor y técnico por separado</b><br>
        <span class="total">El conductor retira y entrega; el técnico llega después, instala y cierra. Cada uno cobra su parte.</span></span></label>` : ""}
      ${soloInst ? `<p class="am-aviso">El conductor ya entregó el equipo: aquí solo cambias el técnico que va a instalar.</p>` : ""}
      <input id="am-q" class="finp" placeholder="⌕  Buscar por nombre, código o tienda">
      <div class="per-pre go-fr" id="am-fil">${[["todos", "Todos"], ["aptos", "Encajan"], ["guardia", "De guardia"], ["conductores", "Conductores"], ["instaladores", "Instaladores"]].map(([k, t]) => `<button type="button" class="${k === "todos" ? "on" : ""}" data-f="${k}">${t}</button>`).join("")}</div>
      <div id="am-bpri"><div class="fo-bt" style="margin-top:6px" id="am-tpri">Profesional principal</div>
      <div class="am-lista" id="am-pri" role="radiogroup" aria-label="Profesional principal"></div>
      <div class="fo-bt" style="margin-top:14px">Ayudantes de su equipo <span class="total">(salen solos con el profesional: los activos de su equipo)</span></div>
      <div class="am-equipo" id="am-ayu" aria-live="polite"></div></div>
      <div id="am-binst"><div class="fo-bt" style="margin-top:14px">Técnico que instala</div>
      <div class="am-lista" id="am-inst" role="radiogroup" aria-label="Técnico que instala"></div></div>
      <label class="flab">¿Por qué lo asignas a mano? <span class="total">(opcional, le enseña a GOMO IA)</span></label><input id="am-mot" class="finp" maxlength="300" placeholder="Ej. el cliente lo pidió, conoce el edificio">
      <p class="total" id="am-res"></p>`,
      () => {
        const mot = $("#am-mot").value;
        if (soloInst) {
          if (!st.inst) throw new Error("Elige el técnico que va a instalar");
          return api(`/supervisor/ordenes/${o.id}/reasignar`, { body: { instalador_id: st.inst, motivo: mot } });
        }
        if (!st.sel) throw new Error(st.dividir ? "Elige el conductor" : "Elige el profesional principal");
        if (st.dividir && !st.inst) throw new Error("Elige el técnico que instala");
        if (st.dividir && st.inst === st.sel) throw new Error("El técnico que instala debe ser otra persona: si es el mismo, quita «Conductor y técnico por separado»");
        return api(`/supervisor/ordenes/${o.id}/reasignar`, { body: { tecnico_id: st.sel, instalador_id: st.dividir ? st.inst : null, motivo: mot } });
      }, "Cuadrilla");
    const pasa = (x) => {
      const q = sinAcO(st.q);
      if (q && !sinAcO(`${x.nombre} ${x.codigo} ${x.tienda} ${x.grupo}`).includes(q)) return false;
      return st.fil === "todos" || (st.fil === "aptos" && x.apto) || (st.fil === "guardia" && x.de_guardia) || (st.fil === "conductores" && x.conduce) || (st.fil === "instaladores" && x.instala);
    };
    // con la orden dividida, el conductor tiene que conducir y el técnico instalar (se puede asignar igual, con aviso)
    const avisoDe = (x, tipo) => !st.dividir ? x.aviso : tipo === "pri" ? (x.conduce ? "" : "no conduce") : (x.instala ? "" : "no instala");
    const tarjeta = (x, tipo) => {
      const on = tipo === "pri" ? st.sel === x.id : st.inst === x.id;
      const aviso = avisoDe(x, tipo);
      const ahora = tipo === "inst" ? x.actual_instalador : x.actual && !x.actual_instalador;
      const etiquetas = [x.conduce && x.instala ? "Conduce e instala" : x.conduce ? "Conductor" : x.instala ? "Instalador" : x.tipo,
        x.de_guardia ? "De guardia" : x.grupo ? `Grupo ${x.grupo}` : "", x.carga != null ? `${x.carga} ${x.carga === 1 ? "orden" : "órdenes"} ese día` : "", x.km != null ? `${String(x.km).replace(".", ",")} km` : "",
        tipo === "pri" && x.equipo.length ? `+ ${x.equipo.length} ${x.equipo.length === 1 ? "ayudante" : "ayudantes"}` : ""].filter(Boolean);
      return `<button type="button" class="am-it ${on ? "on" : ""} ${aviso ? "warn" : ""}" data-${tipo}="${x.id}" role="radio" aria-checked="${on}">
        <span class="go-av">${iniciales(x.nombre)}</span><span class="am-tx"><b>${esc(x.nombre)}</b> <span class="total">${esc(x.codigo)}${ahora ? " · asignado ahora" : ""}</span>
        <span class="am-et">${etiquetas.map((e) => `<i>${esc(e)}</i>`).join("")}</span>
        ${aviso ? `<span class="am-av">⚠ ${esc(aviso[0].toUpperCase() + aviso.slice(1))}: puedes asignarlo igual</span>` : ""}</span>
        <span class="am-mk" aria-hidden="true">${on ? "✓" : ""}</span></button>`;
    };
    const nombre = (id) => esc(d.principales.find((x) => x.id === id)?.nombre || "");
    const pintarLista = () => {
      cj.querySelector("#am-nec").innerHTML = `${esc(o.tipo_servicio_texto || "")} el ${esc(fmt("", o.fecha))} ${esc(o.franja)}: necesita un <b>${necesita()}</b>${o.requiere_dos ? " y un ayudante (van 2 personas)" : ""}. Grupo de guardia: <b>${esc(d.grupo_de_guardia || "—")}</b>.`;
      cj.querySelector("#am-bpri").hidden = soloInst;
      cj.querySelector("#am-binst").hidden = !(st.dividir || soloInst);
      cj.querySelector("#am-tpri").textContent = st.dividir ? "Conductor (retira y entrega)" : "Profesional principal";
      const pri = d.principales.filter(pasa);
      cj.querySelector("#am-pri").innerHTML = pri.map((x) => tarjeta(x, "pri")).join("") || `<p class="total">Nadie coincide con la búsqueda.</p>`;
      cj.querySelector("#am-inst").innerHTML = pri.filter((x) => x.id !== st.sel || soloInst).map((x) => tarjeta(x, "inst")).join("") || `<p class="total">Nadie coincide con la búsqueda.</p>`;
      // Solo se muestran: el sistema pone a los ayudantes activos del equipo del profesional elegido
      const equipo = d.principales.find((x) => x.id === st.sel)?.equipo || [];
      cj.querySelector("#am-ayu").innerHTML = !st.sel ? `<p class="total">Elige el profesional para ver su equipo.</p>`
        : equipo.length ? equipo.map((a) => `<span class="am-eq"><span class="go-av">${iniciales(a.nombre)}</span>${esc(a.nombre)}</span>`).join("")
        : `<p class="total">${nombre(st.sel)} no tiene ayudantes activos en su equipo${o.requiere_dos ? " y esta orden necesita 2 personas" : ""}.</p>`;
      const ayu = equipo.length ? " con " + equipo.map((a) => esc(a.nombre)).join(", ") : "";
      cj.querySelector("#am-res").innerHTML = soloInst ? (st.inst ? `Instala: <b>${nombre(st.inst)}</b>.` : "")
        : !st.sel ? "" : st.dividir ? `Conductor: <b>${nombre(st.sel)}</b>${ayu} · Técnico: ${st.inst ? `<b>${nombre(st.inst)}</b>` : "<i>elige quién instala</i>"}.`
        : `Va: <b>${nombre(st.sel)}</b>${ayu}.`;
      cj.querySelectorAll("[data-pri]").forEach((el) => (el.onclick = () => {
        const nuevo = Number(el.dataset.pri);
        st.sel = nuevo;
        if (st.inst === nuevo) st.inst = null;
        pintarLista();
      }));
      cj.querySelectorAll("[data-inst]").forEach((el) => (el.onclick = () => { st.inst = Number(el.dataset.inst); pintarLista(); }));
    };
    const dv = cj.querySelector("#am-dv");
    if (dv) dv.onchange = () => { st.dividir = dv.checked; if (!st.dividir) st.inst = null; pintarLista(); };
    cj.querySelector("#am-q").oninput = (e) => { st.q = e.target.value; pintarLista(); };
    cj.querySelectorAll("#am-fil [data-f]").forEach((el) => (el.onclick = () => { st.fil = el.dataset.f; cj.querySelectorAll("#am-fil [data-f]").forEach((y) => y.classList.toggle("on", y === el)); pintarLista(); }));
    cj.querySelector("#fg").textContent = "Asignar";
    cj.classList.add("cajon-ancho");
    pintarLista();
  }

  // ---------- Finanzas por orden: ficha financiera, documentos, liquidación e informes ----------
  const bsv = (x) => (x == null ? "—" : "Bs\u00A0" + m2(x));
  function descargarCSV(nombre, filas) {
    const csv = filas.map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(";")).join("\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv" })); a.download = nombre; a.click();
  }

  async function fichaOrden(main, id) {
    const f = await api(`/finanzas/ordenes/${id}/ficha`);
    const t = f.totales, tb = f.totales_bs, L = f.liquidacion, ed = f.puede_editar;
    const chip = (tono, txt) => `<span class="est ${tono}">${esc(txt)}</span>`;
    const fila = (a, b) => `<div class="fila"><span>${a}</span><span>${b}</span></div>`;
    main.innerHTML = `<div class="migas">Finanzas › <a href="#liquidaciones">Liquidaciones</a> › <b>${esc(f.codigo)}</b></div>
      <div class="fo-tit"><h1>Ficha financiera · ${esc(f.codigo)}</h1>${chip(ESTADO_TONO(f.estado), f.estado_texto)}${f.es_prueba ? chip("pend", "Orden de prueba · no cuenta en Finanzas") : ""}
        <span class="esp"></span>${puede("ordenes") ? `<a class="btn sec" href="#gestion-${id}">🛠 Gestionar la orden</a>` : ""}<button class="btn sec" id="fo-volver">‹ Volver</button></div>
      <p class="total" style="margin:-4px 0 12px">${esc(f.tipo_servicio)} · cita ${esc(f.fecha_cita)} · ${esc(f.tienda)}${f.factura_tienda ? " · factura de la tienda " + esc(f.factura_tienda) : ""}</p>
      <div class="fo-grid">
        <div class="card quieta fo-b"><div class="fo-bt">Cliente</div>
          ${fila("Nombre", `<b>${esc(f.cliente.nombre)}</b>${f.cliente.codigo ? ` <span class="total">${esc(f.cliente.codigo)}</span>` : ""}`)}
          ${fila("Cédula o RIF", f.cliente.documento ? esc(f.cliente.documento) : `<span class="fo-falta">Falta para la factura</span>`)}
          ${fila("Teléfono", esc(f.cliente.telefono || "—"))}${fila("Correo", esc(f.cliente.correo || "—"))}${fila("Dirección", esc(f.cliente.direccion))}</div>
        <div class="card quieta fo-b"><div class="fo-bt">${f.instalador ? "Conductor y técnico" : "Profesional"}</div>
          ${f.instalador ? fila("Técnico (instala)", `<b>${esc(f.instalador.nombre)}</b> <span class="total">${esc(f.instalador.codigo)}</span>`) : ""}
          ${f.profesional ? fila(f.instalador ? "Conductor (traslado)" : "Nombre", `<b>${esc(f.profesional.nombre)}</b> <span class="total">${esc(f.profesional.codigo)}</span>`) + fila("Perfil", esc(f.profesional.tipo))
            + fila("Ayudantes", esc(f.ayudantes.join(", ") || "—") + ` <span class="total">(los paga el profesional)</span>`)
            + `<button class="btn sec" id="fo-pago" style="margin-top:10px">Ver datos de pago</button><div id="fo-pagodat" hidden></div>`
            : `<p class="total">Todavía no tiene profesional asignado.</p>`}</div>
      </div>
      <div class="fin-kpis fo-kpis">
        <div class="fin-kpi"><div class="fk-t">Paga el cliente</div><div class="fk-v">${usd(t.total_cliente)}</div><div class="fk-n">IVA incluido · ${bsv(tb.total_cliente)}</div></div>
        <div class="fin-kpi"><div class="fk-t">IVA ${f.reglas.iva} %</div><div class="fk-v">${usd(t.iva)}</div><div class="fk-n">Base imponible ${usd(t.base)}</div></div>
        <div class="fin-kpi"><div class="fk-t">Comisión AHA HOME</div><div class="fk-v">${usd(t.comision_neta)}</div><div class="fk-n">${f.reglas.comision} % de ${usd(t.comisionable)}${Number(t.descuento) ? ` · menos descuento ${usd(t.descuento_base)}` : ""}</div></div>
        <div class="fin-kpi"><div class="fk-t">Para el profesional</div><div class="fk-v">${usd(t.profesional)}</div><div class="fk-n">${Number(t.propina) ? `+ propina ${usd(t.propina)} · ` : ""}${bsv(tb.profesional)}</div></div>
      </div>
      <div class="tabla fo-tabla"><div class="barra"><b style="flex:1">Lo que se le factura al cliente</b><span class="total">tasa del cobro: ${f.tasa_cobro ? "Bs " + m2(f.tasa_cobro) : "—"}</span></div>
        <div class="fo-scroll"><table><thead><tr><th>Concepto</th><th>Cobro</th><th>Referencia</th><th class="num">Total con IVA</th><th class="num">Base</th><th class="num">IVA</th>
          <th class="num">Comisión AHA</th><th class="num">Profesional</th><th class="num">Total Bs</th><th>Estado</th></tr></thead>
        <tbody>${f.lineas.length ? f.lineas.map((x) => `<tr><td class="nombre">${esc(x.concepto)}${x.comisionable ? "" : `<div class="total">sin comisión</div>`}${x.para ? `<div class="total">para el ${x.para === "conductor" ? "conductor" : "técnico"}</div>` : ""}</td>
          <td>${esc(x.metodo_texto)}<div class="total">${esc(x.fecha || "")}</div></td><td>${esc(x.referencia || "—")}${x.conciliado ? `<div class="total">✓ conciliado</div>` : ""}</td>
          <td class="num"><b>${usd(x.total)}</b></td><td class="num">${usd(x.base)}</td><td class="num">${usd(x.iva)}</td><td class="num">${usd(x.comision)}</td>
          <td class="num">${usd(x.profesional)}</td><td class="num">${bsv(x.total_bs)}</td><td>${chip(ESTADO_TONO(x.estado), x.estado)}</td></tr>`).join("")
          : `<tr><td colspan="10" class="total">Esta orden no tiene cobros.</td></tr>`}
        ${Number(t.descuento) ? `<tr class="fo-desc"><td class="nombre">Descuento ${esc(f.descuento.codigo || "")}<div class="total">lo asume AHA HOME</div></td><td></td><td></td>
          <td class="num"><b>−${usd(t.descuento)}</b></td><td class="num">−${usd(t.descuento_base)}</td><td class="num">−${usd(t.descuento_iva)}</td><td class="num">−${usd(t.descuento_base)}</td><td class="num">${usd(0)}</td><td></td><td></td></tr>` : ""}
        </tbody><tfoot><tr><td><b>Total</b></td><td></td><td></td><td class="num"><b>${usd(t.total_cliente)}</b></td><td class="num"><b>${usd(t.base)}</b></td><td class="num"><b>${usd(t.iva)}</b></td>
          <td class="num"><b>${usd(t.comision_neta)}</b></td><td class="num"><b>${usd(t.profesional)}</b></td><td class="num"><b>${bsv(tb.total_cliente)}</b></td><td></td></tr></tfoot></table></div></div>
      <div class="fo-grid">
        ${f.liquidaciones.map((L, i) => `<div class="card quieta fo-b"><div class="fo-bt">Liquidación ${L.para ? "· " + esc(L.para_texto) : "al profesional"} ${chip(L.estado === "pagada" ? "ok" : L.estado === "por pagar" ? "pend" : "off", L.estado)}</div>
          ${L.para && L.profesional ? fila("Para", `<b>${esc(L.profesional.nombre)}</b> <span class="total">${esc(L.profesional.codigo)}</span>`) : ""}
          ${fila("Monto", `<b>${usd(L.monto)}</b> · ${bsv(L.monto_bs)} <span class="total">(tasa ${L.tasa ? m2(L.tasa) : "—"})</span>`)}
          ${Number(L.propina) ? fila("Propina", `${usd(L.propina)} <span class="total">(es del profesional; va aparte)</span>`) : ""}
          ${L.estado === "pagada" ? fila("Pagada el", esc(L.fecha)) + fila("Tipo de pago", esc(L.medio || "—") + (L.cuenta ? " · " + esc(L.cuenta) : "")) + fila("Desde el banco", esc(L.banco)) + fila("Referencia", esc(L.referencia))
            : L.estado === "por pagar" ? (ed ? `<button class="btn pri" data-liq="${i}" style="margin-top:10px">Registrar el pago ${L.para === "conductor" ? "al conductor" : L.para === "instalador" ? "al técnico" : "al profesional"}</button>` : `<p class="total">Sin permiso para registrar pagos.</p>`)
            : `<p class="total">${esc(L.motivo)}</p>`}</div>`).join("")}
        <div class="card quieta fo-b"><div class="fo-bt">Factura y documentos</div>
          ${fila("Documento interno", `<b>${esc(f.factura.interno)}</b>`)}${fila("Factura fiscal", esc(f.factura.numero || "por definir"))}${fila("Control fiscal", esc(f.factura.control || "por definir"))}
          <p class="total" style="margin:6px 0 10px">${esc(f.factura.nota)}</p>
          <div class="fo-docs"><button class="btn sec" data-doc="cliente">🧾 Factura al cliente</button><button class="btn sec" data-doc="liquidacion">📄 Nota de liquidación</button>
            <button class="btn sec" data-doc="comision">💼 Comisión AHA HOME</button></div>
          ${ed ? `<div class="fo-docs" style="margin-top:8px"><button class="enlace" id="fo-fact">Editar cédula o RIF y números de factura</button><button class="enlace" id="fo-prueba">${f.es_prueba ? "Quitar la marca de prueba" : "Marcar como orden de prueba"}</button>${f.liquidaciones.every((x) => x.estado !== "pagada") ? `<button class="enlace" id="fo-desc">${Number(t.descuento) ? "Cambiar descuento" : "Aplicar descuento o código promocional"}</button>` : ""}</div>` : ""}</div>
      </div>
      <div class="card quieta fo-b fo-reglas"><div class="fo-bt">Reglas aplicadas</div><ul>${f.reglas.texto.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
        <div class="total">Para Odoo: cliente ${esc(f.odoo.cliente_ref)}${f.odoo.cliente_vat ? " (" + esc(f.odoo.cliente_vat) + ")" : ""} · referencia ${esc(f.odoo.factura_ref)} · ${esc(f.odoo.impuesto)}${f.odoo.profesional_ref ? " · proveedor " + esc(f.odoo.profesional_ref) : ""}</div></div>`;
    $("#fo-volver").onclick = () => (history.length > 1 ? history.back() : (location.hash = "liquidaciones"));
    const bp = $("#fo-pago");
    if (bp) bp.onclick = () => {
      const d = $("#fo-pagodat"), p = f.profesional.pago;
      d.hidden = !d.hidden; bp.textContent = d.hidden ? "Ver datos de pago" : "Ocultar datos de pago";
      d.innerHTML = (p.banco || p.numero ? fila("Banco", esc(p.banco || "—")) + fila("Cuenta", `${esc(p.tipo || "")} ${esc(p.numero || "—")}`) + fila("Titular", `${esc(p.titular || "—")} · ${esc(p.cedula || "")}`) : "")
        + (p.pago_movil_telefono ? fila("Pago móvil", `${esc(p.pago_movil_telefono)} · ${esc(p.pago_movil_banco || "")}`) : "")
        || `<p class="total">El profesional todavía no cargó sus datos de pago.</p>`;
    };
    main.querySelectorAll("[data-doc]").forEach((b) => (b.onclick = () => documentoOrden(f, b.dataset.doc)));
    const bpr = $("#fo-prueba");
    if (bpr) bpr.onclick = async () => { await api(`/finanzas/ordenes/${id}/prueba`, { method: "PUT", body: { es_prueba: !f.es_prueba } }); pintar(true); };
    const bf = $("#fo-fact");
    if (bf) bf.onclick = () => cajonFin("Datos de la factura", finCampo("fd-doc", "Cédula o RIF del cliente", f.cliente.documento, "text", 'placeholder="V-12345678 o J-123456789"')
      + finCampo("fd-num", "Número de factura fiscal", f.factura.numero, "text", 'placeholder="Cuando se defina quién lo emite"') + finCampo("fd-ctl", "Número de control fiscal", f.factura.control),
      () => api(`/finanzas/ordenes/${id}/factura`, { method: "PUT", body: { documento: $("#fd-doc").value, numero: $("#fd-num").value, control: $("#fd-ctl").value } }));
    const bd = $("#fo-desc");
    if (bd) bd.onclick = () => cajonFin("Descuento o código promocional", `<p class="total">Lo asume AHA HOME: baja lo que paga el cliente y sale de la comisión, no de la parte del profesional. Total de la orden: ${usd(t.total_bruto)} con IVA.</p>`
      + finCampo("dc-cod", "Código promocional", f.descuento.codigo, "text", 'placeholder="Opcional, ej. BIENVENIDA10"') + finCampo("dc-pct", "Porcentaje de descuento", f.descuento.porcentaje || "", "number", 'min="0" max="100" step="0.5"')
      + finCampo("dc-mon", "O monto en USD (con IVA)", Number(f.descuento.monto) ? f.descuento.monto : "", "number", 'min="0" step="0.01" placeholder="Si lo escribes, manda sobre el porcentaje"'),
      () => { const mon = $("#dc-mon").value; return api(`/finanzas/ordenes/${id}/descuento`, { method: "PUT", body: { codigo: $("#dc-cod").value, porcentaje: Number($("#dc-pct").value || 0), monto: mon === "" ? null : Number(mon) } }); });
    main.querySelectorAll("[data-liq]").forEach((bl) => (bl.onclick = async () => {
      const L = f.liquidaciones[Number(bl.dataset.liq)];
      const m = await api("/finanzas/medios-pago-liquidacion");
      const parte = L.para === "conductor" ? "el traslado" : L.para === "instalador" ? "la instalación, la inspección y los materiales" : "";
      const c = cajonFin(`Pagar ${usd(L.monto)} a ${esc(L.profesional?.nombre || "")}`, `<p class="total">${parte ? `Su parte de ${esc(f.codigo)} es ${parte}: el ${100 - f.reglas.comision} % de cada servicio (sin comisión en inspección y materiales)`
          : `Su parte de ${esc(f.codigo)}: el ${100 - f.reglas.comision} % de cada servicio y el 100 % de la inspección y los materiales`}${Number(L.propina) ? ". La propina va aparte" : ""}.</p>`
        + finSel("lq-medio", "Tipo de pago", m.medios.map((x) => [x.id, `${x.nombre} (${x.moneda})`]), m.medios[0]?.id)
        + finSel("lq-cuenta", "Cuenta de AHA HOME (opcional)", [["", "—"]].concat(m.cuentas.map((x) => [x.id, `${x.nombre} (${x.moneda})`])), "")
        + finCampo("lq-banco", "Banco desde el que se pagó", "", "text", 'placeholder="Ej. Banesco, Mercantil, Zelle de Onyxa"')
        + finCampo("lq-ref", "Referencia del pago", "", "text", 'placeholder="Obligatoria"')
        + `<p class="total" id="lq-bs"></p>`,
        () => { const md = m.medios.find((x) => String(x.id) === $("#lq-medio").value);
          return api(`/finanzas/ordenes/${id}/liquidar`, { body: { medio_id: Number($("#lq-medio").value), cuenta_id: $("#lq-cuenta").value ? Number($("#lq-cuenta").value) : null,
            banco: $("#lq-banco").value, referencia: $("#lq-ref").value, moneda: md?.moneda || "USD", para: L.para } }); });
      const verBs = () => { const md = m.medios.find((x) => String(x.id) === $("#lq-medio").value); $("#lq-bs").textContent = md?.moneda === "Bs" ? `Se pagan ${bsv(Number(L.monto) * (m.tasa || 0))} a la tasa BCV de hoy (Bs ${m2(m.tasa)}).` : ""; };
      c.querySelector("#lq-medio").onchange = verBs; verBs();
      c.querySelector("#fg").textContent = "Registrar pago";
    }));
  }

  // Modelos de documentos (vista previa imprimible; no son documentos fiscales)
  function documentoOrden(f, tipo) {
    document.querySelector(".doc-velo")?.remove();
    const t = f.totales, L = f.liquidacion, hoy = new Date().toLocaleDateString("es-VE");
    const fila = (a, b, c = "") => `<tr><td>${a}</td><td class="num">${b}</td>${c !== null ? `<td class="num">${c}</td>` : ""}</tr>`;
    const cab = (titulo, sub) => `<div class="doc-cab"><div class="doc-logo"><svg><use href="#logo"/></svg><div><b>AHA HOME</b><span>Onyxa LLC · RIF [por definir]</span></div></div>
      <div class="doc-num"><b>${titulo}</b><span>${sub}</span><span>Fecha: ${hoy}</span></div></div>`;
    let cuerpo = "";
    if (tipo === "cliente") {
      cuerpo = cab("Factura al cliente", `N.º interno ${esc(f.factura.interno)}${f.factura.numero ? " · fiscal " + esc(f.factura.numero) : ""}`)
        + `<div class="doc-dos"><div><span>Cliente</span><b>${esc(f.cliente.nombre)}</b>${esc(f.cliente.documento || "Cédula o RIF: falta")}<br>${esc(f.cliente.direccion)}</div>
          <div><span>Orden</span><b>${esc(f.codigo)}</b>${esc(f.tipo_servicio)}<br>${esc(f.tienda)} · cita ${esc(f.fecha_cita)}</div></div>
        <table class="doc-t"><thead><tr><th>Concepto</th><th class="num">Servicio del profesional</th><th class="num">Comisión AHA HOME</th><th class="num">Base</th></tr></thead><tbody>
        ${f.lineas.map((x) => `<tr><td>${esc(x.concepto)}</td><td class="num">${usd(x.profesional)}</td><td class="num">${usd(x.comision)}</td><td class="num">${usd(x.base)}</td></tr>`).join("")}
        ${Number(t.descuento) ? `<tr><td>Descuento ${esc(f.descuento.codigo || "")} (lo asume AHA HOME)</td><td class="num">${usd(0)}</td><td class="num">−${usd(t.descuento_base)}</td><td class="num">−${usd(t.descuento_base)}</td></tr>` : ""}
        </tbody></table>
        <table class="doc-tot">${fila("Base imponible", usd(t.base), null)}${fila(`IVA ${f.reglas.iva} %`, usd(t.iva), null)}${fila("<b>Total a pagar</b>", `<b>${usd(t.total_cliente)}</b>`, null)}
          ${f.tasa_cobro ? fila("Equivalente en bolívares", bsv(f.totales_bs.total_cliente), null) + fila("Tasa BCV del cobro", "Bs " + m2(f.tasa_cobro), null) : ""}</table>`;
    } else if (tipo === "liquidacion") {
      cuerpo = cab("Nota de liquidación", `Orden ${esc(f.codigo)} · ${esc(L.estado)}`)
        + `<div class="doc-dos"><div><span>Profesional</span><b>${esc(f.profesional?.nombre || "—")}</b>${esc(f.profesional?.codigo || "")} · ${esc(f.profesional?.tipo || "")}<br>C.I. ${esc(f.profesional?.cedula || "—")}</div>
          <div><span>Servicio</span><b>${esc(f.tipo_servicio)}</b>Cliente: ${esc(f.cliente.nombre)}<br>Completado: ${esc(f.completado || "—")}</div></div>
        <table class="doc-t"><thead><tr><th>Concepto</th><th class="num">Base</th><th class="num">Comisión AHA (${f.reglas.comision} %)</th><th class="num">Para el profesional</th></tr></thead><tbody>
        ${f.lineas.map((x) => `<tr><td>${esc(x.concepto)}</td><td class="num">${usd(x.base)}</td><td class="num">${x.comisionable ? "−" + usd(x.comision) : "sin comisión"}</td><td class="num">${usd(x.profesional)}</td></tr>`).join("")}
        </tbody></table>
        <table class="doc-tot">${fila("Total a pagar al profesional", `<b>${usd(L.monto)}</b>`, null)}${fila("Equivalente en bolívares", bsv(L.monto_bs), null)}
          ${Number(L.propina) ? fila("Propina del cliente (aparte)", usd(L.propina), null) : ""}
          ${L.estado === "pagada" ? fila("Pagado el", esc(L.fecha), null) + fila("Desde el banco", esc(L.banco), null) + fila("Referencia", esc(L.referencia), null) : ""}</table>
        <p class="doc-nota">El profesional no factura IVA ni se le aplican retenciones. Los ayudantes los paga el profesional de su parte. Los descuentos los asume AHA HOME.</p>`;
    } else {
      const ivaCom = Number(t.comision_neta) * f.reglas.iva / 100;
      cuerpo = cab("Comisión AHA HOME", `Orden ${esc(f.codigo)} · ingreso propio`)
        + `<table class="doc-t"><thead><tr><th>Concepto</th><th class="num">Monto</th></tr></thead><tbody>
          <tr><td>Base de los servicios con comisión</td><td class="num">${usd(t.comisionable)}</td></tr>
          <tr><td>Comisión por uso de la app (${f.reglas.comision} %)</td><td class="num">${usd(t.comision_bruta)}</td></tr>
          ${Number(t.descuento) ? `<tr><td>Menos descuento ${esc(f.descuento.codigo || "")} (lo asume AHA HOME)</td><td class="num">−${usd(t.descuento_base)}</td></tr>` : ""}
          <tr><td>Inspecciones y materiales (son del profesional)</td><td class="num">${usd(Number(t.inspecciones) + Number(t.materiales))} · sin comisión</td></tr></tbody></table>
        <table class="doc-tot">${fila("Comisión neta (base)", `<b>${usd(t.comision_neta)}</b>`, null)}${fila(`IVA ${f.reglas.iva} % de la comisión`, usd(ivaCom.toFixed(2)), null)}
          ${fila("Comisión con IVA", `<b>${usd((Number(t.comision_neta) + ivaCom).toFixed(2))}</b>`, null)}</table>`;
    }
    const v = document.createElement("div"); v.className = "doc-velo";
    v.innerHTML = `<div class="doc-hoja" role="dialog" aria-label="Documento">${cuerpo}<p class="doc-pie">Modelo de documento generado por AHA HOME · no es un documento fiscal mientras no tenga número de factura y de control.</p>
      <div class="doc-acc"><button class="btn sec" id="doc-x">Cerrar</button><button class="btn pri" id="doc-imp">Imprimir o guardar en PDF</button></div></div>`;
    document.body.appendChild(v);
    v.onclick = (e) => { if (e.target === v) v.remove(); };
    $("#doc-x").onclick = () => v.remove();
    $("#doc-imp").onclick = () => window.print();
  }

  // Informes: liquidaciones a profesionales, lista con descuentos y exportación para Odoo
  async function pagLiquidaciones(main) {
    if (!S.finHasta) { S.finPre = "30"; S.finHasta = hoyLocal(); S.finDesde = restaDias(S.finHasta, 29); }
    S.liqTab = S.liqTab || "liquidaciones"; S.liqEstado = S.liqEstado ?? "";
    const TABS = [["liquidaciones", "Liquidaciones a profesionales"], ["lista", "Órdenes y descuentos"], ["odoo", "Exportar para Odoo"]];
    const TEXTO = { liquidaciones: "Lo que se le paga a cada profesional por cada orden completada: su parte del servicio, la comisión de AHA HOME y los datos del pago. Toca una orden para ver su ficha o registrar el pago.",
      lista: "Cada orden cobrada con su base, IVA, descuento, comisión de AHA HOME y parte del profesional, en dólares y en bolívares.",
      odoo: "Líneas de factura listas para importar en Odoo (Contabilidad › Facturas de cliente). El número fiscal queda vacío mientras no se defina quién lo emite." };
    main.innerHTML += `<div class="fin-barra"><div class="tabs">${TABS.map(([k, t]) => `<button class="${S.liqTab === k ? "on" : ""}" data-lt="${k}">${t}</button>`).join("")}</div></div>
      <div class="fin-desc"><p class="total">${TEXTO[S.liqTab]}</p><button class="btn sec" id="lcsv">⬇ Descargar Excel (CSV)</button></div>${finPeriodo()}<div id="liq"><p class="total">Cargando…</p></div>`;
    main.querySelectorAll("[data-lt]").forEach((b) => (b.onclick = () => { S.liqTab = b.dataset.lt; pintar(true); }));
    enlazarPeriodo(main);
    const q = `desde=${S.finDesde}&hasta=${S.finHasta}`, box = $("#liq");
    if (S.liqTab === "liquidaciones") {
      const r = await api(`/finanzas/liquidaciones-servicio?${q}`);
      const filas = r.filas.filter((x) => !S.liqEstado || x.estado === S.liqEstado);
      const porPagar = r.filas.filter((x) => x.estado === "Por pagar"), suma = (a, k) => a.reduce((s, x) => s + Number(x[k] || 0), 0);
      box.innerHTML = `<div class="fin-kpis fo-kpis"><div class="fin-kpi"><div class="fk-t">Por pagar a profesionales</div><div class="fk-v">${usd(suma(porPagar, "neto_profesional"))}</div><div class="fk-n">${porPagar.length} orden(es)</div></div>
          <div class="fin-kpi"><div class="fk-t">Comisión AHA HOME</div><div class="fk-v">${usd(suma(r.filas, "comision_base"))}</div><div class="fk-n">${r.comision} % · base, sin IVA</div></div>
          <div class="fin-kpi"><div class="fk-t">Facturado a clientes</div><div class="fk-v">${usd(suma(r.filas, "total_servicio"))}</div><div class="fk-n">IVA ${r.iva} % incluido</div></div>
          <div class="fin-kpi"><div class="fk-t">Descuentos asumidos</div><div class="fk-v">${usd(suma(r.filas, "descuento"))}</div><div class="fk-n">salen de la comisión</div></div></div>
        <div class="tabla"><div class="barra"><b style="flex:1">${filas.length} liquidación(es)</b><select id="lest" class="finp" style="width:auto"><option value="">Todas</option><option ${S.liqEstado === "Por pagar" ? "selected" : ""}>Por pagar</option><option ${S.liqEstado === "Pagada" ? "selected" : ""}>Pagada</option></select></div>
        <div class="fo-scroll"><table><thead><tr><th>Completada</th><th>Orden</th><th>Cliente</th><th>Profesional</th><th>Servicio</th><th>Pago del cliente</th><th class="num">Total servicio</th>
          <th class="num">Comisión AHA</th><th class="num">Neto profesional</th><th>Pagada</th><th>Estado</th></tr></thead>
        <tbody>${filas.map((x) => `<tr class="clic" data-o="${x.id}"><td>${esc(x.completado)}</td><td class="nombre">${esc(x.orden)}</td><td>${esc(x.cliente)}<div class="total">${esc(x.documento || "sin cédula/RIF")}</div></td>
          <td>${esc(x.profesional)}<div class="total">${esc(x.profesional_codigo)}${x.para_texto ? " · " + esc(x.para_texto) : ""}</div></td><td>${esc(x.servicio)}</td><td>${esc(x.metodo)}<div class="total">${esc(x.referencia || "—")} · tasa ${x.tasa ? m2(x.tasa) : "—"}</div></td>
          <td class="num">${usd(x.total_servicio)}</td><td class="num">${usd(x.comision_base)}</td><td class="num"><b>${usd(x.neto_profesional)}</b><div class="total">${bsv(x.neto_profesional_bs)}</div></td>
          <td>${x.fecha_liquidacion ? esc(x.fecha_liquidacion) + `<div class="total">${esc(x.pago_banco)} · ${esc(x.pago_referencia)}</div>` : "—"}</td><td><span class="est ${ESTADO_TONO(x.estado)}">${esc(x.estado)}</span></td></tr>`).join("")
          || `<tr><td colspan="11" class="total">No hay órdenes completadas en este período.</td></tr>`}</tbody></table></div></div>`;
      $("#lest").onchange = (e) => { S.liqEstado = e.target.value; pintar(true); };
      $("#lcsv").onclick = () => descargarCSV(`aha-home-liquidaciones-${S.finDesde}-a-${S.finHasta}.csv`, [["Fecha de liquidación", "Orden", "Cédula o RIF", "Cliente", "Correo del cliente", "Profesional", "Código", "Servicio", "Localidad", "Método de pago", "Referencia", "Tasa de cambio",
        "% comisión", "Total servicio (IVA incluido)", "Base imponible", "Base profesional USD", "Deducciones USD", "IVA profesional USD", "Neto profesional USD", "Base profesional Bs", "Neto profesional Bs",
        "N.º factura", "N.º control", "Documento interno", "Comisión base USD", "IVA comisión USD", "Comisión total USD", "Comisión base Bs", "IVA comisión Bs", "Comisión total Bs", "Descuento USD", "Código promocional",
        "Propina USD", "Pagado desde el banco", "Referencia del pago", "Estado"]].concat(filas.map((x) => [x.fecha_liquidacion, x.orden, x.documento, x.cliente, x.correo, x.profesional, x.profesional_codigo, x.servicio, x.localidad,
        x.metodo, x.referencia, x.tasa, x.porcentaje_comision, x.total_servicio, x.base_imponible, x.base_profesional, x.deducciones, x.iva_profesional, x.neto_profesional, x.base_profesional_bs, x.neto_profesional_bs,
        x.factura, x.control, x.interno, x.comision_base, x.comision_iva, x.comision_total, x.comision_base_bs, x.comision_iva_bs, x.comision_total_bs, x.descuento, x.descuento_codigo, x.propina, x.pago_banco, x.pago_referencia, x.estado])));
    } else if (S.liqTab === "lista") {
      const r = await api(`/finanzas/lista-ordenes?${q}`);
      box.innerHTML = `<div class="tabla"><div class="barra"><b style="flex:1">${r.filas.length} orden(es) cobradas</b></div><div class="fo-scroll"><table><thead><tr><th>Orden</th><th>Servicio</th><th>Cita</th><th>Cliente</th><th>Moroso</th><th>Profesional</th>
        <th class="num">Total <span class="total">(base + IVA)</span></th><th class="num">Descuento</th><th class="num">Neto</th><th class="num">Comisión AHA</th><th class="num">Profesional</th><th>Pago</th></tr></thead>
        <tbody>${r.filas.map((x) => `<tr class="clic" data-o="${x.id}"><td class="nombre">${esc(x.orden)}</td><td>${esc(x.servicio)}</td><td>${esc(x.fecha_cita)}</td><td>${esc(x.cliente)}</td><td>${esc(x.moroso)}</td><td>${esc(x.profesional)}</td>
          <td class="num">${usd(x.total)}<div class="total">${usd(x.base)} + ${usd(x.iva)}</div></td><td class="num">${Number(x.descuento) ? "−" + usd(x.descuento) : "—"}${x.codigo ? `<div class="total">${esc(x.codigo)}${x.porcentaje ? ` · ${m2(x.porcentaje)} %` : ""}</div>` : ""}</td>
          <td class="num"><b>${usd(x.neto)}</b><div class="total">${bsv(x.neto_bs)}</div></td><td class="num">${usd(x.comision)}</td><td class="num">${usd(x.profesional_monto)}</td><td>${esc(x.metodo)}</td></tr>`).join("")
          || `<tr><td colspan="12" class="total">No hay órdenes cobradas en este período.</td></tr>`}</tbody></table></div></div>`;
      $("#lcsv").onclick = () => descargarCSV(`aha-home-ordenes-descuentos-${S.finDesde}-a-${S.finHasta}.csv`, [["Orden", "Servicio", "Fecha de cita", "Cliente", "Moroso", "Profesional", "Base USD", "IVA USD", "Total USD", "Código promocional", "% descuento",
        "Monto descuento USD", "Total neto USD", "Comisión AHA USD", "Profesional USD", "Tasa", "Base Bs", "IVA Bs", "Total Bs", "Descuento Bs", "Neto Bs", "Comisión AHA Bs", "Profesional Bs", "Método de pago"]]
        .concat(r.filas.map((x) => [x.orden, x.servicio, x.fecha_cita, x.cliente, x.moroso, x.profesional, x.base, x.iva, x.total, x.codigo, x.porcentaje, x.descuento, x.neto, x.comision, x.profesional_monto, x.tasa,
          x.base_bs, x.iva_bs, x.total_bs, x.descuento_bs, x.neto_bs, x.comision_bs, x.profesional_bs, x.metodo])));
    } else {
      const r = await api(`/finanzas/exportar-odoo?${q}`);
      box.innerHTML = `<div class="tabla"><div class="barra"><b style="flex:1">${r.filas.length} línea(s) de factura</b><span class="total">solo órdenes completadas (por día de cierre) · una fila por concepto · precios con IVA incluido</span></div><div class="fo-scroll"><table><thead><tr><th>Referencia <span class="total">· factura y fecha</span></th>
        <th>Cliente <span class="total">· cédula o RIF</span></th><th>Producto</th><th>Descripción</th><th class="num">Precio con IVA</th><th>Impuesto</th><th class="num">Comisión AHA</th><th class="num">Profesional</th><th>Proveedor (ref.)</th></tr></thead>
        <tbody>${r.filas.map((x) => `<tr class="${x.primera ? "fo-nueva" : ""}"><td><span class="nombre">${esc(x.referencia)}</span><div class="total">${esc(x.factura || "sin n.º fiscal")} · ${esc(x.fecha)}</div></td><td>${esc(x.cliente_ref)} · ${esc(x.cliente)}<div class="total">${x.cliente_vat ? esc(x.cliente_vat) : `<span style="color:#E5484D">falta la cédula o RIF</span>`}</div></td>
          <td><code>${esc(x.producto)}</code></td><td>${esc(x.descripcion)}</td><td class="num">${usd(x.precio_con_iva)}</td><td>${esc(x.impuesto)}</td><td class="num">${usd(x.comision_aha)}</td><td class="num">${usd(x.parte_profesional)}</td><td>${esc(x.profesional_ref || "—")}</td></tr>`).join("")
          || `<tr><td colspan="9" class="total">No hay órdenes completadas en este período. Las órdenes en proceso, canceladas o con entrega fallida no se envían a Odoo.</td></tr>`}</tbody></table></div></div>`;
      $("#lcsv").onclick = () => descargarCSV(`aha-home-odoo-facturas-${S.finDesde}-a-${S.finHasta}.csv`, [["name", "ref", "invoice_date", "partner_id/ref", "partner_id/name", "partner_id/vat", "invoice_line_ids/product_id/default_code",
        "invoice_line_ids/name", "invoice_line_ids/quantity", "invoice_line_ids/price_unit", "invoice_line_ids/tax_ids", "currency_id", "x_tasa_bcv", "x_comision_aha", "x_parte_profesional", "x_profesional_ref"]]
        .concat(r.filas.map((x) => [x.primera ? x.factura : "", x.primera ? x.referencia : "", x.primera ? x.fecha : "", x.primera ? x.cliente_ref : "", x.primera ? x.cliente : "", x.primera ? x.cliente_vat : "",
          x.producto, x.descripcion, x.cantidad, x.precio_con_iva, x.impuesto, x.moneda, x.tasa, x.comision_aha, x.parte_profesional, x.profesional_ref])));
    }
    box.querySelectorAll("tr[data-o]").forEach((tr) => (tr.onclick = () => { location.hash = "orden-" + tr.dataset.o; }));
  }

  function login(app) {
    app.innerHTML = `<div class="login"><form id="f">${logo3D(110)}<div style="text-align:center"><b style="font-size:24px;letter-spacing:-.02em">AHA HOME</b></div>
      <div style="font-size:22px;font-weight:800">Panel del superadministrador</div><div class="total" style="margin-top:-6px">Solo personal autorizado · cada ingreso queda registrado</div>
      <label>Correo</label><input id="u" autocomplete="username" required><label>Contraseña</label><input id="p" type="password" autocomplete="current-password" required>
      <p class="error" id="e"></p><button class="btn pri" style="height:48px">Entrar</button>
      <button type="button" class="enlace" id="olv">¿Olvidaste tu clave?</button></form></div>`;
    if (S.avisoLogin) { $("#e").textContent = S.avisoLogin; S.avisoLogin = ""; }
    $("#olv").onclick = () => recuperar(app, $("#u").value);
    $("#f").onsubmit = async (ev) => {
      ev.preventDefault();
      try { const r = await api("/auth/login", { body: { usuario: $("#u").value, password: $("#p").value } }); S.token = r.token; S.sesion = r.sesion || ""; localStorage.setItem("ahahome.panel.token", r.token); localStorage.setItem("ahahome.panel.sesion", S.sesion); localStorage.setItem(CLAVE_ACT, String(Date.now())); presenciaEn = Date.now(); S.yo = null; S.consultaVista = ""; pintar(); }
      catch (e) { $("#e").textContent = e.message; }
    };
  }

  // Recuperar la clave: pide el correo y envía un enlace de un solo uso (30 min)
  function recuperar(app, correo) {
    app.innerHTML = `<div class="login"><form id="f">${logo3D(90)}<div style="font-size:22px;font-weight:800">Recupera tu clave</div>
      <div class="total" style="margin-top:-6px">Escribe el correo de tu cuenta del equipo. Te enviaremos un enlace para crear una clave nueva; vale 30 minutos.</div>
      <label>Correo</label><input id="c" type="email" autocomplete="username" required value="${esc(correo || "")}">
      <p class="error" id="e"></p><div id="ok"></div><button class="btn pri" style="height:48px" id="env">Enviar enlace</button>
      <button type="button" class="enlace" id="vol">Volver a entrar</button></form></div>`;
    $("#vol").onclick = () => login(app);
    $("#f").onsubmit = async (ev) => {
      ev.preventDefault(); $("#e").textContent = "";
      try { const r = await api("/auth/recuperar", { body: { correo: $("#c").value } });
        $("#ok").innerHTML = `<div class="aviso-ok">✉ ${esc(r.mensaje)}</div>`; $("#env").textContent = "Enviar otra vez"; }
      catch (e) { $("#e").textContent = e.message; }
    };
  }
  function restablecer(app, token) {
    app.innerHTML = `<div class="login"><form id="f">${logo3D(90)}<div style="font-size:22px;font-weight:800">Crea tu clave nueva</div>
      <div class="total" style="margin-top:-6px">Mínimo 8 caracteres, con una letra y un número.</div>
      <label>Clave nueva</label><input id="n" type="password" autocomplete="new-password" required>
      <label>Repite la clave nueva</label><input id="r" type="password" autocomplete="new-password" required>
      <p class="error" id="e"></p><div id="ok"></div><button class="btn pri" style="height:48px" id="gua">Guardar clave nueva</button></form></div>`;
    $("#f").onsubmit = async (ev) => {
      ev.preventDefault(); $("#e").textContent = "";
      try { await api("/auth/restablecer", { body: { token, nueva: $("#n").value, repetir: $("#r").value } });
        history.replaceState(null, "", location.pathname + location.hash);
        $("#ok").innerHTML = `<div class="aviso-ok">✓ Listo: tu clave quedó cambiada. Ya puedes entrar con ella.</div>`;
        $("#gua").textContent = "Entrar"; $("#f").onsubmit = (e2) => { e2.preventDefault(); login(app); }; }
      catch (e) { $("#e").textContent = e.message; }
    };
  }

  // Dentro del panel: «Cambiar mi clave»
  function miClave() {
    document.querySelector(".cajon")?.remove();
    const c = document.createElement("div"); c.className = "cajon";
    const est = "width:100%;height:42px;border-radius:14px;border:1px solid var(--filo);background:var(--vidrio2);color:var(--texto);padding:0 12px";
    const lab = (t) => `<label style="display:block;font-size:13px;font-weight:700;margin-top:12px">${t}</label>`;
    c.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center"><span class="total">Mi cuenta</span><button class="btn sec" id="cer">✕</button></div>
      <h2 style="margin-top:8px">Cambiar mi clave</h2><div class="total">${esc(S.yo.email || "")}</div>
      ${lab("Clave actual")}<input id="ma" type="password" autocomplete="current-password" style="${est}">
      ${lab("Clave nueva")}<input id="mn" type="password" autocomplete="new-password" style="${est}">
      ${lab("Repite la clave nueva")}<input id="mr" type="password" autocomplete="new-password" style="${est}">
      <div id="req" style="margin-top:12px;display:flex;flex-direction:column;gap:4px;font-size:13px"></div>
      <div style="margin-top:18px"><button class="btn pri" id="mg">Guardar clave nueva</button></div><p class="error" id="me"></p><div id="mok"></div>`;
    document.body.appendChild(c);
    const reqs = () => { const n = $("#mn").value, r = $("#mr").value;
      $("#req").innerHTML = [["Al menos 8 caracteres", n.length >= 8], ["Una letra", /[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(n)], ["Un número", /\d/.test(n)], ["Las dos coinciden", !!n && n === r]]
        .map(([t, ok]) => `<span style="color:${ok ? "var(--acento)" : "var(--suave)"}">${ok ? "✓" : "○"} ${t}</span>`).join(""); };
    reqs(); $("#mn").oninput = reqs; $("#mr").oninput = reqs;
    $("#cer").onclick = () => c.remove();
    $("#mg").onclick = async () => {
      $("#me").textContent = "";
      try { await api("/yo/contrasena", { body: { actual: $("#ma").value, nueva: $("#mn").value, repetir: $("#mr").value } });
        $("#mok").innerHTML = `<div class="aviso-ok">✓ Listo: tu clave quedó cambiada.</div>`; ["#ma", "#mn", "#mr"].forEach((k) => ($(k).value = "")); reqs(); }
      catch (e) { $("#me").textContent = e.message; }
    };
  }

  // Ojo para ver u ocultar la clave en todos los campos de contraseña del panel
  const OJO = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const OJO_NO = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.9 10.9 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.2M6.6 6.6A17.4 17.4 0 0 0 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
  function ponerOjos(raiz) {
    raiz.querySelectorAll('input[type="password"]:not([data-ojo])').forEach((inp) => {
      inp.dataset.ojo = "1";
      const caja = document.createElement("span"); caja.className = "con-ojo";
      inp.parentNode.insertBefore(caja, inp); caja.appendChild(inp);
      const b = document.createElement("button"); b.type = "button"; b.className = "ojo"; b.innerHTML = OJO;
      b.setAttribute("aria-label", "Mostrar la clave"); b.title = "Mostrar la clave";
      b.onclick = () => { const ver = inp.type === "password"; inp.type = ver ? "text" : "password"; b.innerHTML = ver ? OJO_NO : OJO;
        b.setAttribute("aria-label", ver ? "Ocultar la clave" : "Mostrar la clave"); b.title = ver ? "Ocultar la clave" : "Mostrar la clave"; inp.focus(); };
      caja.appendChild(b);
    });
  }
  // Errores del panel: se avisan solos al Departamento de sistemas (máximo 5 por minuto)
  let erroresMin = 0; setInterval(() => (erroresMin = 0), 60000);
  function reportarError(msg) {
    if (!S.token || erroresMin++ >= 5 || !msg) return;
    const donde = "Panel · " + ((TITULOS[S.ruta] || [, S.ruta])[1] || "");
    fetch("/sistemas/errores/panel", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + S.token }, body: JSON.stringify({ mensaje: String(msg).slice(0, 480), donde }) }).catch(() => {});
  }
  window.addEventListener("error", (e) => reportarError(e.message + (e.lineno ? ` (línea ${e.lineno})` : "")));
  window.addEventListener("unhandledrejection", (e) => { if (!e.reason?.api) reportarError(e.reason?.message || String(e.reason)); });
  // Menú del usuario: se cierra al tocar fuera
  document.addEventListener("click", (e) => { const m = document.getElementById("umm"); if (m && m.style.display !== "none" && !e.target.closest(".usuario")) { m.style.display = "none"; document.getElementById("um")?.classList.remove("abierto"); } });
  // Menú: abrir y cerrar grupos
  document.addEventListener("click", (e) => {
    const g = e.target.closest(".lat .grupo"); if (!g) return;
    const k = g.dataset.grupo; S.gAbiertos.has(k) ? S.gAbiertos.delete(k) : S.gAbiertos.add(k);
    try { localStorage.setItem("ahahome.panel.grupos", JSON.stringify([...S.gAbiertos])); } catch { /* sin almacenamiento */ }
    const ab = S.gAbiertos.has(k); g.classList.toggle("abierto", ab); g.setAttribute("aria-expanded", ab);
    let s = g.nextElementSibling; while (s && (s.classList.contains("cap") || s.classList.contains("sub"))) { s.hidden = !ab; if (s.classList.contains("sub")) break; s = s.nextElementSibling; }
  });

  // Listas desplegables con el estilo del panel (SIS-008)
  let listaAbierta = null;
  function cerrarLista() { if (!listaAbierta) return; listaAbierta.ul.remove(); listaAbierta.btn.setAttribute("aria-expanded", "false"); listaAbierta = null; }
  function textoSel(sel) { const o = sel.options[sel.selectedIndex]; return o ? o.textContent : ""; }
  function abrirLista(sel, btn) {
    cerrarLista();
    const ul = document.createElement("ul"); ul.className = "sel-lista"; ul.setAttribute("role", "listbox");
    const opts = [...sel.options];
    opts.forEach((o, i) => {
      const li = document.createElement("li"); li.setAttribute("role", "option"); li.dataset.i = i; li.textContent = o.textContent;
      if (o.disabled) li.setAttribute("aria-disabled", "true");
      if (i === sel.selectedIndex) { li.classList.add("elegida"); li.setAttribute("aria-selected", "true"); }
      li.onmousedown = (e) => e.preventDefault();
      li.onclick = () => { if (!o.disabled) elegir(i); };
      ul.appendChild(li);
    });
    document.body.appendChild(ul);
    const r = btn.getBoundingClientRect(), alto = Math.min(ul.scrollHeight, 300), abajo = innerHeight - r.bottom;
    ul.style.minWidth = r.width + "px"; ul.style.left = Math.min(r.left, innerWidth - ul.offsetWidth - 8) + "px";
    ul.style.top = (abajo < alto + 12 && r.top > abajo ? r.top - alto - 6 : r.bottom + 6) + "px";
    let foco = Math.max(0, sel.selectedIndex), buscado = "", reloj;
    const marcar = (i) => { foco = i; ul.querySelectorAll("li").forEach((li) => li.classList.toggle("foco", +li.dataset.i === i)); ul.children[i]?.scrollIntoView({ block: "nearest" }); };
    const elegir = (i) => { if (i !== sel.selectedIndex) { sel.selectedIndex = i; sel.dispatchEvent(new Event("input", { bubbles: true })); sel.dispatchEvent(new Event("change", { bubbles: true })); }
      btn.querySelector(".sel-txt").textContent = textoSel(sel); cerrarLista(); btn.focus(); };
    listaAbierta = { ul, btn, sel, teclas: (e) => {
      const n = opts.length;
      if (e.key === "ArrowDown") { e.preventDefault(); let i = foco; do { i = Math.min(n - 1, i + 1); } while (opts[i]?.disabled && i < n - 1); marcar(i); }
      else if (e.key === "ArrowUp") { e.preventDefault(); let i = foco; do { i = Math.max(0, i - 1); } while (opts[i]?.disabled && i > 0); marcar(i); }
      else if (e.key === "Home") { e.preventDefault(); marcar(0); } else if (e.key === "End") { e.preventDefault(); marcar(n - 1); }
      else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); elegir(foco); }
      else if (e.key === "Escape" || e.key === "Tab") { cerrarLista(); }
      else if (e.key.length === 1) { buscado += e.key.toLowerCase(); clearTimeout(reloj); reloj = setTimeout(() => (buscado = ""), 700);
        const i = opts.findIndex((o) => o.textContent.trim().toLowerCase().startsWith(buscado)); if (i >= 0) marcar(i); }
    } };
    btn.setAttribute("aria-expanded", "true"); marcar(foco);
  }
  function listaBonita(sel) {
    if (sel.dataset.bonita || sel.multiple || sel.size > 1) return;
    sel.dataset.bonita = "1";
    const btn = document.createElement("button"); btn.type = "button"; btn.className = "sel-btn " + sel.className;
    btn.style.cssText = sel.style.cssText; btn.setAttribute("aria-haspopup", "listbox"); btn.setAttribute("aria-expanded", "false");
    const lab = sel.id && document.querySelector(`label[for="${sel.id}"]`); if (lab) btn.setAttribute("aria-label", lab.textContent.trim());
    btn.innerHTML = `<span class="sel-txt"></span><span class="sel-flecha" aria-hidden="true">${CHEV}</span>`;
    btn.querySelector(".sel-txt").textContent = textoSel(sel);
    btn.disabled = sel.disabled;
    sel.classList.add("sel-oculto"); sel.tabIndex = -1; sel.setAttribute("aria-hidden", "true");
    sel.insertAdjacentElement("afterend", btn);
    btn.onclick = () => (listaAbierta?.btn === btn ? cerrarLista() : abrirLista(sel, btn));
    btn.onkeydown = (e) => { if (listaAbierta?.btn === btn) return listaAbierta.teclas(e);
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) { e.preventDefault(); abrirLista(sel, btn); } };
    const sync = () => { btn.querySelector(".sel-txt").textContent = textoSel(sel); btn.disabled = sel.disabled; };
    sel.addEventListener("change", sync);
    new MutationObserver(sync).observe(sel, { childList: true, subtree: true, attributes: true });
    const desc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");
    Object.defineProperty(sel, "value", { get() { return desc.get.call(this); }, set(v) { desc.set.call(this, v); sync(); } });
  }
  document.addEventListener("click", (e) => {
    const lab = e.target.closest("label"); if (!lab || e.target.closest(".sel-btn,.sel-lista")) return;
    const sel = lab.control; if (!sel || !sel.classList.contains("sel-oculto")) return;
    e.preventDefault(); const btn = sel.nextElementSibling; if (btn?.classList.contains("sel-btn")) btn.click();
  }, true);
  document.addEventListener("mousedown", (e) => { if (listaAbierta && !e.target.closest(".sel-lista") && e.target.closest(".sel-btn") !== listaAbierta.btn) cerrarLista(); });
  window.addEventListener("resize", cerrarLista);
  document.addEventListener("scroll", (e) => { if (listaAbierta && !e.target.closest?.(".sel-lista")) cerrarLista(); }, true);
  const mejorar = () => { ponerOjos(document.body); document.querySelectorAll("select:not([data-bonita])").forEach(listaBonita); };
  new MutationObserver(mejorar).observe(document.body, { childList: true, subtree: true });

  window.addEventListener("hashchange", () => { if (S.ruta === "mensajeria" && location.hash !== "#mensajeria") soltarChat(); });
  window.addEventListener("beforeunload", () => soltarChat(true));
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !/^(empresa|cliente|profesional)-\d+$/.test(S.ruta)) return;
    if (document.querySelector(".cajon, .visor") || !document.getElementById("camm")?.hidden || ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
    document.querySelector(".btn-volver")?.click();
  });
  window.addEventListener("hashchange", (e) => { const ant = (e.oldURL || "").split("#")[1] || ""; if (ant && ant !== location.hash.slice(1)) S.rutaAnterior = ant; });
  window.addEventListener("hashchange", () => { S.ruta = location.hash.slice(1) || "inicio"; document.querySelector(".cajon")?.remove(); window.scrollTo(0, 0); pintar(true); });
  document.addEventListener("keydown", (e) => { if (e.key === "/" && document.activeElement?.tagName !== "INPUT") { e.preventDefault(); $("#bg")?.focus(); } });
  pintar();
})();
