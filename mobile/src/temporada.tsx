// Temas de temporada (Navidad, Carnaval, Día de las madres…): los programa el panel en Diseño de la app › Temas.
// El servidor ya aplica sus colores y su estilo; aquí se dibujan la decoración del fondo y el saludo del inicio.
import React from "react";
import { Text, View } from "react-native";

import { type Decoracion, temaPara, useInterfaz } from "./interfaz";
import { useSession } from "./session";
import { C } from "./ui";

export const ADORNOS: Record<Decoracion, string[]> = {
  ninguna: [],
  navidad: ["🎄", "❄️", "🎁", "⭐", "❄️", "🔔"],
  ano_nuevo: ["🎆", "🥂", "✨", "🎉", "🕛", "✨"],
  carnaval: ["🎭", "🎊", "🎉", "🪅", "🎶", "🎊"],
  san_valentin: ["❤️", "💝", "🌹", "💕", "❤️", "💌"],
  madres: ["💐", "🌷", "💖", "🌸", "🌷", "💐"],
  padres: ["👔", "🛠️", "💙", "🏆", "⚽", "💙"],
  patria: ["🇻🇪", "⭐", "🎉", "🇻🇪", "⭐", "🎊"],
  halloween: ["🎃", "🦇", "👻", "🍬", "🕸️", "🎃"],
  black_friday: ["🏷️", "🛍️", "💥", "⚡", "🏷️", "🛍️"],
  aniversario: ["🎂", "🎉", "🥳", "🎈", "🎁", "🎈"],
  fiesta: ["🎉", "🎊", "✨", "🎈", "🎉", "✨"],
};

// lugares fijos (en % de la pantalla) para que el adorno quede igual cada vez y no tape botones: bordes y esquinas
const LUGARES = [
  { top: "9%", left: "4%", s: 26, r: -12 }, { top: "16%", right: "6%", s: 22, r: 10 }, { top: "38%", left: "2%", s: 20, r: 8 },
  { top: "52%", right: "3%", s: 26, r: -8 }, { top: "70%", left: "5%", s: 22, r: 14 }, { top: "84%", right: "8%", s: 20, r: -14 },
] as const;

function usePerfilTema() {
  const { perfil } = useSession();
  const ui = useInterfaz();
  const quien = perfil?.rol === "tecnico" || perfil?.rol === "ayudante" ? "tecnico" : "cliente";
  return temaPara(quien, ui);
}

/** Adornos suaves en el fondo de las pantallas mientras dura el tema. */
export function DecoracionTema() {
  const t = usePerfilTema();
  const a = t ? ADORNOS[t.decoracion] ?? [] : [];
  if (!a.length) return null;
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}>
      {LUGARES.map((l, i) => (
        <Text key={i} style={{ position: "absolute", ...l, fontSize: l.s, opacity: 0.32, transform: [{ rotate: `${l.r}deg` }] } as any}>{a[i % a.length]}</Text>
      ))}
    </View>
  );
}

/** Tarjeta de saludo de la temporada, arriba del inicio. */
export function SaludoTema() {
  const t = usePerfilTema();
  if (!t || !t.saludo) return null;
  const a = ADORNOS[t.decoracion] ?? [];
  return (
    <View accessibilityRole="text" accessibilityLabel={t.saludo}
      style={{ flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 22, paddingVertical: 12, paddingHorizontal: 14, backgroundColor: C.marino, overflow: "hidden" }}>
      <View style={{ position: "absolute", right: -18, top: -22, width: 96, height: 96, borderRadius: 48, backgroundColor: C.lima, opacity: 0.18 }} />
      <View style={{ width: 46, height: 46, borderRadius: 16, backgroundColor: "rgba(255,255,255,0.14)", alignItems: "center", justifyContent: "center" }}>
        <Text style={{ fontSize: 26 }}>{a[0] ?? "🎉"}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: C.lima, fontSize: 11.5, fontWeight: "900", letterSpacing: 0.6 }}>{t.nombre.toUpperCase()}</Text>
        <Text style={{ color: C.blanco, fontSize: 15.5, fontWeight: "800" }}>{t.saludo}</Text>
      </View>
      <Text style={{ fontSize: 20 }}>{a.slice(1, 3).join(" ")}</Text>
    </View>
  );
}
