import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import Constants from "expo-constants";
import * as Updates from "expo-updates";
import { Linking, Platform, Pressable, Text, View } from "react-native";

import { api, getServer } from "../api";
import { biometriaDisponible, confirmarIdentidad } from "../biometria";
import { useNav } from "../nav";
import { useSession } from "../session";
import { MenuCliente, MenuTecnico } from "../menus";
import MiUbicacion, { RespaldoPerfil } from "./tecnico/MiUbicacion";
import { tomarFoto } from "../photo";
import type { CuentaPago } from "../types";
import { Aviso, Avatar, Boton, C, Campana, Campo, Casilla, ESTILO, type Icono, Pantalla, superficie, Tarjeta, Texto } from "../ui";

/** Mi perfil · Datos personales (AHA HOGAR v2): la cédula no se cambia desde la app. */
function DatosPersonales() {
  const { perfil, recargar } = useSession();
  const [f, setF] = useState({ nombre: perfil?.nombre ?? "", telefono: perfil?.telefono ?? "", email: perfil?.email ?? "" });
  const [msg, setMsg] = useState<{ t: string; ok: boolean } | null>(null);
  const cambio = f.nombre !== perfil?.nombre || f.telefono !== perfil?.telefono || f.email !== (perfil?.email ?? "");
  async function guardar() {
    try { await api("/yo", { method: "PUT", body: f }); await recargar(); setMsg({ t: "Listo: tus datos quedaron actualizados.", ok: true }); }
    catch (e: any) { setMsg({ t: e.message, ok: false }); }
  }
  return (
    <Tarjeta>
      <Campo etiqueta="Nombre y apellido" value={f.nombre} onChangeText={(v) => setF({ ...f, nombre: v })} />
      <View style={{ gap: 4 }}>
        <Text style={{ fontSize: 13, fontWeight: "700", color: C.texto }}>Cédula</Text>
        <Text style={{ fontSize: 16, color: C.gris, paddingVertical: 10 }}>{perfil?.cedula || "—"}</Text>
        <Texto gris size={12}>No se cambia desde la app. Si hay un error, escribe a Soporte AHA HOME.</Texto>
      </View>
      <Campo etiqueta="Teléfono" value={f.telefono} onChangeText={(v) => setF({ ...f, telefono: v })} keyboardType="phone-pad" />
      <Campo etiqueta="Correo" value={f.email} onChangeText={(v) => setF({ ...f, email: v })} keyboardType="email-address" autoCapitalize="none" />
      {msg ? <Aviso tono={msg.ok ? "ok" : "error"} texto={msg.t} /> : null}
      <Boton titulo="Guardar cambios" onPress={guardar} deshabilitado={!cambio || f.nombre.trim().length < 3} />
    </Tarjeta>
  );
}

