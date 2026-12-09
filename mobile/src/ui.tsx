// Piezas de interfaz de AHA HOME: colores de AHA VOY (azul marino y verde lima) y la casita de Anunciate.
import { Ionicons } from "@expo/vector-icons";
import QRCode from "qrcode";
import React, { createContext, useContext, useMemo } from "react";
import {
  ActivityIndicator, Image, Modal, Platform, Pressable, RefreshControl, ScrollView, StyleProp, Text, TextInput, TextInputProps, View, ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path, Rect } from "react-native-svg";

import { fileUrl } from "./api";
import { abrirBandeja, alCambiarAvisos } from "./avisosBus";
import { useNav } from "./nav";
import { DecoracionTema } from "./temporada";

export const C = {
  marino: "#21244D", marinoOscuro: "#1A1C3D", marinoSuave: "#2E3266", lima: "#CFD72A", limaSuave: "#F1F3D4",
  fondo: "#F4F7FB", blanco: "#FFFFFF", texto: "#1A1C3D", gris: "#4A5568", linea: "#E2E8F0", borde: "#CBD5E1",
  ok: "#167A45", okSuave: "#E7F6EE", alerta: "#C2410C", alertaSuave: "#FFF1E8", error: "#B42318", errorSuave: "#FDECEC",
  naranja: "#C8461B", naranjaSuave: "#FFF4EC", oscuro: "#121A2E",
};

/** Estilo visual de la app, elegido en el panel (Diseño de la app): «clasico» o «glass» (vidrio translúcido). */
export const ESTILO = { glass: false };

/** Fondo del vidrio translúcido. En Android la sombra (elevation) se ve a través de un fondo transparente y deja un
 *  cuadro gris dentro de la tarjeta, así que allí el vidrio va casi opaco; en iPhone y en la web sigue translúcido. */
export function fondoVidrio(alfa: number): string {
  return Platform.OS === "android" ? "#FBFBFD" : `rgba(255,255,255,${alfa})`;
}

/** Sombra suave de tarjeta. En iPhone y web, la sombra de siempre. En Android NO se usa `elevation`: Android la dibuja
 *  también por debajo de la tarjeta y se asoma como un cuadro gris. `boxShadow` se dibuja solo por fuera del borde. */
export function sombraSuave(alfa = 0.1, radio = 18, y = 10): ViewStyle {
  if (Platform.OS === "android") return { elevation: 0, boxShadow: `0px ${y}px ${radio}px rgba(33,36,77,${alfa})` };
  return { shadowColor: C.marino, shadowOpacity: alfa, shadowRadius: radio, shadowOffset: { width: 0, height: y }, elevation: 3 };
}

/** Superficie de tarjeta según el estilo: blanca con borde, o vidrio translúcido con brillo y sombra suave. */
export function superficie(radio = 16): ViewStyle {
  return ESTILO.glass
    ? { backgroundColor: fondoVidrio(0.64), borderWidth: 1, borderColor: "rgba(255,255,255,0.95)", borderRadius: Math.max(radio, 22),
        ...sombraSuave(0.1, 18, 10) }
    : { backgroundColor: C.blanco, borderWidth: 1, borderColor: C.linea, borderRadius: radio };
}

/** Fondo del estilo glass: dos manchas de color suaves detrás del contenido, para que el vidrio se note. */
export function FondoVidrio() {
  if (!ESTILO.glass) return null;
  return (
    <View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, overflow: "hidden" }}>
      <View style={{ position: "absolute", top: 40, left: -120, width: 380, height: 380, borderRadius: 190, backgroundColor: C.lima, opacity: 0.22 }} />
      <View style={{ position: "absolute", top: 300, right: -140, width: 360, height: 360, borderRadius: 180, backgroundColor: "#8E9AF0", opacity: 0.22 }} />
      <View style={{ position: "absolute", bottom: -80, left: 20, width: 300, height: 300, borderRadius: 150, backgroundColor: C.naranja, opacity: 0.1 }} />
    </View>
  );
}

export type Icono = React.ComponentProps<typeof Ionicons>["name"];

