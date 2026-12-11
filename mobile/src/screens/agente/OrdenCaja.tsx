import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import { Image, Linking, Pressable, Text, View } from "react-native";

import { api, fileUrl } from "../../api";
import ConfirmarPin from "../../ConfirmarPin";
import type { Orden, Persona, QrCaja } from "../../types";
import { fmtBs, PagoServicio } from "../../components";
import { Aviso, Avatar, Boton, C, Cargando, Etiqueta, type Icono, Pantalla, QR, Seccion, Tarjeta, Texto, tonoEstado } from "../../ui";

/** El QR de la caja para el cliente con su código de 6 caracteres debajo (si la cámara no lo lee, lo escribe). */
export function QrParaCliente({ qr, size = 190, enFila, children }: { qr: QrCaja | null | undefined; size?: number; enFila?: boolean; children?: React.ReactNode }) {
  return (
    <Tarjeta style={[{ alignItems: "center", gap: 8 }, enFila ? { flexGrow: 1, flexBasis: 280 } : null]}>
      <Seccion>QR DE LA TIENDA</Seccion>
      {qr ? (
        <>
          <QR valor={qr.contenido} size={size} />
          <Text style={{ fontSize: 13, color: C.gris }}>Código si la cámara no lo lee</Text>
          <Text selectable style={{ fontSize: 28, fontWeight: "900", letterSpacing: 4, color: C.marino }}>{qr.codigo_manual}</Text>
          <Text style={{ fontSize: 13, color: C.gris, textAlign: "center" }}>Es el QR de la caja ({qr.nombre}). El cliente lo escanea con el botón naranja de su app para aprobar su orden, y el profesional, para retirar.</Text>
        </>
      ) : <Aviso texto="Esta tienda todavía no tiene QR. Pide al administrador que lo cree en el panel › QR de las tiendas." />}
      {children}
    </Tarjeta>
  );
}

const fechaLarga = (iso?: string | null) => (iso ? new Date(iso).toLocaleString("es-VE", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "");
const diaCita = (f: string) => { const d = new Date(f + "T12:00:00"); return isNaN(+d) ? f : d.toLocaleDateString("es-VE", { weekday: "long", day: "numeric", month: "long" }); };
const usd = (v?: string | null) => `USD ${fmtBs(Number(v || 0))}`;

/** Una línea «etiqueta: valor» de las fichas. No se muestra si no hay valor. */
function Dato({ k, v, icono, fuerte }: { k: string; v?: React.ReactNode; icono?: Icono; fuerte?: boolean }) {
  if (v === undefined || v === null || v === "") return null;
  return (
    <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-start", paddingVertical: 5, borderBottomWidth: 1, borderBottomColor: C.linea }}>
      {icono ? <Ionicons name={icono} size={16} color={C.gris} style={{ marginTop: 1 }} /> : null}
      <Text style={{ width: 128, color: C.gris, fontSize: 13.5 }}>{k}</Text>
      <Text selectable style={{ flex: 1, color: C.texto, fontSize: 14, fontWeight: fuerte ? "800" : "600" }}>{v}</Text>
    </View>
  );
}

function Ficha({ titulo, icono, children, ancho = 320 }: { titulo: string; icono: Icono; children: React.ReactNode; ancho?: number }) {
  return (
    <Tarjeta style={{ flexGrow: 1, flexBasis: ancho, gap: 4 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 }}>
        <View style={{ width: 30, height: 30, borderRadius: 9, backgroundColor: C.limaSuave, alignItems: "center", justifyContent: "center" }}>
          <Ionicons name={icono} size={17} color={C.marino} />
        </View>
        <Seccion>{titulo}</Seccion>
      </View>
      {children}
    </Tarjeta>
  );
}

function Profesional({ p, papel }: { p: Persona; papel: string }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6 }}>
      <Avatar nombre={p.nombre} foto={p.foto} size={44} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontWeight: "800", color: C.texto }}>{p.nombre}</Text>
        <Text style={{ color: C.gris, fontSize: 12.5 }}>{papel}{p.grupo ? ` · Grupo ${p.grupo}` : ""}{p.calificacion ? ` · ★ ${p.calificacion.toFixed(1)}` : ""}</Text>
      </View>
    </View>
  );
}

