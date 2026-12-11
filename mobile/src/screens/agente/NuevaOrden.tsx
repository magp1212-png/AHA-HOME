import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useMemo, useState } from "react";
import { Image, Pressable, Switch, Text, TextInput, useWindowDimensions, View } from "react-native";

import { api, fileUrl } from "../../api";
import { useNav } from "../../nav";
import type { Orden } from "../../types";
import { aBs, fmtBs, type Moneda, monedaDe, MonedaToggle, MontoDual, precioDe, type ServicioArt, useMonedaCaja, usePreciosCaja, useTasa } from "../../components";
import { Aviso, Boton, C, Campo, Fila, Opcion, Pantalla, Seccion, Tarjeta, Texto, useEmbebido } from "../../ui";
import { FRANJAS, proximosDias } from "../cliente/Reprogramar";

const OTRO = "Otro (no está en la tabla)";
type Art = { precio_id: number | null; cat: string; descripcion: string; marca: string; modelo: string; serial: string; instalar: boolean; producto?: string; producto_id?: number | null; foto?: string | null };
const nuevoArt = (): Art => ({ precio_id: null, cat: "", descripcion: "", marca: "", modelo: "", serial: "", instalar: false });
type Producto = { id: number; categoria: string; marca: string; modelo: string; nombre: string; precio_id: number | null; precio_nombre: string | null; foto?: string | null };

/** Buscador del catálogo: escribe marca o modelo y elige; llena el artículo, la marca, el modelo y el precio. */
function BuscarProducto({ onElegir }: { onElegir: (p: Producto) => void }) {
  const [q, setQ] = useState("");
  const [r, setR] = useState<Producto[]>([]);
  useEffect(() => {
    if (q.trim().length < 2) { setR([]); return; }
    const t = setTimeout(() => api<Producto[]>(`/caja/productos?limite=8&q=${encodeURIComponent(q.trim())}`).then(setR).catch(() => setR([])), 200);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderColor: C.borde, borderRadius: 12, paddingHorizontal: 12, height: 46, backgroundColor: C.blanco }}>
        <Ionicons name="search" size={18} color={C.gris} />
        <TextInput value={q} onChangeText={setQ} placeholder="Buscar en el catálogo: marca, modelo o producto" placeholderTextColor="#94A3B8"
          accessibilityLabel="Buscar producto en el catálogo" style={{ flex: 1, fontSize: 15, color: C.texto, outlineStyle: "none" } as any} />
      </View>
      {r.length ? (
        <View style={{ borderWidth: 1, borderColor: C.linea, borderRadius: 12, overflow: "hidden" }}>
          {r.map((p) => (
            <Pressable key={p.id} accessibilityRole="button" onPress={() => { onElegir(p); setQ(""); setR([]); }}
              style={({ hovered }: any) => ({ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 9, paddingHorizontal: 12, backgroundColor: hovered ? C.limaSuave : C.blanco, borderBottomWidth: 1, borderBottomColor: C.linea })}>
              {p.foto ? <Image source={{ uri: fileUrl(p.foto) ?? undefined }} style={{ width: 40, height: 40, borderRadius: 6, backgroundColor: "#fff" }} resizeMode="contain" />
                : <View style={{ width: 40, height: 40, borderRadius: 6, backgroundColor: C.linea, alignItems: "center", justifyContent: "center" }}><Ionicons name="cube-outline" size={20} color={C.gris} /></View>}
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: "800", color: C.texto }}>{p.marca}{p.modelo ? ` · ${p.modelo}` : ""}</Text>
                <Text style={{ color: C.gris, fontSize: 12.5 }}>{p.nombre || p.categoria}{p.precio_nombre ? ` · precio de «${p.precio_nombre}»` : " · sin precio en la tabla"}</Text>
              </View>
            </Pressable>
          ))}
        </View>
      ) : q.trim().length >= 2 ? <Text style={{ color: C.gris, fontSize: 12.5 }}>No está en el catálogo: elige el tipo abajo y escribe marca y modelo. Queda propuesto para el catálogo.</Text> : null}
    </View>
  );
}

/** La caja de la tienda aliada registra al cliente y todo lo que compró, y cobra según la tabulación de precios del superadmin:
 *  traslado, instalación o los dos, por artículo exacto. Lo que no tiene precio todavía queda «por definir». */
