import React, { useState } from "react";
import { Pressable, Text, View } from "react-native";

import { api } from "../../api";
import { useSession } from "../../session";
import { C } from "../../ui";

/** Aviso de verificar el correo: solo para quien se registró solo en la app (tiene plazo de 24 horas).
 *  Los clientes que crea la oficina o la caja no tienen plazo y no lo ven. */
export function AvisoCorreo() {
  const { perfil, recargar } = useSession();
  const [msg, setMsg] = useState<string | null>(null);
  if (!perfil || perfil.email_verificado || !perfil.verificacion_vence) return null;
  const horas = Math.max(0, Math.ceil((new Date(perfil.verificacion_vence).getTime() - Date.now()) / 3600000));
  async function reenviar() {
    try { await api("/auth/reenviar-verificacion", { body: {} }); setMsg(`Te enviamos otro correo a ${perfil?.email}.`); } catch (e: any) { setMsg(e.message); }
  }
  return (
    <View style={{ backgroundColor: C.alertaSuave, borderRadius: 20, padding: 14, gap: 10 }}>
      <Text style={{ fontWeight: "800", color: "#9A3412", fontSize: 15 }}>Verifica tu correo · te quedan {horas} h</Text>
      <Text style={{ color: "#9A3412", fontSize: 14 }}>Abre el correo que te enviamos a {perfil.email} y toca «Verificar mi correo». Si no lo haces en 24 horas, tu registro se elimina.</Text>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Pressable onPress={reenviar} style={{ minHeight: 40, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: "#9A3412", justifyContent: "center" }}>
          <Text style={{ color: "#9A3412", fontWeight: "800" }}>Reenviar correo</Text></Pressable>
        <Pressable onPress={() => recargar().catch(() => {})} style={{ minHeight: 40, paddingHorizontal: 14, borderRadius: 20, backgroundColor: C.marino, justifyContent: "center" }}>
          <Text style={{ color: C.blanco, fontWeight: "800" }}>Ya lo verifiqué</Text></Pressable>
      </View>
      {msg ? <Text style={{ color: "#0F5132" }}>{msg}</Text> : null}
    </View>
  );
}
