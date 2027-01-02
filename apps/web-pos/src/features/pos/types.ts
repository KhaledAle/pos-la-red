export type FloorTable = {
  id: number;
  codigo: string;
  capacidad: number;
  forma: string;
  posX: number;
  posY: number;
  ancho: number;
  alto: number;
  estado: "LIBRE" | "OCUPADA" | "PRECUENTA" | "LISTO_COCINA" | "LIMPIEZA";
};

export type Floor = {
  id: number;
  nombre: string;
  anchoGrid: number;
  altoGrid: number;
  orden: number;
  mesas: FloorTable[];
  elementosMapa: Array<{
    id: number;
    tipo: string;
    etiqueta: string;
    posX: number;
    posY: number;
    ancho: number;
    alto: number;
  }>;
};

export type Site = { id: number; nombre: string; pisos: Floor[] };

export type OrderProduct = {
  id: number;
  sku: string;
  nombre: string;
  nombreCorto: string;
};

export type OrderItem = {
  id: number;
  productoId: number | null;
  producto: OrderProduct | null;
  esPersonalizado: boolean;
  nombrePersonalizado: string | null;
  enviarAKds: boolean;
  cantidad: number;
  precioUnitSnap: string | number;
  modificadoresJson: unknown;
  notaCocina: string | null;
  estadoItem: "ACTIVO" | "MODIFICADO" | "ANULADO";
  reemplazadoDeJson: unknown;
  enviadoAt: string | null;
  rondaId: number | null;
  createdAt: string;
};

export type OrderRound = {
  id: number;
  nroRonda: number;
  estadoKds: "PENDIENTE" | "EN_PREPARACION" | "LISTO" | "ENTREGADO";
  alertaModificado: boolean;
  enviadoAt: string;
  listoAt: string | null;
  detalles: OrderItem[];
};

export type ActiveOrder = {
  id: number;
  codigoCorto: string;
  tipo: "MESA" | "PARA_LLEVAR" | "DELIVERY";
  mesaPrincipalId: number | null;
  mesaPrincipal: (FloorTable & {
    piso: { id: number; nombre: string; sede?: { id: number; nombre: string } };
  }) | null;
  mesasUnidas: Array<{ mesa: FloorTable & { piso: { id: number; nombre: string } } }>;
  usuario: { id: number; nombre: string; username?: string };
  estado: "ABIERTA" | "PRECUENTA" | "PAGADA" | "ANULADA";
  clienteNombre: string | null;
  clienteTel: string | null;
  direccionDelivery: string | null;
  costoEnvase: string | number;
  costoEnvaseExtra: string | number;
  costoDelivery: string | number;
  descuentoMonto: string | number;
  total: string | number;
  version: number;
  rondas: OrderRound[];
  detalles: OrderItem[];
  createdAt: string;
};

export type CatalogProduct = {
  id: number;
  sku: string;
  nombre: string;
  nombreCorto: string;
  categoriaId: number;
  precioVenta: string | number;
  tipoControl?: "DISPONIBILIDAD" | "STOCK_UNITARIO";
  stockActual?: number;
  stockMinimo?: number;
  destinoKds: "COCINA" | "BARRA_CAJA" | "NINGUNO";
  disponibleHoy: boolean;
  esCombo: boolean;
  categoria: { id: number; nombre: string; colorHex: string };
  modificadores: Array<{ grupoId: number; grupo: { codigo: string; nombre: string } }>;
};

export type PaymentMethodConfig = {
  id: number;
  codigo: string;
  nombre: string;
  esEfectivo: boolean;
  esSistema: boolean;
  activo: boolean;
  orden: number;
  qrImagePath: string | null;
  qrUrl: string | null;
  titular: string | null;
  numeroDetalle: string | null;
  requiereReferencia: boolean;
  sugiereReferencia: boolean;
};

export type Category = {
  id: number;
  nombre: string;
  colorHex: string;
  orden: number;
};

export type ModifierGroup = {
  id: number;
  codigo: string;
  nombre: string;
  minSel: number;
  maxSel: number;
  obligatorio: boolean;
  opciones: Array<{ id: number; nombre: string; precioExtra: string | number; activo: boolean }>;
};

export type QuickNote = { id: number; texto: string; orden: number };

export type KitchenRound = OrderRound & {
  orden: ActiveOrder & { usuario: { id: number; nombre: string } };
};