/** Marca de AHA HOME (casa, «H» dentro del rombo y HOME), trazada del diseño para que se vea igual en iPhone, Android y web. */
const MARCA = "M45.59 89.59C44.64 89.32 43.88 88.67 43.56 87.84C43.33 87.28 43.31 85.99 43.52 85.45C44.02 84.14 45.23 83.39 46.72 83.48C47.58 83.53 48.13 83.75 48.69 84.27C49.73 85.24 49.98 86.77 49.30 88.12C48.92 88.90 48.24 89.40 47.30 89.62C46.68 89.77 46.17 89.76 45.59 89.59ZM36.91 86.60L36.91 83.54L37.29 83.54L37.67 83.54L37.67 84.99L37.67 86.45L39.47 86.45L41.27 86.45L41.27 84.99L41.27 83.54L41.65 83.54L42.04 83.54L42.04 86.60L42.04 89.66L41.65 89.66L41.27 89.66L41.27 88.17L41.27 86.68L39.47 86.68L37.67 86.68L37.67 88.17L37.67 89.66L37.29 89.66L36.91 89.66L36.91 86.60ZM50.97 89.61C50.94 89.58 50.92 88.20 50.92 86.55L50.93 83.54L51.38 83.54L51.83 83.54L52.27 84.26C52.52 84.66 53.02 85.49 53.39 86.10L54.07 87.22L54.92 85.82C55.38 85.05 55.88 84.22 56.02 83.98L56.29 83.54L56.70 83.54L57.12 83.54L57.12 86.60L57.12 89.66L56.74 89.66L56.36 89.66L56.36 86.87C56.36 85.33 56.33 84.07 56.30 84.07C56.27 84.07 56.09 84.32 55.91 84.63C54.81 86.50 53.84 88.02 53.76 88.02C53.70 88.02 53.40 87.59 53.08 87.06C52.77 86.53 52.21 85.62 51.85 85.03L51.19 83.96L51.17 86.81C51.16 88.38 51.12 89.66 51.08 89.66C51.05 89.66 51.00 89.64 50.97 89.61ZM58.81 86.60L58.81 83.54L60.91 83.54C62.26 83.54 63.02 83.56 63.02 83.61C63.02 83.66 62.39 83.69 61.29 83.69L59.57 83.69L59.57 85.07L59.57 86.45L60.96 86.45C62.03 86.45 62.33 86.47 62.31 86.54C62.29 86.61 61.92 86.64 60.92 86.66L59.57 86.68L59.57 88.06L59.57 89.43L61.33 89.43C62.85 89.43 63.09 89.45 63.09 89.55C63.09 89.65 62.80 89.66 60.95 89.66L58.81 89.66L58.81 86.60ZM47.31 89.40C48.67 88.92 49.29 86.91 48.62 85.12C48.20 83.99 47.07 83.41 45.90 83.73C44.97 83.98 44.35 84.79 44.18 86.00C43.96 87.55 44.60 88.99 45.69 89.39C46.08 89.53 46.92 89.54 47.31 89.40ZM13.02 87.17L13.02 84.89L13.42 84.94C16.06 85.25 20.46 85.45 24.53 85.45C28.19 85.45 28.89 85.42 31.20 85.15C31.88 85.07 32.71 84.98 33.06 84.95L33.69 84.90L33.69 87.18L33.69 89.46L33.02 89.40C32.65 89.38 31.75 89.29 31.01 89.20C30.27 89.12 29.07 89.01 28.33 88.97C26.59 88.85 20.23 88.92 17.88 89.08C15.55 89.24 14.08 89.34 13.50 89.40L13.02 89.45L13.02 87.17ZM66.31 87.18L66.31 84.90L66.67 84.94C67.31 85.02 71.04 85.29 72.74 85.38C73.65 85.42 75.99 85.46 77.95 85.46C81.60 85.45 82.12 85.43 85.15 85.07C85.88 84.99 86.60 84.92 86.73 84.92L86.98 84.92L86.98 87.17L86.98 89.43L86.71 89.43C86.40 89.43 85.56 89.35 83.50 89.11C82.15 88.95 81.71 88.94 77.60 88.94C74.81 88.94 72.65 88.97 71.78 89.04C68.75 89.25 67.24 89.36 66.79 89.41L66.31 89.45L66.31 87.18ZM20.90 76.95L20.90 73.89L21.08 73.92C21.17 73.94 21.82 73.98 22.51 74.00C23.21 74.03 24.53 74.08 25.46 74.12C32.33 74.41 44.14 74.70 44.06 74.57C44.04 74.54 43.93 74.50 43.80 74.48C43.33 74.38 42.03 73.85 40.93 73.30C39.66 72.66 38.44 71.89 37.44 71.09C36.85 70.62 36.39 70.21 34.50 68.45C34.16 68.14 33.09 67.16 32.12 66.28C28.98 63.41 27.93 62.28 26.82 60.53C25.41 58.31 24.48 55.86 23.99 53.06C23.79 51.91 23.79 48.49 23.99 47.28C24.33 45.25 25.06 43.01 25.93 41.35C26.87 39.53 28.07 37.93 30.01 35.87C30.49 35.36 31.00 34.81 34.22 31.28C35.76 29.60 36.72 28.68 37.81 27.86C42.35 24.43 48.44 23.16 53.87 24.51C56.54 25.18 59.09 26.40 61.13 27.98C61.82 28.52 64.09 30.56 67.95 34.11C70.65 36.59 71.97 38.28 73.16 40.75C74.39 43.30 74.90 45.35 75.08 48.47C75.16 49.89 74.92 52.33 74.54 53.83C73.78 56.85 72.12 59.95 70.10 62.11C69.85 62.38 68.40 63.96 66.89 65.62C65.38 67.29 63.66 69.13 63.06 69.72C60.86 71.93 58.41 73.43 55.49 74.39C55.08 74.52 54.72 74.66 54.69 74.68C54.67 74.71 55.35 74.72 56.21 74.70C57.07 74.68 59.53 74.64 61.68 74.62C65.76 74.57 67.26 74.52 71.52 74.27C74.01 74.13 76.83 73.99 78.35 73.94L79.10 73.92L79.10 76.98L79.10 80.04L77.55 79.99C76.69 79.96 74.50 79.85 72.66 79.74C67.10 79.43 66.47 79.40 62.90 79.33C52.26 79.10 35.15 79.36 23.09 79.94C22.24 79.98 21.41 80.01 21.23 80.01L20.90 80.02L20.90 76.95ZM50.91 74.08C52.47 73.96 54.34 73.15 55.64 72.04C55.90 71.81 56.56 71.14 57.11 70.55L58.10 69.46L58.14 68.13C58.36 61.94 58.48 57.65 58.54 53.90L58.60 51.02L57.95 50.97C57.60 50.95 57.19 50.91 57.04 50.89C54.64 50.59 54.25 50.57 50.27 50.58C47.93 50.58 45.69 50.62 44.83 50.67C42.77 50.81 40.32 51.00 40.29 51.03C40.25 51.08 40.43 59.31 40.54 62.75C40.77 69.38 40.73 68.76 40.96 69.00C41.45 69.53 44.43 72.19 44.91 72.53C46.19 73.44 47.73 74.00 49.23 74.11C49.63 74.14 50.05 74.16 50.15 74.15C50.26 74.14 50.60 74.11 50.91 74.08ZM36.90 61.33C37.09 55.16 37.16 47.23 37.07 42.46C36.99 37.86 36.87 34.80 36.77 34.49C36.72 34.35 36.31 34.77 34.02 37.28C32.53 38.91 31.19 40.38 31.03 40.54C30.88 40.71 30.59 41.02 30.40 41.23C30.07 41.59 29.29 42.44 27.64 44.22C25.26 46.79 24.48 49.69 25.31 52.88C25.55 53.82 25.85 54.45 26.45 55.36C27.16 56.41 26.69 55.96 34.72 63.29C35.65 64.14 36.48 64.91 36.56 65.01L36.72 65.18L36.77 64.58C36.80 64.24 36.86 62.79 36.90 61.33ZM64.52 62.43C65.82 61.01 67.23 59.48 67.65 59.02C68.07 58.56 68.71 57.86 69.07 57.47C69.42 57.07 70.22 56.20 70.83 55.54C71.45 54.87 72.10 54.11 72.30 53.86C72.99 52.91 73.64 51.29 73.82 50.09C73.96 49.11 73.87 47.45 73.63 46.59C73.12 44.75 72.29 43.44 70.72 42.02C70.29 41.64 69.71 41.10 69.41 40.82C69.12 40.54 68.68 40.14 68.44 39.93C67.89 39.44 66.43 38.10 65.69 37.41C64.14 35.95 62.22 34.23 62.15 34.23C62.03 34.23 62.00 34.93 61.87 40.28C61.79 43.55 61.82 56.74 61.91 58.61C61.92 58.87 61.95 59.92 61.98 60.95C62.03 63.09 62.11 65.01 62.14 65.01C62.15 65.01 63.23 63.85 64.52 62.43ZM55.28 47.18C55.68 47.14 56.59 47.05 57.31 46.97L58.60 46.82L58.55 42.61C58.52 40.29 58.45 37.49 58.39 36.37C58.32 35.25 58.24 33.48 58.19 32.43C58.14 31.16 58.08 30.48 58.02 30.41C57.74 30.06 54.25 26.97 53.82 26.68C52.17 25.58 50.46 25.11 48.47 25.22C47.01 25.30 46.12 25.54 44.91 26.18C43.82 26.75 43.13 27.32 41.93 28.63L40.83 29.82L40.78 31.01C40.75 31.66 40.66 33.37 40.58 34.80C40.41 37.70 40.28 42.08 40.28 44.96L40.28 46.84L40.60 46.89C41.15 46.96 44.28 47.17 45.98 47.24C47.83 47.32 54.21 47.27 55.28 47.18ZM14.40 35.36C14.26 35.09 13.77 34.23 13.31 33.45C12.85 32.66 12.48 31.99 12.48 31.96C12.48 31.92 13.11 31.57 13.88 31.18C16.04 30.07 20.67 27.60 22.66 26.51C23.32 26.15 24.23 25.65 24.69 25.40C25.54 24.94 26.61 24.35 29.98 22.45C35.41 19.39 40.53 16.35 43.42 14.47C47.57 11.77 48.47 11.19 49.21 10.73L49.99 10.25L51.05 10.91C51.63 11.27 52.71 11.96 53.45 12.44C58.34 15.64 61.02 17.29 65.96 20.14C68.29 21.48 68.34 21.51 72.66 23.95C73.19 24.24 74.35 24.88 75.23 25.36C79.72 27.81 83.28 29.72 85.87 31.05C86.67 31.46 87.37 31.84 87.42 31.89C87.50 31.96 87.38 32.22 86.86 33.12C86.50 33.75 86.03 34.56 85.83 34.92C85.22 35.99 85.43 35.97 84.07 35.11C83.42 34.70 82.52 34.13 82.08 33.84C76.00 29.94 63.81 22.69 58.46 19.79C58.17 19.63 57.53 19.28 57.04 19.01C56.56 18.74 55.35 18.11 54.36 17.61C53.37 17.11 51.99 16.41 51.28 16.05L49.99 15.40L47.03 16.90C43.42 18.72 41.73 19.64 37.17 22.25C36.46 22.66 35.39 23.27 34.80 23.60C33.57 24.31 32.31 25.05 29.56 26.69C27.85 27.70 26.48 28.53 22.93 30.70C21.84 31.37 18.64 33.38 16.48 34.75C15.54 35.35 14.74 35.83 14.72 35.83C14.69 35.83 14.55 35.62 14.40 35.36Z";

