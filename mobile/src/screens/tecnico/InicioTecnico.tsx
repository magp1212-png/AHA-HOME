import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useEffect, useState } from "react";
import { Linking, Platform, Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native";

import { api } from "../../api";
import { confirmarIdentidad, biometriaDisponible } from "../../biometria";
import { useGpsEnVivo } from "../../gps";
import { encenderUbicacion, useUbicacionJornada } from "../../ubicacion";
import { HamburguesaTecnico, MenuTecnico } from "../../menus";
import { BotonChat } from "../cliente/InicioActivo";
import { useNav } from "../../nav";
import { useSession } from "../../session";
import type { Orden, Persona } from "../../types";
import { Aviso, Boton, C, Campana, Cargando, Etiqueta, MenuHamburguesa, Pantalla, superficie, Tarjeta, Texto, Titulo } from "../../ui";
import { AvisoPanel } from "../../AvisoPanel";
import { CarruselAha, CarruselAliados, useBanners } from "../../banners";
import { useInterfaz } from "../../interfaz";
import { SaludoTema } from "../../temporada";

export type Hoy = {
  fecha: string; rol: "tecnico" | "ayudante"; grupo: string | null; grupo_de_guardia_hoy: string; de_guardia: boolean; verificado: boolean;
  respaldo: boolean; respaldo_activo: boolean; ausente: boolean;
  tienda: string; jefe: Persona | null; mis_ayudantes: Persona[]; supervisor: { nombre: string; telefono: string } | null;
  orden_activa: Orden | null; pendientes: Orden[]; completadas: number;
  ubicacion?: { compartiendo: boolean; obligatoria: boolean; nivel: string; texto: string };
  jornada?: { confirmada: boolean; conduce: boolean; vehiculo: string; vehiculo_ok: boolean | null; con_ayudante: boolean | null; tiene_ayudantes: boolean } | null;
};

/** Al empezar el día: el profesional confirma su vehículo y si sale con ayudante. Así GOMO IA solo le da lo que puede hacer. */
function TarjetaJornada({ j, onListo }: { j: NonNullable<Hoy["jornada"]>; onListo: () => void }) {
  const [vehiculo, setVehiculo] = useState(j.conduce);
  const [ayudante, setAyudante] = useState(j.tiene_ayudantes);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const Casilla = ({ si, texto, onPress }: { si: boolean; texto: string; onPress: () => void }) => (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: si }} onPress={onPress} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 }}>
      <Ionicons name={si ? "checkbox" : "square-outline"} size={26} color={C.marino} />
      <Text style={{ flex: 1, fontSize: 15, color: C.texto }}>{texto}</Text>
    </Pressable>
  );
  async function confirmar() {
    setCargando(true); setError(null);
    try { await api("/tecnico/jornada", { body: { vehiculo_ok: vehiculo, con_ayudante: ayudante } }); onListo(); } catch (e: any) { setError(e.message); }
    setCargando(false);
  }
  return (
    <Tarjeta style={{ borderWidth: 2, borderColor: C.marino, gap: 6 }}>
      <Texto negrita>Antes de empezar el día</Texto>
      <Texto gris size={14}>Confirma con qué sales hoy. Solo te llegarán órdenes que puedas hacer.</Texto>
      {j.conduce ? <Casilla si={vehiculo} texto={`Tengo el vehículo listo${j.vehiculo ? ` (${j.vehiculo})` : ""}`} onPress={() => setVehiculo(!vehiculo)} /> : null}
      {j.tiene_ayudantes ? <Casilla si={ayudante} texto="Salgo con mi ayudante" onPress={() => setAyudante(!ayudante)} /> : null}
      <Aviso texto={error} />
      <Boton titulo="Confirmar y empezar" icono="checkmark-circle" onPress={confirmar} cargando={cargando} />
    </Tarjeta>
  );
}

/** Minutos y segundos que le quedan para aceptar la orden. */
function useCuentaAtras(vence: string | null | undefined) {
  const [ahora, setAhora] = useState(Date.now());
  useEffect(() => { if (!vence) return; const t = setInterval(() => setAhora(Date.now()), 1000); return () => clearInterval(t); }, [vence]);
  if (!vence) return null;
  const ms = new Date(vence).getTime() - ahora;
  if (ms <= 0) return "Se venció el plazo";
  const min = Math.floor(ms / 60000);
  if (min >= 120) return `Acéptala antes de ${new Date(vence).toLocaleString("es-VE", { weekday: "long", hour: "2-digit", minute: "2-digit" })}`;
  return `Te quedan ${min}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")} para aceptarla`;
}

