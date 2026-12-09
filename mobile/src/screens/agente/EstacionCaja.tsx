import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Platform, Pressable, ScrollView, Text, TextInput, useWindowDimensions, View } from "react-native";

import { api } from "../../api";
import { AvisoPanel } from "../../AvisoPanel";
import { abrirBandeja } from "../../avisosBus";
import { BandejaNotificaciones } from "../../BandejaNotificaciones";
import { fmtBs, PreciosCaja, usePreciosCaja, useTasa, VisitasPendientes } from "../../components";
import { useNav } from "../../nav";
import { useSession } from "../../session";
import type { Orden, QrCaja } from "../../types";
import { Aviso, Boton, C, Campana, Campo, Cargando, Embebido, Etiqueta, Logo, Pantalla, Seccion, Tarjeta, Texto, tonoEstado, type Icono, useAvisos } from "../../ui";
import ElegirTienda from "./ElegirTienda";
import InicioCaja from "./InicioCaja";
import NuevaOrden from "./NuevaOrden";
import OrdenCaja, { QrParaCliente } from "./OrdenCaja";

/** Inicio de la caja: en una computadora (www.aha-go.com, pantalla ancha) es la estación de trabajo con menú lateral;
 *  en el teléfono sigue siendo la pantalla de siempre. */
let eligioConToken: string | null = null;

export default function CajaInicio() {
  const { width } = useWindowDimensions();
  const { perfil, token } = useSession();
  // Sin tienda fija (el panel no se la asignó): elige franquicia y tienda en cada inicio de sesión (se recuerda por sesión,
  // así no se vuelve a preguntar al regresar de Notificaciones o Mi cuenta)
  const [elegida, setElegidaEstado] = useState(eligioConToken === token);
  const setElegida = (v: boolean) => { eligioConToken = v ? token : null; setElegidaEstado(v); };
  const caja = perfil?.caja;
  if (caja && !caja.tienda_fija && (!caja.tienda || !elegida)) return <ElegirTienda onListo={() => setElegida(true)} />;
  return Platform.OS === "web" && width >= 1000 ? <EstacionCaja cambiarTienda={caja && !caja.tienda_fija ? () => setElegida(false) : undefined} /> : <InicioCaja />;
}

type Modulo = "resumen" | "nueva" | "ordenes" | "clientes" | "productos" | "retiros" | "precios" | "cierre";
const MODULOS: { id: Modulo; texto: string; icono: Icono }[] = [
  { id: "resumen", texto: "Resumen del día", icono: "grid-outline" },
  { id: "nueva", texto: "Nueva orden", icono: "add-circle-outline" },
  { id: "ordenes", texto: "Órdenes", icono: "receipt-outline" },
  { id: "clientes", texto: "Clientes", icono: "people-outline" },
  { id: "productos", texto: "Productos", icono: "albums-outline" },
  { id: "retiros", texto: "Retiros en tienda", icono: "cube-outline" },
  { id: "precios", texto: "Precios", icono: "pricetags-outline" },
  { id: "cierre", texto: "Cierre de caja", icono: "calculator-outline" },
];

type Fila = { id: number; codigo: string; cliente: string; telefono: string; estado: string; estado_texto: string; tipo_servicio_texto: string;
  fecha: string; franja: string; creado: string; vence?: string; motivo?: string };
type Resumen = { dia: string; tienda: string; ordenes_hoy: number; cobrado_hoy: { usd: string; bs: string; cobros: number }; citas_hoy: number;
  activas: number; sin_tecnico: number; retiros_pendientes: number; esperando_escaneo: Fila[]; rechazadas_cliente?: Fila[]; qr_cliente?: QrCaja | null; cierre: { cerrado: boolean; cuadra: boolean | null }; ultimas: Fila[] };

const hora = (iso?: string | null) => (iso ? new Date(iso).toLocaleTimeString("es-VE", { hour: "numeric", minute: "2-digit" }) : "");
const plano = (x: string) => x.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const dig = (x?: string | null) => (x || "").replace(/\D/g, "");
const fechaLarga = (iso: string) => new Date(iso + "T12:00:00").toLocaleDateString("es-VE", { weekday: "long", day: "numeric", month: "long" });

