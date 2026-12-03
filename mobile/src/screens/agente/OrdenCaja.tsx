import React, { useEffect, useState } from "react";
import { View } from "react-native";

import { api } from "../../api";
import ConfirmarPin from "../../ConfirmarPin";
import type { Orden } from "../../types";
import { PagoServicio } from "../../components";
import { Aviso, Boton, Cargando, Etiqueta, Pantalla, QR, Seccion, Tarjeta, Texto, tonoEstado } from "../../ui";

/** Detalle de la orden en caja: el QR de retiro para el almacén, la cuadrilla y los artículos. */
export default function OrdenCaja({ id }: { id: number }) {
  const [o, setO] = useState<Orden | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cargar = () => api<Orden>(`/ordenes/${id}`).then(setO).catch((e) => setError(e.message));
  useEffect(() => { cargar(); }, [id]);

  async function habilitar() {
    setError(null);
    try { setO(await api<Orden>(`/ordenes/${id}/habilitar-cliente`, { body: {} })); } catch (e: any) { setError(e.message); }
  }
  const esc = o?.escaneo_cliente;
  const hora = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleTimeString("es-VE", { hour: "numeric", minute: "2-digit" }) : "");
  useEffect(() => { if (!esc?.habilitada) return; const t = setInterval(cargar, 5000); return () => clearInterval(t); }, [esc?.habilitada]);

  async function cancelar() {
    try { setO(await api<Orden>(`/ordenes/${id}/cancelar`, { body: { motivo: "Cancelada en caja" } })); } catch (e: any) { setError(e.message); }
  }

  if (!o) return <Pantalla titulo="Orden">{error ? <Aviso texto={error} /> : <Cargando />}</Pantalla>;
  return (
    <Pantalla titulo={o.codigo} subtitulo={o.tipo_servicio_texto}>
      <Etiqueta texto={o.estado_texto} tono={tonoEstado(o.estado)} />
      {o.cerebro?.revision.length ? (
        <Tarjeta style={{ gap: 6 }}>
          <Seccion>REVISIÓN DEL CEREBRO</Seccion>
          {o.cerebro.revision.map((a) => <Aviso key={a.clave} tono={a.nivel === "falta" ? undefined : "info"} texto={a.texto} />)}
        </Tarjeta>
      ) : null}
      <Tarjeta style={{ gap: 8 }}>
        <Seccion>ENTREGAR EN LA APP DEL CLIENTE</Seccion>
        {esc?.escaneada_en ? <Aviso tono="ok" texto={`El cliente ya escaneó el QR de la caja a las ${hora(esc.escaneada_en)}: la compra está en su app.`} />
          : esc?.habilitada ? <Aviso tono="info" texto={`Habilitada hasta las ${hora(esc.vence)}: pide al cliente que toque el botón naranja de su app AHA HOME y escanee el QR de la caja.`} />
          : <Texto gris size={13}>Habilita la compra y pide al cliente que escanee el QR de la caja con el botón naranja de su app. Se le entrega si su teléfono o su cédula son los de esta orden.</Texto>}
        {!esc?.escaneada_en && !["completado", "cancelado"].includes(o.estado)
          ? <Boton titulo={esc?.habilitada ? "Habilitar de nuevo (30 min más)" : "Habilitar para que el cliente escanee"} tipo={esc?.habilitada ? "secundario" : "lima"} icono="qr-code" onPress={habilitar} /> : null}
      </Tarjeta>
      <ConfirmarPin o={o} onListo={cargar} quien="caja" />
      {o.qr ? (
        <Tarjeta style={{ alignItems: "center" }}>
          <Seccion>QR DE RETIRO EN ALMACÉN</Seccion>
          <QR valor={o.qr} size={230} />
          <Texto gris size={13}>El técnico asignado lo escanea en el área de despacho.</Texto>
        </Tarjeta>
      ) : <Aviso tono="info" texto="Solo instalación: no hay retiro en almacén." />}
      <Tarjeta>
        <Seccion>CUADRILLA</Seccion>
        {o.tecnico ? (
          <View style={{ gap: 4 }}>
            <Texto negrita>{o.tecnico.nombre} · Grupo {o.tecnico.grupo}</Texto>
            {o.ayudantes.map((a) => <Texto key={a.nombre} gris>Ayudante: {a.nombre}</Texto>)}
          </View>
        ) : o.cerebro?.sugerido ? <Aviso tono="info" texto={`GOMO IA sugiere a ${o.cerebro.sugerido.nombre}: el centro de control lo está aprobando.`} />
          : <Aviso texto="Sin técnico de guardia disponible: el supervisor ya fue avisado." />}
      </Tarjeta>
      <Tarjeta>
        <Seccion>CLIENTE Y ARTÍCULOS</Seccion>
        <Texto negrita>{o.cliente.nombre} · {o.cliente.telefono}</Texto>
        <Texto gris>{o.cliente.tipo_inmueble_texto ? `${o.cliente.tipo_inmueble_texto} · ` : ""}{o.cliente.direccion}</Texto>
        {o.articulos.map((a) => <Texto key={a.id}>• {a.nombre} {a.modelo} {a.instalar ? "— con instalación" : "— en su caja"}</Texto>)}
        <Texto gris>Cita: {o.fecha} · {o.franja}</Texto>
        {o.pago_instalacion.pagado ? <PagoServicio pago={o.pago_instalacion as any} titulo="COBRADO EN CAJA" donde="pagado en la tienda" />
          : <Texto gris>Instalación: {o.pago_instalacion.precio_por_definir ? "precio por definir" : "no aplica"}</Texto>}
      </Tarjeta>
      <Aviso texto={error} />
      {["solicitud_enviada", "tecnico_asignado", "cita_confirmada"].includes(o.estado) ? <Boton titulo="Cancelar orden" tipo="peligro" onPress={cancelar} /> : null}
    </Pantalla>
  );
}
