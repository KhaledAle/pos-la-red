import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft, ChefHat, Merge, Minus, Plus, Printer, QrCode,
  RefreshCw, Search, Send, ShoppingBag, Trash2, Truck, Utensils, Volume2, X,
} from "lucide-react";
import type { PublicUser } from "@lared/shared";
import { api } from "../../api.js";
import { MobileAccessQrModal } from "../../components/MobileAccessQrModal.js";
import { SupervisorPinModal } from "../../components/SupervisorPinModal.js";
import { connectRealtime } from "./realtime.js";
import { PrintableComanda, type PrintJob } from "./PrintableComanda.js";
import { CheckoutModal, PrintableNotaVenta, PrintablePrecuenta, type Organization, type Sale } from "./CheckoutModal.js";
import type {
  ActiveOrder, CatalogProduct, Category, Floor, ModifierGroup, OrderItem, OrderRound,
  QuickNote, Site,
} from "./types.js";

type BoardTab = number | "PARA_LLEVAR" | "DELIVERY";
type NewOrderForm = {
  tipo: "PARA_LLEVAR" | "DELIVERY";
  clienteNombre: string;
  clienteTel: string;
  direccionDelivery: string;
  costoEnvase: string;
  costoDelivery: string;
};
type ItemActionData = {
  item: OrderItem;
  kind: "modify" | "cancel";
  productoId: string;
  cantidad: number;
  notaCocina: string;
  motivo: string;
};

const blankNewOrder: NewOrderForm = {
  tipo: "PARA_LLEVAR",
  clienteNombre: "",
  clienteTel: "",
  direccionDelivery: "",
  costoEnvase: "1.00",
  costoDelivery: "0.00",
};

function price(value: string | number) {
  return `S/ ${Number(value).toFixed(2)}`;
}

function itemName(item: OrderItem) {
  return item.producto?.nombre ?? item.nombrePersonalizado ?? "Ítem";
}

function formatAge(createdAt: string, now: number) {
  return `${Math.max(0, Math.floor((now - new Date(createdAt).getTime()) / 60000))} min`;
}

function modifiersText(value: unknown) {
  if (!Array.isArray(value)) return "";
  return value.flatMap((modifier) => (
    modifier && typeof modifier === "object" && "opcion" in modifier && typeof modifier.opcion === "string"
      ? [modifier.opcion]
      : []
  )).join(", ");
}

function AddOrderModal({
  form,
  setForm,
  onClose,
  onCreate,
  busy,
}: {
  form: NewOrderForm;
  setForm: (form: NewOrderForm) => void;
  onClose: () => void;
  onCreate: () => void;
  busy: boolean;
}) {
  return (
    <div className="modal-backdrop">
      <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="new-order-title">
        <div className="panel-heading">
          <div><p className="eyebrow">Nueva orden</p><h2 id="new-order-title">{form.tipo === "PARA_LLEVAR" ? "Para llevar" : "Delivery"}</h2></div>
          <button className="icon-button" aria-label="Cerrar" onClick={onClose}><X size={20} /></button>
        </div>
        <div className="choice-grid">
          <button className={`choice-button ${form.tipo === "PARA_LLEVAR" ? "active" : ""}`} onClick={() => setForm({ ...form, ...blankNewOrder, tipo: "PARA_LLEVAR" })}><ShoppingBag /> Para llevar</button>
          <button className={`choice-button ${form.tipo === "DELIVERY" ? "active" : ""}`} onClick={() => setForm({ ...form, ...blankNewOrder, tipo: "DELIVERY" })}><Truck /> Delivery</button>
        </div>
        <label>Nombre del cliente<input maxLength={120} value={form.clienteNombre} onChange={(event) => setForm({ ...form, clienteNombre: event.target.value })} /></label>
        {form.tipo === "PARA_LLEVAR" ? (
          <label>Costo de envase<input type="number" min="0" step="0.5" value={form.costoEnvase} onChange={(event) => setForm({ ...form, costoEnvase: event.target.value })} /></label>
        ) : (
          <>
            <label>Teléfono<input type="tel" maxLength={40} value={form.clienteTel} onChange={(event) => setForm({ ...form, clienteTel: event.target.value })} /></label>
            <label>Dirección de delivery<input maxLength={300} value={form.direccionDelivery} onChange={(event) => setForm({ ...form, direccionDelivery: event.target.value })} required /></label>
            <label>Costo de delivery<input type="number" min="0" step="0.5" value={form.costoDelivery} onChange={(event) => setForm({ ...form, costoDelivery: event.target.value })} /></label>
          </>
        )}
        <div className="button-row">
          <button className="button button-quiet" onClick={onClose}>Cancelar</button>
          <button className="button button-primary" disabled={busy || (form.tipo === "DELIVERY" && !form.direccionDelivery.trim())} onClick={onCreate}>Crear orden</button>
        </div>
      </section>
    </div>
  );
}

function ManualItemModal({
  onClose,
  onAdd,
  busy,
}: {
  onClose: () => void;
  onAdd: (item: { nombrePersonalizado: string; cantidad: number; precioUnitSnap: number; notaCocina: string; enviarAKds: boolean }) => void;
  busy: boolean;
}) {
  const [nombre, setNombre] = useState("");
  const [cantidad, setCantidad] = useState(1);
  const [precio, setPrecio] = useState("0.00");
  const [nota, setNota] = useState("");
  const [enviar, setEnviar] = useState(true);
  return (
    <div className="modal-backdrop">
      <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="manual-title">
        <div className="panel-heading">
          <div><p className="eyebrow">Venta libre</p><h2 id="manual-title">Pedido manual fuera de carta</h2></div>
          <button className="icon-button" aria-label="Cerrar" onClick={onClose}><X size={20} /></button>
        </div>
        <label>Descripción<input value={nombre} maxLength={160} onChange={(event) => setNombre(event.target.value)} autoFocus /></label>
        <div className="form-grid">
          <label>Cantidad<input type="number" min={1} max={99} value={cantidad} onChange={(event) => setCantidad(Number(event.target.value))} /></label>
          <label>Precio unitario<input type="number" min={0} step="0.5" value={precio} onChange={(event) => setPrecio(event.target.value)} /></label>
        </div>
        <label>Nota de cocina<textarea rows={2} maxLength={500} value={nota} onChange={(event) => setNota(event.target.value)} /></label>
        <label className="inline-check"><input type="checkbox" checked={enviar} onChange={(event) => setEnviar(event.target.checked)} /> Enviar a cocina</label>
        <div className="button-row">
          <button className="button button-quiet" onClick={onClose}>Cancelar</button>
          <button className="button button-primary" disabled={busy || !nombre.trim()} onClick={() => onAdd({
            nombrePersonalizado: nombre.trim(),
            cantidad,
            precioUnitSnap: Number(precio),
            notaCocina: nota,
            enviarAKds: enviar,
          })}>Agregar ítem</button>
        </div>
      </section>
    </div>
  );
}

