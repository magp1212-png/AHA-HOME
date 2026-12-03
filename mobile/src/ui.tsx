// Piezas de interfaz de AHA HOME: colores de AHA VOY (azul marino y verde lima) y la casita de Anunciate.
import { Ionicons } from "@expo/vector-icons";
import QRCode from "qrcode";
import React, { createContext, useContext, useMemo } from "react";
import {
  ActivityIndicator, Image, Modal, Pressable, RefreshControl, ScrollView, StyleProp, Text, TextInput, TextInputProps, View, ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { G, Path, Rect } from "react-native-svg";

import { fileUrl } from "./api";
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

/** Superficie de tarjeta según el estilo: blanca con borde, o vidrio translúcido con brillo y sombra suave. */
export function superficie(radio = 16): ViewStyle {
  return ESTILO.glass
    ? { backgroundColor: "rgba(255,255,255,0.64)", borderWidth: 1, borderColor: "rgba(255,255,255,0.95)", borderRadius: Math.max(radio, 22),
        shadowColor: C.marino, shadowOpacity: 0.1, shadowRadius: 18, shadowOffset: { width: 0, height: 10 }, elevation: 3 }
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

/** «Go» en Inter Black cursiva (sensación de movimiento), convertido a trazo para que se vea igual en iPhone, Android y web. */
const GO = "M38.95898692810458 68.75C45.02794117647059 68.75 49.95996732026144 65.1470588235294 51.0328431372549 58.613725490196074L51.609313725490196 55.10686274509804H41.0406862745098L40.288071895424835 59.71862745098039H44.595588235294116C44.09918300653595 61.70424836601307 42.24166666666667 63.113398692810456 39.29526143790849 63.113398692810456C36.6531045751634 63.113398692810456 35.38807189542484 61.57614379084967 35.38807189542484 58.8218954248366C35.38807189542484 54.56241830065359 37.66192810457517 49.88660130718954 42.177614379084964 49.88660130718954C44.03513071895425 49.88660130718954 45.10800653594771 50.81535947712418 45.236111111111114 52.448692810457516H51.769444444444446C52.089705882352945 47.372549019607845 47.71813725490196 44.25 42.32173202614379 44.25C34.29918300653595 44.25 28.790686274509806 50.87941176470588 28.790686274509806 58.86993464052287C28.790686274509806 65.01895424836601 32.69787581699347 68.75 38.95898692810458 68.75ZM60.67271241830065 68.75C67.46225490196078 68.75 71.20931372549019 63.67385620915032 71.20931372549019 57.90915032679739C71.20931372549019 53.32941176470588 68.3109477124183 50.30294117647058 63.05866013071895 50.30294117647058C56.317156862745094 50.30294117647058 52.49003267973856 55.33104575163399 52.49003267973856 61.1437908496732C52.49003267973856 65.73954248366013 55.388398692810455 68.75 60.67271241830065 68.75ZM60.928921568627445 63.94607843137255C59.72794117647058 63.94607843137255 58.95931372549019 63.03333333333333 58.95931372549019 61.36797385620915C58.95931372549019 59.2062091503268 59.88807189542483 55.10686274509804 62.80245098039215 55.10686274509804C63.98741830065359 55.10686274509804 64.74003267973856 55.955555555555556 64.74003267973856 57.60490196078431C64.74003267973856 59.75065359477124 63.79526143790849 63.94607843137255 60.928921568627445 63.94607843137255Z";

/** La casita de Anunciate con los colores de AHA VOY y «Go» en azul marino. */
export function Logo({ size = 48, conFondo = true }: { size?: number; conFondo?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      {conFondo && <Rect width={100} height={100} rx={24} fill={C.marino} />}
      <G transform={conFondo ? "translate(12 10) scale(0.76)" : undefined}>
        <Path d="M50 13 L85 38.5 Q87.5 40.3 87.5 43.4 L87.5 69 Q87.5 76 80.5 76 L45 76 L29.5 88.5 Q26.5 90.8 26.5 87 L26.5 76 L19.5 76 Q12.5 76 12.5 69 L12.5 43.4 Q12.5 40.3 15 38.5 Z"
          fill={C.lima} stroke={C.lima} strokeWidth={5} strokeLinejoin="round" />
        <Path d={GO} fill={C.marino} />
      </G>
    </Svg>
  );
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

/** Campana del encabezado con el número de avisos sin leer (se actualiza cada 30 s). */
export function Campana() {
  const nav = useNav();
  const [n, setN] = React.useState(0);
  React.useEffect(() => {
    let vivo = true;
    const ver = () => { require("./api").api("/notificaciones").then((l: { leida: boolean }[]) => vivo && setN(l.filter((x) => !x.leida).length)).catch(() => {}); };
    ver();
    const t = setInterval(ver, 30000);
    return () => { vivo = false; clearInterval(t); };
  }, [nav.route]);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Notificaciones${n ? `, ${n} sin leer` : ""}`} onPress={() => nav.push("notificaciones")}
      style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
      <Ionicons name="notifications-outline" size={23} color={C.blanco} />
      {n ? <View style={{ position: "absolute", top: 6, right: 4, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: C.lima, alignItems: "center", justifyContent: "center", paddingHorizontal: 3 }}>
        <Text style={{ fontSize: 11, fontWeight: "900", color: C.marino }}>{n > 9 ? "9+" : n}</Text></View> : null}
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
    return () => { vivo = false; clearInterval(t); };
  }, []);
  return n;
}