/** Logotipo cuadrado. Con fondo: azul marino y la marca en lima (pantallas claras con poco color).
 *  Sin fondo: el cuadro lima con la marca azul, que se ve bien sobre el azul de los encabezados y sobre el blanco. */
export function Logo({ size = 48, conFondo = true }: { size?: number; conFondo?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <Rect width={100} height={100} rx={14} fill={conFondo ? C.marino : C.lima} />
      <Path d={MARCA} fill={conFondo ? C.lima : C.marino} />
    </Svg>
  );
}

/** Logotipo en relieve (la versión 3D del diseño): para la portada y las pantallas grandes. */
export function Logo3D({ size = 120 }: { size?: number }) {
  return <Image source={require("../assets/logo-3d.png")} style={{ width: size, height: size * 0.99 }} resizeMode="contain" accessibilityIgnoresInvertColors />;
}

/** Pantalla con encabezado azul marino, botón de volver y contenido desplazable. */
/** Dentro de la estación de caja (computadora) cada pantalla va en el área de trabajo, al lado del menú lateral:
 *  sin la barra azul de arriba ni el botón de volver (el menú lateral hace de navegación). */
export const Embebido = createContext(false);
export const useEmbebido = () => useContext(Embebido);

export function Pantalla({ titulo, subtitulo, children, volver = true, derecha, izquierda, onRefresh, refrescando, pie, abajo, fondo = C.fondo }: {
  titulo: string; subtitulo?: string; children: React.ReactNode; volver?: boolean; derecha?: React.ReactNode; izquierda?: React.ReactNode;
  onRefresh?: () => void; refrescando?: boolean; pie?: React.ReactNode; abajo?: React.ReactNode; fondo?: string;
}) {
  const nav = useNav();
  const insets = useSafeAreaInsets();
  const embebido = useEmbebido();
  if (embebido) return (
    <View style={{ flex: 1, backgroundColor: fondo }}>
      <View style={{ paddingHorizontal: 28, paddingTop: 22, paddingBottom: 12, flexDirection: "row", alignItems: "center", gap: 12 }}>
        {izquierda}
        <View style={{ flex: 1 }}>
          <Text style={{ color: C.texto, fontSize: 22, fontWeight: "900" }} numberOfLines={1}>{titulo}</Text>
          {subtitulo ? <Text style={{ color: C.gris, fontSize: 13.5, marginTop: 2 }} numberOfLines={1}>{subtitulo}</Text> : null}
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>{derecha}</View>
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 28, paddingBottom: 32, gap: 14 }} keyboardShouldPersistTaps="handled">{children}</ScrollView>
      {pie ? <View style={{ paddingHorizontal: 28, paddingVertical: 14, borderTopWidth: 1, borderTopColor: C.linea, backgroundColor: C.blanco }}>{pie}</View> : null}
    </View>
  );
  return (
    <View style={{ flex: 1, backgroundColor: fondo }}>
      <FondoVidrio />
      <DecoracionTema />
      <View style={{ backgroundColor: C.marino, paddingTop: insets.top + 8, paddingBottom: 14, paddingHorizontal: 8, flexDirection: "row", alignItems: "center",
        ...(ESTILO.glass ? { borderBottomLeftRadius: 26, borderBottomRightRadius: 26, shadowColor: C.marino, shadowOpacity: 0.25, shadowRadius: 16,
          shadowOffset: { width: 0, height: 8 }, elevation: 6, zIndex: 2 } : null) }}>
        {volver && nav.canGoBack ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Volver" onPress={nav.back} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
            <Ionicons name="chevron-back" size={26} color={C.blanco} />
          </Pressable>
        ) : izquierda ? <View style={{ minWidth: 44, alignItems: "center" }}>{izquierda}</View>
          : <View style={{ width: 44, alignItems: "center" }}><Logo size={30} conFondo={false} /></View>}
        <View style={{ flex: 1, alignItems: "center" }}>
          <Text style={{ color: C.blanco, fontSize: 19, fontWeight: "800", letterSpacing: 0.3 }} numberOfLines={1}>{titulo}</Text>
          {subtitulo ? <Text style={{ color: "#DCDEF0", fontSize: 13, marginTop: 2 }} numberOfLines={1}>{subtitulo}</Text> : null}
        </View>
        <View style={{ minWidth: 44, alignItems: "center", flexDirection: "row", justifyContent: "flex-end" }}>{derecha}</View>
      </View>
      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: (abajo ? (ESTILO.glass ? 110 + insets.bottom : 16) : 32 + insets.bottom), gap: 14 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={onRefresh ? <RefreshControl refreshing={!!refrescando} onRefresh={onRefresh} /> : undefined}
      >
        {children}
      </ScrollView>
      {pie ? <View style={{ padding: 16, paddingBottom: (abajo ? 16 : 16 + insets.bottom), borderTopWidth: 1, borderTopColor: C.linea, backgroundColor: C.blanco }}>{pie}</View> : null}
      {abajo ? (ESTILO.glass ? (
        <View pointerEvents="box-none" style={{ position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 14, paddingBottom: insets.bottom + 12, zIndex: 10, elevation: 10 }}>
          <VeloInferior color={fondo} />
          <View style={{ borderRadius: 32, overflow: "hidden", backgroundColor: C.blanco,
            shadowColor: C.marino, shadowOpacity: 0.18, shadowRadius: 18, shadowOffset: { width: 0, height: 10 }, elevation: 8 }}>{abajo}</View>
        </View>
      ) : <View style={{ paddingBottom: insets.bottom, backgroundColor: C.blanco, borderTopWidth: 1, borderTopColor: C.linea }}>{abajo}</View>) : null}
    </View>
  );
}

