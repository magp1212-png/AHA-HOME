// Diseño de la app controlado desde el panel (superad.aha-go.com › Diseño): colores, textos de la portada,
// menús de cada perfil y un aviso para todos. Se descarga al abrir la app; si no hay conexión, quedan los de fábrica.
import { useEffect, useState } from "react";

import { api } from "./api";
import { C, ESTILO } from "./ui";

export type ItemMenu = { id: string; texto: string; visible: boolean };
export type Interfaz = {
  version: number;
  marca: { nombre: string; eslogan: string; estilo?: "clasico" | "glass"; colores: { marino: string; lima: string; naranja: string; fondo: string; oscuro?: string } };
  portada: { titulo: string; subtitulo: string; pasos: { titulo: string; detalle: string }[]; boton_crear: string; boton_entrar: string };
  menus: Record<"cliente" | "cliente_lateral" | "tecnico", ItemMenu[]>;
  aviso: { activo: boolean; texto: string; tono: "info" | "ok" | "alerta"; para: string[] };
  /** Pantallas de inicio: textos y secciones visibles (servidor 1.2.6 en adelante). */
  inicio?: { cliente: { saludo: string; banners: boolean; aliados: boolean; titulo_aliados: string }; tecnico: { banners: boolean; titulo_banners: string } };
  /** Tema de temporada activo hoy (Navidad, Carnaval…), ya aplicado a los colores y al estilo por el servidor. */
  tema?: Tema | null;
};
export type Decoracion = "ninguna" | "navidad" | "ano_nuevo" | "carnaval" | "san_valentin" | "madres" | "padres" | "patria" | "halloween" | "black_friday" | "aniversario" | "fiesta";
export type Tema = { id: string; nombre: string; decoracion: Decoracion; saludo: string; para: ("cliente" | "tecnico")[] };

let actual: Interfaz | null = null;
// colores de fábrica: se guardan la primera vez que se aplica un diseño (no al cargar el módulo, por el orden de carga con ui.tsx)
let FABRICA: typeof C | null = null;
const oyentes = new Set<(i: Interfaz | null) => void>();

function aplicar(i: Interfaz) {
  actual = i;
  const c = i.marca?.colores;
  if (c) {
    // los tonos derivados siguen a los colores del panel (o del tema de temporada); con los de fábrica quedan los de fábrica
    const F = (FABRICA = FABRICA ?? { ...C });
    const distinto = (k: "marino" | "lima" | "naranja", v: string) => v.toUpperCase() !== F[k].toUpperCase();
    Object.assign(C, { marinoOscuro: F.marinoOscuro, marinoSuave: F.marinoSuave, texto: F.texto, limaSuave: F.limaSuave, naranjaSuave: F.naranjaSuave, marino: c.marino, lima: c.lima, naranja: c.naranja, fondo: c.fondo, oscuro: c.oscuro || F.oscuro });
    if (distinto("marino", c.marino)) Object.assign(C, { marinoOscuro: mezclar(c.marino, "#000000", 0.2), marinoSuave: mezclar(c.marino, "#FFFFFF", 0.1), texto: mezclar(c.marino, "#000000", 0.2) });
    if (distinto("lima", c.lima)) C.limaSuave = mezclar(c.lima, "#FFFFFF", 0.8);
    if (distinto("naranja", c.naranja)) C.naranjaSuave = mezclar(c.naranja, "#FFFFFF", 0.93);
  }
  ESTILO.glass = i.marca?.estilo === "glass";
  oyentes.forEach((f) => f(i));
}

/** Mezcla dos colores #RRGGBB: p = 0 da el primero, p = 1 el segundo. */
export function mezclar(a: string, b: string, p: number) {
  const n = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  if (!/^#[0-9A-Fa-f]{6}$/.test(a) || !/^#[0-9A-Fa-f]{6}$/.test(b)) return a;
  const [x, y] = [n(a), n(b)];
  return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * p).toString(16).padStart(2, "0")).join("").toUpperCase();
}

/** El tema de temporada de hoy, si le toca a este perfil («cliente» o «tecnico»). */
export function temaPara(perfil: "cliente" | "tecnico", i: Interfaz | null = actual): Tema | null {
  const t = i?.tema;
  return t && t.decoracion && (t.para ?? []).includes(perfil) ? t : null;
}

/** Se llama al abrir la app. Espera como máximo 2,5 s para no demorar la entrada. */
export async function cargarInterfaz() {
  try {
    const i = await Promise.race([api<Interfaz>("/interfaz"), new Promise<null>((r) => setTimeout(() => r(null), 2500))]);
    if (i) aplicar(i);
  } catch { /* sin conexión: diseño de fábrica */ }
}

export function useInterfaz() {
  const [i, setI] = useState<Interfaz | null>(actual);
  useEffect(() => { oyentes.add(setI); return () => { oyentes.delete(setI); }; }, []);
  return i;
}

/** Ordena, renombra y oculta los botones de un menú según el panel. Los que no estén en el panel quedan igual. */
export function segunPanel<T extends { id: string; texto: string }>(menu: keyof Interfaz["menus"], items: T[], i: Interfaz | null = actual): T[] {
  const conf = i?.menus?.[menu];
  if (!conf) return items;
  const por = new Map(items.map((x) => [x.id, x]));
  const out: T[] = [];
  for (const c of conf) {
    const it = por.get(c.id);
    if (it && c.visible) out.push({ ...it, texto: c.texto || it.texto });
    por.delete(c.id);
  }
  return out.concat([...por.values()]);
}

