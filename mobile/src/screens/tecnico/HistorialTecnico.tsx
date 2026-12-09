import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { api } from "../../api";
import { MenuTecnico } from "../../menus";
import { Aviso, C, Cargando, Etiqueta, Pantalla, Seccion, superficie, tonoEstado } from "../../ui";

type Ganancia = { servicio: string; inspeccion: string; materiales: string; propina: string; total: string; total_con_propina: string;
  estado: string; pagada: boolean; pagada_el: string | null; referencia: string; banco: string; parte?: string };
type Fila = { id: number; codigo: string; fecha: string; franja: string; estado: string; estado_texto: string; tipo_servicio_texto: string;
  cliente: string; zona: string; tienda: string; articulos: string[]; ayudantes: string[]; calificacion: number | null; ganancia: Ganancia | null };
type Historial = { desde: string; hasta: string; ordenes: Fila[];
  resumen: { ordenes: number; completadas: number; canceladas: number; ganado: string; propinas: string; pagado: string; por_pagar: string; promedio: string; calificacion: number | null };
  por_servicio: { servicio: string; ordenes: number; total: string }[] };

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function periodo(k: string): [string, string] {
  const h = new Date(), a = h.getFullYear(), m = h.getMonth();
  if (k === "mes") return [iso(new Date(a, m, 1)), iso(h)];
  if (k === "mes_pasado") return [iso(new Date(a, m - 1, 1)), iso(new Date(a, m, 0))];
  if (k === "ano") return [iso(new Date(a, 0, 1)), iso(h)];
  const n = Number(k); return [iso(new Date(a, m, h.getDate() - n + 1)), iso(h)];
}
const PERIODOS = [["7", "7 días"], ["30", "30 días"], ["mes", "Este mes"], ["mes_pasado", "Mes pasado"], ["ano", "Este año"]];
const usd = (v: string | number) => "$" + Number(v).toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fecha = (f: string) => { const [a, m, d] = f.split("-"); return `${d}/${m}/${a}`; };