export function Tarjeta({ children, style, oscura }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; oscura?: boolean }) {
  return (
    <View style={[oscura ? { backgroundColor: C.marino, borderRadius: ESTILO.glass ? 22 : 16, borderWidth: 0 } : superficie(16), { padding: 16, gap: 10 }, style]}>{children}</View>
  );
}

export function Titulo({ children, color = C.texto }: { children: React.ReactNode; color?: string }) {
  return <Text style={{ fontSize: 18, fontWeight: "800", color }}>{children}</Text>;
}

export function Seccion({ children, color = C.marino }: { children: React.ReactNode; color?: string }) {
  return <Text style={{ fontSize: 12, fontWeight: "800", letterSpacing: 0.7, color, marginTop: 4 }}>{children}</Text>;
}

export function Texto({ children, gris, negrita, size = 15, color }: { children: React.ReactNode; gris?: boolean; negrita?: boolean; size?: number; color?: string }) {
  return <Text style={{ fontSize: size, color: color ?? (gris ? C.gris : C.texto), fontWeight: negrita ? "700" : "400", lineHeight: size * 1.35 }}>{children}</Text>;
}

export function Boton({ titulo, onPress, tipo = "principal", icono, cargando, deshabilitado }: {
  titulo: string; onPress: () => void; tipo?: "principal" | "secundario" | "peligro" | "lima" | "exito" | "naranja"; icono?: Icono;
  cargando?: boolean; deshabilitado?: boolean;
}) {
  const estilos = {
    principal: { bg: C.marino, fg: C.blanco, borde: C.marino },
    secundario: ESTILO.glass ? { bg: "rgba(255,255,255,0.7)", fg: C.marino, borde: "rgba(33,36,77,0.22)" } : { bg: C.blanco, fg: C.marino, borde: C.marino },
    peligro: { bg: C.blanco, fg: C.error, borde: C.borde },
    lima: { bg: C.lima, fg: C.marino, borde: C.lima },
    exito: { bg: C.ok, fg: C.blanco, borde: C.ok },
    naranja: { bg: C.naranja, fg: C.blanco, borde: C.naranja },
  }[tipo];
  const off = deshabilitado || cargando;
  return (
    <Pressable accessibilityRole="button" disabled={off} onPress={onPress}
      style={({ pressed }) => ({ minHeight: 52, borderRadius: 26, paddingHorizontal: 18, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
        backgroundColor: off ? C.linea : estilos.bg, borderWidth: 1.5, borderColor: off ? C.linea : estilos.borde, opacity: pressed ? 0.85 : 1 })}>
      {cargando ? <ActivityIndicator color={estilos.fg} /> : icono ? <Ionicons name={icono} size={20} color={off ? C.gris : estilos.fg} /> : null}
      <Text style={{ color: off ? C.gris : estilos.fg, fontSize: 16, fontWeight: "800" }}>{titulo}</Text>
    </Pressable>
  );
}