function EstacionCaja({ cambiarTienda }: { cambiarTienda?: () => void }) {
  const nav = useNav();
  const { perfil, salir } = useSession();
  const [modulo, setModulo] = useState<Modulo>("resumen");
  const [ordenSel, setOrdenSel] = useState<number | null>(null);
  const [res, setRes] = useState<Resumen | null>(null);
  const [error, setError] = useState<string | null>(null);
  const noLeidas = useAvisos();

  const cargarResumen = useCallback(async () => {
    try { setRes(await api<Resumen>("/caja/resumen")); setError(null); } catch (e: any) { setError(e.message); }
  }, []);
  useEffect(() => { cargarResumen(); const t = setInterval(cargarResumen, 20000); return () => clearInterval(t); }, [cargarResumen, modulo]);

  const abrirOrden = (id: number) => { setOrdenSel(id); setModulo("ordenes"); };
  const contador: Partial<Record<Modulo, number>> = { retiros: res?.retiros_pendientes || 0 };

  return (
    <View style={{ flex: 1, flexDirection: "row", backgroundColor: C.fondo }}>
      <View style={{ width: 248, backgroundColor: C.marino, paddingVertical: 18, paddingHorizontal: 12 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 8, marginBottom: 6 }}>
          <Logo size={34} conFondo={false} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: C.blanco, fontWeight: "900", fontSize: 16 }}>AHA HOME · Caja</Text>
            <Text style={{ color: "#C9CCE8", fontSize: 12.5 }} numberOfLines={1}>{perfil?.caja?.tienda?.nombre ?? res?.tienda ?? " "}</Text>
            {perfil?.caja?.tienda?.franquicia ? <Text style={{ color: C.lima, fontSize: 11, fontWeight: "800", letterSpacing: 0.4 }} numberOfLines={1}>{perfil.caja.tienda.franquicia.toUpperCase()}</Text> : null}
          </View>
        </View>
        <View style={{ height: 1, backgroundColor: "rgba(255,255,255,0.12)", marginVertical: 12 }} />
        {MODULOS.map((m) => {
          const activo = modulo === m.id;
          return (
            <Pressable key={m.id} accessibilityRole="button" accessibilityState={{ selected: activo }} onPress={() => setModulo(m.id)}
              style={({ hovered }: any) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, height: 44, borderRadius: 12, marginBottom: 4,
                backgroundColor: activo ? C.lima : hovered ? "rgba(255,255,255,0.08)" : "transparent" })}>
              <Ionicons name={m.icono} size={20} color={activo ? C.marino : C.blanco} />
              <Text style={{ flex: 1, color: activo ? C.marino : C.blanco, fontWeight: activo ? "900" : "600", fontSize: 14.5 }}>{m.texto}</Text>
              {contador[m.id] ? <View style={{ minWidth: 22, height: 22, borderRadius: 11, backgroundColor: C.naranja, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 }}>
                <Text style={{ color: C.blanco, fontWeight: "900", fontSize: 12 }}>{contador[m.id]}</Text></View> : null}
            </Pressable>
          );
        })}
        <View style={{ flex: 1 }} />
        {cambiarTienda ? (
          <Pressable accessibilityRole="button" onPress={cambiarTienda} style={({ hovered }: any) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, height: 40, borderRadius: 12,
            backgroundColor: hovered ? "rgba(255,255,255,0.08)" : "transparent" })}>
            <Ionicons name="swap-horizontal-outline" size={19} color="#C9CCE8" />
            <Text style={{ flex: 1, color: "#C9CCE8", fontSize: 14 }}>Cambiar de tienda</Text>
          </Pressable>
        ) : null}
        {([["notifications-outline", "Notificaciones", () => { if (!abrirBandeja()) nav.push("notificaciones"); }, noLeidas], ["person-circle-outline", "Mi cuenta", () => nav.push("miCuenta"), 0],
          ["log-out-outline", "Salir", () => salir(), 0]] as const).map(([ic, t, f, n]) => (
          <Pressable key={t} accessibilityRole="button" onPress={f} style={({ hovered }: any) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, height: 40, borderRadius: 12,
            backgroundColor: hovered ? "rgba(255,255,255,0.08)" : "transparent" })}>
            <Ionicons name={ic} size={19} color="#C9CCE8" />
            <Text style={{ flex: 1, color: "#C9CCE8", fontSize: 14 }}>{t}</Text>
            {n ? <Text style={{ color: C.lima, fontWeight: "900" }}>{n}</Text> : null}
          </Pressable>
        ))}
        <Text style={{ color: "#8E92BF", fontSize: 12, paddingHorizontal: 12, marginTop: 8 }} numberOfLines={1}>{perfil?.nombre}</Text>
      </View>

      <View style={{ flex: 1 }}>
        <Embebido.Provider value={true}>
          {modulo === "resumen" ? <ModResumen res={res} error={error} recargar={cargarResumen} ir={setModulo} abrir={abrirOrden} /> : null}
          {modulo === "nueva" ? <NuevaOrden alCrear={(o) => { cargarResumen(); abrirOrden(o.id); }} /> : null}
          {modulo === "ordenes" ? <ModOrdenes sel={ordenSel} setSel={setOrdenSel} /> : null}
          {modulo === "clientes" ? <ModClientes abrir={abrirOrden} /> : null}
          {modulo === "productos" ? <ModProductos /> : null}
          {modulo === "retiros" ? <ModRetiros onCambio={cargarResumen} pendientes={res?.retiros_pendientes ?? 0} /> : null}
          {modulo === "precios" ? <Pantalla titulo="Precios" subtitulo="Tabulación del superadministrador: la caja cobra según esta tabla"><PreciosCaja /></Pantalla> : null}
          {modulo === "cierre" ? <ModCierre onCambio={cargarResumen} /> : null}
        </Embebido.Provider>
      </View>
      <BandejaNotificaciones onAbrirOrden={abrirOrden} />
    </View>
  );
}

