// Confirmar la puerta exacta del cliente: el sistema ya puso un pin con la dirección; aquí se confirma o se mueve.
import * as Location from "expo-location";
import React, { useCallback, useState } from "react";
import { Text, View } from "react-native";

import { api } from "./api";
import { MapaPin } from "./MapaReal";
import type { Orden } from "./types";
import { Aviso, Boton, C, Tarjeta, Texto } from "./ui";

const CARACAS: [number, number] = [10.4906, -66.8792];

export default function ConfirmarPin({ o, onListo, quien = "cliente" }: { o: Orden; onListo: () => void; quien?: "cliente" | "caja" }) {
  const inicio: [number, number] = o.cliente.lat != null && o.cliente.lng != null ? [o.cliente.lat, o.cliente.lng] : CARACAS;
  const [pin, setPin] = useState<[number, number]>(inicio);
  const [clave, setClave] = useState(0);  // para volver a centrar el mapa cuando se usa la ubicación del teléfono
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const mover = useCallback((lat: number, lng: number) => setPin([lat, lng]), []);
  if (!o.cliente.puede_mover_pin || o.cliente.ubicacion_confirmada) return null;
  const aproximado = o.cliente.ubicacion_fuente === "sector" || o.cliente.lat == null;

  async function aqui() {
    setError(null);
    try {
      const p = await Location.requestForegroundPermissionsAsync();
      if (!p.granted) { setError("Sin permiso de ubicación: mueve el pin a mano."); return; }
      const g = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      setPin([g.coords.latitude, g.coords.longitude]); setClave(clave + 1);
    } catch (e: any) { setError("No se pudo leer tu ubicación: mueve el pin a mano."); }
  }
  async function confirmar() {
    setCargando(true); setError(null);
    try { await api(`/ordenes/${o.id}/ubicacion`, { method: "PUT", body: { lat: pin[0], lng: pin[1] } }); onListo(); } catch (e: any) { setError(e.message); }
    setCargando(false);
  }
  return (
    <Tarjeta style={{ gap: 8, borderWidth: 2, borderColor: aproximado ? C.naranja : C.marino }}>
      <Texto negrita>{quien === "cliente" ? "Confirma dónde es tu casa" : "Confirma la puerta del cliente"}</Texto>
      <Text style={{ color: C.gris, fontSize: 13.5 }}>
        {aproximado ? "Con la dirección solo encontramos la zona. Mueve el pin hasta la puerta exacta."
          : "Pusimos el pin con la dirección. Revisa que esté en la puerta y confírmalo."}
      </Text>
      <View key={clave}><MapaPin lat={pin[0]} lng={pin[1]} onMover={mover} /></View>
      <Aviso texto={error} />
      {quien === "cliente" ? <Boton titulo="Estoy en la casa: usar mi ubicación" tipo="secundario" icono="locate" onPress={aqui} /> : null}
      <Boton titulo="Confirmar esta ubicación" icono="checkmark-circle" onPress={confirmar} cargando={cargando} />
    </Tarjeta>
  );
}
