// Notificaciones: la lista y la bandeja lateral, que se abre como la del panel principal: entra deslizándose desde la
// derecha, a toda la altura, con velo detrás; se cierra con ✕, con Esc o tocando fuera. La usan la estación de caja
// en la computadora y, desde la 1.3.9, las apps del cliente y del profesional en el teléfono (en lugar de otra pantalla).
import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Animated, Easing, Modal, Platform, Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "./api";
import { alCambiarAvisos, avisosCambiaron, registrarBandeja } from "./avisosBus";
import { type Accion, BandejaApp, type Rol, useToast } from "./BandejaApp";
import { Aviso, C, Cargando, Texto } from "./ui";

export type TipoNotif = "orden" | "pago" | "alerta" | "promo" | "cuenta" | "equipo";
export type Notif = { id: number; titulo: string; texto: string; orden_id: number | null; leida: boolean; fecha: string;
  orden_codigo?: string | null; tipo?: TipoNotif; destacada?: boolean; codigo?: string };

const hace = (f: string) => {
  const m = Math.round((Date.now() - new Date(f).getTime()) / 60000);
  return m < 1 ? "ahora" : m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : new Date(f).toLocaleDateString("es-VE");
};

/** Las notificaciones agrupadas en «Recientes» (sin leer) y «Leídas». */
export function ListaNotificaciones({ lista, onAbrir, onLeerTodas }: { lista: Notif[]; onAbrir: (n: Notif) => void; onLeerTodas: () => void }) {
  const fila = (n: Notif) => (
    <Pressable key={n.id} onPress={() => onAbrir(n)} accessibilityRole="button"
      style={({ hovered }: any) => ({ backgroundColor: n.leida ? (hovered ? C.fondo : C.blanco) : C.limaSuave, borderRadius: 14, borderWidth: 1, borderColor: C.linea, padding: 14, flexDirection: "row", gap: 12 })}>
      {!n.leida ? <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: C.naranja, marginTop: 7 }} /> : null}
      <Ionicons name={n.titulo.toLowerCase().includes("código") ? "key" : n.titulo.toLowerCase().includes("incidencia") ? "warning" : "notifications"} size={22} color={C.marino} />
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={{ fontWeight: "800", color: C.texto }}>{n.titulo}</Text>
        <Text style={{ color: C.texto }}>{n.texto}</Text>
        <Text style={{ fontSize: 12, color: C.gris }}>{hace(n.fecha)}</Text>
      </View>
    </Pressable>
  );
  const nuevas = lista.filter((n) => !n.leida), leidas = lista.filter((n) => n.leida);
  if (!lista.length) return <Texto gris>No tienes avisos todavía.</Texto>;
  return (
    <>
      {nuevas.length ? (
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <Text style={{ fontWeight: "900", color: C.marino, fontSize: 13, letterSpacing: 0.5 }}>RECIENTES ({nuevas.length})</Text>
          <Pressable accessibilityRole="button" onPress={onLeerTodas}><Text style={{ color: C.naranja, fontWeight: "800" }}>Marcar todas como leídas</Text></Pressable>
        </View>
      ) : null}
      {nuevas.map(fila)}
      {leidas.length ? <Text style={{ fontWeight: "900", color: C.gris, fontSize: 13, letterSpacing: 0.5, marginTop: 6 }}>LEÍDAS</Text> : null}
      {leidas.map(fila)}
    </>
  );
}