export function navegarA(o: Orden, haciaTienda: boolean) {
  const destino = haciaTienda ? o.tienda.direccion || o.tienda.nombre : o.cliente.direccion;
  const coord = !haciaTienda && o.cliente.lat && o.cliente.lng ? `${o.cliente.lat},${o.cliente.lng}` : null;
  const q = encodeURIComponent(coord ?? destino + ", Caracas");
  Linking.openURL(Platform.OS === "ios" ? `maps://?daddr=${q}` : `https://www.google.com/maps/dir/?api=1&destination=${q}`);
}

/** Miniatura de mapa junto a la dirección: al tocarla abre la navegación. */
export function MiniMapa({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Abrir navegación" onPress={onPress}
      style={{ width: 70, height: 58, borderRadius: 10, overflow: "hidden", backgroundColor: "#DCE9D5", borderWidth: 1, borderColor: C.linea }}>
      <View style={{ position: "absolute", left: 0, right: 0, top: 30, height: 7, backgroundColor: C.blanco, transform: [{ rotate: "-12deg" }] }} />
      <View style={{ position: "absolute", left: 40, top: -10, width: 6, height: 90, backgroundColor: "#F7F3E8", transform: [{ rotate: "18deg" }] }} />
      <View style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center" }}>
        <Ionicons name="location" size={26} color="#D93025" />
      </View>
    </Pressable>
  );
}

