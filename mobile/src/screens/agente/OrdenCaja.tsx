import React, { useEffect, useState } from "react";
import { Text, View } from "react-native";

import { api } from "../../api";
import ConfirmarPin from "../../ConfirmarPin";
import type { Orden, QrCaja } from "../../types";
import { PagoServicio } from "../../components";
import { Aviso, Boton, C, Cargando, Etiqueta, Pantalla, QR, Seccion, Tarjeta, Texto, tonoEstado } from "../../ui";

/** El QR de la caja para el cliente con su código de 6 caracteres debajo (si la cámara no lo lee, lo escribe). */
export function QrParaCliente({ qr, size = 190, enFila, children }: { qr: QrCaja | null | undefined; size?: number; enFila?: boolean; children?: React.ReactNode }) {
  return (
    <Tarjeta style={[{ alignItems: "center", gap: 8 }, enFila ? { flexGrow: 1, flexBasis: 280 } : null]}>
      <Seccion>QR PARA EL CLIENTE</Seccion>
      {qr ? (
        <>
          <QR valor={qr.contenido} size={size} />
          <Text style={{ fontSize: 13, color: C.gris }}>Código si la cámara no lo lee</Text>
          <Text selectable style={{ fontSize: 28, fontWeight: "900", letterSpacing: 4, color: C.marino }}>{qr.codigo_manual}</Text>
          <Text style={{ fontSize: 13, color: C.gris, textAlign: "center" }}>Es el QR de la caja ({qr.nombre}). El cliente toca el botón naranja de su app AHA HOME y lo escanea.</Text>
        </>
      ) : <Aviso texto="Esta tienda todavía no tiene QR. Pide al administrador que lo cree en el panel › QR de las tiendas." />}
      {children}
    </Tarjeta>
  );
}

/** Detalle de la orden en caja: el QR para el cliente, el de retiro para el almacén, la cuadrilla y los artículos. */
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
  const fecha = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("es-VE", { weekday: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");
  // mientras espera al cliente, se actualiza sola para ver si la aprobó o la rechazó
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
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14 }}>
        <QrParaCliente qr={o.qr_cliente} enFila>
          {esc?.escaneada_en ? <Aviso tono="ok" texto={`El cliente aprobó la orden en su app a las ${hora(esc.escaneada_en)}.`} />
            : esc?.rechazada_en ? <Aviso texto={`El cliente la rechazó a las ${hora(esc.rechazada_en)}: «${esc.motivo_rechazo}». Corrige lo que indica y pídele que escanee de nuevo.`} />
            : esc?.habilitada ? <Aviso tono="info" texto={`Esperando al cliente: si su teléfono o su cédula son los de esta orden, la verá en su app para aprobarla o rechazarla (hasta el ${fecha(esc.vence)}).`} />
            : !["completado", "cancelado"].includes(o.estado) ? <Aviso tono="info" texto="Pasaron más de 48 horas desde que se creó: habilítala para que el cliente la pueda escanear." /> : null}
          {!esc?.escaneada_en && !esc?.habilitada && !["completado", "cancelado"].includes(o.estado)
            ? <Boton titulo="Habilitar 30 minutos" tipo="lima" icono="qr-code" onPress={habilitar} /> : null}
        </QrParaCliente>
        {o.qr ? (
          <Tarjeta style={{ alignItems: "center", gap: 8, flexGrow: 1, flexBasis: 280 }}>
            <Seccion>QR DE RETIRO EN ALMACÉN</Seccion>
            <QR valor={o.qr} size={190} />
            <View style={{ backgroundColor: C.errorSuave, borderRadius: 10, paddingVertical: 6, paddingHorizontal: 10 }}>
              <Text style={{ color: C.error, fontWeight: "800", fontSize: 13, textAlign: "center" }}>Solo para el almacén y la cuadrilla · no es para el cliente</Text>
            </View>
            <Texto gris size={13}>El técnico asignado lo escanea en el área de despacho.</Texto>
          </Tarjeta>
        ) : <Tarjeta style={{ flexGrow: 1, flexBasis: 280 }}><Seccion>QR DE RETIRO EN ALMACÉN</Seccion><Texto gris size={13}>Solo instalación: no hay retiro en almacén.</Texto></Tarjeta>}
      </View>
      <ConfirmarPin o={o} onListo={cargar} quien="caja" />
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