/** Carga, marca como leídas y mantiene al día las notificaciones. */
export function useNotificaciones() {
  const [lista, setLista] = useState<Notif[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cargar = useCallback(async () => {
    try { setLista(await api<Notif[]>("/notificaciones")); setError(null); } catch (e: any) { setError(e.message); }
  }, []);
  async function leerTodas() {
    try { await api("/notificaciones/leer", { body: {} }); await cargar(); avisosCambiaron(); } catch (e: any) { setError(e.message); }
  }
  function leer(n: Notif) {
    if (n.leida) return;
    api(`/notificaciones/${n.id}/leer`, { body: {} }).then(avisosCambiaron).catch(() => {});
    setLista((l) => l?.map((x) => (x.id === n.id ? { ...x, leida: true } : x)) ?? null);
  }
  /** Archiva (o recupera, con «Deshacer») un aviso. Archivar también lo marca como leído. */
  function archivar(n: Notif, archivada = true) {
    setLista((l) => (archivada ? l?.filter((x) => x.id !== n.id) ?? null
      : l ? [...l.filter((x) => x.id !== n.id), n].sort((a, b) => b.id - a.id) : null));
    api(`/notificaciones/${n.id}/archivar`, { body: { archivada } }).then(avisosCambiaron).catch((e: any) => { setError(e.message); cargar(); });
  }
  return { lista, error, cargar, leerTodas, leer, archivar, setLista };
}

/** Bandeja lateral. Mientras está montada, la campana y «Notificaciones» del menú la abren.
 *  La caja pasa onAbrirOrden; las apps pasan su rol y los botones de cada aviso (accionesDe). */
export function BandejaNotificaciones({ onAbrirOrden, rol = "caja", accionesDe }: {
  onAbrirOrden?: (id: number) => void; rol?: Rol;
  accionesDe?: (n: Notif, h: { leer: (n: Notif) => void; cerrar: (despues?: () => void) => void }) => Accion[] }) {
  const [visible, setVisible] = useState(false);
  const { lista, error, cargar, leerTodas, leer, archivar, setLista } = useNotificaciones();
  const toast = useToast(20);
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const ANCHO = Math.min(440, Math.round(width * 0.92));
  const x = useRef(new Animated.Value(ANCHO)).current;

  useEffect(() => {
    registrarBandeja(() => setVisible(true));
    return () => registrarBandeja(null);
  }, []);
  useEffect(() => {
    if (!visible) return;
    cargar();
    x.setValue(ANCHO);
    Animated.timing(x, { toValue: 0, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== "web" }).start();
    const quitar = alCambiarAvisos(cargar);
    const t = setInterval(cargar, 20000);
    return () => { quitar(); clearInterval(t); };
  }, [visible]);
  const cerrar = useCallback((despues?: () => void) => {
    Animated.timing(x, { toValue: ANCHO, duration: 200, easing: Easing.in(Easing.cubic), useNativeDriver: Platform.OS !== "web" }).start(() => {
      setVisible(false);
      despues?.();
    });
  }, []);
  useEffect(() => {
    if (!visible || Platform.OS !== "web" || typeof document === "undefined") return;
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") cerrar(); };
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, [visible, cerrar]);

  const fondo = x.interpolate({ inputRange: [0, ANCHO], outputRange: [1, 0] });
  const sinLeer = (lista ?? []).filter((n) => !n.leida).length;
  // Botón dentro de cada aviso de la caja: abre la orden
  const acciones = (n: Notif): Accion[] => (accionesDe ? accionesDe(n, { leer, cerrar }) : n.orden_id && onAbrirOrden
    ? [{ texto: "Ver orden", tono: (n.leida ? "no" : "si") as "si" | "no", ir: () => { leer(n); cerrar(() => onAbrirOrden(n.orden_id!)); } }] : []);
  async function leerTodo() {
    const antes = (lista ?? []).filter((n) => !n.leida).map((n) => n.id);
    if (!antes.length) return;
    await leerTodas();
    toast.mostrar("Todo marcado como leído", () => {
      Promise.all(antes.map((id) => api(`/notificaciones/${id}/no-leida`, { body: {} }).catch(() => {}))).then(() => { cargar(); avisosCambiaron(); });
    });
  }

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={() => cerrar()}>
      {/* del tamaño de la ventana visible: en el teléfono la página puede ser más ancha que la pantalla */}
      <View style={{ position: "absolute", top: 0, left: 0, width, height, flexDirection: "row" }}>
        <Animated.View style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, backgroundColor: "rgba(8,10,26,0.34)", opacity: fondo }}>
          <Pressable accessibilityLabel="Cerrar notificaciones" style={{ flex: 1 }} onPress={() => cerrar()} />
        </Animated.View>
        <View style={{ flex: 1 }} pointerEvents="none" />
        <Animated.View accessibilityRole="none" accessibilityViewIsModal style={{ width: ANCHO, height: "100%", backgroundColor: C.blanco, transform: [{ translateX: x }],
          borderTopLeftRadius: rol === "caja" ? 0 : 26, borderBottomLeftRadius: rol === "caja" ? 0 : 26, overflow: "hidden",
          shadowColor: "#08091A", shadowOpacity: 0.22, shadowRadius: 27, shadowOffset: { width: -6, height: 0 }, elevation: 12 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: rol === "caja" ? 20 : 16, paddingTop: 20 + (rol === "caja" ? 0 : insets.top), paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: C.linea }}>
            {rol === "caja" ? <Ionicons name="notifications" size={22} color={C.marino} /> : null}
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={{ fontSize: rol === "caja" ? 19 : 18, fontWeight: "900", color: C.texto }}>Notificaciones</Text>
              <Text style={{ fontSize: 12.5, color: C.gris }}>{sinLeer ? `${sinLeer} sin leer` : "Estás al día"}</Text>
            </View>
            {sinLeer ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Marcar todas como leídas" onPress={leerTodo}
                style={({ hovered }: any) => ({ flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 99, paddingHorizontal: 11, paddingVertical: 7, backgroundColor: hovered ? C.limaSuave : C.fondo })}>
                <Ionicons name="checkmark-done" size={16} color={C.marino} />
                <Text style={{ color: C.marino, fontWeight: "800", fontSize: 12.5 }}>Leer todo</Text>
              </Pressable>
            ) : null}
            <Pressable accessibilityRole="button" accessibilityLabel="Cerrar" onPress={() => cerrar()}
              style={({ hovered }: any) => ({ width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", backgroundColor: hovered ? C.fondo : "transparent" })}>
              <Ionicons name="close" size={24} color={C.texto} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ padding: rol === "caja" ? 16 : 12, gap: 10, paddingBottom: 80 + insets.bottom }}>
            <Aviso texto={error} />
            {lista === null ? <Cargando /> : <BandejaApp rol={rol} lista={lista} setLista={setLista} acciones={acciones} onArchivar={archivar} onToast={toast.mostrar} />}
          </ScrollView>
          {toast.vista}
        </Animated.View>
      </View>
    </Modal>
  );
}
