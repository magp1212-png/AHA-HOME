// Pantalla de cierre del servicio: aparece sola al cliente cuando su orden queda completada.
// Resume lo que se hizo, y ahí califica al profesional con estrellas, marca lo que le gustó (o lo que hay que mejorar) y escribe su reseña.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import { Image, Pressable, Text, TextInput, View } from "react-native";

import { api, fileUrl } from "../../api";
import { ServicioCerrado } from "../../fusion";
import { useNav } from "../../nav";
import type { Orden } from "../../types";
import { Aviso, Boton, C, Cargando, Pantalla, Tarjeta, Texto } from "../../ui";

const NOTAS = ["", "Muy malo", "Malo", "Regular", "Bueno", "¡Excelente!"];
const BUENAS = ["Puntual", "Cuidadoso con mi casa", "Dejó todo limpio", "Amable", "Explicó el funcionamiento", "Trabajo impecable"];
const MEJORAR = ["Llegó tarde", "Dejó sucio", "Poco cuidadoso", "No explicó", "Trato poco amable", "El equipo quedó mal instalado"];
const DIAS_AVISO = 7; // la pantalla sale sola durante la semana siguiente al cierre

const clave = (id: number) => `ahahome.cierre.${id}`;

/** ¿Hay que abrirle al cliente la pantalla de cierre de esta orden? Solo una vez, y solo si se completó hace poco. */
export async function debeMostrarCierre(o: Orden): Promise<boolean> {
  if (o.estado !== "completado" || !o.completado_en) return false;
  if (Date.now() - new Date(o.completado_en).getTime() > DIAS_AVISO * 864e5) return false;
  try { return !(await AsyncStorage.getItem(clave(o.id))); } catch { return false; }
}
export async function marcarCierreVisto(id: number) {
  try { await AsyncStorage.setItem(clave(id), "1"); } catch { /* sin almacenamiento: puede volver a salir, no pasa nada */ }
}

