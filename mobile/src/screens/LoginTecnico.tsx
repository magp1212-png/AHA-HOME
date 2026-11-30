import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { useEffect, useState } from "react";

import { api } from "../api";
import { biometriaDisponible } from "../biometria";
import { useNav } from "../nav";
import { useSession } from "../session";
import type { Perfil } from "../types";
import { Aviso, Boton, Campo, Casilla, Pantalla, Tarjeta, Texto } from "../ui";

/** Acceso del profesional: su teléfono y la clave que le asignan en la oficina de AHA HOME.
 *  Puede pedir que la app lo recuerde (no vuelve a pedir la clave) y abrirla con su huella. */
export default function LoginTecnico() {
  const nav = useNav();
  const { entrar } = useSession();
  const [tel, setTel] = useState("");
  const [clave, setClave] = useState("");
  const [recordar, setRecordar] = useState(true);
  const [huella, setHuella] = useState(true);
  const [bio, setBio] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem("ahahome.telTecnico").then((t) => t && setTel(t)).catch(() => {});
    biometriaDisponible().then(setBio);
  }, []);

  async function enviar() {
    setError(null); setCargando(true);
    try {
      const r = await api<{ token: string; usuario: Perfil }>("/auth/login-pin", { body: { telefono: tel, pin: clave } });
      if (recordar) await AsyncStorage.setItem("ahahome.telTecnico", tel).catch(() => {});
      await entrar(r.token, r.usuario, { recordar, huella: bio && recordar && huella });
    } catch (e: any) { setError(e.message); }
    setCargando(false);
  }

  return (
    <Pantalla titulo="Profesionales" subtitulo="Acceso con tu clave de AHA HOME">
      <Tarjeta>
        <Campo etiqueta="Teléfono" value={tel} onChangeText={setTel} keyboardType="phone-pad" placeholder="0424 000 0000" />
        <Campo etiqueta="Clave de acceso" value={clave} onChangeText={(v) => setClave(v.replace(/\D/g, ""))} keyboardType="number-pad" secureTextEntry maxLength={8} placeholder="••••••" />
        <Texto gris size={13}>Tu clave te la entregan en la oficina de AHA HOME cuando te dan el alta. Si la olvidaste, pide una nueva en la oficina.</Texto>
        <Casilla texto="Recordarme en este teléfono (no me vuelve a pedir la clave)" marcado={recordar} onPress={() => setRecordar(!recordar)} />
        {bio && recordar ? <Casilla texto="Abrir la app con mi huella" marcado={huella} onPress={() => setHuella(!huella)} /> : null}
        <Aviso texto={error} />
        <Boton titulo="Entrar" onPress={enviar} cargando={cargando} deshabilitado={!tel || clave.length < 4} />
      </Tarjeta>
      <Texto gris size={13}>¿Todavía no trabajas con nosotros? Regístrate y pasa por la oficina para completar tu alta.</Texto>
      <Boton titulo="Registrarme como profesional" tipo="secundario" onPress={() => nav.push("registroTecnico")} />
    </Pantalla>
  );
}