function ComboChoiceModal({
  product,
  groups,
  onClose,
  onChoose,
}: {
  product: CatalogProduct;
  groups: ModifierGroup[];
  onClose: () => void;
  onChoose: (selected: Array<{ grupoId: number; opcionId: number }>) => void;
}) {
  const productGroups = product.modificadores
    .map(({ grupoId }) => groups.find((group) => group.id === grupoId))
    .filter((group): group is ModifierGroup => Boolean(group))
    .filter((group) => group.obligatorio || group.minSel > 0);
  const [selection, setSelection] = useState<Record<number, number>>({});
  const currentGroup = productGroups.find((group) => selection[group.id] === undefined);
  return (
    <div className="modal-backdrop">
      <section className="modal-card combo-modal" role="dialog" aria-modal="true" aria-labelledby="combo-pos-title">
        <div className="panel-heading">
          <div><p className="eyebrow">{product.sku} · {product.nombreCorto}</p><h2 id="combo-pos-title">{currentGroup?.nombre ?? "Selección completa"}</h2></div>
          <button className="icon-button" aria-label="Cerrar" onClick={onClose}><X size={20} /></button>
        </div>
        {currentGroup ? (
          <>
            <p className="muted">Paso {Object.keys(selection).length + 1} de {productGroups.length}</p>
            <div className="choice-grid">
              {currentGroup.opciones.filter((option) => option.activo).map((option) => (
                <button key={option.id} className="choice-button" onClick={() => {
                  const next = { ...selection, [currentGroup.id]: option.id };
                  setSelection(next);
                  if (productGroups.every((group) => next[group.id] !== undefined)) {
                    onChoose(Object.entries(next).map(([grupoId, opcionId]) => ({
                      grupoId: Number(grupoId),
                      opcionId,
                    })));
                  }
                }}>
                  {option.nombre}{Number(option.precioExtra) > 0 ? ` · +${price(option.precioExtra)}` : ""}
                </button>
              ))}
            </div>
          </>
        ) : <p className="muted">Este producto no tiene opciones de modificador activas.</p>}
      </section>
    </div>
  );
}

function ItemActionModal({
  action,
  products,
  busy,
  onClose,
  onSubmit,
}: {
  action: ItemActionData;
  products: CatalogProduct[];
  busy: boolean;
  onClose: () => void;
  onSubmit: (data: ItemActionData) => void;
}) {
  const [form, setForm] = useState(action);
  return (
    <div className="modal-backdrop">
      <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="item-action-title">
        <div className="panel-heading">
          <div><p className="eyebrow">{action.kind === "cancel" ? "Anulación" : "Cambio de plato"}</p><h2 id="item-action-title">{itemName(action.item)}</h2></div>
          <button className="icon-button" aria-label="Cerrar" onClick={onClose}><X size={20} /></button>
        </div>
        {action.kind === "modify" && (
          <>
            <label>Sustituir por
              <select value={form.productoId} onChange={(event) => setForm({ ...form, productoId: event.target.value })}>
                <option value="">Mantener producto actual</option>
                {products.filter((product) => product.disponibleHoy).map((product) => (
                  <option value={product.id} key={product.id}>{product.nombre}</option>
                ))}
              </select>
            </label>
            <div className="form-grid">
              <label>Cantidad<input type="number" min={1} max={99} value={form.cantidad} onChange={(event) => setForm({ ...form, cantidad: Number(event.target.value) })} /></label>
              <label>Nota de cocina<input maxLength={500} value={form.notaCocina} onChange={(event) => setForm({ ...form, notaCocina: event.target.value })} /></label>
            </div>
          </>
        )}
        <label>Motivo obligatorio<textarea rows={2} maxLength={500} value={form.motivo} onChange={(event) => setForm({ ...form, motivo: event.target.value })} /></label>
        <div className="button-row">
          <button className="button button-quiet" onClick={onClose}>Cancelar</button>
          <button className={`button ${action.kind === "cancel" ? "button-danger" : "button-primary"}`} disabled={busy || !form.motivo.trim()} onClick={() => onSubmit(form)}>
            {action.kind === "cancel" ? "Anular ítem" : "Guardar cambio"}
          </button>
        </div>
      </section>
    </div>
  );
}