export function Campo({ etiqueta, ...props }: TextInputProps & { etiqueta: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontSize: 13, fontWeight: "700", color: C.texto }}>{etiqueta}</Text>
      <TextInput placeholderTextColor="#6B7789" {...props}
        style={[{ minHeight: 48, borderWidth: 1, borderColor: C.borde, borderRadius: 12, paddingHorizontal: 14, fontSize: 16, color: C.texto, backgroundColor: C.blanco },
          props.multiline ? { minHeight: 90, paddingTop: 12, textAlignVertical: "top" } : null, props.style]} />
    </View>
  );
}

/** Opción seleccionable (tipo de artículo, franja, método de pago, grupo…). */
export function Opcion({ texto, activo, onPress, icono }: { texto: string; activo: boolean; onPress: () => void; icono?: Icono }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: activo }} onPress={onPress}
      style={{ minHeight: 44, paddingHorizontal: 14, borderRadius: 12, borderWidth: activo ? 2 : 1, borderColor: activo ? C.marino : C.borde,
        backgroundColor: activo ? C.limaSuave : C.blanco, flexDirection: "row", alignItems: "center", gap: 6, justifyContent: "center" }}>
      {icono ? <Ionicons name={icono} size={18} color={C.marino} /> : null}
      <Text style={{ fontSize: 15, fontWeight: activo ? "800" : "500", color: C.texto }}>{texto}</Text>
    </Pressable>
  );
}