export default function InicioTecnico() {
  const nav = useNav();
  const { perfil } = useSession();
  const { width } = useWindowDimensions();
  const [hoy, setHoy] = useState<Hoy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);

  const cargar = useCallback(async () => {
    try { setHoy(await api<Hoy>("/tecnico/hoy")); setError(null); } catch (e: any) { setError(e.message); }
  }, []);
  useEffect(() => { cargar(); const t = setInterval(cargar, 30000); return () => clearInterval(t); }, [cargar]);

  async function accion(ruta: string, body: any = {}) {
    setCargando(true); setError(null);
    try { await api(ruta, { body }); await cargar(); } catch (e: any) { setError(e.message); }
    setCargando(false);
  }

  async function retirar() {
    // confirma su identidad con la huella antes de escanear el QR del almacén
    if (await biometriaDisponible()) {
      const ok = await confirmarIdentidad("Confirma tu identidad para retirar el equipo");
      if (!ok) { setError("No se confirmó tu identidad."); return; }
    }
    nav.push("escaner");
  }

  const esAyudante = perfil?.rol === "ayudante";
  const o = hoy?.orden_activa;
  useGpsEnVivo(!!o && ["en_ruta", "en_progreso"].includes(o.estado));
  useUbicacionJornada(!!hoy?.ubicacion?.compartiendo);
  async function encenderDeGuardia() {
    try {
      const permiso = await encenderUbicacion();
      await api("/tecnico/ubicacion/compartir", { method: "PUT", body: { activo: true, permiso } });
      cargar();
    } catch (x: any) { setError(x.message); }
  }
  const anchoTarjeta = Math.min(width, 560) - 32 - (hoy?.pendientes.length ? 28 : 0);
  const banners = useBanners();
  const ini = useInterfaz()?.inicio?.tecnico;
  const estadoGuardia = !hoy ? "" : hoy.ausente ? "NO DISPONIBLE" : hoy.respaldo_activo ? "RESPALDO ACTIVO" : hoy.de_guardia ? "ACTIVA" : "DESCANSO";
  const colorGuardia = !hoy ? C.gris : hoy.ausente ? C.error : hoy.de_guardia || hoy.respaldo_activo ? C.ok : C.gris;

  return (
    <Pantalla titulo={esAyudante ? "AHA HOME Ayudante" : "AHA HOME Técnico"} subtitulo={hoy?.tienda} volver={false} onRefresh={cargar}
      izquierda={<HamburguesaTecnico />} derecha={<Campana />} abajo={<MenuTecnico activo="inicio" />}>
      <SaludoTema />
      <AvisoPanel />
      {!hoy ? (error ? <Aviso texto={error} /> : <Cargando />) : (
        <>
          <View>
            <Texto gris>Hola, {perfil?.nombre.split(" ")[0]}</Texto>
            <Titulo>Resumen y contacto</Titulo>
          </View>
          {hoy.ubicacion?.obligatoria && !hoy.ubicacion.compartiendo ? (
            <Tarjeta style={{ borderWidth: 2, borderColor: C.error, gap: 8 }}>
              <Texto negrita>Estás de guardia: enciende tu ubicación</Texto>
              <Texto gris size={14}>Es obligatoria mientras estás de guardia, para asignarte los servicios más cercanos.</Texto>
              <Boton titulo="Encender mi ubicación" icono="location" onPress={encenderDeGuardia} />
            </Tarjeta>
          ) : null}
          {!esAyudante && hoy.verificado && (hoy.de_guardia || hoy.respaldo_activo) && hoy.jornada && !hoy.jornada.confirmada
            ? <TarjetaJornada j={hoy.jornada} onListo={cargar} /> : null}
          {!hoy.verificado ? <Aviso tono="info" texto="Tu registro está listo. Pasa por la oficina para completar tu expediente y recibir el alta con tu grupo: después empezarás a recibir órdenes." /> : null}

          <Tarjeta style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 12 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: C.gris, fontSize: 12.5 }}>Guardia de hoy: Grupo {hoy.grupo_de_guardia_hoy}</Text>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colorGuardia }} />
                <Text style={{ color: colorGuardia, fontSize: 16, fontWeight: "900" }}>{estadoGuardia}</Text>
                <Text style={{ color: C.texto, fontSize: 14, fontWeight: "700" }}>· {hoy.grupo === "RETEN" ? "Retén" : `Grupo ${hoy.grupo ?? "—"}`}</Text>
              </View>
              {esAyudante && hoy.jefe ? <Text style={{ color: C.gris, fontSize: 13 }}>Sales con: {hoy.jefe.nombre}</Text> : null}
            </View>
            {/* contacto siempre a mano: llama al supervisor; si no hay uno con teléfono, abre el chat con AHA HOME */}
            <Pressable accessibilityRole="button"
              accessibilityLabel={hoy.supervisor?.telefono ? `Llamar al supervisor ${hoy.supervisor.nombre}` : "Hablar con AHA HOME"}
              onPress={() => (hoy.supervisor?.telefono ? Linking.openURL(`tel:${hoy.supervisor.telefono}`) : nav.push("soporte"))}
              style={{ minHeight: 44, paddingHorizontal: 12, borderRadius: 10, backgroundColor: C.naranja, flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Ionicons name={hoy.supervisor?.telefono ? "call" : "headset"} size={17} color={C.blanco} />
              <Text style={{ color: C.blanco, fontWeight: "900", fontSize: 13 }}>{hoy.supervisor?.telefono ? "SUPERVISOR" : "AHA HOME"}</Text>
            </Pressable>
          </Tarjeta>

          {!esAyudante && hoy.verificado ? (
            hoy.de_guardia || hoy.respaldo_activo ? (
              hoy.ausente ? (
                <Tarjeta>
                  <Texto negrita>Avisaste que hoy no puedes trabajar.</Texto>
                  <Boton titulo="Ya puedo trabajar" tipo="secundario" onPress={() => accion("/tecnico/ausencia", { disponible: true })} />
                </Tarjeta>
              ) : null
            ) : (
              <TarjetaRespaldo activo={hoy.respaldo} cargando={cargando} onCambiar={() => accion("/tecnico/respaldo", { disponible: !hoy.respaldo })} />
            )
          ) : null}
          <Aviso texto={error} />

          {o ? (
            <ScrollView horizontal snapToInterval={anchoTarjeta + 10} decelerationRate="fast" showsHorizontalScrollIndicator={false}
              style={{ marginHorizontal: -16 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 10 }}>
              <TarjetaOrden o={o} activa ancho={anchoTarjeta} esAyudante={esAyudante} cargando={cargando}
                accion={accion} retirar={retirar} />
              {hoy.pendientes.map((p) => (
                <TarjetaOrden key={p.id} o={p} ancho={anchoTarjeta} esAyudante={esAyudante} cargando={cargando} accion={accion} retirar={retirar} />
              ))}
            </ScrollView>
          ) : <SinOrden completadas={hoy.completadas} deGuardia={hoy.de_guardia || hoy.respaldo_activo} />}

          {hoy.pendientes.length ? (
            <Text style={{ fontSize: 15, fontWeight: "900", color: C.texto }}>ÓRDENES PENDIENTES <Text style={{ fontWeight: "500", color: C.gris }}>(hoy)</Text></Text>
          ) : null}
          {hoy.pendientes.map((p) => <FilaPendiente key={p.id} o={p} />)}

          {/* novedades de AHA HOME para los profesionales (banners del panel con «para: profesional» o «todos») */}
          {ini?.banners !== false && banners.aha.length + banners.aliados.length ? (
            <>
              <Text style={{ fontSize: 15, fontWeight: "900", color: C.texto }}>{(ini?.titulo_banners ?? "Novedades de AHA HOME").toUpperCase()}</Text>
              <CarruselAha banners={banners.aha} />
              <CarruselAliados banners={banners.aliados} titulo="" />
            </>
          ) : null}

          {!esAyudante && hoy.verificado && (hoy.de_guardia || hoy.respaldo_activo) && !hoy.ausente ? (
            <Boton titulo="No puedo trabajar hoy" tipo="peligro" icono="close-circle" onPress={() => accion("/tecnico/ausencia", { disponible: false, motivo: "Avisado desde la app" })} />
          ) : null}
        </>
      )}
    </Pantalla>
  );
}

