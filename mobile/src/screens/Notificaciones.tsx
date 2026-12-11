import { Ionicons } from "@expo/vector-icons";
import React, { useEffect } from "react";
import { Pressable, Text, View } from "react-native";

import { api } from "../api";
import { avisosCambiaron } from "../avisosBus";
import { type Accion, BandejaApp, useToast } from "../BandejaApp";
import { BandejaNotificaciones, ListaNotificaciones, useNotificaciones, type Notif } from "../BandejaNotificaciones";
import { useNav } from "../nav";
import { useSession } from "../session";
import { MenuCliente, MenuTecnico } from "../menus";
import { Aviso, C, Cargando, Pantalla } from "../ui";

const tiene = (n: Notif, ...palabras: string[]) => {
  const t = (n.titulo + " " + n.texto).toLowerCase();
  return palabras.some((p) => t.includes(p));
};

/** Botones dentro de cada aviso de las apps: llevan a donde se resuelve. Desde la bandeja lateral, primero la cierran. */
export function accionesApp(n: Notif, r: string | undefined, nav: ReturnType<typeof useNav>, leer: (n: Notif) => void,
                            cerrar: (despues?: () => void) => void = (d) => d?.()): Accion[] {
  const id = n.orden_id;
  if (!id) return [];
  const ir = (f: () => void) => () => { leer(n); cerrar(f); };
  if (r === "cliente") {
    const rastreo = ir(() => nav.push("rastreo", { id }));
    if (tiene(n, "presupuesto")) return [{ texto: "Revisar presupuesto", ir: rastreo, tono: "si" }];
    if (tiene(n, "camino")) return [{ texto: "Ver en el mapa", ir: rastreo, tono: "si" }];
    if (tiene(n, "completado", "califica")) return [{ texto: "Calificar", ir: ir(() => nav.push("cierre", { id })), tono: "si" }];
    return n.destacada ? [] : [{ texto: "Ver orden", ir: rastreo, tono: "no" }];
  }
  if (r === "agente") return [{ texto: "Ver orden", ir: ir(() => nav.push("ordenCaja", { id })), tono: n.leida ? "no" : "si" }];
  const ordenes = ir(() => nav.push("ordenesTecnico"));
  if (tiene(n, "presupuesto")) return [{ texto: "Ver presupuesto", ir: ir(() => nav.push("presupuesto", { id })), tono: "si" }];
  if (tiene(n, "listo para instalar", "salir a instalar")) return [{ texto: "Salir a instalar", ir: ordenes, tono: "lima" }];
  if (tiene(n, "nueva orden")) return [{ texto: "Ver orden", ir: ordenes, tono: "si" }];
  return [{ texto: "Ver orden", ir: ordenes, tono: "no" }];
}

/** Bandeja lateral de las apps del cliente y del profesional (como la del panel principal): se monta una vez con la
 *  sesión abierta y la campana, el menú y el inicio la abren deslizándose desde la derecha, sin cambiar de pantalla. */
export function BandejaApps() {
  const nav = useNav();
  const { perfil } = useSession();
  const r = perfil?.rol;
  if (r !== "cliente" && r !== "tecnico" && r !== "ayudante") return null;
  return <BandejaNotificaciones rol={r === "cliente" ? "cliente" : "profesional"} accionesDe={(n, h) => accionesApp(n, r, nav, h.leer, h.cerrar)} />;
}

/** Bandeja de avisos: lo mismo que llega por push, guardado para verlo después.
 *  El cliente, el profesional y la caja ven la bandeja nueva (filtros, días, gestos y botones dentro del aviso). */
export default function Notificaciones() {
  const nav = useNav();
  const { perfil } = useSession();
  const { lista, error, cargar, leerTodas, leer, archivar, setLista } = useNotificaciones();
  const toast = useToast();
  useEffect(() => { cargar(); }, [cargar]);
  const r = perfil?.rol;
  const esPro = r === "tecnico" || r === "ayudante";
  const esCaja = r === "agente";
  const esApp = r === "cliente" || esPro || esCaja;

  function abrir(n: Notif) {
    leer(n);
    if (!n.orden_id) return;
    if (r === "cliente") nav.push("rastreo", { id: n.orden_id });
    else if (r === "agente") nav.push("ordenCaja", { id: n.orden_id });
  }

  const acciones = (n: Notif) => accionesApp(n, r, nav, leer);

  async function leerTodo() {
    const antes = (lista ?? []).filter((n) => !n.leida).map((n) => n.id);
    if (!antes.length) return;
    await leerTodas();
    toast.mostrar("Todo marcado como leído", () => {
      Promise.all(antes.map((id) => api(`/notificaciones/${id}/no-leida`, { body: {} }).catch(() => {}))).then(() => { cargar(); avisosCambiaron(); });
    });
  }

  const sinLeer = (lista ?? []).filter((n) => !n.leida).length;
  const botonLeer = esApp && sinLeer ? (
    <Pressable accessibilityRole="button" accessibilityLabel="Marcar todas como leídas" onPress={leerTodo}
      style={{ flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: "rgba(255,255,255,0.14)", borderRadius: 99, paddingHorizontal: 10, paddingVertical: 6, marginRight: 6 }}>
      <Ionicons name="checkmark-done" size={16} color={C.blanco} />
      <Text style={{ color: C.blanco, fontWeight: "800", fontSize: 12 }}>Leer todo</Text>
    </Pressable>
  ) : null;

  return (
    <View style={{ flex: 1 }}>
      <Pantalla titulo="Notificaciones" onRefresh={cargar} derecha={botonLeer}
        subtitulo={esApp && lista ? (sinLeer ? `${sinLeer} sin leer` : "Estás al día") : undefined}
        abajo={r === "cliente" ? <MenuCliente activo="inicio" /> : esPro ? <MenuTecnico activo="inicio" /> : undefined}>
        <Aviso texto={error} />
        {lista === null ? <Cargando />
          : esApp ? <BandejaApp rol={esCaja ? "caja" : esPro ? "profesional" : "cliente"} lista={lista} setLista={setLista} acciones={acciones} onArchivar={archivar} onToast={toast.mostrar} />
            : <ListaNotificaciones lista={lista} onAbrir={abrir} onLeerTodas={leerTodas} />}
      </Pantalla>
      {toast.vista}
    </View>
  );
}
