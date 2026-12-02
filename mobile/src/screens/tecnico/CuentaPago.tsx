import React, { useEffect, useState } from "react";
import { View } from "react-native";

import { api } from "../../api";
import type { CuentaPago } from "../../types";
import { Aviso, Boton, C, Campo, Cargando, Fila, Opcion, Pantalla, Tarjeta, Texto } from "../../ui";

type Banco = { codigo: string; nombre: string };
type Datos = CuentaPago & { bancos?: Banco[]; modalidades?: Record<string, string> };

/** Elegir banco: se busca por nombre o por código (0134…) y se toca. */
function ElegirBanco({ etiqueta, valor, bancos, onChange }: { etiqueta: string; valor: string; bancos: Banco[]; onChange: (c: string) => void }) {
  const [buscar, setBuscar] = useState("");
  const [abierto, setAbierto] = useState(false);
  const actual = bancos.find((b) => b.codigo === valor);
  const q = buscar.trim().toLowerCase();
  const lista = bancos.filter((b) => !q || b.codigo.includes(q) || b.nombre.toLowerCase().includes(q)).slice(0, 8);
  return (
    <View style={{ gap: 6 }}>
      <Texto negrita size={13}>{etiqueta}</Texto>
      {!abierto ? (
        <Opcion texto={actual ? `${actual.codigo} · ${actual.nombre}` : valor ? `${valor} (elige uno de la lista)` : "Elegir el banco…"} activo={!!actual}
          icono="business-outline" onPress={() => setAbierto(true)} />
      ) : (
        <View style={{ gap: 6 }}>
          <Campo etiqueta="Busca por nombre o código" value={buscar} onChangeText={setBuscar} placeholder="Ej.: Banesco o 0134" autoFocus />
          {lista.map((b) => <Opcion key={b.codigo} texto={`${b.codigo} · ${b.nombre}`} activo={b.codigo === valor}
            onPress={() => { onChange(b.codigo); setAbierto(false); setBuscar(""); }} />)}
        </View>
      )}
    </View>
  );
}

/** Cuenta donde le pagamos al profesional (servicios, materiales y propinas). La registra la oficina; si la oficina
 *  se lo permite, el profesional la carga o la cambia aquí: cuenta bancaria, solo pago móvil, o las dos. */
export default function CuentaPagoTecnico() {
  const [c, setC] = useState<Datos | null>(null);
  const [f, setF] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const cargar = () => api<Datos>("/tecnico/cuenta-bancaria").then((d) => {
    setC(d);
    setF({ modalidad: d.modalidad || "ambos", banco: d.banco, tipo: d.tipo, numero: d.numero, titular: d.titular, cedula: d.cedula,
      pago_movil_telefono: d.pago_movil_telefono, pago_movil_banco: d.pago_movil_banco });
  }).catch((e) => setError(e.message));
  useEffect(() => { cargar(); }, []);
  if (!c) return <Pantalla titulo="Mi cuenta de pago">{error ? <Aviso texto={error} /> : <Cargando />}</Pantalla>;

  const pon = (k: string) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const bancos = c.bancos || [];
  const guardar = async () => {
    setGuardando(true); setError(null); setOk(null);
    try {
      await api("/tecnico/cuenta-bancaria", { method: "PUT", body: f });
      setOk("Listo: tu cuenta de pago quedó guardada.");
      await cargar();
    } catch (e: any) { setError(e.message); } finally { setGuardando(false); }
  };

  if (!c.desde_app) {
    return (
      <Pantalla titulo="Mi cuenta de pago">
        {!c.registrada ? <Aviso texto="Aún no tienes cuenta registrada. Pasa por la oficina de AHA HOME con tus datos bancarios o de pago móvil." /> : null}
        <Tarjeta>
          <Texto gris size={13}>{c.modalidad_texto || ""}</Texto>
          {c.numero ? <><Texto negrita>{c.banco_texto || c.banco} · {c.tipo}</Texto><Texto>{c.numero}</Texto><Texto gris>{c.titular} · {c.cedula}</Texto></> : null}
          {c.pago_movil_telefono ? <Texto>Pago móvil: {c.pago_movil_banco_texto || c.pago_movil_banco} · {c.pago_movil_telefono}</Texto> : null}
        </Tarjeta>
        <Texto gris size={14}>Aquí te pagamos tus servicios, los materiales de los presupuestos aprobados y las propinas. Para cambiarla, pásate por la oficina.</Texto>
      </Pantalla>
    );
  }

  const mod = f.modalidad || "ambos";
  return (
    <Pantalla titulo="Mi cuenta de pago">
      <Texto gris size={14}>Aquí te pagamos tus servicios, los materiales de los presupuestos aprobados y las propinas. La oficina ve cada cambio que hagas.</Texto>
      <Aviso texto={error} />
      <Aviso texto={ok} tono="ok" />
      <Tarjeta>
        <Texto negrita>¿Cómo quieres que te paguemos?</Texto>
        <Fila wrap>
          {Object.entries(c.modalidades || { cuenta: "Cuenta bancaria", pago_movil: "Solo pago móvil", ambos: "Cuenta bancaria y pago móvil" }).map(([k, t]) => (
            <Opcion key={k} texto={t} activo={mod === k} onPress={() => pon("modalidad")(k)} />
          ))}
        </Fila>
      </Tarjeta>
      {mod !== "pago_movil" ? (
        <Tarjeta>
          <Texto negrita>Cuenta bancaria</Texto>
          <ElegirBanco etiqueta="Banco" valor={f.banco} bancos={bancos} onChange={pon("banco")} />
          <Fila>
            <Opcion texto="Corriente" activo={f.tipo === "corriente"} onPress={() => pon("tipo")("corriente")} />
            <Opcion texto="Ahorro" activo={f.tipo === "ahorro"} onPress={() => pon("tipo")("ahorro")} />
          </Fila>
          <Campo etiqueta="Número de cuenta (20 dígitos)" value={f.numero} keyboardType="number-pad" maxLength={24} placeholder="0134…"
            onChangeText={(v) => { pon("numero")(v); const d = v.replace(/\D/g, "").slice(0, 4); if (d.length === 4 && bancos.some((b) => b.codigo === d)) pon("banco")(d); }} />
          <Campo etiqueta="Titular" value={f.titular} onChangeText={pon("titular")} />
        </Tarjeta>
      ) : null}
      {mod !== "cuenta" ? (
        <Tarjeta>
          <Texto negrita>Pago móvil</Texto>
          <Campo etiqueta="Teléfono" value={f.pago_movil_telefono} keyboardType="phone-pad" placeholder="0414-1234567" onChangeText={pon("pago_movil_telefono")} />
          <ElegirBanco etiqueta="Banco del pago móvil" valor={f.pago_movil_banco} bancos={bancos} onChange={pon("pago_movil_banco")} />
        </Tarjeta>
      ) : null}
      <Campo etiqueta="Cédula del titular" value={f.cedula} placeholder="V-12345678" onChangeText={pon("cedula")} />
      <View style={{ height: 4, backgroundColor: C.fondo }} />
      <Boton titulo="Guardar mi cuenta de pago" onPress={guardar} cargando={guardando} />
    </Pantalla>
  );
}
