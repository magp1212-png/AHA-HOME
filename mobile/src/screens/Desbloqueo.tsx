import React, { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { confirmarIdentidad } from "../biometria";
import { useSession } from "../session";
import { Aviso, Boton, C, Logo, Texto } from "../ui";

/** La app quedó recordada con huella: se abre poniendo el dedo. Si falla, puede entrar con su clave. */
export default function Desbloqueo() {
  const { perfil, desbloquear, salir } = useSession();
  const [error, setError] = useState<string | null>(null);

  async function probar() {
    setError(null);
    if (await confirmarIdentidad("Abre AHA HOME con tu huella")) desbloquear();
    else setError("No se pudo leer tu huella. Intenta otra vez o entra con tu clave.");
  }
  useEffect(() => { probar(); }, []);

  return (
    <View style={{ flex: 1, backgroundColor: C.marino, alignItems: "center", justifyContent: "center", padding: 28, gap: 18 }}>
      <Logo size={64} />
      <Text style={{ color: C.blanco, fontSize: 22, fontWeight: "800", textAlign: "center" }}>Hola, {perfil?.nombre?.split(" ")[0] ?? ""}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Abrir con mi huella" onPress={probar}
        style={{ width: 96, height: 96, borderRadius: 48, backgroundColor: C.lima, alignItems: "center", justifyContent: "center" }}>
        <Ionicons name="finger-print" size={52} color={C.marino} />
      </Pressable>
      <Texto color={C.blanco}>Toca y pon tu dedo para entrar</Texto>
      <Aviso texto={error} />
      <View style={{ alignSelf: "stretch" }}>
        <Boton titulo="Entrar con mi clave" tipo="secundario" onPress={salir} />
      </View>
    </View>
  );
}
