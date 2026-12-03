import { CameraView, useCameraPermissions } from "expo-camera";
import React, { useRef, useState } from "react";
import { Platform, View } from "react-native";

import { api } from "../../api";
import { useNav } from "../../nav";
import { Aviso, Boton, C, Campo, Pantalla, Tarjeta, Texto } from "../../ui";

/** Botón naranja del cliente: escanea el QR de la caja y la compra que caja habilitó queda en su app. */
export default function EscanerCliente() {
  const nav = useNav();
  const [perm, pedirPerm] = useCameraPermissions();
  const [manual, setManual] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [hecho, setHecho] = useState<{ id: number; codigo: string; tienda: string } | null>(null);
  const ocupado = useRef(false);

  async function enviar(qr: string) {
    if (ocupado.current || hecho) return;
    ocupado.current = true; setError(null);
    try { setHecho(await api("/cliente/escanear-tienda", { body: { qr } })); }
    catch (e: any) { setError(e.message); setTimeout(() => { ocupado.current = false; }, 2500); }
  }

  if (hecho) {
    return (
      <Pantalla titulo="¡Listo!">
        <Aviso tono="ok" texto={`Tu compra ${hecho.codigo} de ${hecho.tienda} ya está en tu app. Aquí verás la cita, quién la lleva y el seguimiento en vivo.`} />
        <Boton titulo="Ver mi pedido" icono="car" onPress={() => { nav.reset("cliente"); nav.push("rastreo", { id: hecho.id }); }} />
      </Pantalla>
    );
  }

  return (
    <Pantalla titulo="Escanear QR de la caja" fondo={C.marino}>
      <Tarjeta>
        <Texto negrita>Escanea el QR que está en la caja</Texto>
        <Texto gris size={13}>Primero la persona de caja crea tu orden y la habilita. Luego escaneas y tu compra queda en tu app.</Texto>
      </Tarjeta>
      {Platform.OS !== "web" && perm?.granted ? (
        <View style={{ height: 320, borderRadius: 24, overflow: "hidden", borderWidth: 4, borderColor: C.lima }}>
          <CameraView style={{ flex: 1 }} barcodeScannerSettings={{ barcodeTypes: ["qr"] }} onBarcodeScanned={(r) => enviar(r.data)} />
        </View>
      ) : null}
      {Platform.OS !== "web" && !perm?.granted ? <Boton titulo="Permitir la cámara" tipo="lima" onPress={pedirPerm} /> : null}
      <Aviso texto={error} />
      <Tarjeta>
        <Texto gris size={13}>¿La cámara no lee el código? Escríbelo tal como aparece debajo del QR.</Texto>
        <Campo etiqueta="Código" value={manual} onChangeText={setManual} autoCapitalize="none" />
        <Boton titulo="Validar código" onPress={() => { ocupado.current = false; enviar(manual); }} deshabilitado={!manual} />
      </Tarjeta>
    </Pantalla>
  );
}
