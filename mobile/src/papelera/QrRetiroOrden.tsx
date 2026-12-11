// PAPELERA (12/2026, versión 1.3.9): «QR de retiro en almacén» de cada orden.
// Con él el profesional retiraba directo, sin el OK de la caja. Se apagó para que la caja trabaje solo con el QR de la tienda.
// No se usa en ninguna pantalla. Para volver a usarlo: en el servidor AHAHOME_RETIRO_QR_ORDEN=1 (la orden vuelve a traer «qr»)
// y poner <QrRetiroOrden o={o} /> en screens/agente/OrdenCaja.tsx, al lado del QR de la tienda.
import React from "react";
import { Text, View } from "react-native";

import type { Orden } from "../types";
import { C, QR, Seccion, Tarjeta, Texto } from "../ui";

export default function QrRetiroOrden({ o }: { o: Orden }) {
  return (
    o.qr ? (
      <Tarjeta style={{ alignItems: "center", gap: 8, flexGrow: 1, flexBasis: 280 }}>
        <Seccion>QR DE RETIRO EN ALMACÉN</Seccion>
        <QR valor={o.qr} size={190} />
        <View style={{ backgroundColor: C.errorSuave, borderRadius: 10, paddingVertical: 6, paddingHorizontal: 10 }}>
          <Text style={{ color: C.error, fontWeight: "800", fontSize: 13, textAlign: "center" }}>Solo para el almacén y la cuadrilla · no es para el cliente</Text>
        </View>
        <Texto gris size={13}>{o.retirado_en ? `Retirado del almacén ${new Date(o.retirado_en).toLocaleString("es-VE")}.` : "El técnico asignado lo escanea en el área de despacho."}</Texto>
      </Tarjeta>
    ) 
      : <Tarjeta style={{ flexGrow: 1, flexBasis: 280 }}><Seccion>QR DE RETIRO EN ALMACÉN</Seccion><Texto gris size={13}>Solo instalación: no hay retiro en almacén.</Texto></Tarjeta>
  );
}
