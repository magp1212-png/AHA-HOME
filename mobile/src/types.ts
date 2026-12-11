export type Rol = "cliente" | "agente" | "tecnico" | "ayudante" | "tecnico_supervisor" | "supervisor" | "superadmin";

export type TiendaCaja = { id: number; nombre: string; zona: string; direccion: string; franquicia_id: number | null; franquicia: string };
export type Perfil = { es_ceo?: boolean; clave_temporal?: boolean; permisos?: string[];
  caja?: { tienda_fija: boolean; tienda: TiendaCaja | null; elegida_en: string | null };
  id: number; nombre: string; telefono: string | null; email: string | null; rol: Rol; cedula: string | null; tienda_id: number | null;
  foto: string | null; email_verificado: boolean; verificacion_vence: string | null; identidad_verificada?: boolean;
  tecnico?: { id: number; grupo: string | null; tienda: string; zona: string; verificado: boolean; tiene_pin: boolean;
              onboarding_completo: boolean; es_ayudante: boolean; jefe: string | null;
              foto_perfil?: string | null; foto_pendiente?: string | null };
};

export type Persona = { id?: number; nombre: string; foto?: string | null; rol: "tecnico" | "ayudante"; calificacion?: number | null; calificaciones?: number; cedula?: string | null; telefono?: string | null; grupo?: string | null };

export type Articulo = { id: number; tipo: string; tipo_texto: string; nombre: string; marca: string; modelo: string; serial: string;
                         instalar: boolean; precio_instalacion: string; estado: string; garantia?: string;
                         descripcion?: string; servicio?: string; servicio_texto?: string; precio?: string; precio_por_definir?: boolean };

export type Paso = { estado: string; texto: string; hecho: boolean; actual: boolean; fecha: string | null };

export type Orden = {
  id: number; codigo: string; estado: string; estado_texto: string; tipo_servicio: string; tipo_servicio_texto: string;
  con_retiro_en_tienda: boolean;
  cliente: { nombre: string; telefono?: string; documento?: string; tipo_inmueble?: string; tipo_inmueble_texto?: string; direccion: string; referencia: string; zona: string; lat: number | null; lng: number | null;
    piso?: number | null; ascensor?: boolean | null; acceso_camion?: string; acceso_camion_texto?: string;
    ubicacion_fuente?: string; ubicacion_confirmada?: boolean; puede_mover_pin?: boolean };
  requiere_dos?: boolean; foto_articulo?: string | null;
  escaneo_cliente?: { habilitada: boolean; vence: string | null; escaneada_en: string | null; rechazada_en?: string | null; motivo_rechazo?: string };
  qr_cliente?: QrCaja | null;
  llegada?: { eta: string | null; eta_texto: string; salida_en?: string | null; nivel?: string; texto?: string; fuente?: string } | null;
  cerebro?: { revision: { nivel: "falta" | "atencion"; clave: string; texto: string }[]; sugerido: Persona | null; oferta_vence: string | null; rechazados: number };
  articulos: Articulo[]; fecha: string; franja: string;
  tienda: { id: number; nombre: string; direccion: string; lat?: number | null; lng?: number | null };
  tecnico_gps?: { lat: number; lng: number; en: string | null } | null;
  linea_de_tiempo: Paso[];
  tecnico: Persona | null; ayudantes: Persona[]; tecnico_asignado?: boolean;
  checklist_requerido: string[]; fotos_requeridas: string[]; checklist: Record<string, boolean>; fotos: Record<string, string>;
  faltantes_cierre?: string[];
  pago_instalacion: { monto: string; inspeccion?: string; metodo: string | null; metodo_texto: string; moneda: string; monto_usd: string; monto_bs: string | null;
    tasa: string | null; cobrado: string | null; referencia?: string; pagado: boolean; pagado_en?: string | null; precio_por_definir?: boolean };
  calificacion: number | null; qr?: string;
  cierre?: { token?: string | null; falta_acta?: boolean; vencido?: boolean; vence_en?: string | null; emitido_en?: string | null; minutos?: number; requiere_token?: boolean; intentos?: number } | null;
  aprobacion?: { aprobada: boolean; en: string | null; puntos: { id: string; texto: string }[] };
  acta?: { confirmada: boolean; puntos: { id: string; texto: string }[]; recibe_nombre: string | null; recibe_cedula: string | null; en: string | null; caja_hasta: string | null };
  residuos: { retirar: boolean; aplica: boolean; puede_cambiar: boolean };
  inspeccion: { requerida: boolean; fecha: string; franja: string; costo: string; pagada_en_tienda: boolean };
  presupuesto: Presupuesto | null; listo_para_instalar: boolean;
  // conductor y técnico por separado (traslado e instalación): qué le toca a quien mira y si ya es su turno
  mi_parte?: "todo" | "traslado" | "instalacion"; mi_parte_texto?: string; mi_turno?: boolean; parte_hecha?: boolean; espera?: string;
  division?: { fase: "traslado" | "instalacion"; fase_texto: string } | null;
  reprogramar: { puede: boolean; motivo: string; horas_antes: number; limite: string | null };
  penalidad: { estado: "pendiente" | "pago_registrado" | "pagada" | "exonerada"; motivo: string; monto: string; por_definir: boolean;
               metodo: string | null; referencia: string } | null;
  pausa: { activa: boolean; desde: string | null; horas: number; limite_horas: number; vencida: boolean };
  propina: { monto: string; metodo: string | null; dada: boolean; entregada_al_tecnico: boolean };
  // lo que ve la caja y la oficina
  eventos?: { estado: string; texto: string | null; nota: string; fecha: string | null }[];
  creado?: string | null; creado_por?: string | null; cobrado_por?: string | null; instalador?: Persona | null;
  compra?: { factura: string | null; numero_factura: string; fecha_compra: string | null };
  comentario?: string | null; calificacion_etiquetas?: string[]; retirado_en?: string | null; completado_en?: string | null;
};

export type CuentaPago = { banco: string; tipo: string; numero: string; titular: string; cedula: string; pago_movil_telefono: string;
                           pago_movil_banco: string; registrada: boolean; banco_texto?: string; pago_movil_banco_texto?: string;
                           modalidad?: "cuenta" | "pago_movil" | "ambos"; modalidad_texto?: string; desde_app?: boolean };

export type Presupuesto = {
  id: number; orden_id: number; codigo: string; estado: string; estado_texto: string;
  items: { tipo: "material" | "mano_obra"; descripcion: string; cantidad: number; precio: string; subtotal: string }[];
  materiales: string; mano_obra: string; inspeccion: string; total: string; materiales_compra: "tecnico" | "cliente"; a_pagar: string; notas: string; motivo_rechazo: string; tecnico: string;
  cliente_acepto: boolean; admin_aprobo: boolean; pago: { metodo: string | null; referencia: string };
  cuenta_tecnico?: CuentaPago; cliente?: string;
};

/** QR de la caja que el cliente escanea con el botón naranja (y su código para escribirlo a mano). */
export type QrCaja = { contenido: string; codigo_manual: string; nombre: string; tienda: string };
