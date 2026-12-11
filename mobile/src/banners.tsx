// Banners del inicio (cliente y profesional): mensajes de AHA HOME y publicidad de aliados.
// Se manejan desde el panel (Anuncios): a quién se muestran, fechas, colores, logo y arte de temporada a todo el banner.
import React, { useEffect, useState } from "react";
import { Image, Linking, Modal, Platform, Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native";

import { api, fileUrl } from "./api";
import { useNav } from "./nav";
import { C, Logo } from "./ui";

export type Banner = { id: number; tipo: "aha" | "aliado"; etiqueta: string; titulo: string; texto: string; boton: string; enlace: string;
                       imagen: string | null; color: "lima" | "azul" | "marino" | "naranja" | "verde";
                       para?: "cliente" | "tecnico" | "todos"; fondo?: string | null;
                       // 1.3.9: adónde lleva el botón y qué versión de la prueba A/B le tocó a esta persona
                       destino?: "web" | "whatsapp" | "pantalla" | "codigo"; pantalla?: string; codigo?: string; variante?: "A" | "B" };
export const COLORES_BANNER: Banner["color"][] = ["lima", "azul", "marino", "naranja", "verde"];

/** Colores de cada banner. Se calcula al dibujar, para que siga a los colores del panel y del tema de temporada. */
export function colorBanner(c: Banner["color"]): { fondo: string; texto: string; boton: string; botonTexto: string } {
  switch (c) {
    case "azul": return { fondo: "#2A78D6", texto: C.blanco, boton: C.blanco, botonTexto: "#1B4F95" };
    case "marino": return { fondo: C.marino, texto: C.blanco, boton: C.lima, botonTexto: C.marino };
    case "naranja": return { fondo: C.naranja, texto: C.blanco, boton: C.blanco, botonTexto: C.naranja };
    case "verde": return { fondo: "#1E8A4C", texto: C.blanco, boton: C.blanco, botonTexto: "#1E8A4C" };
    default: return { fondo: C.lima, texto: C.marino, boton: C.marino, botonTexto: C.lima };
  }
}

/** ¿El banner hace algo al tocarlo? (abre una página o WhatsApp, una pantalla de la app o muestra un código) */
export const tocable = (b: Banner) => !!(b.enlace || (b.destino === "pantalla" && b.pantalla) || (b.destino === "codigo" && b.codigo));

/** Abrir un banner: cuenta el toque (con su versión A/B) y lleva a su destino. Devuelve el modal del código promocional. */
export function useAbrirBanner(): [(b: Banner) => void, React.ReactNode] {
  const nav = useNav();
  const [codigo, setCodigo] = useState<Banner | null>(null);
  const [copiado, setCopiado] = useState(false);
  const { width, height } = useWindowDimensions();
  const abrir = (b: Banner) => {
    api(`/banners/${b.id}/clic`, { body: { variante: b.variante ?? "A" } }).catch(() => {});
    if (b.destino === "codigo" && b.codigo) { setCopiado(false); setCodigo(b); return; }
    if (b.destino === "pantalla" && b.pantalla) { nav.push(b.pantalla); return; }
    if (b.enlace) Linking.openURL(b.enlace);
  };
  const web = Platform.OS === "web" && typeof navigator !== "undefined" && !!navigator.clipboard;
  const modal = (
    <Modal visible={!!codigo} transparent animationType="fade" onRequestClose={() => setCodigo(null)}>
      <Pressable onPress={() => setCodigo(null)} style={{ position: "absolute", left: 0, top: 0, width, height, backgroundColor: "rgba(10,12,30,0.55)", alignItems: "center", justifyContent: "center", padding: 24 }}>
        <Pressable onPress={() => {}} style={{ width: "100%", maxWidth: 360, borderRadius: 24, backgroundColor: C.blanco, padding: 22, alignItems: "center", gap: 10 }}>
          <Text style={{ fontSize: 13, fontWeight: "800", color: C.marino, opacity: 0.7 }}>{codigo?.etiqueta || "CÓDIGO PROMOCIONAL"}</Text>
          <Text style={{ fontSize: 18, fontWeight: "800", color: C.marino, textAlign: "center" }}>{codigo?.titulo}</Text>
          <View style={{ borderRadius: 16, borderWidth: 2, borderStyle: "dashed", borderColor: C.marino, paddingHorizontal: 22, paddingVertical: 12, marginVertical: 4 }}>
            <Text selectable style={{ fontSize: 28, fontWeight: "900", letterSpacing: 2, color: C.marino }} accessibilityLabel={`Código ${codigo?.codigo}`}>{codigo?.codigo}</Text>
          </View>
          <Text style={{ fontSize: 13, color: "#55597A", textAlign: "center" }}>Muéstralo en la tienda o úsalo con el aliado para recibir el beneficio.</Text>
          {web ? (
            <Pressable accessibilityRole="button" onPress={() => { navigator.clipboard.writeText(codigo?.codigo ?? "").then(() => setCopiado(true)).catch(() => {}); }}
              style={{ borderRadius: 14, backgroundColor: C.lima, paddingHorizontal: 20, height: 44, justifyContent: "center", alignSelf: "stretch", alignItems: "center" }}>
              <Text style={{ fontWeight: "900", color: C.marino }}>{copiado ? "¡Copiado!" : "Copiar código"}</Text>
            </Pressable>
          ) : null}
          <Pressable accessibilityRole="button" onPress={() => setCodigo(null)} style={{ height: 40, justifyContent: "center" }}>
            <Text style={{ fontWeight: "800", color: C.marino }}>Cerrar</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
  return [abrir, modal];
}

/** Los banners que le tocan a quien abrió la app (el servidor los filtra por perfil, fechas y público).
 *  Al cargarlos, avisa cuáles se mostraron: así el panel cuenta las vistas de cada día. */
export function useBanners() {
  const [banners, setBanners] = useState<{ aha: Banner[]; aliados: Banner[] }>({ aha: [], aliados: [] });
  useEffect(() => {
    api<{ aha: Banner[]; aliados: Banner[] }>("/banners").then((r) => {
      setBanners(r);
      const items = [...r.aha, ...r.aliados].map((b) => ({ id: b.id, variante: b.variante ?? "A" }));
      if (items.length) api("/banners/vistas", { body: { items } }).catch(() => {});
    }).catch(() => {});
  }, []);
  return banners;
}

/** Arte a todo el banner (por ejemplo, uno de Navidad): la imagen ocupa todo. */
function ConArte({ b, ancho, alto }: { b: Banner; ancho: number; alto: number }) {
  return (
    <View style={{ width: ancho, height: alto, borderRadius: 22, overflow: "hidden", backgroundColor: C.marino }}>
      <Image source={{ uri: fileUrl(b.fondo!) ?? undefined }} style={{ position: "absolute", width: "100%", height: "100%" }} resizeMode="cover"
        accessibilityIgnoresInvertColors />
      {/* con arte, el título es solo el nombre del banner; el texto, si lo hay, va abajo sobre una franja */}
      {b.texto ? (
        <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: "rgba(10,12,30,0.55)" }}>
          <Text style={{ color: C.blanco, fontWeight: "900", fontSize: 15.5 }} numberOfLines={1}>{b.titulo}</Text>
          <Text style={{ color: "#E4E6F2", fontSize: 12.5 }} numberOfLines={1}>{b.texto}</Text>
        </View>
      ) : null}
    </View>
  );
}

