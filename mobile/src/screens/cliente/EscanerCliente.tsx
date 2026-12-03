import { CameraView, useCameraPermissions } from "expo-camera";
import React, { useRef, useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";

import { api } from "../../api";
import { useNav } from "../../nav";
import type { Orden } from "../../types";
import { Aviso, Boton, C, Campo, Pantalla, Seccion, Tarjeta, Texto } from "../../ui";

const MOTIVOS = ["No es mi compra", "Mis datos están mal", "La dirección está mal", "El artículo no es ese", "La fecha no me sirve"];

/** Botón naranja del cliente: escanea el QR de la caja (o escribe su código), ve la orden que la caja creó con sus datos
 *  y la aprueba (queda en su app) o la rechaza con el motivo (la caja lo ve y la corrige). */
export default function EscanerCliente() {
  const nav = useNav();
  const [perm, pedirPerm] = useCameraPermissions();
  const [manual, setManual] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [leido, setLeido] = useState<{ qr: string; tienda: string; ordenes: Orden[] } | null>(null);
  const [hechas, setHechas] = useState<Record<number, "aprobada" | "rechazada">>({});
  const [rechazando, setRechazando] = useState<number | null>(null);
  const [motivo, setMotivo] = useState("");
  const [cargando, setCargando] = useState(false);
  const ocupado = useRef(false);

  async function leer(qr: string) {
    if (ocupado.current || leido) return;
    ocupado.current = true; setError(null);
    try { setLeido({ qr, ...(await api<{ tienda: string; ordenes: Orden[] }>("/cliente/caja/escanear", { body: { qr } })) }); }
    catch (e: any) { setError(e.message); setTimeout(() => { ocupado.current = false; }, 2500); }
  }

  async function responder(o: Orden, acepta: boolean) {
    if (!leido) return;
    setCargando(true); setError(null);
    try {
      await api("/cliente/caja/responder", { body: { qr: leido.qr, orden_id: o.id, acepta, motivo: acepta ? "" : motivo } });
      setHechas((h) => ({ ...h, [o.id]: acepta ? "aprobada" : "rechazada" })); setRechazando(null); setMotivo("");
    } catch (e: any) { setError(e.message); }
    setCargando(false);
  }

  if (leido) {
    const aprobadas = leido.ordenes.filter((o) => hechas[o.id] === "aprobada");
    const pendientes = leido.ordenes.filter((o) => !hechas[o.id]);
    return (
      <Pantalla titulo="Tu compra en la caja" subtitulo={leido.tienda}>
        {pendientes.length ? <Texto gris size={14}>Revisa que todo esté bien. Si lo apruebas, la orden queda en tu app con la cita y el seguimiento.</Texto> : null}
        {leido.ordenes.map((o) => (
          <Tarjeta key={o.id} style={{ gap: 8 }}>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <Text style={{ flex: 1, fontSize: 17, fontWeight: "900", color: C.marino }}>{o.codigo}</Text>
              <Text style={{ color: C.gris, fontWeight: "700" }}>{o.tipo_servicio_texto}</Text>
            </View>
            {o.articulos.map((a) => <Texto key={a.id}>• {a.nombre} {a.marca} {a.modelo} {a.instalar ? "— con instalación" : ""}</Texto>)}
            <Texto gris size={13.5}>A nombre de {o.cliente.nombre}{o.cliente.telefono ? ` · ${o.cliente.telefono}` : ""}</Texto>
            <Texto gris size={13.5}>{o.cliente.direccion}</Texto>
            <Texto gris size={13.5}>Cita: {o.fecha} · {o.franja}</Texto>
            {o.pago_instalacion.pagado ? <Texto gris size={13.5}>Instalación pagada en la tienda: USD {o.pago_instalacion.monto}</Texto> : null}
            {hechas[o.id] === "aprobada" ? <Aviso tono="ok" texto="Aprobada: ya está en tu app." />
              : hechas[o.id] === "rechazada" ? <Aviso tono="info" texto="Rechazada: le avisamos a la caja para que la corrija. Cuando esté lista, vuelve a escanear el QR." />
              : rechazando === o.id ? (
                <View style={{ gap: 8 }}>
                  <Seccion>¿POR QUÉ LA RECHAZAS?</Seccion>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                    {MOTIVOS.map((m) => (
                      <Pressable key={m} onPress={() => setMotivo(m)} style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16,
                        backgroundColor: motivo === m ? C.marino : C.fondo, borderWidth: 1, borderColor: motivo === m ? C.marino : C.linea }}>
                        <Text style={{ color: motivo === m ? C.blanco : C.texto, fontWeight: "700", fontSize: 13 }}>{m}</Text>
                      </Pressable>
                    ))}
                  </View>
                  <Campo etiqueta="Cuéntale a la caja qué corregir" value={motivo} onChangeText={setMotivo} />
                  <Boton titulo="Enviar rechazo a la caja" tipo="peligro" onPress={() => responder(o, false)} cargando={cargando} deshabilitado={motivo.trim().length < 3} />
                  <Boton titulo="Volver" tipo="secundario" onPress={() => { setRechazando(null); setMotivo(""); }} />
                </View>
              ) : (
                <View style={{ gap: 8 }}>
                  <Boton titulo="Aprobar, es mi compra" tipo="exito" icono="checkmark-circle" onPress={() => responder(o, true)} cargando={cargando} />
                  <Boton titulo="Rechazar" tipo="secundario" onPress={() => setRechazando(o.id)} />
                </View>
              )}
          </Tarjeta>
        ))}
        <Aviso texto={error} />
        {!pendientes.length ? (
          aprobadas.length === 1
            ? <Boton titulo="Ver mi pedido" icono="car" onPress={() => { nav.reset("cliente"); nav.push("rastreo", { id: aprobadas[0].id }); }} />
            : <Boton titulo="Ir al inicio" onPress={() => nav.reset("cliente")} />
        ) : null}
      </Pantalla>
    );
  }

  return (
    <Pantalla titulo="Escanear QR de la caja" fondo={C.marino}>
      <Tarjeta>
        <Texto negrita>Escanea el QR de la caja</Texto>
        <Texto gris size={13}>Está pegado en la caja o te lo muestran en la pantalla. Verás la orden que la caja creó con tu teléfono o tu cédula para aprobarla.</Texto>
      </Tarjeta>
      {Platform.OS !== "web" && perm?.granted ? (
        <View style={{ height: 320, borderRadius: 24, overflow: "hidden", borderWidth: 4, borderColor: C.lima }}>
          <CameraView style={{ flex: 1 }} barcodeScannerSettings={{ barcodeTypes: ["qr"] }} onBarcodeScanned={(r) => leer(r.data)} />
        </View>
      ) : null}
      {Platform.OS !== "web" && !perm?.granted ? <Boton titulo="Permitir la cámara" tipo="lima" onPress={pedirPerm} /> : null}
      <Aviso texto={error} />
      <Tarjeta>
        <Texto gris size={13}>¿La cámara no lee el QR? Escribe el código de 6 letras y números que está debajo (por ejemplo ABC-234).</Texto>
        <Campo etiqueta="Código de la caja" value={manual} onChangeText={(t) => setManual(t.toUpperCase())} autoCapitalize="characters" autoCorrect={false} maxLength={9} />
        <Boton titulo="Buscar mi compra" onPress={() => { ocupado.current = false; leer(manual); }} deshabilitado={manual.replace(/[^A-Za-z0-9]/g, "").length !== 6} />
      </Tarjeta>
    </Pantalla>
  );
}
