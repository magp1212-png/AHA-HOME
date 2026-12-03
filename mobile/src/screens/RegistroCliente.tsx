import React, { useState } from "react";
import { Image, Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { api } from "../api";
import { tomarFoto } from "../photo";
import { useSession } from "../session";
import type { Perfil } from "../types";
import { Aviso, Boton, C, Campo, Pantalla, Tarjeta, Texto } from "../ui";

// «¿Cómo nos conociste?»: el canal por el que llegó el cliente (Marketing y mercadeo lo cuenta en el panel)
const CANALES: [string, string][] = [["instagram", "Instagram"], ["facebook", "Facebook"], ["tiktok", "TikTok"], ["google", "Google"],
  ["recomendacion", "Me lo recomendaron"], ["tienda", "En la tienda"], ["otro", "Otro"]];

/** Registro rápido del cliente: foto, cédula, teléfono y correo. Le llega un correo de verificación que dura 24 horas. */
export default function RegistroCliente() {
  const { entrar } = useSession();
  const [f, setF] = useState({ nombre: "", cedula: "", telefono: "", email: "", password: "", como_nos_conocio: "" });
  const [foto, setFoto] = useState<{ uri: string; base64: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });

  async function selfie() {
    setError(null);
    const r = await tomarFoto({ frontal: true });
    if (!r) return;
    if ("error" in r) setError(r.error); else setFoto(r);
  }

  async function enviar() {
    if (!foto) return;
    setError(null); setCargando(true);
    try {
      const r = await api<{ token: string; usuario: Perfil }>("/auth/registro", { body: { ...f, foto: foto.base64 } });
      await entrar(r.token, r.usuario);
    } catch (e: any) { setError(e.message); }
    setCargando(false);
  }

  return (
    <Pantalla titulo="Crear cuenta" subtitulo="Registro rápido · 1 minuto">
      <Tarjeta style={{ alignItems: "center" }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Tomar mi foto" onPress={selfie}
          style={{ width: 120, height: 120, borderRadius: 60, overflow: "hidden", backgroundColor: C.limaSuave, alignItems: "center", justifyContent: "center",
            borderWidth: 3, borderColor: foto ? C.lima : C.borde }}>
          {foto ? <Image source={{ uri: foto.uri }} style={{ width: 120, height: 120 }} /> : <Ionicons name="camera" size={40} color={C.marino} />}
        </Pressable>
        <Text onPress={selfie} style={{ fontWeight: "700", color: C.marino, paddingVertical: 10 }}>{foto ? "Repetir foto" : "Toca para tomar tu foto"}</Text>
      </Tarjeta>
      <Tarjeta>
        <Campo etiqueta="Nombre y apellido" value={f.nombre} onChangeText={set("nombre")} />
        <Campo etiqueta="Número de cédula (solo los números)" value={f.cedula} onChangeText={(v) => set("cedula")(v.replace(/\D/g, ""))} placeholder="12345678"
          keyboardType="number-pad" maxLength={9} />
        <Campo etiqueta="Teléfono" value={f.telefono} onChangeText={set("telefono")} keyboardType="phone-pad" placeholder="0414 000 0000" />
        <Campo etiqueta="Correo" value={f.email} onChangeText={set("email")} keyboardType="email-address" autoCapitalize="none" />
        <Campo etiqueta="Contraseña (mínimo 6)" value={f.password} onChangeText={set("password")} secureTextEntry />
        <Texto size={14} negrita color={C.marino}>¿Cómo nos conociste? (opcional)</Texto>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {CANALES.map(([k, t]) => {
            const sel = f.como_nos_conocio === k;
            return (
              <Pressable key={k} accessibilityRole="radio" accessibilityState={{ selected: sel }} onPress={() => set("como_nos_conocio")(sel ? "" : k)}
                style={{ paddingVertical: 8, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1.5, borderColor: sel ? C.marino : C.borde, backgroundColor: sel ? C.lima : "transparent" }}>
                <Text style={{ color: C.marino, fontWeight: sel ? "800" : "600", fontSize: 14 }}>{t}</Text>
              </Pressable>
            );
          })}
        </View>
        <View style={{ backgroundColor: C.limaSuave, borderRadius: 12, padding: 12 }}>
          <Texto size={14}>Te enviaremos un correo para verificar tu cuenta. <Text style={{ fontWeight: "800" }}>Tienes 24 horas</Text>: si no lo verificas, tu registro se elimina.</Texto>
        </View>
        <Aviso texto={error} />
        <Boton titulo="Crear mi cuenta" onPress={enviar} cargando={cargando}
          deshabilitado={!foto || !f.nombre || !f.cedula || !f.telefono || !f.email.includes("@") || f.password.length < 6} />
      </Tarjeta>
      <Texto gris size={13}>Usa el mismo teléfono que diste en la caja de la tienda: al verificar tu correo verás tus pedidos.</Texto>
    </Pantalla>
  );
}