/** Mi perfil · Contraseña y seguridad. */
export function Seguridad({ alCambiar }: { alCambiar?: () => void } = {}) {
  const [f, setF] = useState({ actual: "", nueva: "", repetir: "" });
  const [msg, setMsg] = useState<{ t: string; ok: boolean } | null>(null);
  const reqs: [string, boolean][] = [["Al menos 8 caracteres", f.nueva.length >= 8], ["Una letra", /[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(f.nueva)],
    ["Un número", /\d/.test(f.nueva)], ["Las dos coinciden", !!f.nueva && f.nueva === f.repetir]];
  async function cambiar() {
    try { await api("/yo/contrasena", { body: f }); setF({ actual: "", nueva: "", repetir: "" }); setMsg({ t: "Listo: tu contraseña quedó actualizada.", ok: true }); alCambiar?.(); }
    catch (e: any) { setMsg({ t: e.message, ok: false }); }
  }
  return (
    <Tarjeta>
      <Campo etiqueta="Contraseña actual" value={f.actual} onChangeText={(v) => setF({ ...f, actual: v })} secureTextEntry />
      <Campo etiqueta="Contraseña nueva" value={f.nueva} onChangeText={(v) => setF({ ...f, nueva: v })} secureTextEntry />
      <Campo etiqueta="Repite la contraseña nueva" value={f.repetir} onChangeText={(v) => setF({ ...f, repetir: v })} secureTextEntry />
      <View style={{ gap: 4 }}>
        {reqs.map(([t, ok]) => (
          <View key={t} style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
            <Ionicons name={ok ? "checkmark-circle" : "ellipse-outline"} size={16} color={ok ? C.ok : C.gris} /><Text style={{ color: ok ? C.ok : C.gris, fontSize: 13 }}>{t}</Text>
          </View>
        ))}
      </View>
      {msg ? <Aviso tono={msg.ok ? "ok" : "error"} texto={msg.t} /> : null}
      <Boton titulo="Actualizar contraseña" onPress={cambiar} deshabilitado={!f.actual || !reqs.every(([, ok]) => ok)} />
    </Tarjeta>
  );
}

/** Abrir la app con la huella (si el teléfono la tiene). */
function Huella() {
  const { huellaActiva, usarHuella } = useSession();
  const [bio, setBio] = useState(false);
  useEffect(() => { biometriaDisponible().then(setBio); }, []);
  return (
    <Tarjeta>
      <Texto negrita>Abrir con mi huella</Texto>
      {bio ? (
        <Casilla texto={huellaActiva ? "Activado: la app se abre con tu huella" : "Usar mi huella para abrir la app"} marcado={huellaActiva}
          onPress={async () => { if (huellaActiva || (await confirmarIdentidad("Confirma tu huella para activarla"))) await usarHuella(!huellaActiva); }} />
      ) : <Texto gris size={13}>Este teléfono no tiene huella configurada. Actívala en los ajustes del teléfono para abrir la app con tu huella.</Texto>}
    </Tarjeta>
  );
}

/** Datos bancarios del profesional: resumen de su cuenta y pago móvil; se editan en «Datos financieros». */
function DatosBancarios() {
  const nav = useNav();
  const [c, setC] = useState<CuentaPago | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api<CuentaPago>("/tecnico/cuenta-bancaria").then(setC).catch((e) => setError(e.message)); }, []);
  if (error) return <Aviso texto={error} />;
  if (!c) return <Texto gris>Cargando…</Texto>;
  const oculto = (n: string) => (n && n.length > 8 ? `${n.slice(0, 4)} •••• •••• ${n.slice(-4)}` : n || "—");
  const Fila = ({ e, v }: { e: string; v: string }) => (
    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12, paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: C.linea }}>
      <Text style={{ color: C.gris, fontSize: 13.5 }}>{e}</Text>
      <Text style={{ color: C.texto, fontSize: 14, fontWeight: "700", flexShrink: 1, textAlign: "right" }}>{v || "—"}</Text>
    </View>
  );
  const conCuenta = c.modalidad !== "pago_movil", conMovil = c.modalidad !== "cuenta";
  return (
    <Tarjeta>
      {!c.registrada ? <Aviso tono="info" texto="Todavía no hay datos para pagarte. Cárgalos en la oficina o, si te lo permitieron, desde «Datos financieros»." /> : null}
      <Fila e="Forma de pago" v={c.modalidad_texto ?? ""} />
      {conCuenta ? (
        <>
          <Fila e="Banco" v={c.banco_texto || c.banco} />
          <Fila e="Tipo" v={c.tipo ? c.tipo.charAt(0).toUpperCase() + c.tipo.slice(1) : ""} />
          <Fila e="Número de cuenta" v={oculto(c.numero)} />
          <Fila e="Titular" v={c.titular} />
          <Fila e="Cédula del titular" v={c.cedula} />
        </>
      ) : null}
      {conMovil ? (
        <>
          <Fila e="Pago móvil · banco" v={c.pago_movil_banco_texto || c.pago_movil_banco} />
          <Fila e="Pago móvil · teléfono" v={c.pago_movil_telefono} />
        </>
      ) : null}
      <Texto gris size={12.5}>{c.desde_app ? "Puedes cambiar estos datos desde la app." : "Estos datos los carga la oficina de AHA HOME. Para cambiarlos, escribe a Hablar con AHA HOME."}</Texto>
      <Boton titulo={c.desde_app ? "Editar mis datos bancarios" : "Ver mis datos financieros"} tipo="secundario" icono="wallet-outline" onPress={() => nav.push("cuentaPago")} />
    </Tarjeta>
  );
}