/* ---------- Piezas ---------- */

function Kpi({ titulo, valor, detalle, icono, tono = C.marino, onPress }: { titulo: string; valor: string; detalle?: string; icono: Icono; tono?: string; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={{ flexGrow: 1, flexBasis: 200, backgroundColor: C.blanco, borderRadius: 16, borderWidth: 1, borderColor: C.linea, padding: 16, gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Ionicons name={icono} size={18} color={tono} />
        <Text style={{ color: C.gris, fontSize: 13, fontWeight: "700" }}>{titulo}</Text>
      </View>
      <Text style={{ color: tono, fontSize: 28, fontWeight: "900" }}>{valor}</Text>
      {detalle ? <Text style={{ color: C.gris, fontSize: 12.5 }}>{detalle}</Text> : null}
    </Pressable>
  );
}

function FilaOrden({ f, onPress, activa, extra }: { f: Fila; onPress: () => void; activa?: boolean; extra?: string }) {
  return (
    <Pressable onPress={onPress} style={({ hovered }: any) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 12,
      backgroundColor: activa ? C.limaSuave : hovered ? C.fondo : "transparent" })}>
      <Text numberOfLines={1} style={{ width: 142, fontWeight: "900", color: C.marino }}>{f.codigo}</Text>
      <View style={{ flex: 1 }}>
        <Text style={{ fontWeight: "700", color: C.texto }} numberOfLines={1}>{f.cliente}</Text>
        <Text style={{ color: C.gris, fontSize: 12.5 }} numberOfLines={1}>{f.tipo_servicio_texto} · cita {f.fecha} {f.franja}{extra ? ` · ${extra}` : ""}</Text>
      </View>
      <Etiqueta texto={f.estado_texto} tono={tonoEstado(f.estado)} />
    </Pressable>
  );
}

function Buscador({ valor, onCambio, texto }: { valor: string; onCambio: (v: string) => void; texto: string }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: C.blanco, borderWidth: 1, borderColor: C.borde, borderRadius: 12, paddingHorizontal: 12, height: 44 }}>
      <Ionicons name="search" size={18} color={C.gris} />
      <TextInput value={valor} onChangeText={onCambio} placeholder={texto} placeholderTextColor="#94A3B8" style={{ flex: 1, fontSize: 15, color: C.texto, outlineStyle: "none" } as any} />
      {valor ? <Pressable accessibilityLabel="Borrar búsqueda" onPress={() => onCambio("")}><Ionicons name="close-circle" size={18} color={C.gris} /></Pressable> : null}
    </View>
  );
}

/* ---------- Resumen del día ---------- */

