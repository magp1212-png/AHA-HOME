import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "../api";
import { useInterfaz } from "../interfaz";
import { useNav } from "../nav";
import { Boton, C, Logo } from "../ui";

const PASOS: { icono: React.ComponentProps<typeof Ionicons>["name"]; titulo: string; detalle: string }[] = [
  { icono: "storefront-outline", titulo: "Retiramos tu compra", detalle: "en la tienda" },
  { icono: "car-outline", titulo: "La llevamos a tu casa", detalle: "con seguimiento en vivo" },
  { icono: "construct-outline", titulo: "Desembalamos e instalamos", detalle: "técnicos verificados" },
  { icono: "trash-outline", titulo: "Nos llevamos los desechos", detalle: "cajas, anime y plásticos" },
];

/** Un paso del servicio como mosaico: número, ícono, título y detalle. Las casillas oscuras y claras se alternan en damero. */
function Mosaico({ n, icono, titulo, detalle, oscuro, ancho }: { n: number; icono: React.ComponentProps<typeof Ionicons>["name"]; titulo: string; detalle: string; oscuro: boolean; ancho: string }) {
  return (
    <View accessible accessibilityLabel={`Paso ${n}: ${titulo}, ${detalle}`}
      style={{ width: ancho as any, borderRadius: 16, padding: 12, justifyContent: "space-between", gap: 8,
        backgroundColor: oscuro ? C.marino : C.fondo, borderWidth: 1, borderColor: oscuro ? C.marino : C.linea }}>
      <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between" }}>
        <View style={{ width: 38, height: 38, borderRadius: 11, backgroundColor: C.lima, alignItems: "center", justifyContent: "center" }}>
          <Ionicons name={icono} size={20} color={C.marino} />
        </View>
        <Text style={{ fontSize: 17, fontWeight: "900", color: oscuro ? "rgba(255,255,255,0.28)" : C.borde }}>{String(n).padStart(2, "0")}</Text>
      </View>
      <View style={{ gap: 2 }}>
        <Text style={{ color: oscuro ? C.blanco : C.texto, fontWeight: "800", fontSize: 14.5, lineHeight: 18 }}>{titulo}</Text>
        <Text style={{ color: oscuro ? "rgba(255,255,255,0.78)" : C.gris, fontSize: 12.5, lineHeight: 16 }}>{detalle}</Text>
      </View>
    </View>
  );
}

/** Portada para el cliente: logotipo, qué hacemos en 4 pasos (mosaico) y dos botones para empezar. */
export default function Inicio() {
  const nav = useNav();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const cuatro = width >= 760;  // pantalla ancha: los 4 pasos en una fila; teléfono: cuadrícula de 2 × 2
  // En pruebas internas (modo equipo) solo entran la caja, el centro de control, el superadmin y el CEO
  const [soloEquipo, setSoloEquipo] = useState(false);
  const ui = useInterfaz();
  const pasos = PASOS.map((p, i) => ({ ...p, ...(ui?.portada.pasos[i] || {}) }));
  useEffect(() => { api<{ solo_equipo?: boolean }>("/salud").then((r) => setSoloEquipo(!!r.solo_equipo)).catch(() => {}); }, []);
  return (
    <View style={{ flex: 1, backgroundColor: C.blanco }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, paddingTop: insets.top + 40, paddingBottom: insets.bottom + 16, paddingHorizontal: 22, gap: 10,
        width: "100%", maxWidth: 860, alignSelf: "center" }}>
        {/* tocar y mantener el logotipo abre la configuración del servidor (solo para pruebas) */}
        <Pressable accessibilityRole="image" accessibilityLabel="AHA HOME" onLongPress={() => nav.push("servidor")} delayLongPress={1500}
          style={{ alignItems: "center", gap: 6 }}>
          <Logo size={96} conFondo={false} />
          <Text style={{ color: C.marino, fontSize: 36, fontWeight: "900", letterSpacing: 1 }}>{ui?.marca.nombre || "AHA HOME"}</Text>
        </Pressable>
        <Text style={{ color: C.marino, fontSize: 24, fontWeight: "900", textAlign: "center", marginTop: 8 }}>{ui?.portada.titulo || "Hacemos todo por ti"}</Text>
        <Text style={{ color: C.gris, fontSize: 15, textAlign: "center", lineHeight: 21 }}>
          {ui?.portada.subtitulo || "Desde la compra en tu tienda hasta tu casa, con tu compra instalada y sin cajas que botar."}
        </Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 8, marginTop: 6 }}>
          {pasos.map((p, i) => (
            <Mosaico key={i} n={i + 1} icono={p.icono} titulo={p.titulo} detalle={p.detalle}
              oscuro={cuatro ? i % 2 === 0 : i === 0 || i === 3} ancho={cuatro ? "23.8%" : "48.6%"} />
          ))}
        </View>
        <View style={{ flex: 1, minHeight: 16 }} />
        <View style={{ gap: 10 }}>
          {soloEquipo ? (
            <>
              <Text style={{ color: C.gris, fontSize: 14, textAlign: "center" }}>Versión de pruebas para el equipo: caja, centro de control y superadministrador.</Text>
              <Boton titulo="ENTRAR · EQUIPO AHA HOME" onPress={() => nav.push("login")} />
            </>
          ) : <>
          <Boton titulo={ui?.portada.boton_crear || "CREAR MI CUENTA"} tipo="naranja" onPress={() => nav.push("registroCliente")} />
          <Boton titulo={ui?.portada.boton_entrar || "YA TENGO CUENTA · ENTRAR"} onPress={() => nav.push("login")} />
          <Pressable accessibilityRole="button" onPress={() => nav.push("loginTecnico")} style={{ minHeight: 44, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ color: C.gris, fontSize: 14 }}>¿Eres profesional de AHA HOME? <Text style={{ fontWeight: "800", color: C.marino, textDecorationLine: "underline" }}>Entra aquí</Text></Text>
          </Pressable>
          </>}
        </View>
      </ScrollView>
    </View>
  );
}
