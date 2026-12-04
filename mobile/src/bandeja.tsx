// Menú ☰ como bandeja lateral: entra deslizándose de izquierda a derecha, con la foto, el nombre y el símbolo
// de verificado arriba, las secciones en el medio y «Cerrar sesión» al final.
import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useRef, useState } from "react";
import { Animated, Easing, Modal, Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useSession } from "./session";
import { Avatar, C, fondoVidrio, type Icono, useAvisos } from "./ui";

export type ItemBandeja = { icono: Icono; texto: string; onPress: () => void; avisos?: boolean };

const ROL: Record<string, string> = { cliente: "Cliente", tecnico: "Profesional", ayudante: "Ayudante" };

export function MenuBandeja({ items, claro }: { items: ItemBandeja[]; claro?: boolean }) {
  const { perfil, salir } = useSession();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const avisos = useAvisos();
  const ancho = Math.min(width * 0.84, 340);
  const [visible, setVisible] = useState(false);
  const x = useRef(new Animated.Value(-ancho)).current;

  useEffect(() => {
    if (!visible) return;
    x.setValue(-ancho);
    Animated.timing(x, { toValue: 0, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [visible]);
  function cerrar(despues?: () => void) {
    Animated.timing(x, { toValue: -ancho, duration: 200, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(() => {
      setVisible(false);
      despues?.();
    });
  }
  const fondo = x.interpolate({ inputRange: [-ancho, 0], outputRange: [0, 1] });
  const verificado = !!perfil?.identidad_verificada;
  const grupo = perfil?.tecnico?.grupo ? (perfil.tecnico.grupo === "RETEN" ? "Retén" : `Grupo ${perfil.tecnico.grupo}`) : null;

  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel="Menú" onPress={() => setVisible(true)}
        style={claro ? { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: fondoVidrio(0.82),
          borderWidth: 1, borderColor: "rgba(255,255,255,0.95)", shadowColor: C.marino, shadowOpacity: 0.09, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 3 }
          : { width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
        <Ionicons name="menu" size={claro ? 24 : 28} color={claro ? C.marino : C.blanco} />
      </Pressable>
      <Modal visible={visible} transparent animationType="none" onRequestClose={() => cerrar()}>
        <Animated.View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(16,18,40,0.5)", opacity: fondo }}>
          <Pressable accessibilityLabel="Cerrar menú" style={{ flex: 1 }} onPress={() => cerrar()} />
        </Animated.View>
        <Animated.View accessibilityViewIsModal style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: ancho, backgroundColor: C.blanco,
          borderTopRightRadius: 26, borderBottomRightRadius: 26, overflow: "hidden", transform: [{ translateX: x }],
          shadowColor: "#0E1030", shadowOpacity: 0.3, shadowRadius: 24, shadowOffset: { width: 8, height: 0 }, elevation: 16 }}>
          {/* cabecera: foto, nombre y verificado */}
          <View style={{ backgroundColor: C.marino, paddingTop: insets.top + 18, paddingBottom: 20, paddingHorizontal: 20, gap: 10 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" }}>
              <View>
                <Avatar nombre={perfil?.nombre ?? "?"} foto={perfil?.foto ?? undefined} size={68} borde={C.lima} />
                {verificado ? (
                  <View style={{ position: "absolute", right: -2, bottom: -2, width: 24, height: 24, borderRadius: 12, backgroundColor: C.marino,
                    alignItems: "center", justifyContent: "center" }}>
                    <Ionicons name="checkmark-circle" size={22} color={C.lima} />
                  </View>
                ) : null}
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Cerrar menú" onPress={() => cerrar()}
                style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(255,255,255,0.12)", alignItems: "center", justifyContent: "center" }}>
                <Ionicons name="close" size={22} color={C.blanco} />
              </Pressable>
            </View>
            <View style={{ gap: 2 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <Text style={{ color: C.blanco, fontSize: 19, fontWeight: "900" }} numberOfLines={2}>{perfil?.nombre}</Text>
                {verificado ? <Ionicons name="checkmark-circle" size={18} color={C.lima} accessibilityLabel="Verificado" /> : null}
              </View>
              <Text style={{ color: "#C9CCE6", fontSize: 13.5 }}>
                {[ROL[perfil?.rol ?? ""] ?? "", grupo, perfil?.tecnico?.tienda].filter(Boolean).join(" · ")}
              </Text>
              <View style={{ alignSelf: "flex-start", marginTop: 6, flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4,
                backgroundColor: verificado ? "rgba(207,215,42,0.16)" : "rgba(255,255,255,0.1)" }}>
                <Ionicons name={verificado ? "shield-checkmark" : "time-outline"} size={13} color={verificado ? C.lima : "#C9CCE6"} />
                <Text style={{ fontSize: 12, fontWeight: "800", color: verificado ? C.lima : "#C9CCE6" }}>{verificado ? "Identidad verificada" : "Verificación pendiente"}</Text>
              </View>
            </View>
          </View>
          {/* secciones */}
          <ScrollView contentContainerStyle={{ paddingVertical: 10, paddingHorizontal: 10, gap: 2 }}>
            {items.map((it) => (
              <Pressable key={it.texto} accessibilityRole="button" onPress={() => cerrar(it.onPress)}
                style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 14, minHeight: 52, paddingHorizontal: 12, borderRadius: 14,
                  backgroundColor: pressed ? "#EEF0F7" : "transparent" })}>
                <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: C.limaSuave, alignItems: "center", justifyContent: "center" }}>
                  <Ionicons name={it.icono} size={20} color={C.marino} />
                </View>
                <Text style={{ flex: 1, fontSize: 15.5, fontWeight: "700", color: C.texto }}>{it.texto}</Text>
                {it.avisos && avisos ? (
                  <View style={{ minWidth: 22, height: 22, borderRadius: 11, backgroundColor: C.naranja, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 }}>
                    <Text style={{ color: C.blanco, fontSize: 11.5, fontWeight: "900" }}>{avisos > 99 ? "99+" : avisos}</Text>
                  </View>
                ) : <Ionicons name="chevron-forward" size={18} color="#A0A8BA" />}
              </Pressable>
            ))}
          </ScrollView>
          {/* al final: cerrar sesión */}
          <View style={{ borderTopWidth: 1, borderTopColor: C.linea, paddingHorizontal: 16, paddingTop: 12, paddingBottom: insets.bottom + 16 }}>
            <Pressable accessibilityRole="button" onPress={() => cerrar(salir)}
              style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 50, borderRadius: 25,
                borderWidth: 1.5, borderColor: C.error, backgroundColor: pressed ? C.errorSuave : C.blanco })}>
              <Ionicons name="log-out-outline" size={20} color={C.error} />
              <Text style={{ color: C.error, fontSize: 15.5, fontWeight: "800" }}>Cerrar sesión</Text>
            </Pressable>
          </View>
        </Animated.View>
      </Modal>
    </>
  );
}
