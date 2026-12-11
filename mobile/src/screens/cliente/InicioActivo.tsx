// Inicio del cliente con estilo iPhone: 3 accesos, mapa del pedido, tipo de servicio,
// seguimiento plegable con chat, mensajes de AHA HOME, banners de aliados y menú flotante.
import { Ionicons } from "@expo/vector-icons";
import { abrirBandeja } from "../../avisosBus";
import React, { useEffect, useState } from "react";
import { Image, Linking, Platform, Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, fileUrl } from "../../api";
import { Calendario, Camion, Equipos, Soporte } from "../../ilustraciones";
import ConfirmarPin from "../../ConfirmarPin";
import MapaReal, { type PuntoMapa, type RutaMapa } from "../../MapaReal";
import { HamburguesaCliente, MenuFlotanteCliente } from "../../menus";
import { useNav } from "../../nav";
import { useSession } from "../../session";
import type { Orden } from "../../types";
import { Avatar, C, fondoVidrio, Logo, sombraSuave, useAvisos } from "../../ui";
import { AvisoPanel } from "../../AvisoPanel";
import { AvisoCorreo } from "./AvisoCorreo";
import { CarruselAha, CarruselAliados, useBanners } from "../../banners";
import { useInterfaz } from "../../interfaz";
import { DecoracionTema, SaludoTema } from "../../temporada";

const vidrio = { backgroundColor: fondoVidrio(0.82), borderWidth: 1, borderColor: "rgba(255,255,255,0.95)",
  ...sombraSuave(0.09, 14, 8) } as const;

const CORTO: Record<string, string> = { tecnico_asignado: "Técnico asignado", cita_confirmada: "Cita confirmada", en_ruta: "En camino",
  en_progreso: "En tu casa", completado: "Completado" };
const hora = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("es-VE", { hour: "2-digit", minute: "2-digit" }) : "—");

const DESCRIPCION: Record<string, string> = {
  traslado: "Retiramos tu compra en la tienda y te la llevamos a casa en su caja, tal como sale de la tienda.",
  instalacion: "Vamos a tu casa e instalamos tu equipo, y nos llevamos las cajas, el anime y los plásticos.",
  traslado_instalacion: "Retiramos tu compra en la tienda, la llevamos a tu casa, la desembalamos, la instalamos y nos llevamos las cajas.",
};

function Mapa({ o }: { o: Orden }) {
  // Siempre el mapa real de OpenStreetMap: la estrella es la tienda donde compró; el pin verde, su casa; el camión, la cuadrilla.
  const estado = o.estado === "en_ruta" ? "En camino a tu casa" : o.estado === "en_progreso" ? "La cuadrilla está en tu casa"
    : o.estado === "completado" ? "Servicio completado" : o.con_retiro_en_tienda ? `Por retirar · ${o.franja.replace("-", " – ")}` : `Cita · ${o.franja.replace("-", " – ")}`;
  const t = o.tienda, cl = o.cliente;
  const tienda: [number, number] | null = t.lat && t.lng ? [t.lat, t.lng] : null;
  const casa: [number, number] | null = cl.lat && cl.lng ? [cl.lat, cl.lng] : null;
  // la cuadrilla: su GPS en vivo; si todavía no hay señal, en la tienda (va en camino) o en la casa (ya llegó)
  const camion: [number, number] | null = o.tecnico_gps ? [o.tecnico_gps.lat, o.tecnico_gps.lng]
    : o.estado === "en_progreso" || o.estado === "completado" ? casa : o.estado === "en_ruta" ? tienda : null;
  const puntos: PuntoMapa[] = [
    ...(tienda ? [{ lat: tienda[0], lng: tienda[1], tipo: "tienda" as const, titulo: `★ ${t.nombre}`, detalle: "Donde compraste", destacado: true }] : []),
    ...(casa ? [{ lat: casa[0], lng: casa[1], tipo: "casa" as const, titulo: "Tu casa", detalle: cl.direccion }] : []),
    ...(camion ? [{ lat: camion[0], lng: camion[1], tipo: "camion" as const, titulo: "Tu cuadrilla" }] : []),
  ];
  const rutas: RutaMapa[] = tienda && casa ? [{ desde: tienda, hasta: casa }] : [];
  if (tienda && camion && o.estado === "en_ruta") rutas.push({ desde: tienda, hasta: camion, hecho: true });
  function verMapa() {
    const destino = o.cliente.lat && o.cliente.lng ? `${o.cliente.lat},${o.cliente.lng}` : `${o.cliente.direccion}, Caracas`;
    const origen = `${o.tienda.direccion || o.tienda.nombre}, Caracas`;
    Linking.openURL(Platform.OS === "ios" ? `maps://?saddr=${encodeURIComponent(origen)}&daddr=${encodeURIComponent(destino)}`
      : `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origen)}&destination=${encodeURIComponent(destino)}`);
  }
  return (
    <View style={{ borderRadius: 24, overflow: "hidden", ...vidrio }}>
      {/* sin coordenadas todavía, el mapa se centra en Caracas hasta que se confirme la ubicación de la casa */}
      <MapaReal alto={220} interactivo={false} puntos={puntos} rutas={rutas} />
      {!casa ? (
        <View style={{ position: "absolute", left: 10, top: 10, backgroundColor: "rgba(255,255,255,0.92)", borderRadius: 10, paddingHorizontal: 8, paddingVertical: 4 }}>
          <Text style={{ fontSize: 12, fontWeight: "800", color: C.texto }}>Ubicación de tu casa por confirmar</Text>
        </View>
      ) : null}
      <Pressable accessibilityRole="button" accessibilityLabel="Ver la ruta en el mapa" onPress={verMapa}
        style={{ position: "absolute", left: 10, right: 10, bottom: 10, height: 40, borderRadius: 20, backgroundColor: "rgba(255,255,255,0.94)",
          flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14 }}>
        <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: C.naranja }} />
        <Text style={{ flex: 1, fontSize: 13.5, color: C.texto, fontWeight: "600" }} numberOfLines={1}>{estado}</Text>
        <Text style={{ fontWeight: "800", color: C.marino }}>Ver mapa ›</Text>
      </Pressable>
    </View>
  );
}