function Estrellas({ valor, onCambio }: { valor: number; onCambio: (n: number) => void }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "center", gap: 2 }} accessibilityRole="adjustable" accessibilityLabel={`Calificación: ${valor} de 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Pressable key={n} accessibilityRole="button" accessibilityLabel={`${n} estrella${n === 1 ? "" : "s"}: ${NOTAS[n]}`} onPress={() => onCambio(n)}
          hitSlop={4} style={({ pressed }) => ({ width: 54, height: 54, alignItems: "center", justifyContent: "center", transform: [{ scale: pressed ? 0.9 : 1 }] })}>
          <Ionicons name={n <= valor ? "star" : "star-outline"} size={42} color={n <= valor ? "#E8A317" : "#B7C0CF"} />
        </Pressable>
      ))}
    </View>
  );
}

function Chip({ texto, activo, malo, onPress }: { texto: string; activo: boolean; malo?: boolean; onPress: () => void }) {
  const color = malo ? C.error : C.marino;
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: activo }} onPress={onPress}
      style={{ borderRadius: 18, paddingHorizontal: 13, paddingVertical: 8, borderWidth: 1.5, borderColor: activo ? color : C.borde,
        backgroundColor: activo ? (malo ? C.errorSuave : C.limaSuave) : C.blanco, flexDirection: "row", alignItems: "center", gap: 5 }}>
      {activo ? <Ionicons name="checkmark" size={15} color={color} /> : null}
      <Text style={{ fontSize: 13.5, fontWeight: "700", color: activo ? color : C.texto }}>{texto}</Text>
    </Pressable>
  );
}

export default function CierreServicio({ id }: { id: number }) {
  const nav = useNav();
  const [o, setO] = useState<Orden | null>(null);
  const [estrellas, setEstrellas] = useState(0);
  const [etiquetas, setEtiquetas] = useState<string[]>([]);
  const [texto, setTexto] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [listo, setListo] = useState(false);

  useEffect(() => {
    marcarCierreVisto(id);
    api<Orden>(`/ordenes/${id}`).then((r) => {
      setO(r);
      setEstrellas(r.calificacion ?? 0);
      setTexto(r.comentario ?? "");
      setEtiquetas(r.calificacion_etiquetas ?? []);
    }).catch((e) => setError(e.message));
  }, [id]);

  const marco = (hijos: React.ReactNode) => <Pantalla titulo="Servicio completado" subtitulo={o?.codigo}>{hijos}</Pantalla>;
  if (!o) return marco(error ? <Aviso texto={error} /> : <Cargando />);

  const pro = o.tecnico;
  const nombrePro = pro?.nombre?.split(" ")[0] ?? "tu profesional";
  const bueno = estrellas >= 4;
  const opciones = estrellas ? (bueno ? BUENAS : MEJORAR) : [];
  const yaCalificada = o.calificacion != null && !!(o.comentario || o.calificacion_etiquetas?.length);

  function elegir(n: number) {
    // al pasar de buena a mala (o al revés) se limpian las etiquetas que ya no aplican
    if ((n >= 4) !== (estrellas >= 4)) setEtiquetas([]);
    setEstrellas(n);
  }
  async function enviar() {
    if (!estrellas) return setError("Toca las estrellas para calificar el servicio");
    setEnviando(true); setError(null);
    try {
      setO(await api<Orden>(`/ordenes/${id}/calificar`, { body: { estrellas, comentario: texto.trim(), etiquetas: etiquetas.filter((x) => opciones.includes(x)) } }));
      setListo(true);
    } catch (e: any) { setError(e.message); }
    setEnviando(false);
  }

  if (listo) {
    return marco(
      <>
        <Tarjeta style={{ alignItems: "center", gap: 10, paddingVertical: 26 }}>
          <View style={{ width: 76, height: 76, borderRadius: 38, backgroundColor: "#FFF4D6", alignItems: "center", justifyContent: "center" }}>
            <Ionicons name="star" size={44} color="#E8A317" />
          </View>
          <Text style={{ fontSize: 22, fontWeight: "900", color: C.texto, textAlign: "center" }}>¡Gracias por tu reseña!</Text>
          <Texto gris>{bueno ? `Se la haremos llegar a ${nombrePro}. Tu opinión ayuda a premiar a los mejores profesionales.`
            : "Lamentamos que no haya salido como esperabas. Nuestro equipo de soporte revisará tu caso y te contactará."}</Texto>
        </Tarjeta>
        <ServicioCerrado o={o} />
        {!bueno ? <Boton titulo="Hablar con AHA HOME" tipo="secundario" icono="chatbubbles-outline" onPress={() => nav.push("soporte")} /> : null}
        <Boton titulo="Volver al inicio" onPress={() => nav.reset("cliente")} />
      </>,
    );
  }

  return marco(
    <>
      {/* lo que se hizo */}
      <View style={{ alignItems: "center", gap: 6, paddingVertical: 6 }}>
        <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: "#E7F5EC", alignItems: "center", justifyContent: "center" }}>
          <Ionicons name="checkmark-circle" size={50} color={C.ok} />
        </View>
        <Text style={{ fontSize: 23, fontWeight: "900", color: C.texto, textAlign: "center" }}>¡Tu servicio está listo!</Text>
        <Texto gris>{o.tipo_servicio_texto} · {o.codigo}{o.completado_en ? ` · ${new Date(o.completado_en).toLocaleDateString("es-VE", { day: "numeric", month: "long" })}` : ""}</Texto>
      </View>

      <Tarjeta>
        {pro ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            {pro.foto ? <Image source={{ uri: fileUrl(pro.foto) ?? undefined }} style={{ width: 54, height: 54, borderRadius: 27, backgroundColor: C.linea }} accessibilityIgnoresInvertColors />
              : <View style={{ width: 54, height: 54, borderRadius: 27, backgroundColor: C.limaSuave, alignItems: "center", justifyContent: "center" }}><Ionicons name="person" size={28} color={C.marino} /></View>}
            <View style={{ flex: 1 }}>
              <Texto gris size={12.5}>TE ATENDIÓ</Texto>
              <Texto negrita size={16}>{pro.nombre}</Texto>
              {o.ayudantes?.length ? <Texto gris size={13}>Con {o.ayudantes.map((a) => a.nombre.split(" ")[0]).join(", ")}</Texto> : null}
            </View>
          </View>
        ) : null}
        {o.articulos.map((a) => (
          <View key={a.id} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Ionicons name="checkmark-circle" size={18} color={C.ok} />
            <Text style={{ flex: 1, fontSize: 14, color: C.texto }} numberOfLines={2}>{a.nombre}</Text>
            <Text style={{ fontSize: 12.5, color: C.gris }}>{a.instalar ? "Instalado" : "Entregado"}</Text>
          </View>
        ))}
      </Tarjeta>

      {/* la calificación */}
      <Tarjeta style={{ gap: 12 }}>
        <Text style={{ fontSize: 18, fontWeight: "900", color: C.texto, textAlign: "center" }}>¿Cómo te atendió {nombrePro}?</Text>
        <Estrellas valor={estrellas} onCambio={elegir} />
        <Text style={{ textAlign: "center", fontSize: 15, fontWeight: "800", color: estrellas ? (bueno ? C.ok : estrellas === 3 ? C.naranja : C.error) : C.gris }}>
          {estrellas ? NOTAS[estrellas] : "Toca una estrella"}
        </Text>
        {estrellas ? (
          <>
            <Texto negrita size={14}>{bueno ? "¿Qué te gustó?" : "¿Qué podemos mejorar?"}</Texto>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {opciones.map((t) => (
                <Chip key={t} texto={t} malo={!bueno} activo={etiquetas.includes(t)}
                  onPress={() => setEtiquetas((l) => (l.includes(t) ? l.filter((x) => x !== t) : [...l, t]))} />
              ))}
            </View>
            <Texto negrita size={14}>Tu reseña {bueno ? "(opcional)" : ""}</Texto>
            <TextInput value={texto} onChangeText={setTexto} multiline maxLength={1000} accessibilityLabel="Escribe tu reseña"
              placeholder={bueno ? `Cuéntanos qué tal fue el servicio de ${nombrePro}` : "Cuéntanos qué pasó para poder resolverlo"} placeholderTextColor={C.gris}
              style={{ minHeight: 110, borderRadius: 14, borderWidth: 1, borderColor: C.borde, backgroundColor: C.blanco, padding: 12, fontSize: 15, color: C.texto, textAlignVertical: "top" }} />
            <Text style={{ alignSelf: "flex-end", fontSize: 12, color: C.gris }}>{texto.length}/1000</Text>
            {!bueno ? <Aviso tono="info" texto="Nuestro equipo de soporte leerá tu reseña y te contactará para resolverlo." /> : null}
          </>
        ) : null}
      </Tarjeta>

      <Aviso texto={error} />
      <Boton titulo={yaCalificada ? "Actualizar mi reseña" : "Enviar calificación"} icono="send" tipo="naranja" cargando={enviando} deshabilitado={!estrellas} onPress={enviar} />
      <Pressable accessibilityRole="button" onPress={() => (nav.canGoBack ? nav.back() : nav.reset("cliente"))} style={{ alignItems: "center", paddingVertical: 10 }}>
        <Text style={{ color: C.gris, fontWeight: "700" }}>Ahora no · puedo calificar después desde Mis pedidos</Text>
      </Pressable>
    </>,
  );
}
