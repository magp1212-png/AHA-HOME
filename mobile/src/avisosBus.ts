// Aviso interno entre la campana, el contador del menú y la bandeja de notificaciones (sin dependencias, para no
// crear importaciones circulares con ui.tsx).

let abridor: (() => void) | null = null;
const oyentes = new Set<() => void>();

/** La estación registra aquí su bandeja lateral; mientras está montada, la campana la abre en lugar de ir a otra pantalla. */
export function registrarBandeja(abrir: (() => void) | null) {
  abridor = abrir;
}

/** Abre la bandeja lateral si hay una registrada. Devuelve false si no hay (entonces se usa la pantalla de siempre). */
export function abrirBandeja(): boolean {
  if (!abridor) return false;
  abridor();
  return true;
}

/** Se leyó o llegó una notificación: la campana y el contador del menú se actualizan al instante. */
export function avisosCambiaron() {
  oyentes.forEach((f) => f());
}

export function alCambiarAvisos(f: () => void): () => void {
  oyentes.add(f);
  return () => { oyentes.delete(f); };
}