/** Módulo del perfil: tarjeta blanca redondeada (como los botones de abajo) que se abre y se cierra. */
function Modulo({ icono, titulo, abierto, onPress, children }: { icono: Icono; titulo: string; abierto: boolean; onPress: () => void; children: React.ReactNode }) {
  return (
    <View style={{ gap: 10 }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: abierto }} onPress={onPress}
        style={({ pressed }) => ({ minHeight: 52, borderRadius: 26, borderWidth: 1.5, ...(ESTILO.glass ? { ...superficie(26), borderColor: "rgba(33,36,77,0.22)" } : { borderColor: C.marino, backgroundColor: C.blanco }),
          ...(pressed ? { backgroundColor: "#EEF0F7" } : null),
          flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 44 })}>
        <Ionicons name={icono} size={19} color={C.marino} />
        <Text style={{ color: C.marino, fontWeight: "800", fontSize: 16, flexShrink: 1, textAlign: "center" }}>{titulo}</Text>
        <Ionicons name={abierto ? "chevron-up" : "chevron-down"} size={18} color={C.marino} style={{ position: "absolute", right: 18 }} />
      </Pressable>
      {abierto ? children : null}
    </View>
  );
}

/** Igual que Modulo, pero abre otra pantalla o una página (flecha hacia la derecha). */
function Enlace({ icono, titulo, onPress }: { icono: Icono; titulo: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={titulo} onPress={onPress}
      style={({ pressed }) => ({ minHeight: 52, borderRadius: 26, borderWidth: 1.5, ...(ESTILO.glass ? { ...superficie(26), borderColor: "rgba(33,36,77,0.22)" } : { borderColor: C.marino, backgroundColor: C.blanco }),
        ...(pressed ? { backgroundColor: "#EEF0F7" } : null),
        flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 44 })}>
      <Ionicons name={icono} size={19} color={C.marino} />
      <Text style={{ color: C.marino, fontWeight: "800", fontSize: 16, flexShrink: 1, textAlign: "center" }}>{titulo}</Text>
      <Ionicons name="chevron-forward" size={18} color={C.marino} style={{ position: "absolute", right: 18 }} />
    </Pressable>
  );
}

/** Tarjeta del cliente: su foto (la puede cambiar), su nombre y si está verificado. Sin cédula, teléfono ni correo. */
function TarjetaCliente() {
  const { perfil, recargar } = useSession();
  const [opciones, setOpciones] = useState(false);
  const [subiendo, setSubiendo] = useState(false);
  const [msg, setMsg] = useState<{ t: string; ok: boolean } | null>(null);
  if (!perfil) return null;
  const verificado = !!perfil.identidad_verificada;
  async function cambiar(galeria: boolean) {
    setOpciones(false); setMsg(null);
    const f = await tomarFoto({ frontal: true, galeria });
    if (!f) return;
    if ("error" in f) { setMsg({ t: f.error, ok: false }); return; }
    setSubiendo(true);
    try { await api("/yo/foto", { body: { data: f.base64 } }); await recargar(); setMsg({ t: "Listo: tu foto de perfil quedó actualizada.", ok: true }); }
    catch (e: any) { setMsg({ t: e.message, ok: false }); }
    setSubiendo(false);
  }
  return (
    <Tarjeta style={{ alignItems: "center" }}>
      <Pressable accessibilityRole="button" accessibilityLabel="Cambiar mi foto de perfil" onPress={() => setOpciones(!opciones)} disabled={subiendo}>
        <Avatar nombre={perfil.nombre} foto={perfil.foto ?? undefined} size={84} borde={C.lima} />
        <View style={{ position: "absolute", right: -2, bottom: -2, width: 30, height: 30, borderRadius: 15, backgroundColor: C.naranja,
          borderWidth: 2, borderColor: C.blanco, alignItems: "center", justifyContent: "center" }}>
          <Ionicons name={subiendo ? "hourglass-outline" : "camera"} size={15} color={C.blanco} />
        </View>
      </Pressable>
      {opciones ? (
        <View style={{ flexDirection: "row", gap: 8, alignSelf: "stretch" }}>
          <View style={{ flex: 1 }}><Boton titulo="Tomar foto" tipo="secundario" icono="camera-outline" onPress={() => cambiar(false)} /></View>
          <View style={{ flex: 1 }}><Boton titulo="Galería" tipo="secundario" icono="images-outline" onPress={() => cambiar(true)} /></View>
        </View>
      ) : null}
      <Texto negrita size={18}>{perfil.nombre}</Texto>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
        <Ionicons name={verificado ? "checkmark-circle" : "alert-circle-outline"} size={17} color={verificado ? C.ok : C.gris} />
        <Text style={{ color: verificado ? C.ok : C.gris, fontWeight: "700", fontSize: 14 }}>{verificado ? "Cliente verificado" : "Cliente no verificado"}</Text>
      </View>
      {msg ? <Aviso tono={msg.ok ? "ok" : "error"} texto={msg.t} /> : null}
    </Tarjeta>
  );
}

