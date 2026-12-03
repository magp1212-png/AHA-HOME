import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Linking, Platform } from "react-native";

import { api } from "../../api";
import { apagarUbicacion, encenderUbicacion, permisoActual, type Permiso } from "../../ubicacion";
import { Aviso, Boton, C, Tarjeta } from "../../ui";
import TarjetaOscura, { NotaOscura } from "./TarjetaOscura";

export type EstadoUbicacion = { compartiendo: boolean; obligatoria: boolean; permiso: string; al_dia: boolean; ultima_en: string | null; nivel: string; texto: string };
const PERMISO_TXT: Record<string, string> = { siempre: "Siempre (también con la app cerrada)", en_uso: "Solo con la app abierta", negado: "Sin permiso", "": "Sin revisar" };

/** El profesional prende o apaga su ubicación en vivo (tarjeta oscura con interruptor, en Mi perfil). Si está de guardia es obligatoria y no la puede apagar. */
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
  const bloqueada = e.compartiendo && e.obligatoria;
  return (
    <TarjetaOscura icono="location-outline" iconoActivo="location" activo={e.compartiendo} cargando={cargando} bloqueado={bloqueada}
      titulo={e.compartiendo ? "UBICACIÓN EN VIVO ENCENDIDA" : "MI UBICACIÓN EN VIVO"}
      texto={e.compartiendo ? `${e.texto}. Tu supervisor y el centro de control ven dónde estás para darte los servicios más cercanos.`
        : "Activa el interruptor para compartir dónde estás y recibir los servicios más cercanos."}
      etiqueta={bloqueada ? "Ubicación en vivo encendida: es obligatoria mientras estás de guardia" : e.compartiendo ? "Apagar mi ubicación en vivo" : "Compartir mi ubicación en vivo"}
      onCambiar={() => cambiar(!e.compartiendo)}>
      {e.obligatoria ? <NotaOscura fuerte>{e.compartiendo
        ? "Hoy estás de guardia: queda encendida hasta que termine tu guardia."
        : "Hoy estás de guardia: enciéndela para recibir servicios."}</NotaOscura> : null}
      <NotaOscura>Tu teléfono permite: {PERMISO_TXT[permiso ?? e.permiso ?? ""]}
        {e.ultima_en ? ` · última enviada ${new Date(e.ultima_en).toLocaleTimeString("es-VE", { hour: "2-digit", minute: "2-digit" })}` : ""}</NotaOscura>
      {e.compartiendo && permiso === "en_uso" && Platform.OS !== "web" ? (
        <>
          <NotaOscura>Para que se comparta también con la app cerrada, en los ajustes del teléfono elige Ubicación › «Permitir siempre».</NotaOscura>
          <Boton titulo="Abrir ajustes del teléfono" tipo="lima" icono="settings-outline" onPress={() => Linking.openSettings()} />
        </>
      ) : null}
      {permiso === "negado" ? <Boton titulo="Dar permiso de ubicación" tipo="lima" icono="settings-outline" onPress={() => Linking.openSettings()} /> : null}
      <Aviso texto={error} />
    </TarjetaOscura>
  );
}

type HoyRespaldo = { verificado: boolean; de_guardia: boolean; respaldo: boolean; respaldo_activo: boolean; ausente: boolean };

/** Respaldo en el día de descanso (antes estaba en el inicio): se ofrece desde aquí para que el centro de control lo active si faltan técnicos. */
export function RespaldoPerfil() {
  const [h, setH] = useState<HoyRespaldo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const cargar = useCallback(() => api<HoyRespaldo>("/tecnico/hoy").then(setH).catch((x) => setError(x.message)), []);
  useEffect(() => { cargar(); }, [cargar]);
  if (!h || !h.verificado) return error ? <Aviso texto={error} /> : null;
  if (h.de_guardia || h.respaldo_activo) {
    return <TarjetaOscura icono="flash-outline" activo titulo={h.respaldo_activo ? "RESPALDO ACTIVO HOY" : "HOY ESTÁS DE GUARDIA"}
      texto={h.respaldo_activo ? "El centro de control te activó como respaldo para hoy." : "El respaldo se ofrece en tus días de descanso."}
      etiqueta={h.respaldo_activo ? "Respaldo activo hoy" : "Hoy estás de guardia"} />;
  }
  async function cambiar() {
    setCargando(true); setError(null);
    try { await api("/tecnico/respaldo", { body: { disponible: !h!.respaldo } }); await cargar(); } catch (x: any) { setError(x.message); }
    setCargando(false);
  }
  return (
    <TarjetaOscura icono="flash-outline" activo={h.respaldo} cargando={cargando} onCambiar={cambiar}
      titulo={h.respaldo ? "DISPONIBLE COMO RESPALDO" : "HOY ESTÁS DE DESCANSO"}
      texto={h.respaldo ? "Ofrecido para hoy. El centro de control te activa si faltan técnicos." : "Activa el interruptor si puedes trabajar hoy como respaldo."}
      etiqueta={h.respaldo ? "Disponible como respaldo hoy. Toca para dejar de estarlo" : "Ofrecerme como respaldo hoy"}>
      {error ? <Aviso texto={error} /> : null}
    </TarjetaOscura>
  );
}