export function Fila({ children, gap = 8, wrap }: { children: React.ReactNode; gap?: number; wrap?: boolean }) {
  return <View style={{ flexDirection: "row", gap, flexWrap: wrap ? "wrap" : "nowrap", alignItems: "center" }}>{children}</View>;
}

export function Etiqueta({ texto, tono = "neutro" }: { texto: string; tono?: "neutro" | "ok" | "alerta" | "error" | "lima" }) {
  const t = { neutro: ["#EEF2F7", "#334155"], ok: [C.okSuave, "#0F5132"], alerta: [C.alertaSuave, "#9A3412"], error: [C.errorSuave, C.error], lima: [C.lima, C.marino] }[tono];
  return (
    <View style={{ alignSelf: "flex-start", backgroundColor: t[0], borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 }}>
      <Text style={{ color: t[1], fontSize: 12, fontWeight: "800" }}>{texto}</Text>
    </View>
  );
}

export function Aviso({ texto, tono = "error" }: { texto?: string | null; tono?: "error" | "ok" | "info" }) {
  if (!texto) return null;
  const t = { error: [C.errorSuave, C.error], ok: [C.okSuave, "#0F5132"], info: [C.limaSuave, C.marino] }[tono];
  return <View style={{ backgroundColor: t[0], borderRadius: 12, padding: 12 }}><Text style={{ color: t[1], fontSize: 14, fontWeight: "600" }}>{texto}</Text></View>;
}

export function Cargando() {
  return <View style={{ padding: 40, alignItems: "center" }}><ActivityIndicator color={C.marino} size="large" /></View>;
}

/** Casilla del checklist. */
export function Casilla({ texto, marcado, onPress, tono = "normal" }: { texto: string; marcado: boolean; onPress: () => void; tono?: "normal" | "obligatorio" }) {
  const borde = tono === "obligatorio" ? C.alerta : "#9AA8BA";
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: marcado }} onPress={onPress}
      style={{ minHeight: 50, borderRadius: 12, borderWidth: 1, borderColor: tono === "obligatorio" ? "#F3D3C2" : C.linea,
        backgroundColor: tono === "obligatorio" ? "#FFF8F4" : C.blanco, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14 }}>
      <View style={{ width: 26, height: 26, borderRadius: 7, borderWidth: marcado ? 0 : 2, borderColor: borde, backgroundColor: marcado ? C.ok : "transparent",
        alignItems: "center", justifyContent: "center" }}>
        {marcado ? <Ionicons name="checkmark" size={18} color={C.blanco} /> : null}
      </View>
      <Text style={{ flex: 1, fontSize: 15, color: C.texto }}>{texto}</Text>
    </Pressable>
  );
}

/** Foto de la persona (o sus iniciales si no hay foto). */
export function Avatar({ nombre, foto, size = 56, borde }: { nombre: string; foto?: string | null; size?: number; borde?: string }) {
  const ini = nombre.split(" ").filter(Boolean).map((x) => x[0]).slice(0, 2).join("").toUpperCase();
  const url = fileUrl(foto);
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: C.marino, alignItems: "center", justifyContent: "center",
      overflow: "hidden", borderWidth: borde ? 3 : 0, borderColor: borde }}>
      {url ? <Image source={{ uri: url }} style={{ width: size, height: size }} /> :
        <Text style={{ color: C.lima, fontWeight: "800", fontSize: size * 0.36 }}>{ini}</Text>}
    </View>
  );
}