function TuServicio({ o }: { o: Orden }) {
  const tipos: [string, string][] = [["traslado", "Traslado"], ["instalacion", "Instalación"], ["traslado_instalacion", "Traslado e instalación"]];
  return (
    <View style={{ borderRadius: 22, padding: 14, gap: 8, ...vidrio }}>
      <Text style={{ fontWeight: "900", fontSize: 15, color: C.texto }}>Tu servicio</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {tipos.map(([k, t]) => {
          const on = o.tipo_servicio === k;
          return (
            <Text key={k} style={{ fontSize: 12.5, fontWeight: "700", paddingHorizontal: 10, paddingVertical: 5, borderRadius: 14, overflow: "hidden",
              backgroundColor: on ? C.marino : "#EEF2F7", color: on ? C.lima : C.gris }}>{on ? "✓ " : ""}{t}</Text>
          );
        })}
        <Text style={{ fontSize: 12.5, fontWeight: "700", paddingHorizontal: 10, paddingVertical: 5, borderRadius: 14, overflow: "hidden",
          backgroundColor: o.inspeccion.requerida ? C.naranjaSuave : "#EEF2F7", color: o.inspeccion.requerida ? C.naranja : C.gris }}>
          {o.inspeccion.requerida ? "+ Inspección" : "Inspección"}
        </Text>
      </View>
      <Text style={{ fontSize: 13.5, color: C.gris, lineHeight: 19 }}>
        {DESCRIPCION[o.tipo_servicio]}{o.inspeccion.requerida ? " Antes, el técnico inspecciona y te da el presupuesto." : ""}
      </Text>
    </View>
  );
}

