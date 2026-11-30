import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

import { api, loadServer, setToken } from "./api";
import { quitarPush, registrarPush } from "./notifications";
import type { Perfil } from "./types";

type Session = {
  ready: boolean;
  token: string | null;
  perfil: Perfil | null;
  entrar: (token: string, perfil: Perfil, opciones?: { recordar?: boolean; huella?: boolean }) => Promise<void>;
  bloqueado: boolean;                 // sesión recordada con huella: falta poner el dedo
  desbloquear: () => void;
  huellaActiva: boolean;
  usarHuella: (si: boolean) => Promise<void>;
  salir: () => Promise<void>;
  recargar: () => Promise<void>;
};

const Ctx = createContext<Session>(null as unknown as Session);
export const useSession = () => useContext(Ctx);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [tok, setTok] = useState<string | null>(null);
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [bloqueado, setBloqueado] = useState(false);
  const [huellaActiva, setHuellaActiva] = useState(false);

  useEffect(() => {
    (async () => {
      await loadServer();
      try {
        const t = await AsyncStorage.getItem("ahahome.token");
        if (t) {
          setToken(t);
          const yo = await api<Perfil>("/yo");
          setTok(t); setPerfil(yo);
          const h = (await AsyncStorage.getItem("ahahome.huella")) === "1";
          setHuellaActiva(h);
          if (h) setBloqueado(true);  // abre con la huella antes de mostrar la app
          registrarPush();
        }
      } catch {
        setToken(null);
      }
      setReady(true);
    })();
  }, []);

  const entrar = useCallback(async (t: string, p: Perfil, opciones?: { recordar?: boolean; huella?: boolean }) => {
    const recordar = opciones?.recordar ?? true;
    setToken(t); setTok(t); setPerfil(p); setBloqueado(false);
    try {
      if (recordar) await AsyncStorage.setItem("ahahome.token", t);
      else await AsyncStorage.removeItem("ahahome.token");  // sin «recordarme»: al cerrar la app pide la clave otra vez
      if (opciones?.huella !== undefined) {
        const h = recordar && opciones.huella;
        if (h) await AsyncStorage.setItem("ahahome.huella", "1"); else await AsyncStorage.removeItem("ahahome.huella");
        setHuellaActiva(h);
      }
    } catch {}
    registrarPush();
  }, []);

  const desbloquear = useCallback(() => setBloqueado(false), []);
  const usarHuella = useCallback(async (si: boolean) => {
    try { if (si) await AsyncStorage.setItem("ahahome.huella", "1"); else await AsyncStorage.removeItem("ahahome.huella"); } catch {}
    setHuellaActiva(si);
  }, []);

  const salir = useCallback(async () => {
    await quitarPush();
    setToken(null); setTok(null); setPerfil(null); setBloqueado(false);
    try { await AsyncStorage.removeItem("ahahome.token"); } catch {}
  }, []);

  const recargar = useCallback(async () => { setPerfil(await api<Perfil>("/yo")); }, []);

  return <Ctx.Provider value={{ ready, token: tok, perfil, entrar, salir, recargar, bloqueado, desbloquear, huellaActiva, usarHuella }}>{children}</Ctx.Provider>;
}
