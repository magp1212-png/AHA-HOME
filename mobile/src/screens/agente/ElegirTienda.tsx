import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { api } from "../../api";
import { useSession } from "../../session";
import type { TiendaCaja } from "../../types";
import { Aviso, C, Cargando, Logo, Texto } from "../../ui";

type Franquicia = { id: number; nombre: string; tiendas: TiendaCaja[] };

/** Segundo paso del inicio de sesión de la caja sin tienda fija: en qué franquicia y en qué tienda trabaja hoy.
 *  Si el panel le asignó la tienda, este paso no aparece. */
export default function ElegirTienda({ onListo }: { onListo: () => void }) {
  const { perfil, recargar, salir } = useSession();
  const [fs, setFs] = useState<Franquicia[] | null>(null);
  const [fq, setFq] = useState<Franquicia | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState<number | null>(null);
  const actual = perfil?.caja?.tienda;
  useEffect(() => {
    api<Franquicia[]>("/caja/tiendas").then((r) => { setFs(r); if (r.length === 1) setFq(r[0]); }).catch((e) => setError(e.message));
  }, []);

  async function elegir(t: TiendaCaja) {
    setError(null); setEnviando(t.id);
    try { await api("/caja/turno", { body: { tienda_id: t.id } }); await recargar(); onListo(); } catch (e: any) { setError(e.message); }
    setEnviando(null);
  }

  const Tarjeta = ({ titulo, detalle, icono, onPress, activo, cargando }: { titulo: string; detalle?: string; icono: any; onPress: () => void; activo?: boolean; cargando?: boolean }) => (
    <Pressable accessibilityRole="button" onPress={onPress} disabled={cargando}
      style={({ hovered }: any) => ({ flexDirection: "row", alignItems: "center", gap: 14, padding: 16, borderRadius: 16, borderWidth: 2,
        borderColor: activo ? C.marino : hovered ? C.borde : C.linea, backgroundColor: activo ? C.limaSuave : C.blanco })}>
      <View style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: C.limaSuave, alignItems: "center", justifyContent: "center" }}>
        <Ionicons name={icono} size={22} color={C.marino} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontWeight: "800", fontSize: 16, color: C.texto }}>{titulo}</Text>
        {detalle ? <Text style={{ color: C.gris, fontSize: 13 }}>{detalle}</Text> : null}
      </View>
      <Ionicons name={cargando ? "hourglass-outline" : "chevron-forward"} size={20} color={C.gris} />
    </Pressable>
  );

  return (
    <View style={{ flex: 1, backgroundColor: C.fondo, alignItems: "center", justifyContent: "center", padding: 16 }}>
      <View style={{ width: "100%", maxWidth: 560, gap: 14 }}>
        <View style={{ alignItems: "center", gap: 8, marginBottom: 6 }}>
          <Logo size={56} />
          <Text style={{ fontSize: 22, fontWeight: "900", color: C.texto, textAlign: "center" }}>Hola, {perfil?.nombre?.split(" ")[0]}</Text>
          <Texto gris>{fq ? `Paso 2 de 2 · ¿En qué tienda de ${fq.nombre}?` : "Paso 1 de 2 · ¿Para qué franquicia trabajas hoy?"}</Texto>
        </View>
        <Aviso texto={error} />
        {actual && !fq ? (
          <Tarjeta titulo={`Seguir en ${actual.nombre}`} detalle={`${actual.franquicia ? actual.franquicia + " · " : ""}la última tienda donde trabajaste`} icono="refresh"
            onPress={() => elegir(actual)} cargando={enviando === actual.id} activo />
        ) : null}
        {fs === null ? <Cargando /> : null}
        {fs && !fs.length ? <Texto gris>No hay franquicias con tiendas activas. Pídele al superadministrador que las cree en el panel.</Texto> : null}
        {!fq ? fs?.map((f) => <Tarjeta key={f.id} titulo={f.nombre} detalle={`${f.tiendas.length} tienda(s)`} icono="business-outline" onPress={() => setFq(f)} />)
          : fq.tiendas.map((t) => <Tarjeta key={t.id} titulo={t.nombre} detalle={`Zona ${t.zona}${t.direccion ? " · " + t.direccion : ""}`} icono="storefront-outline"
              onPress={() => elegir(t)} cargando={enviando === t.id} activo={actual?.id === t.id} />)}
        <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 6 }}>
          {fq && fs && fs.length > 1 ? <Pressable onPress={() => setFq(null)}><Text style={{ color: C.marino, fontWeight: "800" }}>‹ Otra franquicia</Text></Pressable> : <View />}
          <Pressable onPress={() => salir()}><Text style={{ color: C.gris, fontWeight: "700" }}>Salir</Text></Pressable>
        </View>
      </View>
    </View>
  );
}