function ModResumen({ res, error, recargar, ir, abrir }: { res: Resumen | null; error: string | null; recargar: () => void; ir: (m: Modulo) => void; abrir: (id: number) => void }) {
  const { tasa } = useTasa();
  return (
    <Pantalla titulo="Resumen del día" subtitulo={res ? `${res.tienda} · ${fechaLarga(res.dia)}` : undefined}
      derecha={<><Campana /><View style={{ width: 220 }}><Boton titulo="Nueva orden" icono="add-circle" tipo="lima" onPress={() => ir("nueva")} /></View></>}>
      <AvisoPanel />
      <Aviso texto={error} />
      <VisitasPendientes onCambio={recargar} />
      {!res ? <Cargando /> : (
        <>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14 }}>
            <Kpi titulo="Órdenes creadas hoy" valor={String(res.ordenes_hoy)} detalle={`${res.activas} activas en total`} icono="receipt-outline" onPress={() => ir("ordenes")} />
            <Kpi titulo="Cobrado hoy" valor={`$${fmtBs(Number(res.cobrado_hoy.usd))}`} detalle={`Bs ${fmtBs(Number(res.cobrado_hoy.bs))} · ${res.cobrado_hoy.cobros} cobro(s)`} icono="cash-outline" tono={C.ok} />
            <Kpi titulo="Citas de hoy" valor={String(res.citas_hoy)} detalle={res.sin_tecnico ? `${res.sin_tecnico} orden(es) sin técnico todavía` : "Todas con técnico asignado"} icono="calendar-outline" tono={res.sin_tecnico ? C.alerta : C.marino} />
            <Kpi titulo="Cierre de caja" valor={res.cierre.cerrado ? (res.cierre.cuadra ? "Cuadró" : "No cuadró") : "Pendiente"}
              detalle={res.cierre.cerrado ? "Ya se cerró la caja de hoy" : "Ciérrala al final del turno"} icono="calculator-outline"
              tono={res.cierre.cerrado ? (res.cierre.cuadra ? C.ok : C.error) : C.alerta} onPress={() => ir("cierre")} />
          </View>
          <View style={{ flexDirection: "row", gap: 14, alignItems: "flex-start" }}>
            <View style={{ flex: 1.4, gap: 14 }}>
              {res.rechazadas_cliente?.length ? (
                <Tarjeta style={{ borderWidth: 2, borderColor: C.error }}>
                  <Seccion>RECHAZADAS POR EL CLIENTE · CORRÍGELAS</Seccion>
                  {res.rechazadas_cliente.map((f) => (
                    <View key={f.id}>
                      <FilaOrden f={f} onPress={() => abrir(f.id)} />
                      <Text style={{ color: C.error, fontWeight: "700", fontSize: 13.5, marginLeft: 18, marginTop: -4, marginBottom: 6 }}>Motivo del cliente: «{f.motivo}»</Text>
                    </View>
                  ))}
                </Tarjeta>
              ) : null}
              <Tarjeta>
                <Seccion>ESPERANDO QUE EL CLIENTE LA APRUEBE EN SU APP</Seccion>
                {res.esperando_escaneo.length ? res.esperando_escaneo.map((f) => <FilaOrden key={f.id} f={f} onPress={() => abrir(f.id)} extra={`hasta ${hora(f.vence)}`} />)
                  : <Texto gris size={13.5}>Ninguna. Al crear una orden, pide al cliente que escanee el QR de la caja con el botón naranja de su app: la verá para aprobarla.</Texto>}
              </Tarjeta>
              <Tarjeta>
                <View style={{ flexDirection: "row", alignItems: "center" }}>
                  <View style={{ flex: 1 }}><Seccion>ÚLTIMAS ÓRDENES DE LA TIENDA</Seccion></View>
                  <Pressable onPress={() => ir("ordenes")}><Text style={{ color: C.marino, fontWeight: "800" }}>Ver todas ›</Text></Pressable>
                </View>
                {res.ultimas.length ? res.ultimas.map((f) => <FilaOrden key={f.id} f={f} onPress={() => abrir(f.id)} />) : <Texto gris>Todavía no hay órdenes.</Texto>}
              </Tarjeta>
            </View>
            <View style={{ flex: 1, gap: 14 }}>
              <QrParaCliente qr={res.qr_cliente} size={160} />
              <Tarjeta>
                <Seccion>TASA OFICIAL BCV DEL DÍA</Seccion>
                <Text style={{ fontSize: 22, fontWeight: "900", color: C.texto }}>{tasa?.bs_por_usd ? `Bs ${fmtBs(Number(tasa.bs_por_usd))} por USD` : "Sin cargar"}</Text>
                <Texto gris size={13}>{tasa?.fecha ? `Del ${tasa.fecha}` : "Sin tasa no se puede cobrar en bolívares."}</Texto>
              </Tarjeta>
              <Tarjeta>
                <Seccion>RETIROS EN TIENDA</Seccion>
                <Texto size={14}>{res.retiros_pendientes ? `${res.retiros_pendientes} técnico(s) esperan tu autorización para retirar.` : "Ningún técnico esperando para retirar."}</Texto>
                <Boton titulo="Ir a retiros" tipo="secundario" icono="cube-outline" onPress={() => ir("retiros")} />
              </Tarjeta>
            </View>
          </View>
        </>
      )}
    </Pantalla>
  );
}