export function QR({ valor, size = 220 }: { valor: string; size?: number }) {
  const { d, n } = useMemo(() => {
    const qr = QRCode.create(valor, { errorCorrectionLevel: "M" });
    const count = qr.modules.size;
    let path = "";
    for (let r = 0; r < count; r++) for (let c = 0; c < count; c++) if (qr.modules.get(r, c)) path += `M${c} ${r}h1v1h-1z`;
    return { d: path, n: count };
  }, [valor]);
  return (
    <View style={{ backgroundColor: C.blanco, padding: 14, borderRadius: 20, borderWidth: 1, borderColor: C.linea }}>
      <Svg width={size} height={size} viewBox={`0 0 ${n} ${n}`}>
        <Rect x={0} y={0} width={n} height={n} fill={C.blanco} />
        <Path d={d} fill={C.marino} />
      </Svg>
    </View>
  );
}

/** Botón grande de acceso rápido (menú principal). */
export function Acceso({ titulo, icono, onPress, contador }: { titulo: string; icono: Icono; onPress: () => void; contador?: number }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => ({ flexBasis: "47%", flexGrow: 1, minHeight: 108, borderRadius: 16, borderWidth: 1, borderColor: C.linea, backgroundColor: C.blanco,
        alignItems: "center", justifyContent: "center", gap: 10, padding: 10, opacity: pressed ? 0.85 : 1 })}>
      <View style={{ width: 48, height: 48, borderRadius: 14, backgroundColor: C.limaSuave, alignItems: "center", justifyContent: "center" }}>
        <Ionicons name={icono} size={26} color={C.marino} />
      </View>
      <Text style={{ fontSize: 14, fontWeight: "700", color: C.texto, textAlign: "center" }}>{titulo}</Text>
      {contador ? <View style={{ position: "absolute", top: 10, right: 10, minWidth: 22, height: 22, borderRadius: 11, backgroundColor: C.lima,
        alignItems: "center", justifyContent: "center" }}><Text style={{ fontSize: 12, fontWeight: "800", color: C.marino }}>{contador}</Text></View> : null}
    </Pressable>
  );
}

export const TEXTO_CHECK: Record<string, string> = {
  entrega_en_empaque_original: "Entregado en su empaque original (sin abrir)",
  ubicado_en_sitio: "Ubicado en el sitio que indicó el cliente",
  conexion_electrica: "Conexión eléctrica verificada",
  conexion_hidraulica: "Conexión hidráulica / drenaje",
  nivelacion: "Equipo nivelado",
  prueba_encendido: "Prueba de encendido OK",
  cajas: "Cajas de cartón retiradas",
  anime: "Anime retirado",
  plasticos: "Plásticos retirados",
  flejes: "Flejes retirados",
  precintos: "Precintos de seguridad retirados",
  empaque_entregado_al_cliente: "Caja y empaque entregados al cliente, ordenados (los guarda por la garantía)",
};
export const TEXTO_FOTO: Record<string, string> = { entrega: "Foto de la entrega", instalacion: "Foto del equipo instalado", espacio_limpio: "Foto del espacio limpio" };
export const RESIDUOS = ["cajas", "anime", "plasticos", "flejes", "precintos"];

export function tonoEstado(estado: string): "neutro" | "ok" | "alerta" | "error" | "lima" {
  if (estado === "completado") return "ok";
  if (estado === "cancelado") return "error";
  if (estado === "en_ruta") return "alerta";
  if (estado === "en_progreso") return "lima";
  return "neutro";
}

/** Campana del encabezado con el número de avisos sin leer (se actualiza cada 30 s y al leer una notificación).
 *  En el encabezado azul del teléfono es blanca; en la estación de caja (encabezado claro) es sólida, azul marino sobre
 *  un círculo blanco, y abre la bandeja lateral de notificaciones en lugar de otra pantalla. */