function Seguimiento({ o, chatNuevos }: { o: Orden; chatNuevos: number }) {
  const nav = useNav();
  const [abierto, setAbierto] = useState(false);
  const visible = ["en_ruta", "en_progreso", "completado"].includes(o.estado);
  const nombreTec = visible && o.tecnico ? o.tecnico.nombre : "Tu técnico";
  const ev = Object.fromEntries(o.linea_de_tiempo.map((p) => [p.estado, p]));
  const pasos = [
    { k: "tecnico_asignado", t: "Técnico asignado", d: visible && o.tecnico ? `${o.tecnico.nombre}${o.ayudantes[0] ? " + " + o.ayudantes[0].nombre.split(" ")[0] : ""}` : "Verás su foto cuando salga con tu pedido" },
    { k: "cita_confirmada", t: "Cita confirmada", d: `${o.fecha} · ${o.franja.replace("-", " – ")}` },
    { k: "en_ruta", t: o.con_retiro_en_tienda ? "Retiró tu compra · en camino" : "En camino",
      d: (o.con_retiro_en_tienda ? `${o.tienda.nombre} · QR validado` : "Va hacia tu casa") + (o.estado === "en_ruta" && o.llegada?.eta_texto ? ` · llega aprox. a las ${o.llegada.eta_texto}` : "") },
    { k: "en_progreso", t: "Llegó a tu casa", d: o.tipo_servicio === "traslado" ? "Entrega en su caja" : "Instalación y retiro de cajas" },
    { k: "completado", t: "Servicio completado", d: "Fotos de evidencia cargadas" },
  ];
  const actual = pasos.filter((p) => ev[p.k]?.hecho).pop();
  return (
    <View style={{ borderRadius: 24, padding: 14, gap: 10, ...vidrio }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: abierto }} onPress={() => setAbierto(!abierto)}
        style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Camion size={64} />
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 16.5, fontWeight: "800", color: C.texto }}>Seguimiento del servicio</Text>
          <Text style={{ fontSize: 12.5, color: C.gris }}>{o.codigo} · {o.fecha} {o.franja.replace("-", " – ")}</Text>
        </View>
        <View style={{ width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: abierto ? C.marino : "#EEF2F7" }}>
          <Ionicons name={abierto ? "chevron-up" : "chevron-down"} size={20} color={abierto ? C.lima : C.marino} />
        </View>
      </Pressable>
      {o.estado === "en_ruta" && o.llegada?.eta_texto ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: C.limaSuave, borderRadius: 14, padding: 10 }}>
          <Ionicons name="time-outline" size={20} color={C.marino} />
          <Text style={{ flex: 1, fontSize: 14.5, fontWeight: "800", color: C.texto }}>Llega aprox. a las {o.llegada.eta_texto}</Text>
        </View>
      ) : null}
      {!abierto ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: C.fondo, borderRadius: 14, padding: 8 }}>
          <Avatar nombre={nombreTec} foto={visible ? o.tecnico?.foto : null} size={30} />
          <Text style={{ flex: 1, fontSize: 13, color: C.gris }} numberOfLines={2}>
            <Text style={{ fontWeight: "800", color: C.texto }}>{nombreTec.split(" ")[0]}{visible && o.tecnico ? ` ${nombreTec.split(" ")[1]?.[0] ?? ""}.` : ""}</Text>
            {ev.en_ruta?.hecho && o.con_retiro_en_tienda ? ` · Retiró ${hora(ev.en_ruta.fecha)}` : ""}
            {" · "}<Text style={{ fontWeight: "800", color: C.naranja }}>{CORTO[actual?.k ?? ""] ?? o.estado_texto}</Text>
          </Text>
          <BotonChat id={o.id} n={chatNuevos} chico />
        </View>
      ) : (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: C.fondo, borderRadius: 16, padding: 10 }}>
            <Avatar nombre={nombreTec} foto={visible ? o.tecnico?.foto : null} size={46} borde={C.lima} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: "800", fontSize: 15, color: C.texto }}>{nombreTec}</Text>
              <Text style={{ fontSize: 12.5, color: C.gris }}>
                Técnico asignado{o.tecnico?.calificacion != null ? ` · ★ ${o.tecnico.calificacion.toFixed(1)}` : ""}
                {visible && o.ayudantes[0] ? ` · Ayudante: ${o.ayudantes[0].nombre}` : ""}
              </Text>
            </View>
            <BotonChat id={o.id} n={chatNuevos} />
          </View>
          {pasos.map((p, i) => {
            const hecho = !!ev[p.k]?.hecho;
            return (
              <View key={p.k} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                <View style={{ alignItems: "center" }}>
                  <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: hecho ? C.ok : C.linea, alignItems: "center", justifyContent: "center" }}>
                    {hecho ? <Ionicons name="checkmark" size={15} color={C.blanco} /> : null}
                  </View>
                  {i < pasos.length - 1 ? <View style={{ width: 2, height: 16, backgroundColor: hecho ? C.ok : C.linea }} /> : null}
                </View>
                <View style={{ flex: 1, marginTop: i < pasos.length - 1 ? -16 : 0 }}>
                  <Text style={{ fontSize: 14, fontWeight: "800", color: hecho ? C.texto : C.gris }}>{p.t}</Text>
                  <Text style={{ fontSize: 12, color: C.gris }}>{p.d}</Text>
                </View>
                <Text style={{ fontSize: 12.5, fontWeight: "800", color: C.marino, marginTop: i < pasos.length - 1 ? -16 : 0 }}>{hecho ? hora(ev[p.k].fecha) : "—"}</Text>
              </View>
            );
          })}
          <Pressable accessibilityRole="button" onPress={() => nav.push("rastreo", { id: o.id })} style={{ alignSelf: "center", minHeight: 40, justifyContent: "center" }}>
            <Text style={{ color: C.marino, fontWeight: "800" }}>Ver todo el detalle ›</Text>
          </Pressable>
        </>
      )}
    </View>
  );
}