/* ---------- Órdenes ---------- */

const FILTROS = [["activas", "Activas"], ["hoy", "Cita hoy"], ["completado", "Completadas"], ["cancelado", "Canceladas"], ["todas", "Todas"]] as const;

function ModOrdenes({ sel, setSel }: { sel: number | null; setSel: (id: number | null) => void }) {
  const [ordenes, setOrdenes] = useState<Orden[] | null>(null);
  const [q, setQ] = useState("");
  const [filtro, setFiltro] = useState<(typeof FILTROS)[number][0]>("activas");
  const [error, setError] = useState<string | null>(null);
  const cargar = useCallback(() => api<Orden[]>("/ordenes").then(setOrdenes).catch((e) => setError(e.message)), []);
  useEffect(() => { cargar(); }, [cargar, sel]);
  const hoy = new Date(Date.now() - 4 * 3600e3).toISOString().slice(0, 10);
  const lista = useMemo(() => (ordenes ?? []).filter((o) => {
    const cerrada = o.estado === "completado" || o.estado === "cancelado";
    if (filtro === "activas" && cerrada) return false;
    if (filtro === "hoy" && (o.fecha !== hoy || cerrada)) return false;
    if ((filtro === "completado" || filtro === "cancelado") && o.estado !== filtro) return false;
    if (!q.trim()) return true;
    const t = plano(q.trim()), d = dig(q);
    return plano(`${o.codigo} ${o.cliente.nombre} ${o.tecnico?.nombre ?? ""} ${o.articulos.map((a) => `${a.nombre} ${a.marca} ${a.modelo} ${a.serial}`).join(" ")}`).includes(t)
      || (d.length >= 3 && dig(o.cliente.telefono).includes(d));
  }), [ordenes, filtro, q, hoy]);
  return (
    <View style={{ flex: 1, flexDirection: "row" }}>
      <View style={{ width: 460, borderRightWidth: 1, borderRightColor: C.linea, backgroundColor: C.blanco }}>
        <View style={{ padding: 18, gap: 12 }}>
          <Text style={{ color: C.texto, fontSize: 22, fontWeight: "900" }}>Órdenes de la tienda</Text>
          <Buscador valor={q} onCambio={setQ} texto="Código, cliente, teléfono, técnico o artículo" />
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {FILTROS.map(([k, t]) => (
              <Pressable key={k} onPress={() => setFiltro(k)} style={{ paddingHorizontal: 12, height: 32, borderRadius: 16, justifyContent: "center",
                backgroundColor: filtro === k ? C.marino : C.fondo, borderWidth: 1, borderColor: filtro === k ? C.marino : C.linea }}>
                <Text style={{ color: filtro === k ? C.blanco : C.texto, fontWeight: "700", fontSize: 13 }}>{t}</Text>
              </Pressable>
            ))}
          </View>
          <Aviso texto={error} />
        </View>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 8, paddingBottom: 20 }}>
          {ordenes === null ? <Cargando /> : null}
          {ordenes && !lista.length ? <View style={{ padding: 16 }}><Texto gris>No hay órdenes con ese filtro.</Texto></View> : null}
          {lista.map((o) => (
            <FilaOrden key={o.id} activa={o.id === sel} onPress={() => setSel(o.id)}
              f={{ id: o.id, codigo: o.codigo, cliente: o.cliente.nombre, telefono: o.cliente.telefono ?? "", estado: o.estado, estado_texto: o.estado_texto,
                tipo_servicio_texto: o.tipo_servicio_texto, fecha: o.fecha, franja: o.franja, creado: "" }}
              extra={o.tecnico ? o.tecnico.nombre : "sin técnico"} />
          ))}
        </ScrollView>
      </View>
      <View style={{ flex: 1 }}>
        {sel ? <OrdenCaja key={sel} id={sel} /> : (
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 8 }}>
            <Ionicons name="receipt-outline" size={42} color={C.borde} />
            <Texto gris>Elige una orden para ver su detalle, el QR para el cliente y el de retiro.</Texto>
          </View>
        )}
      </View>
    </View>
  );
}

