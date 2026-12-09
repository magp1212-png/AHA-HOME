import React, { useEffect } from "react";

import { ListaNotificaciones, useNotificaciones, type Notif } from "../BandejaNotificaciones";
import { useNav } from "../nav";
import { useSession } from "../session";
import { MenuCliente, MenuTecnico } from "../menus";
import { Aviso, Cargando, Pantalla } from "../ui";

/** Bandeja de avisos: lo mismo que llega por push, guardado para verlo después. */
export default function Notificaciones() {
  const nav = useNav();
  const { perfil } = useSession();
  const { lista, error, cargar, leerTodas, leer } = useNotificaciones();
  useEffect(() => { cargar(); }, [cargar]);

  function abrir(n: Notif) {
    leer(n);
    if (!n.orden_id) return;
    const r = perfil?.rol;
    if (r === "cliente") nav.push("rastreo", { id: n.orden_id });
    else if (r === "agente") nav.push("ordenCaja", { id: n.orden_id });
  }

  return (
    <Pantalla titulo="Notificaciones" onRefresh={cargar} abajo={perfil?.rol === "cliente" ? <MenuCliente activo="inicio" /> : (perfil?.rol === "tecnico" || perfil?.rol === "ayudante") ? <MenuTecnico activo="inicio" /> : undefined}>
      <Aviso texto={error} />
      {lista === null ? <Cargando /> : <ListaNotificaciones lista={lista} onAbrir={abrir} onLeerTodas={leerTodas} />}
    </Pantalla>
  );
}
