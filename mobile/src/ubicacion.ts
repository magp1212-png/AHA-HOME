import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { useEffect } from "react";
import { Platform } from "react-native";

import { api, loadServer, setToken, tieneToken } from "./api";

/** Ubicación en vivo del profesional durante su jornada. La prende y la apaga él en su perfil;
 *  si está de guardia es obligatoria. Con permiso «Siempre» sigue enviándose con el teléfono en el bolsillo. */
const TAREA = "ahahome-ubicacion-jornada";
export type Permiso = "siempre" | "en_uso" | "negado";

async function enviar(lat: number, lng: number) {
  if (!tieneToken()) {  // la app pudo abrirse en segundo plano solo para esta tarea
    await loadServer();
    const t = await AsyncStorage.getItem("ahahome.token").catch(() => null);
    if (!t) return;
    setToken(t);
  }
  await api("/tecnico/ubicacion", { body: { lat, lng } }).catch(() => {});
}

if (Platform.OS !== "web") {
  TaskManager.defineTask(TAREA, async ({ data, error }: any) => {
    if (error) return;
    const loc = data?.locations?.[data.locations.length - 1];
    if (loc) await enviar(loc.coords.latitude, loc.coords.longitude);
  });
}

/** Qué permite hoy el teléfono, sin preguntar nada. */
export async function permisoActual(): Promise<Permiso> {
  try {
    const fg = await Location.getForegroundPermissionsAsync();
    if (!fg.granted) return fg.status === "denied" ? "negado" : "en_uso";
    if (Platform.OS === "web") return "en_uso";
    const bg = await Location.getBackgroundPermissionsAsync();
    return bg.granted ? "siempre" : "en_uso";
  } catch { return "negado"; }
}

/** Pide los permisos (primero «mientras se usa», luego «siempre») y arranca el envío en segundo plano. */
export async function encenderUbicacion(): Promise<Permiso> {
  const fg = await Location.requestForegroundPermissionsAsync().catch(() => null);
  if (!fg?.granted) return "negado";
  try { const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }); await enviar(p.coords.latitude, p.coords.longitude); } catch {}
  if (Platform.OS === "web") return "en_uso";
  const bg = await Location.requestBackgroundPermissionsAsync().catch(() => null);
  if (!bg?.granted) return "en_uso";
  const ya = await Location.hasStartedLocationUpdatesAsync(TAREA).catch(() => false);
  if (!ya) {
    await Location.startLocationUpdatesAsync(TAREA, {
      accuracy: Location.Accuracy.Balanced, timeInterval: 60000, distanceInterval: 75,
      pausesUpdatesAutomatically: false, showsBackgroundLocationIndicator: true,
      foregroundService: { notificationTitle: "AHA HOME", notificationBody: "Compartiendo tu ubicación durante tu jornada", notificationColor: "#21244D" },
    }).catch(() => {});
  }
  return "siempre";
}

export async function apagarUbicacion() {
  if (Platform.OS === "web") return;
  try { if (await Location.hasStartedLocationUpdatesAsync(TAREA)) await Location.stopLocationUpdatesAsync(TAREA); } catch {}
}

/** Con la app abierta, envía la ubicación cada minuto mientras la jornada esté encendida
 *  (es lo que funciona cuando el teléfono solo permite «mientras se usa la app»). */
export function useUbicacionJornada(encendida: boolean) {
  useEffect(() => {
    if (!encendida) return;
    let vivo = true;
    const una = async () => {
      try {
        const fg = await Location.getForegroundPermissionsAsync();
        if (!fg.granted || !vivo) return;
        const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        if (vivo) await enviar(p.coords.latitude, p.coords.longitude);
      } catch {}
    };
    una();
    const t = setInterval(una, 60000);
    return () => { vivo = false; clearInterval(t); };
  }, [encendida]);
}