/* ---------- Clientes ---------- */

type Cliente = { telefono: string; nombre: string; documento: string; tiene_app: boolean; total: number; activas: number; ultima: string; ordenes: Fila[] };

function ModClientes({ abrir }: { abrir: (id: number) => void }) {
  const [q, setQ] = useState("");
  const [lista, setLista] = useState<Cliente[] | null>(null);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => api<Cliente[]>(`/caja/clientes?q=${encodeURIComponent(q.trim())}`).then((r) => { setLista(r); setError(null); }).catch((e) => setError(e.message)), 250);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <Pantalla titulo="Clientes" subtitulo="Quienes han comprado en esta tienda, con sus órdenes">
      <Buscador valor={q} onCambio={setQ} texto="Nombre, teléfono, cédula o código de orden" />
      <Aviso texto={error} />
      {lista === null ? <Cargando /> : null}
      {lista && !lista.length ? <Texto gris>{q ? "Nadie con esos datos ha comprado en esta tienda." : "Todavía no hay clientes."}</Texto> : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14 }}>
        {lista?.map((c) => {
          const ab = abierto === c.telefono;
          return (
            <View key={c.telefono} style={{ flexBasis: ab ? "100%" : 340, flexGrow: 1, backgroundColor: C.blanco, borderRadius: 16, borderWidth: 1, borderColor: ab ? C.marino : C.linea, padding: 14, gap: 8 }}>
              <Pressable onPress={() => setAbierto(ab ? null : c.telefono)} style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: C.limaSuave, alignItems: "center", justifyContent: "center" }}>
                  <Ionicons name="person" size={20} color={C.marino} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: "800", color: C.texto, fontSize: 15 }}>{c.nombre}</Text>
                  <Text style={{ color: C.gris, fontSize: 13 }}>{c.telefono}{c.documento ? ` · ${c.documento}` : ""}</Text>
                </View>
                <View style={{ alignItems: "flex-end", gap: 4 }}>
                  <Etiqueta texto={c.tiene_app ? "Usa la app" : "Sin app"} tono={c.tiene_app ? "ok" : "neutro"} />
                  <Text style={{ color: C.gris, fontSize: 12 }}>{c.total} orden(es){c.activas ? ` · ${c.activas} activa(s)` : ""}</Text>
                </View>
              </Pressable>
              {ab ? c.ordenes.map((f) => <FilaOrden key={f.id} f={f} onPress={() => abrir(f.id)} />) : null}
            </View>
          );
        })}
      </View>
    </Pantalla>
  );
}

/* ---------- Productos ---------- */

type Prod = { id: number; categoria: string; marca: string; modelo: string; nombre: string; precio_id: number | null; precio_nombre: string | null };
const COLS: [string, number][] = [["Marca", 1.1], ["Modelo", 1.3], ["Producto", 2.2], ["Categoría", 1.4], ["Traslado", 0.8], ["Instalación", 0.8], ["Ambos", 0.8]];