/** Historial del profesional: sus órdenes del período y lo que ganó en cada servicio (y si ya se lo pagaron). */
export default function HistorialTecnico() {
  const [per, setPer] = useState("30");
  const [h, setH] = useState<Historial | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<"todas" | "completadas" | "por_pagar">("todas");
  const [abierta, setAbierta] = useState<number | null>(null);
  const cargar = useCallback(async () => {
    const [d, a] = periodo(per);
    try { setH(await api<Historial>(`/tecnico/historial?desde=${d}&hasta=${a}`)); setError(null); } catch (e: any) { setError(e.message); }
  }, [per]);
  useEffect(() => { setH(null); cargar(); }, [cargar]);
  const r = h?.resumen;
  const lista = (h?.ordenes || []).filter((o) => filtro === "todas" || (filtro === "completadas" ? o.estado === "completado" : o.ganancia && !o.ganancia.pagada));

  const Chip = ({ k, t, on, onPress }: { k: string; t: string; on: boolean; onPress: () => void }) => (
    <Pressable key={k} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress}
      style={{ minHeight: 38, paddingHorizontal: 14, borderRadius: 19, justifyContent: "center", backgroundColor: on ? C.marino : C.blanco, borderWidth: 1, borderColor: on ? C.marino : C.borde }}>
      <Text style={{ color: on ? C.blanco : C.texto, fontWeight: on ? "800" : "600", fontSize: 13.5 }}>{t}</Text>
    </Pressable>
  );
  const Kpi = ({ t, v, nota, color = C.texto }: { t: string; v: string; nota?: string; color?: string }) => (
    <View style={{ flexBasis: "47%", flexGrow: 1, backgroundColor: "rgba(255,255,255,0.08)", borderRadius: 14, padding: 12 }}>
      <Text style={{ color: "#C9CCE6", fontSize: 12 }}>{t}</Text>
      <Text style={{ color, fontSize: 20, fontWeight: "900" }}>{v}</Text>
      {nota ? <Text style={{ color: "#C9CCE6", fontSize: 11.5 }}>{nota}</Text> : null}
    </View>
  );

  return (
    <Pantalla titulo="Historial y ganancias" subtitulo={h ? `${fecha(h.desde)} al ${fecha(h.hasta)}` : undefined} onRefresh={cargar} abajo={<MenuTecnico activo="ordenes" />}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 8 }}>
        {PERIODOS.map(([k, t]) => <Chip key={k} k={k} t={t} on={per === k} onPress={() => setPer(k)} />)}
      </ScrollView>
      <Aviso texto={error} />
      {!h || !r ? (error ? null : <Cargando />) : (
        <>
          <View style={{ backgroundColor: C.marino, borderRadius: 18, padding: 16, gap: 12 }}>
            <View>
              <Text style={{ color: "#C9CCE6", fontSize: 13 }}>Ganaste en el período</Text>
              <Text style={{ color: C.lima, fontSize: 34, fontWeight: "900" }}>{usd(r.ganado)}</Text>
              <Text style={{ color: "#C9CCE6", fontSize: 12.5 }}>{r.completadas} servicio(s) completado(s){Number(r.propinas) ? ` · más ${usd(r.propinas)} de propinas` : ""}</Text>
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              <Kpi t="Ya te pagaron" v={usd(r.pagado)} color="#7BE0A8" />
              <Kpi t="Por cobrar" v={usd(r.por_pagar)} color="#FFC48A" />
              <Kpi t="Promedio por servicio" v={usd(r.promedio)} color={C.blanco} />
              <Kpi t="Tu calificación" v={r.calificacion != null ? `★ ${r.calificacion.toLocaleString("es-VE")}` : "—"} nota={`${r.ordenes} orden(es) · ${r.canceladas} cancelada(s)`} color={C.blanco} />
            </View>
          </View>

          {h.por_servicio.length ? (
            <View style={{ ...superficie(16), padding: 14, gap: 8 }}>
              <Text style={{ fontWeight: "900", color: C.texto }}>Por tipo de servicio</Text>
              {h.por_servicio.map((s) => {
                const pct = Number(r.ganado) ? Math.round((Number(s.total) / Number(r.ganado)) * 100) : 0;
                return (
                  <View key={s.servicio} style={{ gap: 4 }}>
                    <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                      <Text style={{ color: C.texto, fontWeight: "700" }}>{s.servicio} <Text style={{ color: C.gris, fontWeight: "500" }}>· {s.ordenes}</Text></Text>
                      <Text style={{ color: C.texto, fontWeight: "800" }}>{usd(s.total)}</Text>
                    </View>
                    <View style={{ height: 8, borderRadius: 4, backgroundColor: C.linea, overflow: "hidden" }}>
                      <View style={{ width: `${pct}%`, height: 8, borderRadius: 4, backgroundColor: C.lima }} />
                    </View>
                  </View>
                );
              })}
            </View>
          ) : null}

          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Seccion>MIS ÓRDENES ({lista.length})</Seccion>
          </View>
          <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
            <Chip k="todas" t="Todas" on={filtro === "todas"} onPress={() => setFiltro("todas")} />
            <Chip k="completadas" t="Completadas" on={filtro === "completadas"} onPress={() => setFiltro("completadas")} />
            <Chip k="por_pagar" t="Por cobrar" on={filtro === "por_pagar"} onPress={() => setFiltro("por_pagar")} />
          </View>
          {!lista.length ? <Aviso tono="info" texto="No hay órdenes en este período." /> : null}
          {lista.map((o) => {
            const g = o.ganancia, abierto = abierta === o.id;
            return (
              <Pressable key={o.id} accessibilityRole="button" accessibilityState={{ expanded: abierto }} onPress={() => setAbierta(abierto ? null : o.id)}
                style={{ ...superficie(16), padding: 14, gap: 6 }}>
                <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10 }}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={{ color: C.texto, fontWeight: "900" }}>{o.codigo}</Text>
                    <Text style={{ color: C.gris, fontSize: 13 }}>{fecha(o.fecha)} · {o.franja.replace("-", " – ")} · {o.tipo_servicio_texto}{g?.parte ? ` · ${g.parte}` : ""}</Text>
                    <Text style={{ color: C.texto, fontSize: 13.5 }} numberOfLines={abierto ? undefined : 1}>{o.cliente} · {o.articulos.join(", ")}</Text>
                  </View>
                  <View style={{ alignItems: "flex-end", gap: 4 }}>
                    {g ? <Text style={{ color: C.texto, fontSize: 18, fontWeight: "900" }}>{usd(g.total)}</Text> : null}
                    {g ? <Etiqueta texto={g.pagada ? "Pagada" : "Por cobrar"} tono={g.pagada ? "ok" : "alerta"} /> : <Etiqueta texto={o.estado_texto} tono={tonoEstado(o.estado)} />}
                  </View>
                </View>
                {abierto ? (
                  <View style={{ gap: 4, borderTopWidth: 1, borderTopColor: C.linea, paddingTop: 8, marginTop: 2 }}>
                    <Detalle t="Tienda" v={o.tienda} /><Detalle t="Zona" v={o.zona || "—"} />
                    {o.ayudantes.length ? <Detalle t="Ayudante" v={o.ayudantes.join(", ")} /> : null}
                    {o.calificacion ? <Detalle t="Calificación del cliente" v={"★".repeat(o.calificacion)} /> : null}
                    {g ? (
                      <>
                        <Detalle t="Tu parte del servicio" v={usd(g.servicio)} />
                        {Number(g.inspeccion) ? <Detalle t="Inspección" v={usd(g.inspeccion)} /> : null}
                        {Number(g.materiales) ? <Detalle t="Materiales" v={usd(g.materiales)} /> : null}
                        <Detalle t="Total" v={usd(g.total)} fuerte />
                        {Number(g.propina) ? <Detalle t="Propina (aparte)" v={usd(g.propina)} /> : null}
                        {g.pagada ? <Detalle t="Pagada el" v={`${g.pagada_el ? fecha(g.pagada_el) : ""}${g.referencia ? ` · ref. ${g.referencia}` : ""}`} /> : (
                          <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
                            <Ionicons name="time-outline" size={15} color={C.alerta} />
                            <Text style={{ color: C.alerta, fontSize: 13 }}>AHA HOME te la paga en la próxima liquidación.</Text>
                          </View>
                        )}
                      </>
                    ) : <Text style={{ color: C.gris, fontSize: 13 }}>{o.estado === "cancelado" ? "Orden cancelada: no genera pago." : "Cuando la completes, aquí verás lo que ganaste."}</Text>}
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </>
      )}
    </Pantalla>
  );
}

function Detalle({ t, v, fuerte }: { t: string; v: string; fuerte?: boolean }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 10 }}>
      <Text style={{ color: C.gris, fontSize: 13.5 }}>{t}</Text>
      <Text style={{ color: C.texto, fontSize: 13.5, fontWeight: fuerte ? "900" : "700", textAlign: "right", flexShrink: 1 }}>{v}</Text>
    </View>
  );
}
