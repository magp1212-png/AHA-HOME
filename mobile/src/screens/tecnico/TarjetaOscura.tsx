import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";

import { C } from "../../ui";

type Icono = React.ComponentProps<typeof Ionicons>["name"];

/** Tarjeta oscura con interruptor (la de «Hoy estás de descanso»): ícono a la izquierda, título con punto de estado,
 *  explicación y el interruptor con el rayo a la derecha. Sigue a los colores del panel. */
export default function TarjetaOscura({ icono, iconoActivo, activo, titulo, texto, etiqueta, cargando, bloqueado, onCambiar, children }: {
  icono: Icono; iconoActivo?: Icono; activo: boolean; titulo: string; texto: string; etiqueta: string;
  cargando?: boolean; bloqueado?: boolean; onCambiar?: () => void; children?: React.ReactNode;
}) {
  const OSCURO = C.oscuro, LIMA = C.lima;
  const sinInterruptor = !onCambiar;
  const desactivado = !!cargando || !!bloqueado || sinInterruptor;
  return (
    <View style={{ backgroundColor: OSCURO, borderRadius: 28, borderWidth: 1.5, borderColor: activo ? "#6B7A1F" : "#2C3350",
      shadowColor: "#0E1030", shadowOpacity: 0.25, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 6, overflow: "hidden" }}>
      <Pressable accessibilityRole={sinInterruptor ? undefined : "switch"} accessibilityState={{ checked: activo, disabled: desactivado }}
        accessibilityLabel={etiqueta} disabled={desactivado} onPress={onCambiar}
        style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 14, padding: 16, opacity: cargando ? 0.7 : 1,
          transform: [{ scale: pressed ? 0.98 : 1 }] })}>
        <View style={{ width: 58, height: 58, borderRadius: 18, alignItems: "center", justifyContent: "center",
          backgroundColor: activo ? LIMA : "#2A3150", shadowColor: LIMA, shadowOpacity: activo ? 0.45 : 0, shadowRadius: 12, elevation: activo ? 6 : 0 }}>
          <Ionicons name={activo && iconoActivo ? iconoActivo : icono} size={26} color={activo ? OSCURO : "#A9AFCB"} />
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
            <View style={{ width: 11, height: 11, borderRadius: 6, marginTop: 4, backgroundColor: activo ? LIMA : "#6B7089" }} />
            <Text style={{ flex: 1, color: C.blanco, fontSize: 15, fontWeight: "900", letterSpacing: 0.6 }}>{titulo}</Text>
          </View>
          <Text style={{ color: "#D5D9EC", fontSize: 13, lineHeight: 18 }}>{texto}</Text>
        </View>
        {sinInterruptor ? null : cargando ? <ActivityIndicator color={LIMA} style={{ width: 66 }} /> : (
          <View style={{ width: 66, height: 38, borderRadius: 19, padding: 4, justifyContent: "center", alignItems: activo ? "flex-end" : "flex-start",
            backgroundColor: activo ? LIMA : "#3A4163", opacity: bloqueado ? 0.6 : 1 }}>
            <View style={{ width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: activo ? OSCURO : "#8A90AD" }}>
              <Ionicons name={bloqueado ? "lock-closed" : "flash"} size={15} color={activo ? LIMA : OSCURO} />
            </View>
          </View>
        )}
      </Pressable>
      {children ? <View style={{ paddingHorizontal: 16, paddingBottom: 16, gap: 8 }}>{children}</View> : null}
    </View>
  );
}

/** Línea de detalle dentro de la tarjeta oscura. */
export function NotaOscura({ children, fuerte }: { children: React.ReactNode; fuerte?: boolean }) {
  return <Text style={{ color: fuerte ? C.lima : "#AEB4D0", fontSize: 12.5, lineHeight: 17, fontWeight: fuerte ? "800" : "400" }}>{children}</Text>;
}