function ModProductos() {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [cats, setCats] = useState<{ categoria: string; productos: number }[]>([]);
  const [lista, setLista] = useState<Prod[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { items } = usePreciosCaja();
  useEffect(() => { api<{ categoria: string; productos: number }[]>("/caja/productos/categorias").then(setCats).catch(() => {}); }, []);
  useEffect(() => {
    const t = setTimeout(() => api<Prod[]>(`/caja/productos?limite=300&q=${encodeURIComponent(q.trim())}&categoria=${encodeURIComponent(cat)}`)
      .then((r) => { setLista(r); setError(null); }).catch((e) => setError(e.message)), 200);
    return () => clearTimeout(t);
  }, [q, cat]);
  const usd = (v?: string | null) => (v && Number(v) > 0 ? `$${fmtBs(Number(v))}` : "—");
  const total = cats.reduce((n, c) => n + c.productos, 0);
  return (
    <Pantalla titulo="Productos" subtitulo={`Catálogo de marcas y modelos · ${total} producto(s). Lo administra el panel; lo que escribas a mano en una orden queda propuesto.`}>
      <Buscador valor={q} onCambio={setQ} texto="Marca, modelo o producto (ej. «samsung nevera»)" />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {[{ categoria: "", productos: total }, ...cats].map((c) => (
          <Pressable key={c.categoria || "todas"} onPress={() => setCat(c.categoria)} style={{ paddingHorizontal: 12, height: 32, borderRadius: 16, justifyContent: "center",
            backgroundColor: cat === c.categoria ? C.marino : C.blanco, borderWidth: 1, borderColor: cat === c.categoria ? C.marino : C.linea }}>
            <Text style={{ color: cat === c.categoria ? C.blanco : C.texto, fontWeight: "700", fontSize: 13 }}>{c.categoria || "Todas"} · {c.productos}</Text>
          </Pressable>
        ))}
      </View>
      <Aviso texto={error} />
      <View style={{ backgroundColor: C.blanco, borderRadius: 16, borderWidth: 1, borderColor: C.linea, overflow: "hidden" }}>
        <View style={{ flexDirection: "row", paddingHorizontal: 16, paddingVertical: 10, backgroundColor: C.fondo, borderBottomWidth: 1, borderBottomColor: C.linea }}>
          {COLS.map(([t, f], i) => <Text key={t} style={{ flex: f, color: C.gris, fontSize: 12.5, fontWeight: "800", textAlign: i >= 4 ? "right" : "left" }}>{t}</Text>)}
        </View>
        {lista === null ? <Cargando /> : null}
        {lista && !lista.length ? <View style={{ padding: 16 }}><Texto gris>Nada con esa búsqueda.</Texto></View> : null}
        {lista?.map((p) => {
          const it = items.find((i) => i.id === p.precio_id);
          return (
            <View key={p.id} style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: C.linea }}>
              <Text style={{ flex: 1.1, fontWeight: "800", color: C.texto }}>{p.marca}</Text>
              <Text style={{ flex: 1.3, color: p.modelo ? C.texto : C.gris }}>{p.modelo || "—"}</Text>
              <Text style={{ flex: 2.2, color: C.texto }} numberOfLines={1}>{p.nombre}</Text>
              <Text style={{ flex: 1.4, color: C.gris, fontSize: 13 }} numberOfLines={1}>{p.categoria}</Text>
              <Text style={{ flex: 0.8, textAlign: "right", color: C.texto }}>{usd(it?.traslado)}</Text>
              <Text style={{ flex: 0.8, textAlign: "right", color: C.texto }}>{usd(it?.instalacion)}</Text>
              <Text style={{ flex: 0.8, textAlign: "right", fontWeight: "800", color: C.texto }}>{usd(it?.combo)}</Text>
            </View>
          );
        })}
      </View>
      {lista && lista.length >= 300 ? <Texto gris size={12.5}>Se muestran los primeros 300: escribe más para afinar.</Texto> : null}
    </Pantalla>
  );
}

/* ---------- Retiros ---------- */

function ModRetiros({ onCambio, pendientes }: { onCambio: () => void; pendientes: number }) {
  return (
    <Pantalla titulo="Retiros en tienda" subtitulo="Técnicos que escanearon el QR de la tienda para llevarse la mercancía">
      {!pendientes ? (
        <Tarjeta>
          <Texto>Ningún técnico esperando ahora.</Texto>
          <Texto gris size={13.5}>Cuando un técnico escanee el QR de la tienda, aparece aquí con sus órdenes para que autorices o no el retiro. La pantalla se actualiza sola.</Texto>
        </Tarjeta>
      ) : null}
      <VisitasPendientes onCambio={onCambio} />
    </Pantalla>
  );
}

/* ---------- Cierre de caja ---------- */

type Metodo = { metodo: string; texto: string; moneda: string; cobros: number };
type Cierre = { dia: string; tienda: string; metodos: Metodo[]; cerrado: null | { id: number; cuadra: boolean; nota: string; cerrado_por: string; cerrado_en: string; diferencias: string[];
  detalle: (Metodo & { sistema: string; contado: string; diferencia: string })[] } };

