// Bandeja de notificaciones (app del cliente, del profesional y de la caja), diseño 1.3.9:
// filtros por tipo con su contador, avisos agrupados por día, ícono y color por tipo, avisos destacados en azul marino
// (código de cierre en dígitos grandes, «Listo para instalar»), botones dentro del aviso y gestos: deslizar a la derecha
// marca como leído y a la izquierda archiva, con «Deshacer».
import { Ionicons } from "@expo/vector-icons";
import React, { useMemo, useRef, useState } from "react";
import { Animated, PanResponder, Platform, Pressable, ScrollView, Text, View } from "react-native";

import { api } from "./api";
import { avisosCambiaron } from "./avisosBus";
import type { Notif, TipoNotif } from "./BandejaNotificaciones";
import { C, type Icono } from "./ui";

export type Rol = "cliente" | "profesional" | "caja";
export type Accion = { texto: string; ir: () => void; tono?: "si" | "no" | "lima" };

const FILTROS: Record<Rol, [string, string][]> = {
  cliente: [["todas", "Todas"], ["orden", "Mis servicios"], ["pago", "Pagos"], ["promo", "Promociones"], ["cuenta", "Cuenta"]],
  profesional: [["todas", "Todas"], ["orden", "Órdenes"], ["pago", "Ganancias"], ["equipo", "Equipo"], ["cuenta", "Cuenta"]],
  caja: [["todas", "Todas"], ["orden", "Órdenes"], ["pago", "Cobros"], ["alerta", "Alertas"], ["equipo", "Profesionales"]],
};

/** Ícono y colores de cada tipo (los mismos de la propuesta aprobada). */
const ESTILO_TIPO: Record<TipoNotif, { icono: Icono; fondo: string; color: string }> = {
  orden: { icono: "car-outline", fondo: "#E9EBF7", color: C.marino },
  pago: { icono: "card-outline", fondo: C.okSuave, color: C.ok },
  alerta: { icono: "warning-outline", fondo: C.naranjaSuave, color: C.naranja },
  promo: { icono: "pricetag-outline", fondo: C.limaSuave, color: "#7A7F10" },
  cuenta: { icono: "lock-closed-outline", fondo: "#EEEBFB", color: "#5B4BC4" },
  equipo: { icono: "people-outline", fondo: "#EEEBFB", color: "#5B4BC4" },
};

const tipoDe = (n: Notif): TipoNotif => n.tipo ?? "orden";

const DIA = 86400000;
function inicioDia(d: Date) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }
function grupoDe(f: string): number {
  const dias = Math.round((inicioDia(new Date()) - inicioDia(new Date(f))) / DIA);
  return dias <= 0 ? 0 : dias === 1 ? 1 : dias < 7 ? 2 : 3;
}
const GRUPOS = ["Hoy", "Ayer", "Esta semana", "Anteriores"];
const horaCorta = (d: Date) => d.toLocaleTimeString("es-VE", { hour: "numeric", minute: "2-digit" });
function cuando(f: string): string {
  const d = new Date(f), m = Math.round((Date.now() - d.getTime()) / 60000), g = grupoDe(f);
  if (g === 0) return m < 1 ? "ahora" : m < 60 ? `hace ${m} min` : `hace ${Math.round(m / 60)} h`;
  if (g === 1) return `ayer ${horaCorta(d)}`;
  if (g === 2) return d.toLocaleDateString("es-VE", { weekday: "long" });
  return d.toLocaleDateString("es-VE", { day: "numeric", month: "short" });
}

function Chip({ texto, on, n, onPress }: { texto: string; on: boolean; n: number; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress}
      style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 13, paddingVertical: 8, borderRadius: 99,
        backgroundColor: on ? C.marino : C.blanco, borderWidth: 1, borderColor: on ? C.marino : C.linea }}>
      <Text style={{ fontWeight: "700", fontSize: 13, color: on ? C.blanco : C.gris }}>{texto}</Text>
      {n ? <View style={{ backgroundColor: on ? C.lima : C.naranja, borderRadius: 99, paddingHorizontal: 6, paddingVertical: 1 }}>
        <Text style={{ fontSize: 11, fontWeight: "800", color: on ? C.marino : C.blanco }}>{n}</Text></View> : null}
    </Pressable>
  );
}