export function PosPage({ user, onOpenCash }: { user: PublicUser; onOpenCash: () => void }) {
  const [sites, setSites] = useState<Site[]>([]);
  const [orders, setOrders] = useState<ActiveOrder[]>([]);
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [groups, setGroups] = useState<ModifierGroup[]>([]);
  const [notes, setNotes] = useState<QuickNote[]>([]);
  const [tab, setTab] = useState<BoardTab>(0);
  const [selectedOrderId, setSelectedOrderId] = useState<number>();
  const [categoryId, setCategoryId] = useState<number | "all">("all");
  const [search, setSearch] = useState("");
  const [composerSection, setComposerSection] = useState<"carta" | "comanda">("carta");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [showNewOrder, setShowNewOrder] = useState(false);
  const [cashOpen, setCashOpen] = useState<boolean>();
  const [newOrderForm, setNewOrderForm] = useState<NewOrderForm>(blankNewOrder);
  const [manualOpen, setManualOpen] = useState(false);
  const [comboProduct, setComboProduct] = useState<CatalogProduct>();
  const [selectedDraftId, setSelectedDraftId] = useState<number>();
  const [showTableActions, setShowTableActions] = useState<"move" | "merge">();
  const [mergeIds, setMergeIds] = useState<number[]>([]);
  const [itemAction, setItemAction] = useState<ItemActionData>();
  const [pinAction, setPinAction] = useState<ItemActionData>();
  const [supervisorPinOpen, setSupervisorPinOpen] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [printJob, setPrintJob] = useState<PrintJob>();
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [precuentaOrder, setPrecuentaOrder] = useState<ActiveOrder>();
  const [printSale, setPrintSale] = useState<{ sale: Sale; organization: Organization }>();
  const [now, setNow] = useState(Date.now());
  const [soundEnabled, setSoundEnabled] = useState(false);
  const soundEnabledRef = useRef(false);
  const soundContext = useRef<AudioContext | null>(null);
  const refreshTimerRef = useRef<number | undefined>(undefined);

  const order = orders.find((item) => item.id === selectedOrderId);
  const allFloors = sites.flatMap((site) => site.pisos);
  const floor = typeof tab === "number" ? allFloors.find((item) => item.id === tab) : undefined;
  const activeOrders = orders.filter((item) => item.estado === "ABIERTA" || item.estado === "PRECUENTA");
  const trimmedSearch = search.trim().toLocaleLowerCase();
  const visibleProducts = useMemo(() => products.filter((product) => (
    product.disponibleHoy
    && (trimmedSearch.length > 0 || categoryId === "all" || product.categoriaId === categoryId)
    && `${product.nombre} ${product.nombreCorto} ${product.sku}`.toLocaleLowerCase().includes(trimmedSearch)
  )), [products, categoryId, trimmedSearch]);

  async function refreshLiveBoard() {
    try {
      const [siteData, orderData, productData, cashStatus] = await Promise.all([
        api<Site[]>("/api/sedes"),
        api<ActiveOrder[]>("/api/orders/active"),
        api<CatalogProduct[]>("/api/products"),
        api<{ abierto: boolean }>("/api/cash-shifts/status"),
      ]);
      setSites(siteData);
      setOrders(orderData);
      setProducts(productData);
      setCashOpen(cashStatus.abierto);
      const floors = siteData.flatMap((site) => site.pisos);
      setTab((current) => (
        typeof current === "number" && !floors.some((item) => item.id === current)
          ? (floors[0]?.id ?? "PARA_LLEVAR")
          : current
      ));
    } catch {
      // Silencioso en refresco automático de segundo plano
    }
  }

  function scheduleLiveRefresh() {
    if (refreshTimerRef.current) window.clearTimeout(refreshTimerRef.current);
    refreshTimerRef.current = window.setTimeout(() => {
      void refreshLiveBoard();
    }, 140);
  }

  async function loadData() {
    try {
      const [siteData, orderData, productData, categoryData, groupData, noteData, cashStatus] = await Promise.all([
        api<Site[]>("/api/sedes"),
        api<ActiveOrder[]>("/api/orders/active"),
        api<CatalogProduct[]>("/api/products"),
        api<Category[]>("/api/categories"),
        api<ModifierGroup[]>("/api/modifiers"),
        api<QuickNote[]>("/api/quick-notes"),
        api<{ abierto: boolean }>("/api/cash-shifts/status"),
      ]);
      setSites(siteData);
      setOrders(orderData);
      setProducts(productData);
      setCategories(categoryData);
      setGroups(groupData);
      setNotes(noteData);
      setCashOpen(cashStatus.abierto);
      const floors = siteData.flatMap((site) => site.pisos);
      setTab((current) => (
        typeof current === "number" && !floors.some((item) => item.id === current)
          ? (floors[0]?.id ?? "PARA_LLEVAR")
          : current
      ));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo cargar el POS.");
    }
  }

  useEffect(() => {
    void loadData();
    let socket: ReturnType<typeof connectRealtime>;
    try {
      socket = connectRealtime();
      socket.on("salon:updated", () => { scheduleLiveRefresh(); });
      socket.on("kds:status-changed", (event: { estadoKds?: string; roundId?: number }) => {
        scheduleLiveRefresh();
        if (event.estadoKds === "LISTO") {
          setNotice("Una ronda está lista para servir.");
          if (soundEnabledRef.current && soundContext.current?.state === "running") {
            const oscillator = soundContext.current.createOscillator();
            const gain = soundContext.current.createGain();
            oscillator.frequency.value = 660;
            gain.gain.setValueAtTime(0.0001, soundContext.current.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.08, soundContext.current.currentTime + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.0001, soundContext.current.currentTime + 0.25);
            oscillator.connect(gain);
            gain.connect(soundContext.current.destination);
            oscillator.start();
            oscillator.stop(soundContext.current.currentTime + 0.26);
          }
        }
      });
      socket.on("catalog:availability-changed", (product: { id: number; disponibleHoy: boolean }) => {
        setProducts((current) => current.map((item) => item.id === product.id
          ? { ...item, disponibleHoy: product.disponibleHoy }
          : item));
      });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo conectar al servidor en tiempo real.");
      return;
    }
    return () => {
      if (refreshTimerRef.current) window.clearTimeout(refreshTimerRef.current);
      socket.disconnect();
    };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => () => { void soundContext.current?.close(); }, []);

  async function enableSound() {
    try {
      if (!soundContext.current) soundContext.current = new AudioContext();
      await soundContext.current.resume();
      soundEnabledRef.current = true;
      setSoundEnabled(true);
      setNotice("Sonido de avisos de cocina activado.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo habilitar el sonido.");
    }
  }

  function replaceOrder(updated: ActiveOrder) {
    setOrders((current) => current.some((item) => item.id === updated.id)
      ? current.map((item) => item.id === updated.id ? updated : item)
      : [...current, updated]);
    setSelectedOrderId(updated.id);
  }

  async function createTableOrder(tableId: number) {
    const existing = activeOrders.find((item) => item.mesaPrincipalId === tableId
      || item.mesasUnidas.some(({ mesa }) => mesa.id === tableId));
    if (existing) {
      setSelectedOrderId(existing.id);
      return;
    }
    if (cashOpen !== true) {
      setNotice("Debes abrir un turno de caja antes de registrar pedidos.");
      return;
    }
    setBusy(true);
    try {
      const created = await api<ActiveOrder>("/api/orders", {
        method: "POST",
        body: JSON.stringify({ tipo: "MESA", mesaPrincipalId: tableId }),
      });
      replaceOrder(created);
      setNotice(`Orden ${created.codigoCorto} iniciada.`);
      await loadData();
      setSelectedOrderId(created.id);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo abrir la mesa.");
      await loadData();
    } finally {
      setBusy(false);
    }
  }

  async function createNonTableOrder() {
    if (cashOpen !== true) {
      setNotice("Debes abrir un turno de caja antes de registrar pedidos.");
      return;
    }
    setBusy(true);
    try {
      const body = newOrderForm.tipo === "PARA_LLEVAR"
        ? {
          tipo: newOrderForm.tipo,
          clienteNombre: newOrderForm.clienteNombre || undefined,
          costoEnvase: Number(newOrderForm.costoEnvase),
        }
        : {
          tipo: newOrderForm.tipo,
          clienteNombre: newOrderForm.clienteNombre || undefined,
          clienteTel: newOrderForm.clienteTel || undefined,
          direccionDelivery: newOrderForm.direccionDelivery,
          costoDelivery: Number(newOrderForm.costoDelivery),
        };
      const created = await api<ActiveOrder>("/api/orders", { method: "POST", body: JSON.stringify(body) });
      replaceOrder(created);
      setTab(created.tipo === "MESA" ? "PARA_LLEVAR" : created.tipo);
      setShowNewOrder(false);
      setNewOrderForm(blankNewOrder);
      await loadData();
      setSelectedOrderId(created.id);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo crear la orden.");
    } finally {
      setBusy(false);
    }
  }

  async function addItem(item: {
    productoId?: number;
    modificadores?: Array<{ grupoId: number; opcionId: number }>;
    esPersonalizado?: boolean;
    nombrePersonalizado?: string;
    cantidad?: number;
    precioUnitSnap?: number;
    notaCocina?: string;
    enviarAKds?: boolean;
  }): Promise<boolean> {
    if (!order) return false;
    setBusy(true);
    try {
      const result = await api<{ order: ActiveOrder }>(`/api/orders/${order.id}/items`, {
        method: "POST",
        body: JSON.stringify({ version: order.version, cantidad: 1, ...item }),
      });
      replaceOrder(result.order);
      setSelectedDraftId(result.order.detalles.find((detail) => detail.enviadoAt === null)?.id);
      setNotice("");
      return true;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo agregar el producto.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  function selectProduct(product: CatalogProduct) {
    const requiredGroups = product.modificadores.filter(({ grupoId }) =>
      groups.some((group) => group.id === grupoId && (group.obligatorio || group.minSel > 0)));
    if (requiredGroups.length) setComboProduct(product);
    else void addItem({ productoId: product.id });
  }

  async function changeDraft(item: OrderItem, update: { cantidad?: number; notaCocina?: string }) {
    if (!order) return;
    setBusy(true);
    try {
      const updated = await api<ActiveOrder>(`/api/orders/${order.id}/items/${item.id}/draft`, {
        method: "PATCH",
        body: JSON.stringify({ version: order.version, ...update }),
      });
      replaceOrder(updated);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo actualizar el borrador.");
    } finally {
      setBusy(false);
    }
  }

  async function removeDraft(item: OrderItem) {
    if (!order) return;
    setBusy(true);
    try {
      const updated = await api<ActiveOrder>(`/api/orders/${order.id}/items/${item.id}/draft`, {
        method: "DELETE",
        body: JSON.stringify({ version: order.version }),
      });
      replaceOrder(updated);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo quitar el ítem.");
    } finally {
      setBusy(false);
    }
  }

  async function sendRound() {
    if (!order) return;
    setBusy(true);
    try {
      const result = await api<{ round: OrderRound | null; order: ActiveOrder }>(`/api/orders/${order.id}/send-round`, {
        method: "POST",
        body: JSON.stringify({ version: order.version }),
      });
      replaceOrder(result.order);
      setNotice(result.round ? `Ronda #${result.round.nroRonda} enviada a cocina.` : "Ítems registrados; no hay platos destinados a cocina.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo enviar la ronda.");
    } finally {
      setBusy(false);
    }
  }

  async function createPrecuenta() {
    if (!order) return;
    setBusy(true);
    try {
      const result = await api<{ version: number }>(`/api/orders/${order.id}/precuenta`, { method: "POST", body: "{}" });
      const updated = { ...order, estado: "PRECUENTA" as const, version: result.version };
      setOrders((current) => current.map((item) => item.id === order.id ? updated : item));
      setPrecuentaOrder(updated);
      setSelectedOrderId(undefined);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo emitir la precuenta.");
    } finally { setBusy(false); }
  }

  async function cancelEmptyOrder() {
    if (!order) return;
    setBusy(true);
    try {
      await api(`/api/orders/${order.id}/cancel-empty`, { method: "POST", body: "{}" });
      setOrders((current) => current.filter((item) => item.id !== order.id));
      setSelectedOrderId(undefined);
      setNotice(`Orden ${order.codigoCorto} cancelada y liberada.`);
      await refreshLiveBoard();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo liberar la orden vacía.");
    } finally {
      setBusy(false);
    }
  }

  async function completeSale(sale: Sale, settled = true) {
    if (settled) {
      setCheckoutOpen(false);
      setSelectedOrderId(undefined);
    }
    try {
      const organization = await api<Organization>("/api/organization");
      setPrintSale({ sale, organization });
      window.setTimeout(() => window.print(), 150);
      setNotice(`Nota de venta ${sale.serie}-${String(sale.correlativo).padStart(6, "0")} emitida.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Venta registrada, pero no se pudo preparar la impresión.");
    } finally {
      await refreshLiveBoard();
    }
  }

  async function moveOrder(tableId: number) {
    if (!order) return;
    setBusy(true);
    try {
      const updated = await api<ActiveOrder>(`/api/orders/${order.id}/move-table`, {
        method: "POST",
        body: JSON.stringify({ mesaId: tableId, version: order.version }),
      });
      replaceOrder(updated);
      setShowTableActions(undefined);
      setNotice(`Orden movida a ${updated.mesaPrincipal?.codigo}.`);
      await loadData();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo cambiar de mesa.");
    } finally {
      setBusy(false);
    }
  }

  async function mergeTables() {
    if (!order || mergeIds.length === 0) return;
    setBusy(true);
    try {
      const updated = await api<ActiveOrder>(`/api/orders/${order.id}/merge-tables`, {
        method: "POST",
        body: JSON.stringify({ mesaIds: mergeIds, version: order.version }),
      });
      replaceOrder(updated);
      setMergeIds([]);
      setShowTableActions(undefined);
      setNotice("Mesas unidas a la orden.");
      await loadData();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudieron unir las mesas.");
    } finally {
      setBusy(false);
    }
  }

  async function performItemAction(data: ItemActionData, supervisorPin?: string) {
    if (!order) return;
    setBusy(true);
    try {
      if (data.kind === "cancel") {
        const updated = await api<ActiveOrder>(`/api/orders/${order.id}/items/${data.item.id}/cancel`, {
          method: "PATCH",
          body: JSON.stringify({ version: order.version, motivo: data.motivo, ...(supervisorPin ? { supervisorPin } : {}) }),
        });
        replaceOrder(updated);
      } else {
        const updated = await api<ActiveOrder>(`/api/orders/${order.id}/items/${data.item.id}/modify`, {
          method: "PATCH",
          body: JSON.stringify({
            version: order.version,
            ...(data.productoId ? { nuevoProductoId: Number(data.productoId) } : {}),
            nuevaCantidad: data.cantidad,
            nuevaNotaCocina: data.notaCocina,
            motivo: data.motivo,
            ...(supervisorPin ? { supervisorPin } : {}),
          }),
        });
        replaceOrder(updated);
      }
      setNotice(data.kind === "cancel" ? "Ítem anulado con motivo registrado." : "Ítem modificado; cocina recibirá el cambio.");
      setItemAction(undefined);
      setPinAction(undefined);
      setSupervisorPinOpen(false);
    } catch (error) {
      if (supervisorPin) throw error;
      setNotice(error instanceof Error ? error.message : "No se pudo modificar la comanda.");
    } finally {
      setBusy(false);
    }
  }

  function submitItemAction(data: ItemActionData) {
    const needsSupervisor = data.item.rondaId !== null
      && order?.rondas.find((round) => round.id === data.item.rondaId)?.estadoKds !== "PENDIENTE"
      && user.rol.codigo === "MOZO_CAJERO";
    if (needsSupervisor) {
      setItemAction(undefined);
      setPinAction(data);
      setSupervisorPinOpen(true);
    } else {
      void performItemAction(data);
    }
  }

  function printRound(round: OrderRound) {
    if (!order) return;
    setPrintJob({
      lugar: order.tipo === "MESA"
        ? order.mesaPrincipal?.codigo ?? "Mesa"
        : order.tipo === "PARA_LLEVAR" ? "PARA LLEVAR" : "DELIVERY",
      piso: order.mesaPrincipal?.piso.nombre,
      numeroRonda: round.nroRonda,
      fecha: round.enviadoAt,
      operador: order.usuario.nombre,
      detalles: round.detalles,
    });
    window.setTimeout(() => window.print(), 100);
  }

  function tableOrder(tableId: number) {
    return activeOrders.find((item) => item.mesaPrincipalId === tableId
      || item.mesasUnidas.some(({ mesa }) => mesa.id === tableId));
  }

  function renderTableButton(table: Floor["mesas"][number], compact = false) {
    const active = tableOrder(table.id);
    const ready = table.estado === "LISTO_COCINA"
      || Boolean(active?.rondas.length && active.rondas.every((round) => round.estadoKds === "LISTO" || round.estadoKds === "ENTREGADO"));
    const state = active ? (ready ? "ready" : active.estado === "PRECUENTA" ? "precuenta" : "occupied") : "free";
    return (
      <button
        key={table.id}
        type="button"
        className={`pos-table ${state} ${compact ? "compact" : ""}`}
        style={compact ? undefined : {
          gridColumn: `${table.posX + 1} / span ${table.ancho}`,
          gridRow: `${table.posY + 1} / span ${table.alto}`,
        }}
        onClick={() => active ? setSelectedOrderId(active.id) : void createTableOrder(table.id)}
        disabled={busy || (!active && cashOpen !== true)}
        aria-label={`${table.codigo}${active ? ` ocupada, ${price(active.total)}` : " libre"}`}
      >
        <strong>{table.codigo}</strong>
        {active ? (
          <>
            <span>{price(active.total)}</span>
            <small>{formatAge(active.createdAt, now)} · {active.usuario.nombre}</small>
            {ready && <b className="ready-badge">LISTO PARA SERVIR</b>}
          </>
        ) : <small>Libre · {table.capacidad} pers.</small>}
      </button>
    );
  }

  function openPrintDraft() {
    if (!order) return;
    setPrintJob({
      lugar: order.tipo === "MESA"
        ? order.mesaPrincipal?.codigo ?? "Mesa"
        : order.tipo === "PARA_LLEVAR" ? "PARA LLEVAR" : "DELIVERY",
      piso: order.mesaPrincipal?.piso.nombre,
      numeroRonda: order.rondas.length ? order.rondas[order.rondas.length - 1]!.nroRonda : "BORRADOR",
      fecha: new Date().toISOString(),
      operador: order.usuario.nombre,
      detalles: order.detalles.filter((item) => item.enviadoAt === null),
    });
    window.setTimeout(() => window.print(), 100);
  }

  const drafts = order?.detalles.filter((item) => item.enviadoAt === null) ?? [];
  const sentBarItems = order?.detalles.filter((item) => item.enviadoAt !== null) ?? [];
  const activeOrderItemsCount = order
    ? [...order.detalles, ...order.rondas.flatMap((round) => round.detalles)]
      .filter((item) => item.estadoItem !== "ANULADO").length
    : 0;
  const freeTables = allFloors.flatMap((item) => item.mesas.filter((table) => table.estado === "LIBRE"));
  const currentTableIds = new Set([
    ...(order?.mesaPrincipalId ? [order.mesaPrincipalId] : []),
    ...(order?.mesasUnidas.map(({ mesa }) => mesa.id) ?? []),
  ]);
  return (
    <main className="pos-page">
      <header className="pos-header">
        <div><p className="eyebrow">POS táctil · Fase 2</p><h1>Salón y pedidos</h1></div>
        <div className="button-row">
          <button className="button button-secondary" onClick={() => setShowQr(true)}><QrCode size={18} /> Conectar Celular / Cocina (QR)</button>
          <button className={`icon-button ${soundEnabled ? "sound-enabled" : ""}`} aria-label={soundEnabled ? "Sonido activado" : "Activar sonido de cocina"} onClick={() => void enableSound()}><Volume2 size={19} /></button>
          <button className="icon-button" aria-label="Actualizar tablero" onClick={() => void loadData()}><RefreshCw size={19} /></button>
        </div>
      </header>

      {cashOpen === false && <section className="cash-closed-banner" role="alert">
        <strong>Caja cerrada — Abre un turno de caja para tomar pedidos en mesas, para llevar o delivery.</strong>
        {user.permisos.includes("cash:manage") && <button className="button button-primary" onClick={onOpenCash}>Abrir caja ahora</button>}
      </section>}

      <nav className="pos-tabs" aria-label="Salón y tipos de orden">
        {allFloors.map((item) => (
          <button className={`pos-tab ${tab === item.id ? "active" : ""}`} key={item.id} onClick={() => setTab(item.id)}>{item.nombre}</button>
        ))}
        <button className={`pos-tab ${tab === "PARA_LLEVAR" ? "active" : ""}`} onClick={() => setTab("PARA_LLEVAR")}><ShoppingBag size={18} /> Para llevar</button>
        <button className={`pos-tab ${tab === "DELIVERY" ? "active" : ""}`} onClick={() => setTab("DELIVERY")}><Truck size={18} /> Delivery</button>
      </nav>

      {floor ? (
        <section className="pos-floor-panel">
          <div className="panel-heading">
            <div><p className="eyebrow">Tablero vivo</p><h2>{floor.nombre}</h2></div>
            <span className="muted">{floor.mesas.length} mesas · Verde libre · Rojo ocupada · Dorado precuenta</span>
          </div>
          <div
            className="pos-map"
            style={{
              gridTemplateColumns: `repeat(${floor.anchoGrid}, minmax(0, 1fr))`,
              gridTemplateRows: `repeat(${floor.altoGrid}, minmax(52px, 1fr))`,
              aspectRatio: `${floor.anchoGrid} / ${floor.altoGrid}`,
            }}
          >
            {floor.elementosMapa.map((element) => (
              <div
                key={element.id}
                className="pos-map-element"
                style={{
                  gridColumn: `${element.posX + 1} / span ${element.ancho}`,
                  gridRow: `${element.posY + 1} / span ${element.alto}`,
                }}
              >{element.etiqueta}</div>
            ))}
            {floor.mesas.map((table) => renderTableButton(table))}
          </div>
          <div className="pos-table-list">{floor.mesas.map((table) => renderTableButton(table, true))}</div>
        </section>
      ) : (
        <section className="pos-floor-panel">
          <div className="panel-heading">
            <div><p className="eyebrow">Órdenes activas</p><h2>{tab === "PARA_LLEVAR" ? "Para llevar" : "Delivery"}</h2></div>
            <button className="button button-primary" disabled={cashOpen !== true} onClick={() => {
              const nextType = tab === "DELIVERY" ? "DELIVERY" : "PARA_LLEVAR";
              setNewOrderForm({ ...blankNewOrder, tipo: nextType });
              setShowNewOrder(true);
            }}><Plus size={18} /> Nueva orden</button>
          </div>
          <div className="order-cards">
            {activeOrders.filter((item) => item.tipo === tab).map((active) => (
              <button className="order-summary-card" key={active.id} onClick={() => setSelectedOrderId(active.id)}>
                <strong>{active.tipo === "DELIVERY" ? active.clienteNombre || "Delivery" : active.clienteNombre || "Para llevar"}</strong>
                <span>{active.codigoCorto} · {formatAge(active.createdAt, now)}</span>
                <b>{price(active.total)}</b>
                {active.tipo === "DELIVERY" && <small>{active.direccionDelivery}</small>}
              </button>
            ))}
            {!activeOrders.some((item) => item.tipo === tab) && <p className="empty-state">No hay órdenes activas en este grupo.</p>}
          </div>
        </section>
      )}

      {notice && <p className="notice" role="status">{notice}</p>}

      {order && (
        <div className="modal-backdrop pos-order-backdrop">
          <section className="pos-order-modal" role="dialog" aria-modal="true" aria-labelledby="order-composer-title">
            <header className="pos-order-header">
              <div className="button-row">
                <button className="icon-button" aria-label="Volver al tablero" onClick={() => setSelectedOrderId(undefined)}><ArrowLeft size={20} /></button>
                <div>
                  <p className="eyebrow">{order.codigoCorto} · {order.tipo === "MESA" ? `${order.mesaPrincipal?.codigo} · ${order.mesaPrincipal?.piso.nombre}` : order.tipo.replace("_", " ")}</p>
                  <h2 id="order-composer-title">{order.tipo === "DELIVERY" ? order.clienteNombre || "Delivery" : order.tipo === "PARA_LLEVAR" ? order.clienteNombre || "Para llevar" : "Comanda actual"}</h2>
                </div>
              </div>
              <div className="button-row">
                {order.tipo === "MESA" && <button className="button button-quiet" onClick={() => setShowTableActions("move")}><Utensils size={17} /> Cambiar mesa</button>}
                {order.tipo === "MESA" && <button className="button button-quiet" onClick={() => setShowTableActions("merge")}><Merge size={17} /> Unir mesas</button>}
                <strong className="pos-order-total">{price(order.total)}</strong>
              </div>
            </header>
            <div className="pos-composer-tabs">
              <button className={composerSection === "carta" ? "active" : ""} onClick={() => setComposerSection("carta")}>Carta</button>
              <button className={composerSection === "comanda" ? "active" : ""} onClick={() => setComposerSection("comanda")}>Comanda ({drafts.length})</button>
            </div>
            <div className="pos-composer-layout">
              <section className={`pos-catalog ${composerSection === "comanda" ? "mobile-hidden" : ""}`}>
                <div className="pos-search">
                  <Search size={19} />
                  <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar en toda la carta (nombre o SKU)…" aria-label="Buscar en la carta" />
                  {search && (
                    <button type="button" className="icon-button pos-search-clear" aria-label="Limpiar búsqueda" onClick={() => setSearch("")}>
                      <X size={17} />
                    </button>
                  )}
                </div>
                <div className="pos-category-strip">
                  <button className={categoryId === "all" ? "active" : ""} onClick={() => setCategoryId("all")}>Todo</button>
                  {categories.map((category) => <button key={category.id} className={categoryId === category.id && !trimmedSearch ? "active" : ""} style={{ borderColor: category.colorHex }} onClick={() => { setCategoryId(category.id); if (search) setSearch(""); }}>{category.nombre}</button>)}
                </div>
                <div className="pos-product-grid">
                  {visibleProducts.map((product) => {
                    const isUnitStock = product.tipoControl === "STOCK_UNITARIO";
                    const unitStock = product.stockActual ?? 0;
                    const outOfStock = isUnitStock && unitStock <= 0;
                    return (
                      <button
                        className={`pos-product-button ${outOfStock ? "is-out-of-stock" : ""}`}
                        key={product.id}
                        disabled={busy || outOfStock}
                        onClick={() => selectProduct(product)}
                      >
                        <span style={{ backgroundColor: product.categoria.colorHex }} />
                        <strong>{product.nombreCorto}</strong>
                        <small>{product.categoria.nombre}</small>
                        <b>{price(product.precioVenta)}</b>
                        {product.esCombo && <em>COMBO</em>}
                        {isUnitStock && (
                          <em className={outOfStock ? "stock-pill-empty" : "stock-pill-ok"}>
                            {outOfStock ? "SIN STOCK" : `Stock ${unitStock}`}
                          </em>
                        )}
                      </button>
                    );
                  })}
                  {!visibleProducts.length && <p className="empty-state">No hay productos disponibles para esta búsqueda.</p>}
                </div>
                <button className="button button-coral full-width" onClick={() => setManualOpen(true)}><Plus size={19} /> Pedido Manual (Fuera de Carta)</button>
              </section>

              <section className={`pos-comanda ${composerSection === "carta" ? "mobile-hidden" : ""}`}>
                <div className="pos-comanda-scroll">
                  <div className="panel-heading"><div><p className="eyebrow">Por enviar · Borrador</p><h3>{drafts.length} ítems nuevos</h3></div><ChefHat size={22} /></div>
                  {!drafts.length && <p className="muted">Toca un producto de la carta para agregarlo aquí.</p>}
                  {drafts.map((item) => (
                    <article key={item.id} className={`draft-line ${selectedDraftId === item.id ? "selected" : ""}`} onClick={() => setSelectedDraftId(item.id)}>
                      <div className="draft-line-main">
                        <div><strong>{itemName(item)}</strong><small>{price(Number(item.precioUnitSnap) * item.cantidad)}{!item.enviarAKds ? " · Barra/caja" : ""}</small></div>
                        <div className="quantity-controls">
                          <button aria-label={`Quitar una unidad de ${itemName(item)}`} disabled={busy} onClick={(event) => {
                            event.stopPropagation();
                            if (item.cantidad <= 1) void removeDraft(item);
                            else void changeDraft(item, { cantidad: item.cantidad - 1 });
                          }}><Minus size={17} /></button>
                          <b>{item.cantidad}</b>
                          <button aria-label={`Agregar una unidad de ${itemName(item)}`} disabled={busy} onClick={(event) => { event.stopPropagation(); void changeDraft(item, { cantidad: item.cantidad + 1 }); }}><Plus size={17} /></button>
                        </div>
                      </div>
                      {modifiersText(item.modificadoresJson) && <small>{modifiersText(item.modificadoresJson)}</small>}
                      {item.notaCocina && <small className="draft-note">{item.notaCocina}</small>}
                      {selectedDraftId === item.id && item.enviarAKds && (
                        <div className="draft-note-tools">
                          {notes.map((note) => {
                            const currentNotes = (item.notaCocina?.split(" · ") ?? []).filter(Boolean);
                            const isSelected = currentNotes.includes(note.texto);
                            return (
                              <button
                                key={note.id}
                                type="button"
                                className={isSelected ? "active" : ""}
                                aria-pressed={isSelected}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  const nextNotes = isSelected
                                    ? currentNotes.filter((text) => text !== note.texto)
                                    : [...currentNotes, note.texto];
                                  void changeDraft(item, { notaCocina: nextNotes.join(" · ") });
                                }}
                              >
                                {note.texto}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </article>
                  ))}

                  {sentBarItems.length > 0 && (
                    <>
                      <div className="panel-heading sent-bar-heading"><div><p className="eyebrow">Barra / caja</p><h3>Registrado · Sin KDS</h3></div></div>
                      {sentBarItems.map((item) => (
                        <article className={`sent-line ${item.estadoItem === "ANULADO" ? "cancelled" : ""}`} key={item.id}>
                          <div className="sent-bar-line">
                            <span><strong>{item.cantidad} × {itemName(item)}</strong>{item.estadoItem === "ANULADO" ? " · ANULADO" : ""}</span>
                            <b>{price(Number(item.precioUnitSnap) * item.cantidad)}</b>
                          </div>
                          {item.estadoItem !== "ANULADO" && (
                            <div className="button-row">
                              <button className="button button-quiet" onClick={() => setItemAction({
                                item, kind: "modify", productoId: "", cantidad: item.cantidad,
                                notaCocina: item.notaCocina ?? "", motivo: "",
                              })}>Modificar</button>
                              <button className="button button-danger" onClick={() => setItemAction({
                                item, kind: "cancel", productoId: "", cantidad: item.cantidad,
                                notaCocina: item.notaCocina ?? "", motivo: "",
                              })}>Anular</button>
                            </div>
                          )}
                        </article>
                      ))}
                    </>
                  )}

                  {order.rondas.map((round) => (
                    <section className="order-round-group" key={round.id}>
                      <div className="panel-heading">
                        <div><p className="eyebrow">Ronda #{round.nroRonda}</p><h3>{round.estadoKds.replace("_", " ")}</h3></div>
                        <button className="icon-button" aria-label={`Imprimir ronda ${round.nroRonda}`} onClick={() => printRound(round)}><Printer size={18} /></button>
                      </div>
                      {round.detalles.map((item) => (
                        <article key={item.id} className={`sent-line ${item.estadoItem === "ANULADO" ? "cancelled" : ""} ${item.estadoItem === "MODIFICADO" ? "modified" : ""}`}>
                          <div>
                            <strong>{item.cantidad} × {itemName(item)}</strong>
                            {item.estadoItem === "ANULADO" && <b className="cancelled-label">ANULADO</b>}
                            {item.estadoItem === "MODIFICADO" && item.reemplazadoDeJson !== null && <small className="before-after">Antes: {String((item.reemplazadoDeJson as { nombreAnterior?: string }).nombreAnterior ?? "—")} → Después: {itemName(item)}</small>}
                            {modifiersText(item.modificadoresJson) && <small>{modifiersText(item.modificadoresJson)}</small>}
                            {item.notaCocina && <small>{item.notaCocina}</small>}
                          </div>
                          {item.estadoItem !== "ANULADO" && (
                            <div className="button-row">
                              <button className="button button-quiet" onClick={() => setItemAction({
                                item, kind: "modify", productoId: "", cantidad: item.cantidad,
                                notaCocina: item.notaCocina ?? "", motivo: "",
                              })}>Modificar</button>
                              <button className="button button-danger" onClick={() => setItemAction({
                                item, kind: "cancel", productoId: "", cantidad: item.cantidad,
                                notaCocina: item.notaCocina ?? "", motivo: "",
                              })}>Anular</button>
                            </div>
                          )}
                        </article>
                      ))}
                    </section>
                  ))}
                </div>
                <footer className="pos-comanda-actions">
                  {activeOrderItemsCount === 0 && (
                    <button
                      type="button"
                      className="button button-danger full-width"
                      disabled={busy}
                      onClick={() => void cancelEmptyOrder()}
                    >
                      <Trash2 size={18} /> {order.tipo === "MESA" ? "Liberar mesa vacía" : "Cancelar orden vacía"}
                    </button>
                  )}
                  <button className="button button-secondary" disabled={!drafts.length} onClick={openPrintDraft}><Printer size={18} /> Imprimir comanda</button>
                  <button className="button button-primary" disabled={busy || !drafts.length} onClick={() => void sendRound()}><Send size={18} /> Enviar a Cocina</button>
                  <button className="button button-quiet" disabled={busy || activeOrderItemsCount === 0} onClick={() => void createPrecuenta()}>Precuenta</button>
                  <button className="button button-coral" disabled={busy || (activeOrderItemsCount === 0 && Number(order.total) <= 0)} onClick={() => setCheckoutOpen(true)}>Cobrar</button>
                </footer>
              </section>
            </div>
          </section>
        </div>
      )}

      {showNewOrder && <AddOrderModal form={newOrderForm} setForm={setNewOrderForm} onClose={() => setShowNewOrder(false)} onCreate={() => void createNonTableOrder()} busy={busy} />}
      {manualOpen && <ManualItemModal onClose={() => setManualOpen(false)} busy={busy} onAdd={(item) => {
        void addItem({ ...item, esPersonalizado: true }).then((added) => { if (added) setManualOpen(false); });
      }} />}
      {comboProduct && <ComboChoiceModal product={comboProduct} groups={groups} onClose={() => setComboProduct(undefined)} onChoose={(modificadores) => {
        void addItem({ productoId: comboProduct.id, modificadores }).then((added) => { if (added) setComboProduct(undefined); });
      }} />}
      {showTableActions && order && (
        <div className="modal-backdrop">
          <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="table-action-title">
            <div className="panel-heading">
              <div><p className="eyebrow">{showTableActions === "move" ? "Cambio de mesa" : "Ampliar atención"}</p><h2 id="table-action-title">{showTableActions === "move" ? "Elegir mesa libre" : "Unir mesas"}</h2></div>
              <button className="icon-button" aria-label="Cerrar" onClick={() => setShowTableActions(undefined)}><X size={20} /></button>
            </div>
            <div className="available-tables">
              {freeTables.filter((table) => !currentTableIds.has(table.id)).map((table) => showTableActions === "move" ? (
                <button className="button button-quiet" key={table.id} disabled={busy} onClick={() => void moveOrder(table.id)}>{table.codigo} · {allFloors.find((item) => item.mesas.some((candidate) => candidate.id === table.id))?.nombre}</button>
              ) : (
                <label className="table-check" key={table.id}><input type="checkbox" checked={mergeIds.includes(table.id)} onChange={(event) => setMergeIds((ids) => event.target.checked ? [...ids, table.id] : ids.filter((id) => id !== table.id))} />{table.codigo}</label>
              ))}
            </div>
            {showTableActions === "merge" && <button className="button button-primary" disabled={busy || !mergeIds.length} onClick={() => void mergeTables()}>Unir mesas seleccionadas</button>}
          </section>
        </div>
      )}
      {itemAction && order && (
        <ItemActionModal
          action={itemAction}
          products={products}
          busy={busy}
          onClose={() => setItemAction(undefined)}
          onSubmit={submitItemAction}
        />
      )}
      {supervisorPinOpen && pinAction && (
        <SupervisorPinModal
          onClose={() => { setSupervisorPinOpen(false); setPinAction(undefined); }}
          onSubmitPin={({ pin, motivo }) => performItemAction({ ...pinAction, motivo }, pin)}
        />
      )}
      {showQr && <MobileAccessQrModal defaultTarget="cocina" onClose={() => setShowQr(false)} />}
      {printJob && <PrintableComanda job={printJob} />}
      {checkoutOpen && order && <CheckoutModal
        order={order}
        onClose={() => setCheckoutOpen(false)}
        onOrderUpdated={(updated) => replaceOrder({ ...order, ...updated })}
        onSale={(sale, settled) => void completeSale(sale, settled)}
      />}
      {precuentaOrder && <PrintablePrecuenta order={precuentaOrder} onClose={() => setPrecuentaOrder(undefined)} />}
      {printSale && <PrintableNotaVenta sale={printSale.sale} organization={printSale.organization} />}
    </main>
  );
}