/** Día de descanso: tarjeta oscura con interruptor para ofrecerse como respaldo (el centro de control lo activa si faltan técnicos). */
function TarjetaRespaldo({ activo, cargando, onCambiar }: { activo: boolean; cargando: boolean; onCambiar: () => void }) {
  const OSCURO = C.oscuro, LIMA = C.lima;  // siguen a los colores del panel
  return (
    <Pressable accessibilityRole="switch" accessibilityState={{ checked: activo, disabled: cargando }} disabled={cargando}
      accessibilityLabel={activo ? "Disponible como respaldo hoy. Toca para dejar de estarlo" : "Ofrecerme como respaldo hoy"} onPress={onCambiar}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: OSCURO, borderRadius: 28, padding: 16,
        borderWidth: 1.5, borderColor: activo ? "#6B7A1F" : "#2C3350", opacity: cargando ? 0.7 : 1, transform: [{ scale: pressed ? 0.98 : 1 }],
        shadowColor: "#0E1030", shadowOpacity: 0.25, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 6 })}>
      <View style={{ width: 58, height: 58, borderRadius: 18, alignItems: "center", justifyContent: "center",
        backgroundColor: activo ? LIMA : "#2A3150", shadowColor: LIMA, shadowOpacity: activo ? 0.45 : 0, shadowRadius: 12, elevation: activo ? 6 : 0 }}>
        <Ionicons name="flash-outline" size={26} color={activo ? OSCURO : "#A9AFCB"} />
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
          <View style={{ width: 11, height: 11, borderRadius: 6, marginTop: 4, backgroundColor: activo ? LIMA : "#6B7089" }} />
          <Text style={{ flex: 1, color: C.blanco, fontSize: 15, fontWeight: "900", letterSpacing: 0.6 }}>
            {activo ? "DISPONIBLE COMO RESPALDO" : "HOY ESTÁS DE DESCANSO"}
          </Text>
        </View>
        <Text style={{ color: "#D5D9EC", fontSize: 13, lineHeight: 18 }}>
          {activo ? "Ofrecido para hoy. El centro de control te activa si faltan técnicos." : "Activa el interruptor si puedes trabajar hoy como respaldo."}
        </Text>
      </View>
      <View style={{ width: 66, height: 38, borderRadius: 19, padding: 4, justifyContent: "center", alignItems: activo ? "flex-end" : "flex-start",
        backgroundColor: activo ? LIMA : "#3A4163" }}>
        <View style={{ width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: activo ? OSCURO : "#8A90AD" }}>
          <Ionicons name="flash" size={16} color={activo ? LIMA : OSCURO} />
        </View>
      </View>
    </Pressable>
  );
}