export default function NuevaOrden({ alCrear }: { alCrear?: (o: Orden) => void } = {}) {
  const nav = useNav();
  const embebido = useEmbebido();
  const { width } = useWindowDimensions();
  const dosColumnas = embebido && width >= 1150;
  const dias = proximosDias();
  const [c, setC] = useState({ nombre: "", documento: "", telefono: "", direccion: "", referencia: "", numero_factura: "" });
  const [zona, setZona] = useState("Central");
  const [inmueble, setInmueble] = useState<"" | "casa" | "edificio" | "oficina">("");
  const [arts, setArts] = useState<Art[]>([nuevoArt()]);
  // Lo que GOMO IA necesita para no equivocarse: piso, ascensor y acceso del camión. La foto del artículo ya no la toma la caja:
  // sale del producto del catálogo, que la carga el panel principal
  const [piso, setPiso] = useState("");
  const [ascensor, setAscensor] = useState<null | boolean>(null);
  const [acceso, setAcceso] = useState<"" | "si" | "no" | "limitado">("");
  const alto = inmueble === "edificio" || inmueble === "oficina";
  const [soloInst, setSoloInst] = useState(false);
  const [fecha, setFecha] = useState(dias[0].iso);
  const [franja, setFranja] = useState(FRANJAS[1]);
  const { inspeccion: costoInsp, items } = usePreciosCaja();
  const categorias = useMemo(() => [...new Set(items.map((i) => i.categoria))], [items]);
  const item = (a: Art) => items.find((x) => x.id === a.precio_id);
  const [metodos, setMetodos] = useState<{ id: string; texto: string }[]>([]);
  const [metodo, setMetodo] = useState<string | null>(null);
  const [ref, setRef] = useState("");
  const [terminos, setTerminos] = useState(false);
  const [inspeccion, setInspeccion] = useState(false);
  const [residuos, setResiduos] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);

  useEffect(() => {
    api<{ id: string; texto: string }[]>("/metodos-pago").then(setMetodos).catch(() => {});
  }, []);

  const aInstalar = arts.filter((a) => a.instalar);
  const servicioDe = (a: Art): ServicioArt => (soloInst ? "instalacion" : a.instalar ? "combo" : "traslado");
  const precioArt = (a: Art) => precioDe(item(a), servicioDe(a));
  const instalacion = arts.reduce((s, a) => s + (precioArt(a) ?? 0), 0);
  const conInsp = inspeccion && (aInstalar.length > 0 || soloInst);
  // Todo se cobra en caja, en el momento: la instalación y, si la pide, la inspección
  const total = instalacion + (conInsp ? costoInsp : 0);
  const { tasa } = useTasa();
  const [monedaGuardada, setMoneda] = useMonedaCaja();
  const moneda: Moneda = tasa?.bs_por_usd ? monedaGuardada : "USD";
  // la moneda sigue al método de pago, y el método se limpia si se cambia a la otra moneda
  const elegirMetodo = (id: string) => { setMetodo(id); setMoneda(monedaDe(id) as Moneda); };
  const cambiarMoneda = (mo: Moneda) => { setMoneda(mo); if (metodo && monedaDe(metodo) !== mo) setMetodo(null); };
  const cobroTexto = monedaDe(metodo) === "Bs" ? (aBs(total, tasa) !== null ? `Bs ${fmtBs(aBs(total, tasa)!)}` : "falta la tasa del día") : `USD ${fmtBs(total)}`;
  const porDefinir = arts.some((a) => precioArt(a) === null);
  const SERV_TXT: Record<ServicioArt, string> = { traslado: "Traslado", instalacion: "Instalación", combo: "Traslado + instalación" };
  const servicio = soloInst ? "Solo instalación" : aInstalar.length ? "Traslado e instalación" : "Traslado";
  const setArt = (i: number, k: keyof Art, v: any) => setArts(arts.map((a, j) => (j === i ? { ...a, [k]: v } : a)));

  async function crear() {
    setError(null); setCargando(true);
    try {
      const o = await api<Orden>("/ordenes", { body: {
        cliente_nombre: c.nombre, cliente_documento: c.documento, cliente_telefono: c.telefono, direccion: c.direccion, referencia: c.referencia, zona,
        articulos: arts.map((a) => ({ precio_id: a.precio_id, tipo: "otro", descripcion: a.descripcion, marca: a.marca, modelo: a.modelo, serial: a.serial,
          instalar: soloInst ? true : a.instalar, producto_id: a.producto_id ?? null })), solo_instalacion: soloInst,
        pago: total > 0 && metodo ? { metodo, referencia: ref } : null, numero_factura: c.numero_factura,
        fecha, franja, acepta_terminos: terminos, tipo_inmueble: inmueble, requiere_inspeccion: conInsp, retirar_residuos: residuos,
        piso: alto && piso !== "" ? Number(piso) : null, ascensor: alto ? ascensor : null, acceso_camion: soloInst ? "" : acceso,
      } });
      if (alCrear) { alCrear(o); return; }
      nav.back();
      nav.push("ordenCaja", { id: o.id });
    } catch (e: any) { setError(e.message); }
    setCargando(false);
  }

  // Lo que falta para generar la orden, en el orden del formulario (como el cuadro de alta del profesional en el panel)
  type Falta = { texto: string; sec: Sec };
  const faltan: Falta[] = [];
  if (!c.nombre.trim()) faltan.push({ texto: "Nombre y apellido del cliente", sec: "cliente" });
  if (!c.telefono.trim()) faltan.push({ texto: "Teléfono (WhatsApp) del cliente", sec: "cliente" });
  if (!c.direccion.trim()) faltan.push({ texto: "Dirección exacta", sec: "lugar" });
  if (!inmueble) faltan.push({ texto: "¿Dónde se instala? Casa, edificio u oficina", sec: "lugar" });
  if (alto && piso === "") faltan.push({ texto: "Piso del apartamento u oficina", sec: "lugar" });
  if (alto && ascensor === null) faltan.push({ texto: "Si hay ascensor que sirva", sec: "lugar" });
  if (!soloInst && !acceso) faltan.push({ texto: "Si el camión puede llegar hasta la puerta", sec: "lugar" });
  arts.forEach((a, i) => {
    if (a.cat === OTRO && !a.descripcion.trim()) faltan.push({ texto: `Artículo ${i + 1}: escribe qué es`, sec: "articulos" });
    else if (!a.precio_id && a.cat !== OTRO) faltan.push({ texto: `Artículo ${i + 1}: búscalo en el catálogo o elige su tipo`, sec: "articulos" });
  });
  if (total > 0 && !metodo) faltan.push({ texto: "Método de pago", sec: "pago" });
  if (!terminos) faltan.push({ texto: "Que el cliente acepte los términos del servicio", sec: "confirmar" });
  const listo = faltan.length === 0;
  const completo = (sec: Sec) => !faltan.some((f) => f.sec === sec);

  // Llevar al operador al bloque que falta: se desplaza hasta él (en la computadora) y lo resalta un momento
  const [resaltado, setResaltado] = useState<Sec | null>(null);
  function irA(sec: Sec) {
    setResaltado(sec);
    setTimeout(() => setResaltado((r) => (r === sec ? null : r)), 2200);
    if (typeof document !== "undefined") document.getElementById(`no-${sec}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  const bloque = (sec: Sec, n: number, titulo: string, hijos: React.ReactNode, derecha?: React.ReactNode) => (
    <Tarjeta style={[{ flex: 1 }, resaltado === sec ? { borderColor: C.naranja, borderWidth: 2 } : null]}>
      <View nativeID={`no-${sec}`} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 28 }}>
        <View style={{ width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: completo(sec) ? C.ok : C.limaSuave }}>
          {completo(sec) ? <Ionicons name="checkmark" size={16} color={C.blanco} /> : <Text style={{ fontWeight: "900", color: C.marino, fontSize: 13 }}>{n}</Text>}
        </View>
        <View style={{ flex: 1 }}><Seccion>{titulo}</Seccion></View>
        {derecha}
      </View>
      {hijos}
    </Tarjeta>
  );

  const bCliente = bloque("cliente", 1, "CLIENTE", <>
    <Campo etiqueta="Nombre y apellido" value={c.nombre} onChangeText={(v) => setC({ ...c, nombre: v })} />
    <Fila>
      <View style={{ flex: 1 }}><Campo etiqueta="Cédula o RIF (para la factura)" value={c.documento} onChangeText={(v) => setC({ ...c, documento: v.toUpperCase() })} placeholder="V-12345678" autoCapitalize="characters" /></View>
      <View style={{ flex: 1 }}><Campo etiqueta="Teléfono (WhatsApp)" value={c.telefono} onChangeText={(v) => setC({ ...c, telefono: v })} keyboardType="phone-pad" /></View>
    </Fila>
    <Campo etiqueta="N.º de factura de la tienda" value={c.numero_factura} onChangeText={(v) => setC({ ...c, numero_factura: v })} />
  </>);

  const bCita = bloque("cita", 2, "CITA", <>
    <Text style={{ fontSize: 13, fontWeight: "700", color: C.texto }}>Día</Text>
    <Fila wrap>{dias.map((d) => <Opcion key={d.iso} texto={d.texto} activo={fecha === d.iso} onPress={() => setFecha(d.iso)} />)}</Fila>
    <Text style={{ fontSize: 13, fontWeight: "700", color: C.texto }}>Hora</Text>
    <Fila wrap>{FRANJAS.map((f) => <Opcion key={f} texto={f.replace("-", " – ")} activo={franja === f} onPress={() => setFranja(f)} />)}</Fila>
  </>);

  const bLugar = bloque("lugar", 3, "DIRECCIÓN Y ACCESO", <>
    <Campo etiqueta="Dirección exacta" value={c.direccion} onChangeText={(v) => setC({ ...c, direccion: v })} />
    <Campo etiqueta="Punto de referencia" value={c.referencia} onChangeText={(v) => setC({ ...c, referencia: v })} />
    <Text style={{ fontSize: 13, fontWeight: "700", color: C.texto }}>Zona</Text>
    <Fila>{["Oeste", "Central", "Este"].map((z) => <Opcion key={z} texto={z} activo={zona === z} onPress={() => setZona(z)} />)}</Fila>
    <Text style={{ fontSize: 13, fontWeight: "700", color: C.texto }}>¿Dónde se instala?</Text>
    <Fila>
      {([["casa", "Casa", "home-outline"], ["edificio", "Edificio", "business-outline"], ["oficina", "Oficina", "briefcase-outline"]] as const).map(([k, t, ic]) => (
        <Pressable key={k} accessibilityRole="radio" accessibilityState={{ checked: inmueble === k }} onPress={() => setInmueble(k)}
          style={{ flex: 1, minHeight: 64, borderRadius: 14, borderWidth: 2, borderColor: inmueble === k ? C.marino : C.borde,
            backgroundColor: inmueble === k ? C.limaSuave : C.blanco, alignItems: "center", justifyContent: "center", gap: 2 }}>
          <Ionicons name={ic} size={22} color={C.marino} />
          <Text style={{ fontWeight: inmueble === k ? "900" : "700", color: C.marino, fontSize: 14 }}>{t}</Text>
        </Pressable>
      ))}
    </Fila>
    {alto ? (
      <Fila>
        <View style={{ flex: 1 }}><Campo etiqueta="Piso" value={piso} onChangeText={(v) => setPiso(v.replace(/\D/g, "").slice(0, 2))} keyboardType="number-pad" placeholder="Planta baja = 0" /></View>
        <View style={{ flex: 2, gap: 6 }}>
          <Text style={{ fontSize: 13, fontWeight: "700", color: C.texto }}>¿Hay ascensor que sirva?</Text>
          <Fila><Opcion texto="Sí" activo={ascensor === true} onPress={() => setAscensor(true)} />
            <Opcion texto="No" activo={ascensor === false} onPress={() => setAscensor(false)} /></Fila>
        </View>
      </Fila>
    ) : null}
    {!soloInst ? (
      <>
        <Text style={{ fontSize: 13, fontWeight: "700", color: C.texto }}>¿El camión puede llegar hasta la puerta?</Text>
        <Fila wrap>{([["si", "Sí"], ["limitado", "Con limitaciones"], ["no", "No"]] as const).map(([k, t]) => (
          <Opcion key={k} texto={t} activo={acceso === k} onPress={() => setAcceso(k)} />))}</Fila>
      </>
    ) : null}
    <Aviso tono="info" texto="Con la dirección exacta el sistema marca la casa en el mapa. El cliente la confirma en su app." />
  </>);

  const bArticulos = bloque("articulos", 4, `ARTÍCULOS (${arts.length})`, <>
    {soloInst ? <Aviso tono="info" texto="El cliente ya tiene los artículos en casa: no se retira nada en el almacén." /> : null}
    {arts.map((a, i) => (
      <View key={i} style={{ borderWidth: 1, borderColor: C.linea, borderRadius: 14, padding: 12, gap: 10 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <Text style={{ fontWeight: "800", color: C.texto }}>Artículo {i + 1}</Text>
          {arts.length > 1 ? <Pressable accessibilityLabel="Quitar artículo" onPress={() => setArts(arts.filter((_, j) => j !== i))} style={{ padding: 8 }}>
            <Ionicons name="trash-outline" size={20} color={C.error} /></Pressable> : null}
        </View>
        <BuscarProducto onElegir={(p) => {
          const it = items.find((x) => x.id === p.precio_id);
          setArts(arts.map((x, j) => (j === i ? { ...x, precio_id: it ? it.id : null, cat: it ? it.categoria : OTRO, descripcion: p.nombre || `${p.marca} ${p.modelo}`.trim(),
            marca: p.marca, modelo: p.modelo, producto: `${p.marca}${p.modelo ? " " + p.modelo : ""}`, producto_id: p.id, foto: p.foto || null } : x)));
        }} />
        {a.producto ? (a.foto ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: C.limaSuave, borderRadius: 10, padding: 8 }}>
            <Image source={{ uri: fileUrl(a.foto) ?? undefined }} style={{ width: 56, height: 56, borderRadius: 8, backgroundColor: "#fff" }} resizeMode="contain" accessibilityLabel={`Foto de ${a.producto}`} />
            <Text style={{ flex: 1, fontSize: 14, color: C.texto }}>Del catálogo: <Text style={{ fontWeight: "800" }}>{a.producto}</Text>{"\n"}<Text style={{ color: C.gris, fontSize: 12.5 }}>La orden lleva la foto del catálogo</Text></Text>
          </View>) : <Aviso tono="ok" texto={`Del catálogo: ${a.producto}`} />) : null}
        <Fila wrap>{[...categorias, OTRO].map((k) => <Opcion key={k} texto={k} activo={a.cat === k}
          onPress={() => setArts(arts.map((x, j) => (j === i ? { ...x, cat: k, precio_id: null, producto: undefined, producto_id: null, foto: null } : x)))} />)}</Fila>
        {a.cat && a.cat !== OTRO ? <Fila wrap>{items.filter((x) => x.categoria === a.cat).map((x) => (
          <Opcion key={x.id} texto={x.nombre} activo={a.precio_id === x.id} onPress={() => setArt(i, "precio_id", x.id)} />))}</Fila> : null}
        {a.cat === OTRO ? <Campo etiqueta="¿Qué es?" value={a.descripcion} onChangeText={(v) => setArt(i, "descripcion", v)} placeholder="Ej. juego de comedor 6 puestos" /> : null}
        {a.precio_id || a.cat === OTRO ? (
          <View style={{ flexDirection: "row", justifyContent: "space-between", backgroundColor: C.limaSuave, borderRadius: 10, padding: 10 }}>
            <Texto size={14}>{SERV_TXT[servicioDe(a)]}</Texto>
            <Texto negrita size={14}>{precioArt(a) !== null ? `USD ${fmtBs(precioArt(a)!)}` : "Precio por definir"}</Texto>
          </View>) : null}
        <Fila><View style={{ flex: 1 }}><Campo etiqueta="Marca" value={a.marca} onChangeText={(v) => setArt(i, "marca", v)} /></View>
          <View style={{ flex: 1 }}><Campo etiqueta="Modelo" value={a.modelo} onChangeText={(v) => setArt(i, "modelo", v)} /></View>
          <View style={{ flex: 1 }}><Campo etiqueta="Serial" value={a.serial} onChangeText={(v) => setArt(i, "serial", v)} /></View></Fila>
        {!soloInst ? (
          <Pressable onPress={() => setArt(i, "instalar", !a.instalar)} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 }}>
            <Ionicons name={a.instalar ? "checkbox" : "square-outline"} size={26} color={C.marino} />
            <Text style={{ flex: 1, fontSize: 15, color: C.texto }}>El cliente quiere instalación {precioDe(item(a), "combo") ? `(traslado + instalación USD ${fmtBs(precioDe(item(a), "combo")!)})` : "(precio por definir)"}</Text>
          </Pressable>
        ) : null}
      </View>
    ))}
    <Boton titulo="Agregar otro artículo" tipo="secundario" icono="add" onPress={() => setArts([...arts, nuevoArt()])} />
  </>, (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <Text style={{ fontSize: 13, color: C.gris }}>Solo instalación</Text>
      <Switch value={soloInst} onValueChange={setSoloInst} trackColor={{ true: C.marino }} />
    </View>
  ));

  const bPago = bloque("pago", 5, "PAGO EN CAJA", <>
    <MonedaToggle moneda={moneda} onCambiar={cambiarMoneda} tasa={tasa} />
    {instalacion > 0 ? <View><Texto>Servicio ({arts.filter((a) => precioArt(a) !== null).length} artículo(s), según la tabla de precios)</Texto><MontoDual usd={instalacion} tasa={tasa} moneda={moneda} /></View> : null}
    {porDefinir ? <Aviso tono="info" texto="Hay artículos con precio por definir en la tabla del superadmin: esos no se cobran por ahora." /> : null}
    {conInsp ? <View><Texto>Inspección</Texto><MontoDual usd={costoInsp} tasa={tasa} moneda={moneda} /></View> : null}
    {total > 0 ? (
      <>
        <Texto negrita size={14}>Total a cobrar</Texto>
        <MontoDual usd={total} tasa={tasa} size={24} negrita moneda={moneda} />
        {/* los nueve métodos siempre a la vista, en dos grupos; al elegir uno, la moneda del cobro cambia sola */}
        {(["Bs", "USD"] as const).map((mo) => (
          <View key={mo} style={{ gap: 6 }}>
            <Texto negrita size={13}>{mo === "Bs" ? "En bolívares" : "En dólares"}</Texto>
            <Fila wrap>{metodos.filter((m) => monedaDe(m.id) === mo).map((m) => <Opcion key={m.id} texto={m.texto} activo={metodo === m.id} onPress={() => elegirMetodo(m.id)} />)}</Fila>
          </View>
        ))}
        {metodo ? <Aviso tono="info" texto={`Se cobra en ${monedaDe(metodo) === "Bs" ? "bolívares" : "dólares"}: ${cobroTexto}`} /> : null}
        <Campo etiqueta="Referencia, lote o número de aprobación" value={ref} onChangeText={setRef} />
      </>
    ) : <Texto gris size={14}>Por ahora no hay nada que cobrar: elige los artículos con precio en la tabla.</Texto>}
  </>);

  const casilla = (marcado: boolean, cambiar: () => void, hijos: React.ReactNode) => (
    <Pressable onPress={cambiar} accessibilityRole="checkbox" accessibilityState={{ checked: marcado }} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 }}>
      <Ionicons name={marcado ? "checkbox" : "square-outline"} size={26} color={C.marino} />
      <Text style={{ flex: 1, fontSize: 15, color: C.texto }}>{hijos}</Text>
    </Pressable>
  );
  const bConfirmar = bloque("confirmar", 6, "CONFIRMAR Y GENERAR", <>
    {aInstalar.length || soloInst ? casilla(residuos, () => setResiduos(!residuos), <>Retirar residuos para reciclar (cajas, anime, plásticos) · <Text style={{ fontWeight: "800" }}>opcional</Text>: desmárcalo si el cliente guarda el empaque por la garantía</>) : null}
    {aInstalar.length || soloInst ? casilla(inspeccion, () => setInspeccion(!inspeccion), `El cliente pide inspección antes del retiro (el técnico visita y presupuesta materiales) · USD ${costoInsp.toFixed(2)}`) : null}
    {casilla(terminos, () => setTerminos(!terminos), "El cliente acepta los términos del servicio")}
    <LoQueFalta faltan={faltan} irA={irA} />
    <Aviso texto={error} />
  </>);

  const boton = total > 0 ? `Cobrar ${metodo ? cobroTexto : moneda === "Bs" && aBs(total, tasa) !== null ? `Bs ${fmtBs(aBs(total, tasa)!)}` : `USD ${fmtBs(total)}`} y generar QR` : "Generar orden y QR";
  const fila = (a: React.ReactNode, b: React.ReactNode) => <View style={{ flexDirection: "row", gap: 18, alignItems: "stretch" }}>{a}{b}</View>;
  return (
    <Pantalla titulo="Nueva orden" subtitulo={servicio}
      pie={
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          {!listo ? (
            <Pressable accessibilityRole="button" onPress={() => irA(faltan[0].sec)} style={{ flexDirection: "row", alignItems: "center", gap: 8, maxWidth: 380 }}>
              <View style={{ minWidth: 26, height: 26, borderRadius: 13, backgroundColor: C.naranja, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 }}>
                <Text style={{ color: C.blanco, fontWeight: "900", fontSize: 13 }}>{faltan.length}</Text></View>
              <Text style={{ color: C.texto, fontSize: 13.5, flexShrink: 1 }} numberOfLines={2}>
                <Text style={{ fontWeight: "800" }}>Falta{faltan.length > 1 ? "n" : ""}: </Text>{faltan[0].texto}{faltan.length > 1 ? ` y ${faltan.length - 1} más` : ""} <Text style={{ color: C.naranja, fontWeight: "800" }}>Completar ›</Text>
              </Text>
            </Pressable>
          ) : (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><Ionicons name="checkmark-circle" size={24} color={C.ok} />
              <Text style={{ color: C.ok, fontWeight: "800" }}>Todo listo</Text></View>
          )}
          <View style={{ flex: 1 }}><Boton titulo={boton} onPress={crear} cargando={cargando} deshabilitado={!listo} /></View>
        </View>
      }>
      {dosColumnas ? (
        <View style={{ gap: 18 }}>
          {fila(bCliente, bCita)}
          {fila(bLugar, bArticulos)}
          {fila(bPago, bConfirmar)}
        </View>
      ) : <>{bCliente}{bLugar}{bArticulos}{bCita}{bPago}{bConfirmar}</>}
    </Pantalla>
  );
}

type Sec = "cliente" | "cita" | "lugar" | "articulos" | "pago" | "confirmar";

/** Cuadro de lo que le falta al operador para generar la orden: cada cosa con «Completar», que lo lleva al bloque. */
function LoQueFalta({ faltan, irA }: { faltan: { texto: string; sec: Sec }[]; irA: (s: Sec) => void }) {
  if (!faltan.length) return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: C.okSuave, borderRadius: 14, padding: 14 }}>
      <Ionicons name="checkmark-circle" size={28} color={C.ok} />
      <View style={{ flex: 1 }}><Text style={{ fontWeight: "800", color: C.ok, fontSize: 15 }}>Todo listo para generar la orden</Text>
        <Text style={{ color: C.gris, fontSize: 13 }}>Revisa con el cliente los datos y el cobro antes de confirmar.</Text></View>
    </View>
  );
  return (
    <View style={{ borderRadius: 14, borderWidth: 1, borderColor: "#F5C7B4", backgroundColor: C.naranjaSuave, padding: 14, gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: C.naranja, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ color: C.blanco, fontWeight: "900", fontSize: 15 }}>{faltan.length}</Text></View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontWeight: "800", color: C.texto, fontSize: 15 }}>Para generar la orden te falta{faltan.length > 1 ? "n" : ""} {faltan.length} dato{faltan.length > 1 ? "s" : ""}</Text>
          <Text style={{ color: C.gris, fontSize: 12.5 }}>Toca «Completar» y te llevo a cada uno.</Text>
        </View>
      </View>
      {faltan.map((f, k) => (
        <View key={f.texto} style={{ flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: C.blanco, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 10 }}>
          <Text style={{ width: 18, color: C.naranja, fontWeight: "900" }}>{k + 1}</Text>
          <Text style={{ flex: 1, color: C.texto, fontSize: 14 }}>{f.texto}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={`Completar: ${f.texto}`} onPress={() => irA(f.sec)}
            style={({ hovered }: any) => ({ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, backgroundColor: hovered ? C.marino : C.fondo })}>
            {({ hovered }: any) => <Text style={{ fontWeight: "800", fontSize: 12.5, color: hovered ? C.blanco : C.marino }}>Completar ›</Text>}
          </Pressable>
        </View>
      ))}
    </View>
  );
}