/** Tarjeta del profesional (1.3.9): toma o sube su foto como el cliente, pero la oficina la aprueba antes de que la vean
 *  los clientes. Mientras tanto sigue la anterior y se muestra la nueva como «pendiente de aprobación». */
function TarjetaProfesional() {
  const { perfil, recargar } = useSession();
  const [opciones, setOpciones] = useState(false);
  const [subiendo, setSubiendo] = useState(false);
  const [msg, setMsg] = useState<{ t: string; ok: boolean } | null>(null);
  if (!perfil) return null;
  const t = perfil.tecnico, pendiente = t?.foto_pendiente;
  async function cambiar(galeria: boolean) {
    setOpciones(false); setMsg(null);
    const f = await tomarFoto({ frontal: true, galeria });
    if (!f) return;
    if ("error" in f) { setMsg({ t: f.error, ok: false }); return; }
    setSubiendo(true);
    try { await api("/yo/foto", { body: { data: f.base64 } }); await recargar(); setMsg({ t: "Enviada. La oficina la revisa y te avisamos cuando quede aprobada.", ok: true }); }
    catch (e: any) { setMsg({ t: e.message, ok: false }); }
    setSubiendo(false);
  }
  return (
    <Tarjeta style={{ alignItems: "center" }}>
      <Pressable accessibilityRole="button" accessibilityLabel="Cambiar mi foto de perfil" onPress={() => setOpciones(!opciones)} disabled={subiendo}>
        <Avatar nombre={perfil.nombre} foto={(t?.foto_perfil ?? perfil.foto) ?? undefined} size={84} borde={C.lima} />
        <View style={{ position: "absolute", right: -2, bottom: -2, width: 30, height: 30, borderRadius: 15, backgroundColor: C.naranja,
          borderWidth: 2, borderColor: C.blanco, alignItems: "center", justifyContent: "center" }}>
          <Ionicons name={subiendo ? "hourglass-outline" : "camera"} size={15} color={C.blanco} />
        </View>
      </Pressable>
      {opciones ? (
        <View style={{ flexDirection: "row", gap: 8, alignSelf: "stretch" }}>
          <View style={{ flex: 1 }}><Boton titulo="Tomar foto" tipo="secundario" icono="camera-outline" onPress={() => cambiar(false)} /></View>
          <View style={{ flex: 1 }}><Boton titulo="Subir de mis archivos" tipo="secundario" icono="images-outline" onPress={() => cambiar(true)} /></View>
        </View>
      ) : null}
      <Texto negrita size={18}>{perfil.nombre}</Texto>
      <Texto gris>{ROL[perfil.rol] ?? perfil.rol}</Texto>
      {perfil.cedula ? <Texto gris>{perfil.cedula}</Texto> : null}
      <Texto gris>{[perfil.telefono, perfil.email].filter(Boolean).join(" · ")}</Texto>
      {pendiente ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, alignSelf: "stretch", backgroundColor: C.naranjaSuave, borderRadius: 14, padding: 10 }}>
          <Avatar nombre={perfil.nombre} foto={pendiente} size={42} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: "800", color: C.texto, fontSize: 13.5 }}>Foto nueva pendiente de aprobación</Text>
            <Text style={{ color: C.gris, fontSize: 12.5 }}>Mientras la oficina la revisa, los clientes ven la anterior.</Text>
          </View>
        </View>
      ) : null}
      {msg ? <Aviso tono={msg.ok ? "ok" : "error"} texto={msg.t} /> : null}
    </Tarjeta>
  );
}

const ROL: Record<string, string> = { cliente: "Cliente", agente: "Agente en caja", tecnico: "Profesional", ayudante: "Ayudante",
  tecnico_supervisor: "Técnico supervisor", supervisor: "Supervisor", superadmin: "Superadministrador" };

/** Versión de la app y actualización de Expo en uso (para revisar si un teléfono ya recibió la última). */
function versionApp(): string {
  const v = `AHA HOME ${Constants.expoConfig?.version ?? ""}`;
  if (Platform.OS === "web") return v;
  if (!Updates.isEnabled) return `${v} · actualizaciones apagadas`;
  return `${v} · ${Updates.updateId ? `actualización ${Updates.updateId.slice(0, 8)}` : "sin actualización (la de la APK)"} · ${Updates.channel ?? "sin canal"}`;
}

