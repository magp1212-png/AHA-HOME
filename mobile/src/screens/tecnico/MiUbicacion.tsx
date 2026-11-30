import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Linking, Platform, Switch, Text, View } from "react-native";

import { api } from "../../api";
import { apagarUbicacion, encenderUbicacion, permisoActual, type Permiso } from "../../ubicacion";
import { Aviso, Boton, C, Tarjeta, Texto } from "../../ui";

export type EstadoUbicacion = { compartiendo: boolean; obligatoria: boolean; permiso: string; al_dia: boolean; ultima_en: string | null; nivel: string; texto: string };
const PERMISO_TXT: Record<string, string> = { siempre: "Siempre (también con la app cerrada)", en_uso: "Solo con la app abierta", negado: "Sin permiso", "": "Sin revisar" };

/** El profesional prende o apaga su ubicación en vivo. Si está de guardia es obligatoria y no la puede apagar. */
export default function MiUbicacion({ alCambiar }: { alCambiar?: (e: EstadoUbicacion) => void }) {
  const [e, setE] = useState<EstadoUbicacion | null>(null);
  const [permiso, setPermiso] = useState<Permiso | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);

  const cargar = useCallback(async () => {
    try { setE(await api<EstadoUbicacion>("/tecnico/ubicacion/estado")); } catch (x: any) { setError(x.message); }
    setPermiso(await permisoActual());
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  async function cambiar(activo: boolean) {
    setError(null); setCargando(true);
    try {
      let p: Permiso | null = permiso;
      if (activo) { p = await encenderUbicacion(); setPermiso(p); }
      const r = await api<EstadoUbicacion>("/tecnico/ubicacion/compartir", { method: "PUT", body: { activo, permiso: p } });
      if (!activo) await apagarUbicacion();
      setE(r); alCambiar?.(r);
    } catch (x: any) { setError(x.message); await cargar(); }
    setCargando(false);
  }

  if (!e) return <Tarjeta><ActivityIndicator color={C.marino} /></Tarjeta>;
  const color = e.nivel === "ok" ? C.ok : e.nivel === "mal" ? C.error : e.nivel === "pend" ? C.naranja : C.gris;
  return (
    <Tarjeta>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: e.compartiendo ? C.limaSuave : "#EEF2F7", alignItems: "center", justifyContent: "center" }}>
          <Ionicons name={e.compartiendo ? "location" : "location-outline"} size={24} color={C.marino} />
        </View>
        <View style={{ flex: 1 }}>
          <Texto negrita>Mi ubicación en vivo</Texto>
          <Text style={{ color, fontWeight: "800", fontSize: 13.5 }}>{e.texto}</Text>
        </View>
        {cargando ? <ActivityIndicator color={C.marino} /> : (
          <Switch accessibilityLabel="Compartir mi ubicación en vivo" value={e.compartiendo} onValueChange={cambiar}
            disabled={e.compartiendo && e.obligatoria} trackColor={{ true: C.ok, false: "#C9CFDB" }} thumbColor={C.blanco} />
        )}
      </View>
      {e.obligatoria ? (
        <Aviso tono={e.compartiendo ? "info" : "error"} texto={e.compartiendo
          ? "Hoy estás de guardia: tu ubicación es obligatoria y se queda encendida hasta que termine tu guardia."
          : "Hoy estás de guardia: enciende tu ubicación para recibir servicios."} />
      ) : null}
      <Texto gris size={13}>Mientras está encendida, tu supervisor y el centro de control ven dónde estás para asignarte los servicios más cercanos. Al apagarla deja de compartirse.</Texto>
      <View style={{ gap: 2 }}>
        <Texto size={13}><Text style={{ fontWeight: "800" }}>Tu teléfono permite: </Text>{PERMISO_TXT[permiso ?? e.permiso ?? ""]}</Texto>
        {e.ultima_en ? <Texto gris size={12.5}>Última ubicación enviada: {new Date(e.ultima_en).toLocaleTimeString("es-VE", { hour: "2-digit", minute: "2-digit" })}</Texto> : null}
      </View>
      {e.compartiendo && permiso === "en_uso" && Platform.OS !== "web" ? (
        <>
          <Aviso tono="info" texto="Para que se comparta también con la app cerrada, en los ajustes del teléfono elige Ubicación › «Permitir siempre»." />
          <Boton titulo="Abrir ajustes del teléfono" tipo="secundario" icono="settings-outline" onPress={() => Linking.openSettings()} />
        </>
      ) : null}
      {permiso === "negado" ? <Boton titulo="Dar permiso de ubicación" tipo="secundario" icono="settings-outline" onPress={() => Linking.openSettings()} /> : null}
      <Aviso texto={error} />
    </Tarjeta>
  );
}