export function Campana() {
  const nav = useNav();
  const embebido = useEmbebido();
  const [n, setN] = React.useState(0);
  React.useEffect(() => {
    let vivo = true;
    const ver = () => { require("./api").api("/notificaciones").then((l: { leida: boolean }[]) => vivo && setN(l.filter((x) => !x.leida).length)).catch(() => {}); };
    ver();
    const t = setInterval(ver, 30000);
    const quitar = alCambiarAvisos(ver);
    return () => { vivo = false; clearInterval(t); quitar(); };
  }, [nav.route]);
  const abrir = () => { if (!abrirBandeja()) nav.push("notificaciones"); };
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Notificaciones${n ? `, ${n} sin leer` : ""}`} onPress={abrir}
      style={({ hovered }: any) => embebido
        ? { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: hovered ? C.limaSuave : C.blanco,
          borderWidth: 1, borderColor: C.borde }
        : { width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
      <Ionicons name={embebido ? "notifications" : "notifications-outline"} size={embebido ? 22 : 23} color={embebido ? C.marino : C.blanco} />
      {n ? <View style={{ position: "absolute", top: embebido ? -3 : 6, right: embebido ? -3 : 4, minWidth: 18, height: 18, borderRadius: 9,
        backgroundColor: embebido ? C.naranja : C.lima, alignItems: "center", justifyContent: "center", paddingHorizontal: 3 }}>
        <Text style={{ fontSize: 11, fontWeight: "900", color: embebido ? C.blanco : C.marino }}>{n > 9 ? "9+" : n}</Text></View> : null}
    </Pressable>
  );
}


/** Botón «Mi cuenta» del encabezado (cerrar sesión y eliminar la cuenta están dentro). */
export function BotonCuenta() {
  const nav = useNav();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Mi cuenta" onPress={() => nav.push("miCuenta")}
      style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
      <Ionicons name="person-circle-outline" size={26} color={C.blanco} />
    </Pressable>
  );
}

/** Velo a todo el ancho detrás del menú flotante: lo que pasa por detrás se desvanece y no asoma por los lados. */
export function VeloInferior({ color = C.fondo }: { color?: string }) {
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, bottom: 0, top: -28 }}>
      {[0.2, 0.45, 0.7, 0.9].map((o) => <View key={o} style={{ height: 7, backgroundColor: color, opacity: o }} />)}
      <View style={{ flex: 1, backgroundColor: color }} />
    </View>
  );
}

/** Menú fijo abajo (Inicio, Pedidos/Órdenes, Avisos/Mapa, Cuenta/Perfil). */
export function MenuInferior({ items }: { items: { icono: Icono; texto: string; activo?: boolean; onPress: () => void; aviso?: number }[] }) {
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: "row", height: 62 }}>
      {items.map((it) => (
        <Pressable key={it.texto} accessibilityRole="tab" accessibilityState={{ selected: !!it.activo }} accessibilityLabel={it.texto} onPress={it.onPress}
          style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 2 }}>
          <View>
            <Ionicons name={it.icono} size={24} color={it.activo ? C.marino : "#6B7789"} />
            {it.aviso ? <View style={{ position: "absolute", top: -4, right: -10, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: C.lima,
              alignItems: "center", justifyContent: "center", paddingHorizontal: 4 }}>
              <Text style={{ fontSize: 11, fontWeight: "900", color: C.marino }}>{it.aviso > 9 ? "9+" : it.aviso}</Text></View> : null}
          </View>
          <Text style={{ fontSize: 11.5, fontWeight: it.activo ? "800" : "500", color: it.activo ? C.marino : "#6B7789" }}>{it.texto}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** Menú ☰ del encabezado: abre una lista de opciones. */
export function MenuHamburguesa({ opciones, icono = "menu", etiqueta = "Menú" }: {
  opciones: { icono: Icono; texto: string; onPress: () => void; peligro?: boolean }[]; icono?: Icono; etiqueta?: string;
}) {
  const [abierto, setAbierto] = React.useState(false);
  const insets = useSafeAreaInsets();
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={etiqueta} onPress={() => setAbierto(true)}
        style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
        <Ionicons name={icono} size={icono === "menu" ? 28 : 22} color={C.blanco} />
      </Pressable>
      <Modal visible={abierto} transparent animationType="fade" onRequestClose={() => setAbierto(false)}>
        <Pressable accessibilityLabel="Cerrar menú" onPress={() => setAbierto(false)} style={{ flex: 1, backgroundColor: "rgba(16,18,40,0.45)" }}>
          <View style={{ marginTop: insets.top + 8, marginHorizontal: 12, backgroundColor: C.blanco, borderRadius: 16, paddingVertical: 6, maxWidth: 360 }}>
            {opciones.map((o) => (
              <Pressable key={o.texto} accessibilityRole="button" onPress={() => { setAbierto(false); o.onPress(); }}
                style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 50, paddingHorizontal: 16 }}>
                <Ionicons name={o.icono} size={22} color={o.peligro ? C.error : C.marino} />
                <Text style={{ fontSize: 16, fontWeight: "700", color: o.peligro ? C.error : C.texto }}>{o.texto}</Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

/** Cantidad de avisos sin leer (para la campana o el menú de abajo). */
export function useAvisos() {
  const [n, setN] = React.useState(0);
  React.useEffect(() => {
    let vivo = true;
    const ver = () => { require("./api").api("/notificaciones").then((l: { leida: boolean }[]) => vivo && setN(l.filter((x) => !x.leida).length)).catch(() => {}); };
    ver();
    const t = setInterval(ver, 30000);
    const quitar = alCambiarAvisos(ver);
    return () => { vivo = false; clearInterval(t); quitar(); };
  }, []);
  return n;
}