/** Un aviso que se desliza: a la derecha lo marca como leído, a la izquierda lo archiva. */
function Carta({ n, acciones, onTocar, onLeida, onArchivar }: {
  n: Notif; acciones: Accion[]; onTocar: () => void; onLeida: () => void; onArchivar: () => void;
}) {
  const x = useRef(new Animated.Value(0)).current;
  const [abierta, setAbierta] = useState(false);
  const [ancho, setAncho] = useState(360);
  const pan = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
    onPanResponderMove: (_e, g) => x.setValue(g.dx),
    onPanResponderRelease: (_e, g) => {
      if (g.dx < -90) Animated.timing(x, { toValue: -ancho, duration: 180, useNativeDriver: Platform.OS !== "web" }).start(() => onArchivar());
      else {
        if (g.dx > 90) onLeida();
        Animated.spring(x, { toValue: 0, useNativeDriver: Platform.OS !== "web" }).start();
      }
    },
    onPanResponderTerminate: () => Animated.spring(x, { toValue: 0, useNativeDriver: Platform.OS !== "web" }).start(),
  }), [ancho, onArchivar, onLeida]);

  const nueva = !n.leida, dest = !!n.destacada && nueva, est = ESTILO_TIPO[tipoDe(n)];
  const icono: Icono = n.codigo ? "key-outline" : est.icono;
  const claro = dest ? "#C9CDEE" : C.gris;
  return (
    <View onLayout={(e) => setAncho(e.nativeEvent.layout.width)}
      style={{ borderRadius: 18, overflow: "hidden", marginBottom: 8, backgroundColor: C.blanco, ...(Platform.OS === "android" ? {} : { shadowColor: C.marino, shadowOpacity: 0.06, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } }) }}>
      {/* Lo que aparece debajo al deslizar */}
      <View style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, flexDirection: "row" }}>
        <View style={{ flex: 1, backgroundColor: C.ok, flexDirection: "row", alignItems: "center", gap: 6, paddingLeft: 20 }}>
          <Ionicons name="checkmark" size={18} color={C.blanco} /><Text style={{ color: C.blanco, fontWeight: "800", fontSize: 12.5 }}>Leído</Text>
        </View>
        <View style={{ flex: 1, backgroundColor: C.marino, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 6, paddingRight: 20 }}>
          <Text style={{ color: C.blanco, fontWeight: "800", fontSize: 12.5 }}>Archivar</Text><Ionicons name="archive-outline" size={18} color={C.blanco} />
        </View>
      </View>
      <Animated.View {...pan.panHandlers} style={{ transform: [{ translateX: x }] }}>
        <Pressable accessibilityRole="button" accessibilityHint="Desliza a la derecha para marcar como leído, a la izquierda para archivar"
          onPress={() => { setAbierta((a) => !a); onTocar(); }}
          style={{ flexDirection: "row", gap: 12, paddingVertical: 13, paddingLeft: 12, paddingRight: 14,
            backgroundColor: dest ? C.marino : nueva ? "#FBFCEB" : C.blanco }}>
          {nueva && !dest ? <View style={{ position: "absolute", left: 0, top: 12, bottom: 12, width: 4, borderTopRightRadius: 4, borderBottomRightRadius: 4, backgroundColor: C.lima }} /> : null}
          <View style={{ width: 42, height: 42, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: dest ? "rgba(207,215,42,0.18)" : est.fondo }}>
            <Ionicons name={icono} size={21} color={dest ? C.lima : est.color} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
              <Text style={{ flex: 1, fontWeight: "800", fontSize: 14.5, color: dest ? C.blanco : C.texto }}>{n.titulo}</Text>
              <Text style={{ fontSize: 11.5, fontWeight: nueva ? "800" : "600", color: dest ? "#C9CDEE" : nueva ? C.naranja : "#718096" }}>{cuando(n.fecha)}</Text>
            </View>
            <Text numberOfLines={abierta ? undefined : 2} style={{ marginTop: 3, fontSize: 13.5, lineHeight: 19, color: claro }}>{n.texto}</Text>
            {n.codigo ? (
              <View style={{ flexDirection: "row", gap: 6, marginTop: 9 }} accessibilityLabel={`Código ${n.codigo.split("").join(" ")}`}>
                {n.codigo.split("").map((c, i) => (
                  <View key={i} style={{ width: 36, height: 42, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: dest ? "rgba(255,255,255,0.1)" : C.marino }}>
                    <Text style={{ color: C.lima, fontSize: 21, fontWeight: "900" }}>{c}</Text>
                  </View>
                ))}
              </View>
            ) : null}
            {n.orden_codigo || acciones.length ? (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 9, alignItems: "center" }}>
                {n.orden_codigo ? (
                  <View style={{ borderRadius: 8, borderWidth: 1, paddingHorizontal: 7, paddingVertical: 3,
                    backgroundColor: dest ? "rgba(255,255,255,0.1)" : C.fondo, borderColor: dest ? "rgba(255,255,255,0.18)" : C.linea }}>
                    <Text style={{ fontSize: 11.5, fontWeight: "800", color: dest ? C.blanco : C.marino }}>{n.orden_codigo} ›</Text>
                  </View>
                ) : null}
                {acciones.map((a) => (
                  <Pressable key={a.texto} accessibilityRole="button" onPress={a.ir}
                    style={{ borderRadius: 10, paddingHorizontal: 12, paddingVertical: 7, borderWidth: a.tono === "no" ? 1 : 0, borderColor: C.linea,
                      backgroundColor: a.tono === "lima" ? C.lima : a.tono === "no" ? C.fondo : C.marino }}>
                    <Text style={{ fontSize: 12.5, fontWeight: "800", color: a.tono === "si" || !a.tono ? C.blanco : C.marino }}>{a.texto}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </View>
        </Pressable>
      </Animated.View>
    </View>
  );
}

/** Lista de la bandeja: filtros, grupos por día, cartas y el estado «Estás al día». */
export function BandejaApp({ rol, lista, setLista, acciones, onArchivar, onToast }: {
  rol: Rol; lista: Notif[]; setLista: (f: (l: Notif[] | null) => Notif[] | null) => void;
  acciones: (n: Notif) => Accion[]; onArchivar: (n: Notif, archivada?: boolean) => void;
  onToast: (texto: string, deshacer?: () => void) => void;
}) {
  const [filtro, setFiltro] = useState("todas");
  const sinLeer = lista.filter((n) => !n.leida);
  const visibles = lista.filter((n) => filtro === "todas" || tipoDe(n) === filtro).sort((a, b) => b.fecha.localeCompare(a.fecha));

  function marcar(n: Notif, leida: boolean) {
    setLista((l) => l?.map((x) => (x.id === n.id ? { ...x, leida } : x)) ?? null);
    api(`/notificaciones/${n.id}/${leida ? "leer" : "no-leida"}`, { body: {} }).then(avisosCambiaron).catch(() => {});
  }
  const leida = (n: Notif) => { if (n.leida) return; marcar(n, true); onToast("Marcado como leído", () => marcar(n, false)); };
  const archivar = (n: Notif) => {
    onArchivar(n, true);  // el servidor lo marca leído al archivarlo; «Deshacer» lo devuelve como estaba
    onToast("Aviso archivado", () => { onArchivar(n, false); if (!n.leida) api(`/notificaciones/${n.id}/no-leida`, { body: {} }).then(avisosCambiaron).catch(() => {}); });
  };

  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7, paddingVertical: 2 }}>
        {FILTROS[rol].map(([k, t]) => (
          <Chip key={k} texto={t} on={filtro === k} onPress={() => setFiltro(k)}
            n={k === "todas" ? sinLeer.length : sinLeer.filter((x) => tipoDe(x) === k).length} />
        ))}
      </ScrollView>
      {!visibles.length ? (
        <View style={{ alignItems: "center", paddingVertical: 56, paddingHorizontal: 26 }}>
          <View style={{ width: 86, height: 86, borderRadius: 30, backgroundColor: C.limaSuave, alignItems: "center", justifyContent: "center", marginBottom: 14 }}>
            <Ionicons name="checkmark-done" size={40} color={C.marino} />
          </View>
          <Text style={{ fontSize: 16, fontWeight: "800", color: C.texto, marginBottom: 4 }}>Estás al día</Text>
          <Text style={{ color: C.gris, textAlign: "center" }}>
            {filtro !== "todas" ? "No tienes avisos de este tipo." : rol === "cliente" ? "Cuando haya novedades de tus servicios te avisaremos aquí." : rol === "caja" ? "Aquí llegan las novedades de las órdenes de tu tienda: clientes, profesionales y retiros." : "Cuando tengas órdenes o novedades te avisaremos aquí."}
          </Text>
        </View>
      ) : (
        <View>
          {GRUPOS.map((g, i) => {
            const del = visibles.filter((n) => grupoDe(n.fecha) === i);
            if (!del.length) return null;
            return (
              <View key={g}>
                <Text style={{ fontSize: 12, fontWeight: "800", color: "#718096", letterSpacing: 0.6, marginTop: 10, marginBottom: 8, marginLeft: 4 }}>{g.toUpperCase()}</Text>
                {del.map((n) => (
                  <Carta key={n.id} n={n} acciones={acciones(n)} onTocar={() => !n.leida && marcar(n, true)} onLeida={() => leida(n)} onArchivar={() => archivar(n)} />
                ))}
              </View>
            );
          })}
          <Text style={{ fontSize: 11.5, color: "#718096", textAlign: "center", marginTop: 6 }}>Desliza → para marcar leído · ← para archivar</Text>
        </View>
      )}
    </>
  );
}

/** Aviso flotante con «Deshacer». */
export function useToast(abajo = 96) {
  const [t, setT] = useState<{ texto: string; deshacer?: () => void } | null>(null);
  const timer = useRef<any>(null);
  function mostrar(texto: string, deshacer?: () => void) {
    clearTimeout(timer.current);
    setT({ texto, deshacer });
    timer.current = setTimeout(() => setT(null), 3500);
  }
  const vista = t ? (
    <View pointerEvents="box-none" style={{ position: "absolute", left: 14, right: 14, bottom: abajo, alignItems: "center" }}>
      <View style={{ width: "100%", maxWidth: 480, backgroundColor: C.marinoOscuro, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <Text style={{ color: C.blanco, fontSize: 13.5, flex: 1 }}>{t.texto}</Text>
        {t.deshacer ? <Pressable accessibilityRole="button" onPress={() => { t.deshacer?.(); setT(null); }}>
          <Text style={{ color: C.lima, fontWeight: "800" }}>Deshacer</Text></Pressable> : null}
      </View>
    </View>
  ) : null;
  return { mostrar, vista };
}