/** Carrusel de mensajes de AHA HOME (azul marino con el logo, o arte de temporada). */
export function CarruselAha({ banners }: { banners: Banner[] }) {
  const { width } = useWindowDimensions();
  const ancho = Math.min(width, 520) - 32;
  const [abrir, modal] = useAbrirBanner();
  if (!banners.length) return null;
  return (
    <>{modal}
    <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16 }}
      contentContainerStyle={{ paddingHorizontal: 16, gap: 10 }} snapToInterval={ancho + 10} decelerationRate="fast">
      {banners.map((m) => (
        <Pressable key={m.id} accessibilityRole={tocable(m) ? "link" : undefined} accessibilityLabel={m.titulo} disabled={!tocable(m)} onPress={() => abrir(m)}>
          {m.fondo ? <ConArte b={m} ancho={ancho} alto={132} /> : (
            <View style={{ width: ancho, borderRadius: 22, backgroundColor: C.marino, padding: 14, flexDirection: "row", alignItems: "center", gap: 12 }}>
              <View style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: "rgba(255,255,255,0.14)", alignItems: "center", justifyContent: "center" }}>
                <Logo size={30} conFondo={false} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: C.lima, fontWeight: "900", fontSize: 16 }}>{m.titulo}</Text>
                {m.texto ? <Text style={{ color: "#DCDEF0", fontSize: 13.5 }}>{m.texto}</Text> : null}
              </View>
            </View>
          )}
        </Pressable>
      ))}
    </ScrollView>
    </>
  );
}