/** Avance de la orden: los pasos hechos en verde, el actual resaltado, con su hora. */
function Avance({ o }: { o: Orden }) {
  if (o.estado === "cancelado") return <Aviso texto="Esta orden fue cancelada." />;
  const pasos = o.linea_de_tiempo.filter((p) => p.estado !== "cancelado");
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
      {pasos.map((p, i) => (
        <View key={p.estado} style={{ flexGrow: 1, flexBasis: 80, gap: 4 }}>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: p.hecho ? (p.actual ? C.lima : C.ok) : C.linea }} />
          <Text style={{ fontSize: 12.5, fontWeight: p.actual ? "900" : "700", color: p.hecho ? C.texto : C.gris }}>{i + 1}. {p.texto}</Text>
          {p.fecha ? <Text style={{ fontSize: 11.5, color: C.gris }}>{fechaLarga(p.fecha)}</Text> : null}
        </View>
      ))}
    </View>
  );
}

/** Detalle completo de la orden en caja: estado y avance, el QR para el cliente y el de retiro, cliente y dirección, artículos con su
 *  foto del catálogo, cita, cobro, cuadrilla, la revisión de GOMO IA y el historial. */
export default function OrdenCaja({ id }: { id: number }) {
  const [o, setO] = useState<Orden | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [historial, setHistorial] = useState(false);
  const [verFoto, setVerFoto] = useState(false);
  const cargar = () => api<Orden>(`/ordenes/${id}`).then(setO).catch((e) => setError(e.message));
  useEffect(() => { cargar(); }, [id]);

  async function habilitar() {
    setError(null);
    try { setO(await api<Orden>(`/ordenes/${id}/habilitar-cliente`, { body: {} })); } catch (e: any) { setError(e.message); }
  }
  const esc = o?.escaneo_cliente;
  const hora = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleTimeString("es-VE", { hour: "numeric", minute: "2-digit" }) : "");
  const fecha = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("es-VE", { weekday: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");
  // mientras espera al cliente, se actualiza sola para ver si la aprobó o la rechazó
  useEffect(() => { if (!esc?.habilitada) return; const t = setInterval(cargar, 5000); return () => clearInterval(t); }, [esc?.habilitada]);

  async function cancelar() {
    try { setO(await api<Orden>(`/ordenes/${id}/cancelar`, { body: { motivo: "Cancelada en caja" } })); } catch (e: any) { setError(e.message); }
  }

  if (!o) return <Pantalla titulo="Orden">{error ? <Aviso texto={error} /> : <Cargando />}</Pantalla>;
  const cl = o.cliente, pago = o.pago_instalacion;
  const alto = cl.tipo_inmueble === "edificio" || cl.tipo_inmueble === "oficina";
  const totalCobrado = Number(pago.monto || 0) + Number(pago.inspeccion || 0);
  const pin = cl.ubicacion_confirmada ? "Confirmado ✓" : cl.ubicacion_fuente === "sector" ? "Aproximado (centro del sector)" : cl.lat != null ? "Sacado de la dirección, falta confirmarlo" : "Sin pin";
  const cerrada = ["completado", "cancelado"].includes(o.estado);
  return (
    <Pantalla titulo={o.codigo} subtitulo={o.tipo_servicio_texto}>
      {/* Encabezado: estado, quién la creó y el avance */}
      <Tarjeta style={{ gap: 12 }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
          <Etiqueta texto={o.estado_texto} tono={tonoEstado(o.estado)} />
          <Etiqueta texto={o.tipo_servicio_texto} tono="lima" />
          {o.requiere_dos ? <Etiqueta texto="Van 2 personas" tono="alerta" /> : null}
          {pago.pagado ? <Etiqueta texto={`Cobrado ${usd(String(totalCobrado))}`} tono="ok" /> : null}
        </View>
        <Text style={{ color: C.gris, fontSize: 13 }}>
          Creada {fechaLarga(o.creado)}{o.creado_por ? ` por ${o.creado_por}` : ""} · {o.tienda.nombre}{o.compra?.numero_factura ? ` · Factura N.º ${o.compra.numero_factura}` : ""}
        </Text>
        <Avance o={o} />
        {o.llegada?.eta_texto && !cerrada ? <Aviso tono="info" texto={`Llegada estimada: ${o.llegada.eta_texto}`} /> : null}
      </Tarjeta>

      {o.cerebro?.revision.length ? (
        <Tarjeta style={{ gap: 6 }}>
          <Seccion>REVISIÓN DE GOMO IA</Seccion>
          {o.cerebro.revision.map((a) => <Aviso key={a.clave} tono={a.nivel === "falta" ? undefined : "info"} texto={a.texto} />)}
        </Tarjeta>
      ) : null}

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14 }}>
        <QrParaCliente qr={o.qr_cliente} enFila>
          {esc?.escaneada_en ? <Aviso tono="ok" texto={`El cliente aprobó la orden en su app a las ${hora(esc.escaneada_en)}.`} />
            : esc?.rechazada_en ? <Aviso texto={`El cliente la rechazó a las ${hora(esc.rechazada_en)}: «${esc.motivo_rechazo}». Corrige lo que indica y pídele que escanee de nuevo.`} />
            : esc?.habilitada ? <Aviso tono="info" texto={`Esperando al cliente: si su teléfono o su cédula son los de esta orden, la verá en su app para aprobarla o rechazarla (hasta el ${fecha(esc.vence)}).`} />
            : !cerrada ? <Aviso tono="info" texto="Pasaron más de 48 horas desde que se creó: habilítala para que el cliente la pueda escanear." /> : null}
          {!esc?.escaneada_en && !esc?.habilitada && !cerrada
            ? <Boton titulo="Habilitar 30 minutos" tipo="lima" icono="qr-code" onPress={habilitar} /> : null}
        </QrParaCliente>
        {/* El retiro es con el QR de la tienda (el de la izquierda) y el OK de la caja. El «QR de retiro en almacén» de cada orden
            está en papelera: src/papelera/QrRetiroOrden.tsx */}
        <Tarjeta style={{ flexGrow: 1, flexBasis: 280, gap: 8 }}>
          <Seccion>RETIRO EN TIENDA</Seccion>
          {o.con_retiro_en_tienda ? (<>
            <Texto size={14}>El profesional asignado escanea el <Text style={{ fontWeight: "800" }}>mismo QR de la tienda</Text>. A la caja le llega el aviso «Técnico en caja para retirar» con sus datos y lo que va a llevar: revísalo y autoriza con OK.</Texto>
            {o.retirado_en ? <Aviso tono="ok" texto={`Retirado ${fechaLarga(o.retirado_en)}.`} /> : <Aviso tono="info" texto="Todavía no lo han retirado." />}
          </>) : <Texto gris size={13}>Solo instalación: no hay retiro en la tienda.</Texto>}
        </Tarjeta>
      </View>
      <ConfirmarPin o={o} onListo={cargar} quien="caja" />

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14 }}>
        <Ficha titulo="CLIENTE" icono="person-outline">
          <Dato k="Nombre" v={cl.nombre} fuerte />
          <Dato k="Cédula o RIF" v={cl.documento} />
          <Dato k="Teléfono" v={cl.telefono ? (
            <Text onPress={() => Linking.openURL(`tel:${cl.telefono}`)} style={{ color: C.marino, textDecorationLine: "underline" }}>{cl.telefono}</Text>) : null} />
          <Dato k="Escaneó el QR" v={esc?.escaneada_en ? `Sí, ${fechaLarga(esc.escaneada_en)}` : "Todavía no"} />
        </Ficha>
        <Ficha titulo="DIRECCIÓN DEL SERVICIO" icono="home-outline">
          <Dato k="Dirección" v={cl.direccion} />
          <Dato k="Referencia" v={cl.referencia} />
          <Dato k="Zona" v={cl.zona} />
          <Dato k="Inmueble" v={cl.tipo_inmueble_texto} />
          {alto ? <Dato k="Piso" v={cl.piso != null ? String(cl.piso) : "Falta"} /> : null}
          {alto ? <Dato k="Ascensor" v={cl.ascensor == null ? "Falta" : cl.ascensor ? "Sí" : "No"} /> : null}
          <Dato k="Acceso del camión" v={cl.acceso_camion_texto} />
          <Dato k="Pin en el mapa" v={pin} />
        </Ficha>
      </View>

      <View style={{ flexDirection: "row" }}>
      <Ficha titulo={`ARTÍCULOS (${o.articulos.length})`} icono="cube-outline" ancho={600}>
        {o.foto_articulo ? (
          <Pressable onPress={() => setVerFoto(!verFoto)} accessibilityRole="button" accessibilityLabel="Ver la foto del artículo"
            style={{ flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: "#F7F9FC", borderRadius: 12, padding: 8, marginBottom: 6 }}>
            <Image source={{ uri: fileUrl(o.foto_articulo) ?? undefined }} style={{ width: verFoto ? 220 : 64, height: verFoto ? 220 : 64, borderRadius: 10, backgroundColor: "#fff" }} resizeMode="contain" />
            <Text style={{ flex: 1, color: C.gris, fontSize: 12.5 }}>Foto del catálogo{verFoto ? "" : " · tócala para verla grande"}</Text>
          </Pressable>
        ) : null}
        {o.articulos.map((a, i) => (
          <View key={a.id} style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, paddingVertical: 10, borderTopWidth: i ? 1 : 0, borderTopColor: C.linea }}>
            <View style={{ flex: 1, minWidth: 220, gap: 2 }}>
              <Text style={{ fontWeight: "800", color: C.texto, fontSize: 15 }}>{a.nombre}</Text>
              <Text style={{ color: C.gris, fontSize: 13 }}>
                {[a.tipo_texto, a.marca, a.modelo && `Modelo ${a.modelo}`, a.serial && `Serial ${a.serial}`, a.garantia && `Garantía ${a.garantia}`].filter(Boolean).join(" · ")}
              </Text>
              <View style={{ flexDirection: "row", gap: 6, marginTop: 4, flexWrap: "wrap" }}>
                <Etiqueta texto={a.servicio_texto || (a.instalar ? "Con instalación" : "Traslado")} tono="neutro" />
                <Etiqueta texto={a.estado} tono={a.estado === "Cancelado" ? "error" : /Instalado|Entregado$/.test(a.estado) ? "ok" : "neutro"} />
              </View>
            </View>
            <Text style={{ fontWeight: "900", color: a.precio_por_definir ? C.alerta : C.texto, fontSize: 15 }}>
              {a.precio_por_definir ? "Precio por definir" : Number(a.precio || a.precio_instalacion) > 0 ? usd(a.precio || a.precio_instalacion) : "—"}
            </Text>
          </View>
        ))}
      </Ficha>
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14 }}>
        <Ficha titulo="CITA" icono="calendar-outline">
          <Dato k="Día" v={diaCita(o.fecha)} fuerte />
          <Dato k="Franja" v={o.franja} />
          <Dato k="Inspección" v={o.inspeccion.requerida ? `Sí · ${o.inspeccion.fecha ? diaCita(o.inspeccion.fecha) : ""} ${o.inspeccion.franja}`.trim() : "No"} />
          <Dato k="Empaque" v={o.residuos.aplica ? (o.residuos.retirar ? "Lo retira la cuadrilla" : "El cliente se lo queda") : "No aplica (traslado)"} />
          {o.reprogramar.limite && !cerrada ? <Dato k="Reprogramar" v={o.reprogramar.puede ? `Hasta ${fechaLarga(o.reprogramar.limite)}` : o.reprogramar.motivo} /> : null}
        </Ficha>
        <Ficha titulo="COBRO EN CAJA" icono="cash-outline">
          {pago.pagado ? <PagoServicio pago={pago as any} titulo="COBRADO" donde="pagado en la tienda" /> : null}
          <Dato k="Servicio" v={Number(pago.monto) > 0 ? usd(pago.monto) : pago.precio_por_definir ? "Por definir" : "No aplica"} />
          {Number(pago.inspeccion) > 0 ? <Dato k="Inspección" v={usd(pago.inspeccion)} /> : null}
          {pago.pagado ? <Dato k="Total" v={usd(String(totalCobrado))} fuerte /> : null}
          <Dato k="Cobrado por" v={o.cobrado_por} />
          <Dato k="Cuándo" v={fechaLarga(pago.pagado_en)} />
          {pago.precio_por_definir ? <Aviso tono="info" texto="Hay artículos sin precio en la tabla: esa parte no se cobró en caja." /> : null}
          {o.penalidad ? <Dato k="Penalidad" v={`${o.penalidad.por_definir ? "Por definir" : usd(o.penalidad.monto)} · ${o.penalidad.motivo}`} /> : null}
          {o.propina?.dada ? <Dato k="Propina" v={usd(o.propina.monto)} /> : null}
        </Ficha>
        <Ficha titulo="CUADRILLA" icono="people-outline">
          {o.tecnico ? <Profesional p={o.tecnico} papel={o.instalador ? "Traslado" : "Técnico a cargo"} />
            : o.cerebro?.sugerido ? <Aviso tono="info" texto={`GOMO IA sugiere a ${o.cerebro.sugerido.nombre}: el centro de control lo está aprobando.`} />
            : !cerrada ? <Aviso texto="Sin técnico de guardia disponible: el supervisor ya fue avisado." /> : <Texto gris>Sin cuadrilla.</Texto>}
          {o.instalador ? <Profesional p={o.instalador} papel="Instalación" /> : null}
          {o.ayudantes.map((a) => <Profesional key={a.nombre} p={a} papel="Ayudante" />)}
          {o.calificacion ? <Dato k="Calificación" v={`${"★".repeat(o.calificacion)}${o.comentario ? ` · «${o.comentario}»` : ""}`} /> : null}
          {o.completado_en ? <Dato k="Terminado" v={fechaLarga(o.completado_en)} /> : null}
        </Ficha>
      </View>

      {o.presupuesto ? (
        <View style={{ flexDirection: "row" }}><Ficha titulo="PRESUPUESTO DEL TÉCNICO" icono="document-text-outline" ancho={600}>
          <Dato k="Estado" v={o.presupuesto.estado_texto || o.presupuesto.estado} />
          <Dato k="Total" v={o.presupuesto.total ? usd(o.presupuesto.total) : null} />
        </Ficha></View>
      ) : null}

      {o.eventos?.length ? (
        <Tarjeta style={{ gap: 6 }}>
          <Pressable onPress={() => setHistorial(!historial)} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Ionicons name="time-outline" size={18} color={C.marino} />
            <Seccion>HISTORIAL ({o.eventos.length})</Seccion>
            <View style={{ flex: 1 }} />
            <Ionicons name={historial ? "chevron-up" : "chevron-down"} size={18} color={C.gris} />
          </Pressable>
          {historial ? [...o.eventos].reverse().map((e, i) => (
            <View key={i} style={{ flexDirection: "row", gap: 10, paddingVertical: 6, borderTopWidth: 1, borderTopColor: C.linea }}>
              <Text style={{ width: 130, color: C.gris, fontSize: 12.5 }}>{fechaLarga(e.fecha)}</Text>
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: "800", color: C.texto, fontSize: 13.5 }}>{e.texto || e.estado}</Text>
                {e.nota ? <Text style={{ color: C.gris, fontSize: 12.5 }}>{e.nota}</Text> : null}
              </View>
            </View>
          )) : null}
        </Tarjeta>
      ) : null}

      <Aviso texto={error} />
      {["solicitud_enviada", "tecnico_asignado", "cita_confirmada"].includes(o.estado) ? <Boton titulo="Cancelar orden" tipo="peligro" onPress={cancelar} /> : null}
    </Pantalla>
  );
}