/** Mi cuenta: datos, términos, privacidad, cerrar sesión y eliminar la cuenta (lo exigen Apple y Google). */
export default function MiCuenta() {
  const { perfil, salir } = useSession();
  const nav = useNav();
  const [confirmar, setConfirmar] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [abierto, setAbierto] = useState<"datos" | "seguridad" | "banco" | null>(null);
  const abrir = (k: "datos" | "seguridad" | "banco") => setAbierto((a) => (a === k ? null : k));
  const pro = perfil?.rol === "tecnico" || perfil?.rol === "ayudante";
  const legal = (icono: Icono, titulo: string, ruta: string) => pro
    ? <Enlace icono={icono} titulo={titulo} onPress={() => Linking.openURL(getServer() + ruta)} />
    : <Boton titulo={titulo} tipo="secundario" icono={icono} onPress={() => Linking.openURL(getServer() + ruta)} />;

  async function eliminar() {
    try { await api("/yo/eliminar", { body: {} }); await salir(); } catch (e: any) { setError(e.message); }
  }

  if (!perfil) return null;
  return (
    <Pantalla titulo={perfil.rol === "tecnico" || perfil.rol === "ayudante" ? "Mi perfil" : "Mi cuenta"} derecha={<Campana />} abajo={perfil?.rol === "cliente" ? <MenuCliente activo="cuenta" /> : (perfil?.rol === "tecnico" || perfil?.rol === "ayudante") ? <MenuTecnico activo="perfil" /> : undefined}>
      {perfil.rol === "cliente" ? <TarjetaCliente /> : perfil.rol === "tecnico" ? <TarjetaProfesional /> : (
        <Tarjeta style={{ alignItems: "center" }}>
          <Avatar nombre={perfil.nombre} foto={perfil.foto ?? undefined} size={84} borde={C.lima} />
          <Texto negrita size={18}>{perfil.nombre}</Texto>
          <Texto gris>{ROL[perfil.rol] ?? perfil.rol}</Texto>
          {perfil.cedula ? <Texto gris>{perfil.cedula}</Texto> : null}
          <Texto gris>{[perfil.telefono, perfil.email].filter(Boolean).join(" · ")}</Texto>
        </Tarjeta>
      )}
      {perfil.rol === "tecnico" ? <RespaldoPerfil /> : null}
      {perfil.rol === "tecnico" ? <MiUbicacion /> : null}
      <Modulo icono="person-circle-outline" titulo="Datos personales" abierto={abierto === "datos"} onPress={() => abrir("datos")}>
        <DatosPersonales />
      </Modulo>
      <Modulo icono="lock-closed-outline" titulo="Acceso y seguridad" abierto={abierto === "seguridad"} onPress={() => abrir("seguridad")}>
        <Seguridad />
        <Huella />
      </Modulo>
      {perfil.rol === "tecnico" ? (
        <>
          <Modulo icono="card-outline" titulo="Datos bancarios" abierto={abierto === "banco"} onPress={() => abrir("banco")}>
            <DatosBancarios />
          </Modulo>
          <Enlace icono="people-outline" titulo="Mi equipo de trabajo" onPress={() => nav.push("ayudantes")} />
          <Enlace icono="school-outline" titulo="Mis títulos y cursos" onPress={() => nav.push("formacion")} />
        </>
      ) : null}
      {legal("document-text-outline", "Términos de uso", "/legal/terminos")}
      {legal("shield-checkmark-outline", "Política de privacidad", "/legal/privacidad")}
      {pro ? <Enlace icono="chatbubbles-outline" titulo="Comunicación directa con AHA HOME" onPress={() => nav.push("soporte")} /> : null}
      <Boton titulo="Cerrar sesión" icono="log-out-outline" onPress={salir} />
      {perfil.rol !== "agente" ? (  // la cuenta de caja la administra el panel
        <Tarjeta>
          <Texto negrita>Eliminar mi cuenta</Texto>
          <Texto gris size={14}>
            {perfil.rol === "cliente" ? "Se borran tu foto y tus datos. Tus pedidos quedan registrados sin tu nombre de usuario, para la garantía."
              : "Tu acceso se desactiva. La oficina conserva tu expediente según la ley laboral."}
          </Texto>
          {confirmar ? <Boton titulo="Sí, eliminar definitivamente" tipo="peligro" onPress={eliminar} />
            : <Boton titulo="Eliminar mi cuenta" tipo="peligro" icono="trash-outline" onPress={() => setConfirmar(true)} />}
          <Aviso texto={error} />
        </Tarjeta>
      ) : null}
      <Text style={{ textAlign: "center", color: C.gris, fontSize: 11.5 }}>{versionApp()}</Text>
    </Pantalla>
  );
}