/** Carrusel de aliados. */
export function CarruselAliados({ banners, titulo }: { banners: Banner[]; titulo: string }) {
  const { width } = useWindowDimensions();
  const ancho = Math.min(width, 520) - 70;
  const [abrir, modal] = useAbrirBanner();
  if (!banners.length) return null;
  return (
    <>
      {modal}
      {titulo ? <Text style={{ fontSize: 20, fontWeight: "800", color: C.texto, marginTop: 4 }}>{titulo}</Text> : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}
        snapToInterval={ancho + 12} decelerationRate="fast">
        {banners.map((a) => <TarjetaAliado key={a.id} a={a} ancho={ancho} onPress={() => abrir(a)} />)}
      </ScrollView>
    </>
  );
}

export function TarjetaAliado({ a, ancho, onPress }: { a: Banner; ancho: number; onPress?: () => void }) {
  const col = colorBanner(a.color);
  if (a.fondo) {
    return (
      <Pressable accessibilityRole={tocable(a) ? "link" : undefined} accessibilityLabel={a.titulo} disabled={!onPress || !tocable(a)} onPress={onPress}>
        <ConArte b={a} ancho={ancho} alto={150} />
      </Pressable>
    );
  }
  return (
    <Pressable accessibilityRole={tocable(a) ? "link" : undefined} disabled={!onPress || !tocable(a)} onPress={onPress}
      style={{ width: ancho, height: 150, borderRadius: 22, backgroundColor: col.fondo, padding: 16, overflow: "hidden" }}>
      {a.etiqueta ? <Text style={{ color: col.texto, fontSize: 11, fontWeight: "900", letterSpacing: 0.6, opacity: 0.85 }}>{a.etiqueta}</Text> : null}
      <Text style={{ color: col.texto, fontSize: 20, fontWeight: "800", marginTop: 6, maxWidth: "62%" }} numberOfLines={2}>{a.titulo}</Text>
      {a.texto ? <Text style={{ color: col.texto, fontSize: 12.5, maxWidth: "62%", opacity: 0.9 }} numberOfLines={2}>{a.texto}</Text> : null}
      {a.boton ? (
        <View style={{ position: "absolute", left: 16, bottom: 16, borderRadius: 15, paddingHorizontal: 14, height: 30, justifyContent: "center", backgroundColor: col.boton }}>
          <Text style={{ fontSize: 12, fontWeight: "900", color: col.botonTexto }}>{a.boton}</Text>
        </View>
      ) : null}
      <View style={{ position: "absolute", right: 16, top: 33, width: 84, height: 84, borderRadius: 22, overflow: "hidden", alignItems: "center", justifyContent: "center",
        borderWidth: a.imagen ? 0 : 2, borderStyle: "dashed", borderColor: "rgba(255,255,255,0.6)", backgroundColor: a.imagen ? C.blanco : "rgba(255,255,255,0.18)" }}>
        {a.imagen ? <Image source={{ uri: fileUrl(a.imagen) ?? undefined }} style={{ width: 84, height: 84 }} resizeMode="contain" />
          : <Text style={{ fontSize: 11, fontWeight: "800", color: col.texto, textAlign: "center" }}>LOGO DEL{"\n"}ALIADO</Text>}
      </View>
    </Pressable>
  );
}