function ModCierre({ onCambio }: { onCambio: () => void }) {
  const [c, setC] = useState<Cierre | null>(null);
  const [contado, setContado] = useState<Record<string, string>>({});
  const [nota, setNota] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const cargar = () => api<Cierre>("/caja/cierre").then(setC).catch((e) => setError(e.message));
  useEffect(() => { cargar(); }, []);
  const num = (v?: string) => Number((v || "0").replace(/\./g, "").replace(",", ".")) || 0;

  async function cerrar() {
    setError(null); setCargando(true);
    try {
      await api("/caja/cierre", { body: { contado: Object.fromEntries((c?.metodos ?? []).map((m) => [m.metodo, num(contado[m.metodo])])), nota } });
      await cargar(); onCambio();
    } catch (e: any) { setError(e.message); }
    setCargando(false);
  }

  if (!c) return <Pantalla titulo="Cierre de caja">{error ? <Aviso texto={error} /> : <Cargando />}</Pantalla>;
  const x = c.cerrado;
  return (
    <Pantalla titulo="Cierre de caja" subtitulo={`${c.tienda} · ${fechaLarga(c.dia)}`}>
      {x ? (
        <Tarjeta>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <View style={{ flex: 1 }}><Seccion>CAJA CERRADA · {hora(x.cerrado_en)} · {x.cerrado_por.toUpperCase()}</Seccion></View>
            <Etiqueta texto={x.cuadra ? "Cuadró" : "No cuadró"} tono={x.cuadra ? "ok" : "error"} />
          </View>
          <View style={{ flexDirection: "row", paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: C.linea }}>
            {["Método", "Cobros", "Sistema", "Contado", "Diferencia"].map((t, i) => <Text key={t} style={{ flex: i ? 1 : 2, textAlign: i ? "right" : "left", color: C.gris, fontSize: 12.5, fontWeight: "700" }}>{t}</Text>)}
          </View>
          {x.detalle.map((d) => {
            const dif = Number(d.diferencia);
            return (
              <View key={d.metodo} style={{ flexDirection: "row", paddingVertical: 8 }}>
                <Text style={{ flex: 2, color: C.texto }}>{d.texto}</Text>
                <Text style={{ flex: 1, textAlign: "right", color: C.gris }}>{d.cobros}</Text>
                <Text style={{ flex: 1, textAlign: "right", color: C.texto }}>{d.moneda === "Bs" ? "Bs " : "$"}{fmtBs(Number(d.sistema))}</Text>
                <Text style={{ flex: 1, textAlign: "right", color: C.texto }}>{d.moneda === "Bs" ? "Bs " : "$"}{fmtBs(Number(d.contado))}</Text>
                <Text style={{ flex: 1, textAlign: "right", fontWeight: "800", color: dif ? C.error : C.ok }}>{dif ? `${dif > 0 ? "+" : "−"}${fmtBs(Math.abs(dif))}` : "0"}</Text>
              </View>
            );
          })}
          {x.nota ? <Aviso tono="info" texto={`Nota: ${x.nota}`} /> : null}
          <Texto gris size={13}>Finanzas ya lo ve en su lista de cierres. Si hay que corregirlo, pídele a Finanzas que lo reabra.</Texto>
        </Tarjeta>
      ) : (
        <View style={{ flexDirection: "row", gap: 18, alignItems: "flex-start" }}>
          <View style={{ flex: 1.3 }}>
            <Tarjeta>
              <Seccion>CUENTA LO QUE HAY Y ESCRÍBELO POR MÉTODO</Seccion>
              <Texto gris size={13.5}>El sistema no muestra lo esperado hasta cerrar: así el conteo es real. Si un método no tuvo movimiento, déjalo en 0.</Texto>
              {c.metodos.map((m) => (
                <View key={m.metodo} style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontWeight: "800", color: C.texto }}>{m.texto}</Text>
                    <Text style={{ color: C.gris, fontSize: 12.5 }}>{m.cobros} cobro(s) hoy · en {m.moneda === "Bs" ? "bolívares" : "dólares"}</Text>
                  </View>
                  <View style={{ width: 200 }}>
                    <Campo etiqueta={m.moneda === "Bs" ? "Contado en Bs" : "Contado en $"} value={contado[m.metodo] ?? ""} keyboardType="decimal-pad" placeholder="0,00"
                      onChangeText={(v) => setContado({ ...contado, [m.metodo]: v.replace(/[^\d.,]/g, "") })} />
                  </View>
                </View>
              ))}
            </Tarjeta>
          </View>
          <View style={{ flex: 1, gap: 14 }}>
            <Tarjeta>
              <Seccion>NOTA</Seccion>
              <Campo etiqueta="Explica cualquier diferencia (obligatorio si no cuadra)" value={nota} onChangeText={setNota} multiline />
              <Aviso texto={error} />
              <Boton titulo="Cerrar la caja de hoy" tipo="lima" icono="lock-closed" onPress={cerrar} cargando={cargando} />
              <Texto gris size={12.5}>Al cerrar se compara con lo cobrado en el sistema y Finanzas recibe el cuadre. Solo se cierra una vez al día.</Texto>
            </Tarjeta>
          </View>
        </View>
      )}
    </Pantalla>
  );
}