/** Ícono rojo de chat con el número de mensajes nuevos. */
export function BotonChat({ id, n, chico }: { id: number; n: number; chico?: boolean }) {
  const nav = useNav();
  const s = chico ? 34 : 42;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Chat con el técnico${n ? `, ${n} mensajes nuevos` : ""}`} onPress={() => nav.push("chat", { id })}
      style={{ width: s, height: s, borderRadius: s / 2, backgroundColor: "#D92D20", alignItems: "center", justifyContent: "center",
        shadowColor: "#D92D20", shadowOpacity: 0.35, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 3 }}>
      <Ionicons name="chatbubble-ellipses" size={chico ? 17 : 21} color={C.blanco} />
      {n > 0 ? (
        <View style={{ position: "absolute", top: -4, right: -4, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: C.marino, borderWidth: 2,
          borderColor: C.blanco, alignItems: "center", justifyContent: "center", paddingHorizontal: 3 }}>
          <Text style={{ color: C.blanco, fontSize: 10, fontWeight: "900" }}>{n > 9 ? "9+" : n}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

/** Algo que el cliente debe hacer (presupuesto, penalidad, calificar…): se resuelve en el detalle del pedido. */
function pendiente(o: Orden): string | null {
  const p = o.presupuesto;
  if (o.penalidad && ["pendiente"].includes(o.penalidad.estado) && !o.penalidad.por_definir) return `Paga la penalidad de USD ${o.penalidad.monto} para reprogramar`;
  if (p?.estado === "enviado" && !p.cliente_acepto) return "Revisa y acepta tu presupuesto de instalación";
  if (p?.estado === "aprobado") return `Paga tu presupuesto: USD ${p.a_pagar}`;
  if (o.pausa?.activa && !p) return "Tu servicio está en pausa: el técnico te visitará para la inspección";
  if (o.estado === "completado" && !o.calificacion) return "¿Cómo fue el servicio? Califica a tu técnico";
  return null;
}

export default function InicioActivo({ o, onRefrescar }: { o: Orden | null; onRefrescar: () => void }) {
  const nav = useNav();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { perfil } = useSession();
  const avisos = useAvisos();
  const [chatNuevos, setChatNuevos] = useState(0);
  const soporteNuevos = useSoporteNuevos();
  const banners = useBanners();
  const ui = useInterfaz();
  const ini = ui?.inicio?.cliente;
  useEffect(() => {
    if (!o) return;
    let vivo = true;
    const ver = () => api<{ no_leidos: number }>(`/ordenes/${o.id}/chat?solo_resumen=1`).then((r) => vivo && setChatNuevos(r.no_leidos)).catch(() => {});
    ver();
    const t = setInterval(() => { ver(); onRefrescar(); }, 20000);
    return () => { vivo = false; clearInterval(t); };
  }, [o?.id]);
  const nombre = perfil?.nombre.split(" ")[0] ?? "";
  const accion = o ? pendiente(o) : null;

  function programar() {
    if (o && o.reprogramar?.puede) nav.push("reprogramar", { id: o.id });
    else if (o) nav.push("rastreo", { id: o.id });
    else nav.push("misPedidos");
  }

  const Acceso = ({ dibujo, titulo, sub, onPress }: { dibujo: React.ReactNode; titulo: string; sub: string; onPress: () => void }) => (
    <Pressable accessibilityRole="button" accessibilityLabel={titulo} onPress={onPress}
      style={({ pressed }) => ({ flex: 1, borderRadius: 20, paddingVertical: 10, paddingHorizontal: 4, alignItems: "center", gap: 2, minHeight: 124,
        transform: [{ scale: pressed ? 0.97 : 1 }], ...vidrio })}>
      <View style={{ height: 58, justifyContent: "center" }}>{dibujo}</View>
      <Text style={{ fontSize: 13, fontWeight: "800", color: C.texto, textAlign: "center" }}>{titulo}</Text>
      <Text style={{ fontSize: 11, color: C.gris, textAlign: "center" }} numberOfLines={2}>{sub}</Text>
    </Pressable>
  );

  return (
    <View style={{ flex: 1, backgroundColor: C.fondo }}>
      {/* brillo suave de fondo: sigue a los colores del panel y del tema de temporada */}
      <View style={{ position: "absolute", top: -120, left: -80, width: 360, height: 360, borderRadius: 180, backgroundColor: C.lima, opacity: 0.2 }} />
      <View style={{ position: "absolute", top: -60, right: -120, width: 320, height: 320, borderRadius: 160, backgroundColor: C.marino, opacity: 0.1 }} />
      <DecoracionTema />
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 10, paddingHorizontal: 16, paddingBottom: insets.bottom + 120, gap: 12 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <HamburguesaCliente claro />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 20, fontWeight: "800", color: C.texto }}>Hola, {nombre}</Text>
            <Text style={{ fontSize: 13, color: C.gris }} numberOfLines={1}>{ini?.saludo ?? "Bienvenido a AHA HOME"}</Text>
          </View>
          <CampanaInicio n={avisos} onPress={() => { if (!abrirBandeja()) nav.push("notificaciones"); }} />
          <Logo size={38} conFondo={false} />
        </View>

        <SaludoTema />
        <AvisoPanel />
        <AvisoCorreo />

        <View style={{ flexDirection: "row", gap: 10 }}>
          <Acceso dibujo={<Calendario size={74} />} titulo="Programar instalación" sub={o?.reprogramar?.puede ? "Elige día y hora" : "Ver tu cita"} onPress={programar} />
          <Acceso dibujo={<Equipos size={74} />} titulo="Mis equipos" sub="Instalados y garantía" onPress={() => nav.push("misEquipos")} />
          <Acceso dibujo={<Soporte size={66} n={soporteNuevos} />} titulo="Hablar con AHA HOME" sub={soporteNuevos ? `${soporteNuevos} sin leer` : "Te respondemos aquí"} onPress={() => nav.push("soporte")} />
        </View>

        {accion && o ? (
          <Pressable accessibilityRole="button" onPress={() => nav.push(o.estado === "completado" ? "cierre" : "rastreo", { id: o.id })}
            style={{ flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: C.naranja, borderRadius: 18, padding: 14 }}>
            <Ionicons name="alert-circle" size={24} color={C.blanco} />
            <Text style={{ flex: 1, color: C.blanco, fontWeight: "800", fontSize: 14.5 }}>{accion}</Text>
            <Ionicons name="chevron-forward" size={22} color={C.blanco} />
          </Pressable>
        ) : null}

        {o ? (
          <>
            <ConfirmarPin o={o} onListo={onRefrescar} />
            <Mapa o={o} />
            <TuServicio o={o} />
            <Seguimiento o={o} chatNuevos={chatNuevos} />
          </>
        ) : (
          <View style={{ borderRadius: 24, padding: 18, gap: 6, alignItems: "center", ...vidrio }}>
            <Camion size={96} />
            <Text style={{ fontSize: 16, fontWeight: "800", color: C.texto, textAlign: "center" }}>No tienes servicios en curso</Text>
            <Text style={{ fontSize: 13.5, color: C.gris, textAlign: "center" }}>Cuando compres en la tienda y pidas AHA HOME, escanea el QR de la caja con el botón naranja de abajo. Aquí verás el mapa y el seguimiento de tu servicio.</Text>
          </View>
        )}

        {ini?.banners !== false ? <CarruselAha banners={banners.aha} /> : null}
        {ini?.aliados !== false ? <CarruselAliados banners={banners.aliados} titulo={ini?.titulo_aliados ?? "Alianzas y beneficios"} /> : null}
      </ScrollView>
      <MenuFlotanteCliente activo="inicio" />
    </View>
  );
}

/** Respuestas del soporte sin leer (la tarjeta «Hablar con AHA HOME»): se revisa cada 30 s y al volver al inicio. */
function useSoporteNuevos(): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    let vivo = true;
    const ver = () => api<{ no_leidos: number }>("/soporte", { query: { solo_resumen: true } }).then((r) => vivo && setN(r.no_leidos || 0)).catch(() => {});
    ver();
    const t = setInterval(ver, 30000);
    return () => { vivo = false; clearInterval(t); };
  }, []);
  return n;
}

/** Campana arriba del inicio (1.3.9): reemplaza a la tarjeta «Notificaciones» y lleva a la bandeja. */
function CampanaInicio({ n, onPress }: { n: number; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Notificaciones${n ? `, ${n} sin leer` : ""}`} onPress={onPress}
      style={{ width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", backgroundColor: C.blanco, ...sombraSuave(0.12, 10, 4) }}>
      <Ionicons name="notifications-outline" size={22} color={C.marino} />
      {n ? <View style={{ position: "absolute", top: -3, right: -3, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: C.naranja,
        alignItems: "center", justifyContent: "center", paddingHorizontal: 3, borderWidth: 2, borderColor: C.blanco }}>
        <Text style={{ fontSize: 10.5, fontWeight: "900", color: C.blanco }}>{n > 9 ? "9+" : n}</Text></View> : null}
    </Pressable>
  );
}