/** Sin orden activa: la misma tarjeta de la orden (cabecera azul), con lo que puede hacer mientras tanto. */
function SinOrden({ completadas, deGuardia }: { completadas: number; deGuardia: boolean }) {
  const nav = useNav();
  const hoyTxt = new Date().toLocaleDateString("es-VE", { weekday: "long", day: "numeric", month: "long" });
  const Atajo = ({ icono, texto, ruta }: { icono: React.ComponentProps<typeof Ionicons>["name"]; texto: string; ruta: string }) => (
    <Pressable accessibilityRole="button" accessibilityLabel={texto} onPress={() => nav.push(ruta as any)}
      style={({ pressed }) => ({ flex: 1, minHeight: 74, ...superficie(14), borderRadius: 14, ...(pressed ? { backgroundColor: "#EEF0F7" } : null),
        alignItems: "center", justifyContent: "center", gap: 4, paddingHorizontal: 4 })}>
      <Ionicons name={icono} size={22} color={C.marino} />
      <Text style={{ fontSize: 12.5, fontWeight: "800", color: C.texto, textAlign: "center" }}>{texto}</Text>
    </Pressable>
  );
  return (
    <View style={{ ...superficie(16), overflow: "hidden" }}>
      <View style={{ backgroundColor: C.marino, paddingVertical: 10, paddingHorizontal: 12, alignItems: "center" }}>
        <Text style={{ color: C.blanco, fontSize: 17, fontWeight: "900" }}>{completadas ? "¡LISTO POR HOY!" : "SIN ORDEN ACTIVA"}</Text>
        <Text style={{ color: "#DCDEF0", fontSize: 12.5 }}>{hoyTxt.charAt(0).toUpperCase() + hoyTxt.slice(1)}</Text>
      </View>
      <View style={{ padding: 14, gap: 12 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: completadas ? "#E3F4EA" : "#F1F4D2", alignItems: "center", justifyContent: "center" }}>
            <Ionicons name={completadas ? "checkmark-done" : "calendar-clear-outline"} size={26} color={completadas ? C.ok : C.marino} />
          </View>
          <Text style={{ flex: 1, color: C.texto, fontSize: 14.5 }}>
            {completadas ? `Completaste ${completadas} orden(es) hoy. ¡Buen trabajo!`
              : deGuardia ? "Estás de guardia. Cuando te asignen una orden aparecerá aquí con su hora, el cliente y los botones de cada paso."
              : "No tienes órdenes para hoy. Cuando te asignen una, aparecerá aquí con su hora, el cliente y los botones de cada paso."}
          </Text>
        </View>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Atajo icono="map-outline" texto="Mi ruta" ruta="mapaTecnico" />
          <Atajo icono="document-text-outline" texto="Órdenes" ruta="ordenesTecnico" />
          <Atajo icono="school-outline" texto="Formación" ruta="formacion" />
          <Atajo icono="wallet-outline" texto="Cuenta de pago" ruta="cuentaPago" />
        </View>
      </View>
    </View>
  );
}

export function FilaPendiente({ o }: { o: Orden }) {
  return (
    <View style={{ backgroundColor: C.blanco, borderRadius: 14, borderWidth: 1, borderColor: C.linea, padding: 12, gap: 2 }}>
      <Text style={{ fontWeight: "800", color: C.texto }}>{o.codigo} · {o.articulos.map((a) => a.nombre).join(", ")}</Text>
      <Text style={{ color: C.texto, fontSize: 13.5 }}>{o.franja.replace("-", " – ")} · {o.tipo_servicio_texto}</Text>
      <Text style={{ color: C.gris, fontSize: 13 }}>{o.cliente.direccion}</Text>
    </View>
  );
}

/** Tarjeta de una orden con encabezado oscuro, miniatura del mapa y botones grandes con un color por acción. */
function TarjetaOrden({ o, activa, ancho, esAyudante, cargando, accion, retirar }: {
  o: Orden; activa?: boolean; ancho: number; esAyudante: boolean; cargando: boolean;
  accion: (ruta: string, body?: any) => void; retirar: () => void;
}) {
  const nav = useNav();
  const antes = ["tecnico_asignado", "cita_confirmada"].includes(o.estado);
  const cuenta = useCuentaAtras(o.estado === "tecnico_asignado" ? o.cerebro?.oferta_vence : null);
  const [rechazando, setRechazando] = useState(false);
  const atencion = (o.cerebro?.revision || []).filter((a) => a.nivel === "atencion" && a.clave !== "foto" && a.clave !== "pin_auto");
  const opciones = [
    { icono: "chatbubble-ellipses-outline" as const, texto: "Chat con el cliente", onPress: () => nav.push("chat", { id: o.id }) },
    { icono: "warning-outline" as const, texto: "Reportar incidencia", onPress: () => nav.push("incidencia", { id: o.id }), peligro: true },
    ...(!o.inspeccion.requerida && o.articulos.some((a) => a.instalar) && antes
      ? [{ icono: "pause-circle-outline" as const, texto: "Pausar: hace falta inspección", onPress: () => accion(`/ordenes/${o.id}/inspeccion`) }] : []),
    ...(["en_ruta", "en_progreso"].includes(o.estado) ? [
      { icono: "return-up-back-outline" as const, texto: "No se pudo entregar: cliente ausente", peligro: true,
        onPress: () => accion(`/tecnico/ordenes/${o.id}/entrega-fallida`, { motivo: "El cliente no estaba en casa" }) },
      { icono: "close-circle-outline" as const, texto: "No se pudo entregar: no recibió", peligro: true,
        onPress: () => accion(`/tecnico/ordenes/${o.id}/entrega-fallida`, { motivo: "El cliente no recibió la compra" }) },
    ] : []),
  ];
  return (
    <View style={{ width: ancho, ...superficie(16), overflow: "hidden", opacity: activa ? 1 : 0.92 }}>
      <View style={{ backgroundColor: C.marino, paddingVertical: 10, paddingHorizontal: 12, flexDirection: "row", alignItems: "center" }}>
        <View style={{ width: 44 }} />
        <View style={{ flex: 1, alignItems: "center" }}>
          <Text style={{ color: C.blanco, fontSize: 17, fontWeight: "900" }}>{activa ? "ORDEN ACTIVA" : "SIGUIENTE"}: {o.codigo}</Text>
          <Text style={{ color: "#DCDEF0", fontSize: 12.5 }}>Hora: {o.franja.replace("-", " – ")} · {o.tipo_servicio_texto}</Text>
        </View>
        {!esAyudante ? <MenuHamburguesa icono="ellipsis-vertical" etiqueta="Más opciones de la orden" opciones={opciones} /> : <View style={{ width: 44 }} />}
      </View>
      <View style={{ padding: 12, gap: 8 }}>
        <Etiqueta texto={o.estado_texto} tono={o.estado === "en_ruta" || o.estado === "en_progreso" ? "alerta" : "lima"} />
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: C.gris, fontSize: 12 }}>Cliente</Text>
            <Text style={{ color: C.texto, fontWeight: "800", fontSize: 15 }}>{o.cliente.nombre}</Text>
          </View>
          <BotonChat id={o.id} n={0} />
        </View>
        <View style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: C.gris, fontSize: 12 }}>Dirección{o.cliente.tipo_inmueble_texto ? ` · ${o.cliente.tipo_inmueble_texto.toUpperCase()}` : ""}</Text>
            <Text style={{ color: C.texto, fontSize: 14 }}>{o.cliente.direccion}{o.cliente.referencia ? ` (${o.cliente.referencia})` : ""}</Text>
          </View>
          <MiniMapa onPress={() => navegarA(o, false)} />
        </View>
        <View style={{ height: 1, backgroundColor: C.linea }} />
        {o.articulos.map((a) => (
          <Text key={a.id} style={{ color: C.texto, fontSize: 14 }}>
            <Text style={{ fontWeight: "800" }}>{a.nombre}{a.modelo ? ` ${a.modelo}` : ""}</Text> — {a.instalar ? "instalar" : "entregar en su caja"}
          </Text>
        ))}
        {o.residuos?.aplica ? (
          <Text style={{ color: o.residuos.retirar ? C.ok : C.naranja, fontSize: 13, fontWeight: "800" }}>
            {o.residuos.retirar ? "♻️ Retirar residuos para reciclar" : "📦 NO retirar el empaque: el cliente lo guarda (garantía)"}
          </Text>
        ) : null}
        {o.pago_instalacion.pagado ? (
          <Text style={{ color: C.gris, fontSize: 13 }}>
            Pagado en la tienda: <Text style={{ fontWeight: "800", color: C.texto }}>{o.pago_instalacion.cobrado}</Text> · {o.pago_instalacion.metodo_texto}
            {o.pago_instalacion.moneda === "Bs" ? ` (USD ${o.pago_instalacion.monto_usd})` : ""}
          </Text>
        ) : null}
        {o.ayudantes.length ? <Text style={{ color: C.gris, fontSize: 13 }}>Ayudante: {o.ayudantes.map((a) => a.nombre).join(", ")}</Text> : null}
        {o.cliente.piso != null || o.cliente.acceso_camion_texto ? (
          <Text style={{ color: C.texto, fontSize: 13 }}>
            {o.cliente.piso != null ? `Piso ${o.cliente.piso} · ${o.cliente.ascensor ? "con ascensor" : "sin ascensor"}` : ""}
            {o.cliente.piso != null && o.cliente.acceso_camion_texto ? " · " : ""}{o.cliente.acceso_camion_texto || ""}
          </Text>
        ) : null}
        {atencion.map((a) => <Aviso key={a.clave} tono="info" texto={a.texto} />)}

        {!esAyudante ? (
          <View style={{ gap: 8, marginTop: 4 }}>
            {o.inspeccion.requerida && antes ? (
              <View style={{ gap: 8, backgroundColor: C.naranjaSuave, borderRadius: 12, padding: 10 }}>
                <Text style={{ color: C.texto, fontWeight: "800" }}>En pausa: inspección antes del retiro · {o.inspeccion.fecha} {o.inspeccion.franja}</Text>
                <Text style={{ color: C.gris, fontSize: 13 }}>
                  {o.presupuesto ? `Presupuesto USD ${o.presupuesto.total}: ${o.presupuesto.estado_texto}` : "Visita al cliente, revisa y envía el presupuesto."}
                </Text>
                <Boton titulo={o.presupuesto ? "Ver presupuesto" : "Hacer presupuesto"} icono="calculator" tipo={o.presupuesto ? "secundario" : "naranja"}
                  onPress={() => nav.push("presupuesto", { id: o.id })} />
              </View>
            ) : null}
            {o.estado === "tecnico_asignado" ? (
              <View style={{ gap: 8, backgroundColor: C.limaSuave, borderRadius: 12, padding: 10 }}>
                {cuenta ? <Text style={{ color: C.texto, fontWeight: "800", textAlign: "center" }}>{cuenta}</Text> : null}
                <Boton titulo="ACEPTAR ORDEN" icono="checkmark-circle" onPress={() => accion(`/tecnico/ordenes/${o.id}/confirmar`)} cargando={cargando} />
                {!rechazando ? (
                  <Boton titulo="No puedo tomarla" tipo="secundario" icono="close-circle-outline" onPress={() => setRechazando(true)} />
                ) : (
                  <View style={{ gap: 6 }}>
                    <Text style={{ color: C.gris, fontSize: 13 }}>¿Por qué? Pasa en el acto a otro profesional.</Text>
                    {["No tengo el vehículo disponible", "No tengo ayudante hoy", "No llego a tiempo", "No es mi especialidad"].map((m) => (
                      <Boton key={m} titulo={m} tipo="secundario" onPress={() => accion(`/tecnico/ordenes/${o.id}/rechazar`, { motivo: m })} cargando={cargando} />
                    ))}
                    <Boton titulo="Volver" tipo="secundario" onPress={() => setRechazando(false)} />
                  </View>
                )}
              </View>
            ) : null}
            {activa && antes && o.listo_para_instalar && o.con_retiro_en_tienda ? (
              <>
                <Boton titulo="NAVEGAR A LA TIENDA" tipo="naranja" icono="navigate" onPress={() => navegarA(o, true)} />
                <Boton titulo="RETIRO EN TIENDA: ESCANEAR QR" icono="qr-code" onPress={retirar} />
              </>
            ) : null}
            {activa && antes && o.listo_para_instalar && !o.con_retiro_en_tienda ? (
              <Boton titulo="SALIR HACIA EL CLIENTE" icono="car" onPress={() => accion(`/tecnico/ordenes/${o.id}/salir`)} cargando={cargando} />
            ) : null}
            {o.estado === "en_ruta" ? (
              <>
                <Boton titulo="NAVEGAR" tipo="naranja" icono="navigate" onPress={() => navegarA(o, false)} />
                <Boton titulo="LLEGUÉ AL DOMICILIO" icono="home" onPress={() => accion(`/tecnico/ordenes/${o.id}/llegada`)} cargando={cargando} />
              </>
            ) : null}
            {o.estado === "en_progreso" ? (
              <Boton titulo={o.tipo_servicio === "traslado" ? "CHECKLIST DE ENTREGA" : "CHECKLIST DE INSTALACIÓN"} tipo="exito" icono="clipboard"
                onPress={() => nav.push("checklist", { id: o.id })} />
            ) : null}
            {!activa && antes ? <Text style={{ color: C.gris, fontSize: 12.5, textAlign: "center" }}>Desliza para volver a tu orden activa</Text> : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}
