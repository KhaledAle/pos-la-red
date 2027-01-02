import { useEffect, useMemo, useState } from "react";
import { Check, Percent, Plus, Printer, QrCode, Users, X } from "lucide-react";
import { api } from "../../api.js";
import { SupervisorPinModal } from "../../components/SupervisorPinModal.js";
import type { ActiveOrder, OrderItem, PaymentMethodConfig } from "./types.js";

export type SaleDetail = { ordenDetalleId: number | null; nombreSnap: string; cantidad: number; precioUnitSnap: string | number };
export type Sale = {
  id: number;
  serie: string;
  correlativo: number;
  subtotal: string | number;
  igv: string | number;
  total: string | number;
  estadoSunat: string;
  createdAt: string;
  ordenLiquidada?: boolean;
  detalles: SaleDetail[];
  pagos: Array<{
    metodo: string;
    formaPago?: { id: number; codigo: string; nombre: string } | null;
    monto: string | number;
    recibido: string | number | null;
    vuelto: string | number | null;
    nroOperacion: string | null;
  }>;
  orden: {
    codigoCorto: string;
    costoEnvase?: string | number;
    costoEnvaseExtra?: string | number;
    costoDelivery?: string | number;
    descuentoMonto?: string | number;
    total?: string | number;
  };
};
export type Organization = { nombreComercial: string; direccion: string; telefono: string; pieTicket: string };

type Payment = { metodo: string; monto: string; recibido: string; recibidoManual: boolean; nroOperacion: string };
type CheckoutMode = "full" | "items" | "equal";

const fallbackMethods: PaymentMethodConfig[] = [
  { id: 1, codigo: "EFECTIVO", nombre: "Efectivo", esEfectivo: true, esSistema: true, activo: true, orden: 1, qrImagePath: null, qrUrl: null, titular: null, numeroDetalle: null, requiereReferencia: false, sugiereReferencia: false },
  { id: 2, codigo: "YAPE", nombre: "Yape", esEfectivo: false, esSistema: true, activo: true, orden: 2, qrImagePath: null, qrUrl: null, titular: null, numeroDetalle: null, requiereReferencia: false, sugiereReferencia: true },
  { id: 3, codigo: "PLIN", nombre: "Plin", esEfectivo: false, esSistema: true, activo: true, orden: 3, qrImagePath: null, qrUrl: null, titular: null, numeroDetalle: null, requiereReferencia: false, sugiereReferencia: true },
  { id: 4, codigo: "VISA", nombre: "Tarjeta Visa", esEfectivo: false, esSistema: true, activo: true, orden: 4, qrImagePath: null, qrUrl: null, titular: null, numeroDetalle: null, requiereReferencia: false, sugiereReferencia: true },
  { id: 5, codigo: "MASTERCARD", nombre: "Mastercard", esEfectivo: false, esSistema: true, activo: true, orden: 5, qrImagePath: null, qrUrl: null, titular: null, numeroDetalle: null, requiereReferencia: false, sugiereReferencia: true },
  { id: 6, codigo: "TRANSFERENCIA", nombre: "Transferencia", esEfectivo: false, esSistema: true, activo: true, orden: 6, qrImagePath: null, qrUrl: null, titular: null, numeroDetalle: null, requiereReferencia: false, sugiereReferencia: true },
];

const defaultLabels: Record<string, string> = {
  EFECTIVO: "Efectivo",
  YAPE: "Yape",
  PLIN: "Plin",
  VISA: "Tarjeta Visa",
  MASTERCARD: "Tarjeta Mastercard",
  TRANSFERENCIA: "Transferencia",
};

const money = (value: string | number) => Number(value).toFixed(2);
const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const itemName = (item: OrderItem) => item.producto?.nombre ?? item.nombrePersonalizado ?? "Ítem";

export function PrintableNotaVenta({ sale, organization }: { sale: Sale; organization: Organization }) {
  const linesTotal = round2(
    sale.detalles.reduce((sum, detail) => sum + Number(detail.precioUnitSnap) * detail.cantidad, 0),
  );
  const saleTotal = round2(Number(sale.total));
  const envase = Number(sale.orden.costoEnvase ?? 0);
  const envaseExtra = Number(sale.orden.costoEnvaseExtra ?? 0);
  const delivery = Number(sale.orden.costoDelivery ?? 0);
  const descuento = Number(sale.orden.descuentoMonto ?? 0);
  const matchesFullBreakdown = Math.abs(round2(linesTotal + envase + envaseExtra + delivery - descuento) - saleTotal) < 0.02;
  const residualDiff = round2(saleTotal - linesTotal);

  return (
    <article className="print-sheet">
      <header>
        <img src="/logo-la-red.jpeg" alt="La Red" />
        <h1>{organization.nombreComercial}</h1>
        <span>{organization.direccion}</span>
        <span>{organization.telefono}</span>
        <strong>NOTA DE VENTA · {sale.serie}-{String(sale.correlativo).padStart(6, "0")}</strong>
        <span>Orden: {sale.orden.codigoCorto}</span>
        <span>{new Date(sale.createdAt).toLocaleString("es-PE")}</span>
      </header>
      <hr />
      <ul>
        {sale.detalles.map((detail, index) => (
          <li key={`${detail.ordenDetalleId ?? "split"}-${index}`}>
            <span>{detail.cantidad} × {detail.nombreSnap}</span>
            <b>S/ {money(Number(detail.precioUnitSnap) * detail.cantidad)}</b>
          </li>
        ))}
      </ul>
      {matchesFullBreakdown ? (
        <>
          {envase > 0 && <p>Envase: S/ {money(envase)}</p>}
          {envaseExtra > 0 && <p>Envase / táper extra: S/ {money(envaseExtra)}</p>}
          {delivery > 0 && <p>Delivery: S/ {money(delivery)}</p>}
          {descuento > 0 && <p>Descuento autorizado: − S/ {money(descuento)}</p>}
        </>
      ) : Math.abs(residualDiff) >= 0.01 ? (
        <p>
          {residualDiff > 0
            ? `Cargos adicionales (envase / delivery): S/ ${money(residualDiff)}`
            : `Pagos parciales previos / descuento: − S/ ${money(Math.abs(residualDiff))}`}
        </p>
      ) : null}
      <hr />
      <p>Subtotal: S/ {money(sale.subtotal)}</p>
      <p>IGV incluido (18%): S/ {money(sale.igv)}</p>
      <h2>Total: S/ {money(sale.total)}</h2>
      {sale.pagos.map((payment, index) => {
        const label = payment.formaPago?.nombre ?? defaultLabels[payment.metodo] ?? payment.metodo;
        return (
          <p key={index}>
            {label}: S/ {money(payment.monto)}
            {payment.vuelto && Number(payment.vuelto) > 0 ? ` · Vuelto: S/ ${money(payment.vuelto)}` : ""}
            {payment.nroOperacion ? ` · Op. ${payment.nroOperacion}` : ""}
          </p>
        );
      })}
      <footer>{organization.pieTicket}</footer>
    </article>
  );
}

export function PrintablePrecuenta({ order, onClose }: { order: ActiveOrder; onClose: () => void }) {
  const items = [...order.detalles, ...order.rondas.flatMap((round) => round.detalles)];
  return <div className="modal-backdrop">
    <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="precuenta-title">
      <div className="panel-heading"><h2 id="precuenta-title">Precuenta · {order.codigoCorto}</h2><button className="icon-button" aria-label="Cerrar" onClick={onClose}><X /></button></div>
      <div className="precuenta-preview"><strong>{order.mesaPrincipal?.codigo ?? order.tipo.replace("_", " ")}</strong>{items.filter((item) => item.estadoItem !== "ANULADO").map((item) => <p key={item.id}>{item.cantidad} × {itemName(item)} <b>{`S/ ${money(Number(item.precioUnitSnap) * item.cantidad)}`}</b></p>)}{Number(order.costoEnvase) > 0 && <p>Envase: S/ {money(order.costoEnvase)}</p>}{Number(order.costoEnvaseExtra) > 0 && <p>Envase / táper extra: S/ {money(order.costoEnvaseExtra)}</p>}{Number(order.costoDelivery) > 0 && <p>Delivery: S/ {money(order.costoDelivery)}</p>}{Number(order.descuentoMonto) > 0 && <p>Descuento: − S/ {money(order.descuentoMonto)}</p>}<h3>Total: S/ {money(order.total)}</h3></div>
      <button className="button button-primary full-width" onClick={() => window.print()}><Printer size={18} /> Imprimir / Guardar PDF</button>
    </section>
    <article className="print-sheet">
      <header><img src="/logo-la-red.jpeg" alt="La Red" /><h1>MARISQUERÍA LA RED</h1><strong>PRECUENTA · {order.codigoCorto}</strong><span>{order.mesaPrincipal?.codigo ?? order.tipo.replace("_", " ")}</span></header>
      <hr /><ul>{items.filter((item) => item.estadoItem !== "ANULADO").map((item) => <li key={item.id}><span>{item.cantidad} × {itemName(item)}</span><b>S/ {money(Number(item.precioUnitSnap) * item.cantidad)}</b></li>)}</ul>
      <hr />{Number(order.costoEnvase) > 0 && <p>Envase: S/ {money(order.costoEnvase)}</p>}{Number(order.costoEnvaseExtra) > 0 && <p>Envase / táper extra: S/ {money(order.costoEnvaseExtra)}</p>}{Number(order.costoDelivery) > 0 && <p>Delivery: S/ {money(order.costoDelivery)}</p>}{Number(order.descuentoMonto) > 0 && <p>Descuento: − S/ {money(order.descuentoMonto)}</p>}<h2>Total: S/ {money(order.total)}</h2>
    </article>
  </div>;
}

export function CheckoutModal({
  order,
  onClose,
  onOrderUpdated,
  onSale,
}: {
  order: ActiveOrder;
  onClose: () => void;
  onOrderUpdated: (order: ActiveOrder) => void;
  onSale: (sale: Sale, settled?: boolean) => void;
}) {
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodConfig[]>(fallbackMethods);
  const [saleHistory, setSaleHistory] = useState<Sale[]>([]);
  const [selected, setSelected] = useState<Record<number, number>>({});
  const [checkoutMode, setCheckoutMode] = useState<CheckoutMode>("full");
  const [splitCount, setSplitCount] = useState("2");
  const [splitAmount, setSplitAmount] = useState("");
  const [showCustomExtra, setShowCustomExtra] = useState(false);
  const [extraAmount, setExtraAmount] = useState("1.00");
  const [showDiscountBox, setShowDiscountBox] = useState(false);
  const [discountType, setDiscountType] = useState<"PORCENTAJE" | "MONTO" | "CORTESIA">("PORCENTAJE");
  const [discountValue, setDiscountValue] = useState("10");
  const [showSupervisor, setShowSupervisor] = useState(false);
  const [payments, setPayments] = useState<Payment[]>([
    { metodo: "EFECTIVO", monto: money(order.total), recibido: money(order.total), recibidoManual: false, nroOperacion: "" },
  ]);
  const [qrModalIndex, setQrModalIndex] = useState<number>();
  const [cashOpen, setCashOpen] = useState<boolean>();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void Promise.all([
      api<Sale[]>(`/api/sales?ordenId=${order.id}`).then(setSaleHistory),
      api<{ abierto: boolean }>("/api/cash-shifts/status").then((status) => setCashOpen(status.abierto)),
      api<PaymentMethodConfig[]>("/api/payment-methods").then((list) => {
        if (list.length) setPaymentMethods(list);
      }),
    ]).catch((error: unknown) => setNotice(error instanceof Error ? error.message : "No se pudo cargar el cobro."));
  }, [order.id]);

  const methodByCode = useMemo(
    () => new Map(paymentMethods.map((method) => [method.codigo, method])),
    [paymentMethods],
  );

  const items = useMemo(
    () => [...order.detalles, ...order.rondas.flatMap((round) => round.detalles)].filter((item) => item.estadoItem !== "ANULADO"),
    [order],
  );

  const paidQuantities = useMemo(() => {
    const quantities = new Map<number, number>();
    for (const sale of saleHistory.filter((item) => item.estadoSunat !== "ANULADO")) {
      for (const detail of sale.detalles) {
        if (detail.ordenDetalleId !== null) {
          quantities.set(detail.ordenDetalleId, (quantities.get(detail.ordenDetalleId) ?? 0) + detail.cantidad);
        }
      }
    }
    return quantities;
  }, [saleHistory]);

  const availableItems = items
    .map((item) => ({ ...item, available: Math.max(0, item.cantidad - (paidQuantities.get(item.id) ?? 0)) }))
    .filter((item) => item.available > 0);

  const paidTotal = saleHistory
    .filter((sale) => sale.estadoSunat !== "ANULADO")
    .reduce((sum, sale) => sum + Number(sale.total), 0);
  const outstanding = round2(Math.max(0, Number(order.total) - paidTotal));
  const selectedItems = availableItems.filter((item) => (selected[item.id] ?? 0) > 0);
  const allSelected = selectedItems.length === availableItems.length
    && selectedItems.every((item) => (selected[item.id] ?? 0) === item.available);
  const lineGross = selectedItems.reduce((sum, item) => sum + Number(item.precioUnitSnap) * (selected[item.id] ?? 0), 0);
  const allLinesGross = availableItems.reduce((sum, item) => sum + Number(item.precioUnitSnap) * item.available, 0);
  const selectionDue = !selectedItems.length
    ? 0
    : allSelected
      ? outstanding
      : round2(Math.max(0, lineGross - (allLinesGross ? (Number(order.descuentoMonto) * lineGross) / allLinesGross : 0)));

  const amountDue = round2(
    Math.min(
      checkoutMode === "items" ? selectionDue : checkoutMode === "equal" ? Number(splitAmount || 0) : outstanding,
      outstanding,
    ),
  );

  const freeCourtesy = Number(order.total) === 0 && Number(order.descuentoMonto) > 0;
  const paymentRows = payments.map((payment, index) => {
    const config = methodByCode.get(payment.metodo);
    const isCash = config ? config.esEfectivo : payment.metodo === "EFECTIVO";
    const amount = payments.length === 1 ? amountDue : Number(payment.monto || 0);
    const received = isCash ? (payment.recibidoManual ? Number(payment.recibido || 0) : amount) : amount;
    return { ...payment, index, config, isCash, amount: round2(amount), received: round2(received) };
  });

  const paymentsTotal = round2(paymentRows.reduce((sum, payment) => sum + payment.amount, 0));
  const shortCashPayment = paymentRows.find((payment) => payment.isCash && payment.received < payment.amount);
  const missingRequiredRef = paymentRows.find(
    (payment) => !payment.isCash && payment.config?.requiereReferencia && !payment.nroOperacion.trim(),
  );
  const difference = round2(paymentsTotal - amountDue);
  const plateSubtotal = items.reduce((sum, item) => sum + Number(item.precioUnitSnap) * item.cantidad, 0);
  const extraCharges = Number(order.costoEnvase) + Number(order.costoEnvaseExtra) + Number(order.costoDelivery);
  const grossBeforeDiscount = round2(plateSubtotal + extraCharges);

  const canSubmit = !busy
    && cashOpen === true
    && (amountDue > 0 || freeCourtesy)
    && !(checkoutMode === "items" && !selectedItems.length && !freeCourtesy)
    && !shortCashPayment
    && !missingRequiredRef
    && Math.abs(difference) < 0.01;

  function replacePayment(index: number, patch: Partial<Payment>) {
    setPayments((current) => current.map((payment, itemIndex) => (itemIndex === index ? { ...payment, ...patch } : payment)));
  }

  function changePaymentAmount(index: number, value: string) {
    setPayments((current) => {
      const next = current.map((payment, itemIndex) => (itemIndex === index ? { ...payment, monto: value } : payment));
      if (next.length > 1) {
        const balanceIndex = index === next.length - 1 ? 0 : next.length - 1;
        const others = next.reduce(
          (sum, payment, itemIndex) => (itemIndex === balanceIndex ? sum : sum + Number(payment.monto || 0)),
          0,
        );
        next[balanceIndex] = { ...next[balanceIndex]!, monto: money(Math.max(0, round2(amountDue - others))) };
      }
      return next;
    });
  }

  function addPayment() {
    if (payments.length >= 6) return;
    const secondaryMethod = paymentMethods.find((m) => !m.esEfectivo)?.codigo ?? "YAPE";
    setPayments((current) => [
      ...current.map((payment, index) => (index === 0 && current.length === 1 ? { ...payment, monto: money(amountDue) } : payment)),
      { metodo: secondaryMethod, monto: "0.00", recibido: "0.00", recibidoManual: false, nroOperacion: "" },
    ]);
  }

  function completePaymentBalance() {
    if (payments.length < 2) return;
    const others = payments.slice(0, -1).reduce((sum, payment) => sum + Number(payment.monto || 0), 0);
    changePaymentAmount(payments.length - 1, money(Math.max(0, round2(amountDue - others))));
  }

  function applyEqualPeople(countValue: number) {
    const people = Math.max(2, Math.min(30, Math.floor(countValue || 2)));
    setSplitCount(String(people));
    setSplitAmount(money(round2(Math.floor((outstanding / people) * 100) / 100)));
    setSelected({});
    setCheckoutMode("equal");
  }

  async function addExtraContainer(amountToAdd: number) {
    if (amountToAdd <= 0 || busy) return;
    setBusy(true);
    try {
      const updated = await api<ActiveOrder>(`/api/orders/${order.id}/container-extra`, {
        method: "POST",
        body: JSON.stringify({ version: order.version, monto: amountToAdd }),
      });
      onOrderUpdated(updated);
      if (checkoutMode === "equal") setSplitAmount("");
      setShowCustomExtra(false);
      setNotice(`+ S/ ${money(amountToAdd)} por envase / táper extra sumado al total.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo agregar el envase extra.");
    } finally {
      setBusy(false);
    }
  }

  async function applyDiscount(pin: string, reason: string) {
    const updated = await api<ActiveOrder>(`/api/orders/${order.id}/discount`, {
      method: "POST",
      body: JSON.stringify({
        version: order.version,
        tipo: discountType,
        valor: discountType === "CORTESIA" ? 100 : Number(discountValue),
        motivo: reason,
        supervisorPin: pin,
      }),
    });
    onOrderUpdated(updated);
    setShowSupervisor(false);
    setShowDiscountBox(false);
    setNotice("Descuento autorizado y aplicado.");
  }

  async function submitCheckout() {
    if (!cashOpen) {
      setNotice("Abre un turno de caja antes de cobrar.");
      return;
    }
    if (amountDue <= 0 && !freeCourtesy) {
      setNotice("El total a cobrar debe ser mayor que cero.");
      return;
    }
    if (shortCashPayment) {
      const missing = round2(shortCashPayment.amount - shortCashPayment.received);
      setNotice(`El monto recibido (S/ ${money(shortCashPayment.received)}) no cubre el efectivo a cobrar (S/ ${money(shortCashPayment.amount)}). Faltan S/ ${money(missing)}.`);
      return;
    }
    if (missingRequiredRef) {
      setNotice(`Ingresa el código de operación para ${missingRequiredRef.config?.nombre ?? missingRequiredRef.metodo}.`);
      return;
    }
    if (Math.abs(difference) >= 0.01) {
      setNotice(`La suma de medios de pago (S/ ${money(paymentsTotal)}) debe coincidir con el total a cobrar (S/ ${money(amountDue)}).`);
      return;
    }
    setBusy(true);
    try {
      const sale = await api<Sale>("/api/sales/checkout", {
        method: "POST",
        body: JSON.stringify({
          ordenId: order.id,
          version: order.version,
          ...(checkoutMode === "items" && selectedItems.length
            ? { lineas: selectedItems.map((item) => ({ ordenDetalleId: item.id, cantidad: selected[item.id]! })) }
            : { monto: amountDue }),
          pagos: freeCourtesy
            ? []
            : paymentRows.map((payment) => ({
              metodo: payment.metodo,
              monto: payment.amount,
              ...(payment.isCash ? { recibido: payment.received } : {}),
              ...(payment.nroOperacion.trim() ? { nroOperacion: payment.nroOperacion.trim() } : {}),
            })),
        }),
      });
      setQrModalIndex(undefined);
      const settled = sale.ordenLiquidada !== false;
      if (!settled) {
        const [freshOrder, freshSales] = await Promise.all([
          api<ActiveOrder>(`/api/orders/${order.id}`),
          api<Sale[]>(`/api/sales?ordenId=${order.id}`),
        ]);
        setSaleHistory(freshSales);
        onOrderUpdated(freshOrder);
        setSelected({});
        const newPaid = freshSales
          .filter((item) => item.estadoSunat !== "ANULADO")
          .reduce((sum, item) => sum + Number(item.total), 0);
        const nextRemaining = round2(Math.max(0, Number(freshOrder.total) - newPaid));
        if (checkoutMode === "equal" && splitAmount) {
          const currentPart = Number(splitAmount);
          if (nextRemaining <= currentPart + 0.05) {
            setCheckoutMode("full");
            setSplitAmount("");
          } else {
            setSplitAmount(money(Math.min(currentPart, nextRemaining)));
          }
        }
        setPayments([{ metodo: "EFECTIVO", monto: money(nextRemaining), recibido: money(nextRemaining), recibidoManual: false, nroOperacion: "" }]);
        setNotice(`Nota ${sale.serie}-${String(sale.correlativo).padStart(6, "0")} emitida. Queda un saldo pendiente de S/ ${money(nextRemaining)}.`);
        onSale(sale, false);
      } else {
        setSaleHistory((current) => [...current, sale]);
        onSale(sale, true);
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo completar el cobro.");
    } finally {
      setBusy(false);
    }
  }

  function handleFormSubmit(event: React.FormEvent) {
    event.preventDefault();
    void submitCheckout();
  }

  const activeQrRow = qrModalIndex !== undefined ? paymentRows[qrModalIndex] : undefined;

  return (
    <>
      <div className="modal-backdrop pos-order-backdrop">
        <section className="modal-card checkout-modal" role="dialog" aria-modal="true" aria-labelledby="checkout-title">
          <div className="panel-heading checkout-header">
            <div>
              <p className="eyebrow">
                {order.codigoCorto} · {order.mesaPrincipal?.codigo ?? order.tipo.replace("_", " ")} · Saldo S/ {money(outstanding)}
              </p>
              <h2 id="checkout-title">Cobro rápido y división de cuenta</h2>
            </div>
            <button type="button" className="icon-button" aria-label="Cerrar cobro" onClick={onClose}><X /></button>
          </div>

          {cashOpen === false && (
            <p className="form-error">No existe un turno de caja abierto. Abre Caja antes de continuar con el cobro.</p>
          )}

          <section className="checkout-top-bar">
            <div className="checkout-summary-metrics">
              <div><span>Platos</span><strong>S/ {money(plateSubtotal)}</strong></div>
              <div><span>Envases / Delivery</span><strong>S/ {money(extraCharges)}</strong></div>
              {Number(order.descuentoMonto) > 0 && (
                <div className="discount-metric"><span>Descuento</span><strong>− S/ {money(order.descuentoMonto)}</strong></div>
              )}
              <div className="total-metric">
                <span>{checkoutMode === "full" ? "TOTAL A COBRAR" : "TOTAL DE ESTA PARTE"}</span>
                <strong>S/ {money(amountDue)}</strong>
              </div>
            </div>

            <div className="checkout-quick-tools">
              <button type="button" className="button button-secondary" disabled={busy} onClick={() => void addExtraContainer(1)}>
                <Plus size={16} /> Táper S/ 1.00
              </button>
              <button type="button" className="button button-secondary" disabled={busy} onClick={() => void addExtraContainer(2)}>
                <Plus size={16} /> Táper S/ 2.00
              </button>
              <button
                type="button"
                className={`button ${showCustomExtra ? "button-primary" : "button-quiet"}`}
                onClick={() => setShowCustomExtra((v) => !v)}
              >
                Otro envase
              </button>
              <button
                type="button"
                className={`button ${showDiscountBox ? "button-primary" : "button-quiet"}`}
                disabled={paidTotal > 0}
                onClick={() => setShowDiscountBox((v) => !v)}
              >
                <Percent size={16} /> Descuento / Cortesía
              </button>
            </div>

            {showCustomExtra && (
              <div className="checkout-inline-drawer">
                <label>
                  Monto envase / táper extra (S/)
                  <input type="number" min="0.10" step="0.50" value={extraAmount} onChange={(event) => setExtraAmount(event.target.value)} />
                </label>
                <button
                  type="button"
                  className="button button-primary"
                  disabled={busy || Number(extraAmount) <= 0}
                  onClick={() => void addExtraContainer(Number(extraAmount))}
                >
                  Sumar al total
                </button>
              </div>
            )}

            {showDiscountBox && (
              <div className="checkout-inline-drawer">
                <label>
                  Tipo de descuento
                  <select value={discountType} onChange={(event) => setDiscountType(event.target.value as typeof discountType)}>
                    <option value="PORCENTAJE">Porcentaje (%)</option>
                    <option value="MONTO">Monto fijo (S/)</option>
                    <option value="CORTESIA">Cortesía 100%</option>
                  </select>
                </label>
                <label>
                  Valor
                  {discountType === "CORTESIA" ? (
                    <input disabled value="100% (S/ 0.00)" />
                  ) : (
                    <input
                      type="number"
                      min="0.01"
                      max={discountType === "PORCENTAJE" ? 100 : grossBeforeDiscount}
                      step="0.01"
                      value={discountValue}
                      onChange={(event) => setDiscountValue(event.target.value)}
                    />
                  )}
                </label>
                <button type="button" className="button button-coral" disabled={busy} onClick={() => setShowSupervisor(true)}>
                  Autorizar con PIN Admin
                </button>
              </div>
            )}
          </section>

          <nav className="checkout-mode-tabs" aria-label="Modo de cobro">
            <button type="button" className={checkoutMode === "full" ? "active" : ""} onClick={() => { setCheckoutMode("full"); setSelected({}); setSplitAmount(""); }}>
              Cuenta completa
            </button>
            <button type="button" className={checkoutMode === "items" ? "active" : ""} onClick={() => { setCheckoutMode("items"); setSelected({}); setSplitAmount(""); }}>
              Dividir por ítems
            </button>
            <button type="button" className={checkoutMode === "equal" ? "active" : ""} onClick={() => { setCheckoutMode("equal"); setSelected({}); if (!splitAmount) applyEqualPeople(Number(splitCount) || 2); }}>
              Partes iguales
            </button>
          </nav>

          {checkoutMode === "items" && (
            <section className="checkout-lines">
              <h3>Selecciona los ítems que paga este cliente</h3>
              {availableItems.map((item) => {
                const quantity = selected[item.id] ?? 0;
                return (
                  <article className={`checkout-line-card ${quantity ? "selected" : ""}`} key={item.id}>
                    <div>
                      <strong>{itemName(item)}</strong>
                      <span>S/ {money(item.precioUnitSnap)} c/u · Pendientes: {item.available}</span>
                    </div>
                    {item.available === 1 ? (
                      <label className="checkout-item-toggle">
                        <input
                          type="checkbox"
                          checked={quantity === 1}
                          onChange={(event) => setSelected((current) => ({ ...current, [item.id]: event.target.checked ? 1 : 0 }))}
                        />
                        <span>Pagar este plato</span>
                      </label>
                    ) : (
                      <div className="checkout-stepper">
                        <button type="button" aria-label={`Quitar una unidad de ${itemName(item)}`} disabled={quantity === 0} onClick={() => setSelected((current) => ({ ...current, [item.id]: Math.max(0, quantity - 1) }))}>−</button>
                        <strong>{quantity}</strong>
                        <button type="button" aria-label={`Agregar una unidad de ${itemName(item)}`} disabled={quantity >= item.available} onClick={() => setSelected((current) => ({ ...current, [item.id]: Math.min(item.available, quantity + 1) }))}>+</button>
                      </div>
                    )}
                  </article>
                );
              })}
              <p className="checkout-selection-summary">
                Seleccionado para esta Nota de Venta: <strong>S/ {money(amountDue)}</strong> · Quedarán <strong>S/ {money(Math.max(0, outstanding - amountDue))}</strong> pendientes en la mesa.
              </p>
            </section>
          )}

          {checkoutMode === "equal" && (
            <section className="checkout-split">
              <div className="button-row">
                {[2, 3, 4].map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={`button ${splitCount === String(n) && splitAmount ? "button-primary" : "button-quiet"}`}
                    onClick={() => applyEqualPeople(n)}
                  >
                    <Users size={16} /> {n} partes
                  </button>
                ))}
                <label className="split-inline-input">
                  Otra cant.
                  <input
                    type="number"
                    min="2"
                    max="30"
                    value={splitCount}
                    onChange={(event) => setSplitCount(event.target.value)}
                  />
                </label>
                <button type="button" className="button button-secondary" onClick={() => applyEqualPeople(Number(splitCount) || 2)}>
                  Calcular
                </button>
                {splitAmount && (
                  <>
                    <strong>Cuota: S/ {money(splitAmount)} · Restante luego: S/ {money(Math.max(0, outstanding - amountDue))}</strong>
                    <button type="button" className="button button-quiet" onClick={() => { setCheckoutMode("full"); setSplitAmount(""); }}>
                      Cobrar saldo completo
                    </button>
                  </>
                )}
              </div>
            </section>
          )}

          <form className="checkout-payment" onSubmit={handleFormSubmit}>
            <div className="panel-heading">
              <h3>Forma de pago {payments.length > 1 ? `(Pago mixto · ${payments.length} medios)` : ""}</h3>
              <strong>A cubrir: S/ {money(amountDue)}</strong>
            </div>

            {freeCourtesy && amountDue === 0 ? (
              <p className="success-panel">Cortesía 100% autorizada. No se requiere medio de pago.</p>
            ) : (
              paymentRows.map((payment) => {
                const showRefInput = !payment.isCash && (payment.config?.sugiereReferencia ?? true);
                const refRequired = Boolean(payment.config?.requiereReferencia);
                return (
                  <div className="payment-card" key={payment.index}>
                    <div className="payment-method-pills" role="radiogroup" aria-label={`Medio de pago ${payment.index + 1}`}>
                      {paymentMethods.map((method) => (
                        <button
                          key={method.codigo}
                          type="button"
                          role="radio"
                          aria-checked={payment.metodo === method.codigo}
                          className={`payment-pill ${payment.metodo === method.codigo ? "active" : ""}`}
                          onClick={() => replacePayment(payment.index, {
                            metodo: method.codigo,
                            recibido: money(payment.amount),
                            recibidoManual: false,
                          })}
                        >
                          <span>{method.nombre}</span>
                          {method.qrUrl && <QrCode size={15} />}
                        </button>
                      ))}
                      {payments.length > 1 && (
                        <button
                          type="button"
                          className="icon-button danger"
                          aria-label="Quitar medio de pago"
                          onClick={() => setPayments((current) => current.filter((_, itemIndex) => itemIndex !== payment.index))}
                        >
                          <X size={18} />
                        </button>
                      )}
                    </div>

                    <div className="payment-fields-row">
                      <label>
                        Monto ({payment.config?.nombre ?? payment.metodo})
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          readOnly={payments.length === 1}
                          value={payments.length === 1 ? money(amountDue) : payment.monto}
                          onChange={(event) => changePaymentAmount(payment.index, event.target.value)}
                        />
                      </label>

                      {payment.isCash ? (
                        <label>
                          Efectivo recibido
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={payment.recibidoManual ? payment.recibido : money(payment.received)}
                            onChange={(event) => replacePayment(payment.index, { recibido: event.target.value, recibidoManual: true })}
                          />
                        </label>
                      ) : showRefInput ? (
                        <label>
                          {refRequired ? "Código de operación (obligatorio)" : "N.° operación / titular (opcional)"}
                          <input
                            required={refRequired}
                            placeholder={refRequired ? "Ingresa N.° de operación" : "Ej. código o nombre del cliente"}
                            value={payment.nroOperacion}
                            onChange={(event) => replacePayment(payment.index, { nroOperacion: event.target.value })}
                          />
                        </label>
                      ) : null}
                    </div>

                    {payment.isCash && (
                      <div className="cash-assist-bar">
                        <div className="cash-quick-buttons">
                          {[10, 20, 50, 100, 200].map((bill) => (
                            <button
                              key={bill}
                              type="button"
                              className="button button-quiet"
                              onClick={() => replacePayment(payment.index, { recibido: money(bill), recibidoManual: true })}
                            >
                              S/ {bill}
                            </button>
                          ))}
                          <button
                            type="button"
                            className="button button-secondary"
                            onClick={() => replacePayment(payment.index, { recibido: money(payment.amount), recibidoManual: false })}
                          >
                            Monto exacto
                          </button>
                        </div>
                        <p className="cash-change-pill">
                          Vuelto: <strong>S/ {money(Math.max(0, round2(payment.received - payment.amount)))}</strong>
                        </p>
                      </div>
                    )}

                    {!payment.isCash && payment.config?.qrUrl && (
                      <div className="payment-qr-callout">
                        <button
                          type="button"
                          className="payment-qr-mini-thumb"
                          aria-label={`Ampliar QR de ${payment.config.nombre}`}
                          onClick={() => setQrModalIndex(payment.index)}
                        >
                          <img src={payment.config.qrUrl} alt={`QR ${payment.config.nombre}`} />
                        </button>
                        <div className="payment-qr-callout-info">
                          <strong>QR de {payment.config.nombre} listo · S/ {money(payment.amount)}</strong>
                          <small>
                            {[payment.config.titular, payment.config.numeroDetalle].filter(Boolean).join(" · ") || "Toca para mostrar el código QR en grande al cliente"}
                          </small>
                        </div>
                        <button
                          type="button"
                          className="button button-primary"
                          onClick={() => setQrModalIndex(payment.index)}
                        >
                          <QrCode size={19} /> Ver QR de pago
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {!freeCourtesy && (
              <div className="button-row">
                {payments.length < 6 && (
                  <button className="button button-quiet" type="button" onClick={addPayment}>
                    <Plus size={17} /> Agregar medio de pago (Pago mixto)
                  </button>
                )}
                {payments.length > 1 && Math.abs(difference) >= 0.01 && (
                  <button className="button button-secondary" type="button" onClick={completePaymentBalance}>
                    Completar saldo (S/ {money(Math.max(0, amountDue - payments.slice(0, -1).reduce((sum, payment) => sum + Number(payment.monto || 0), 0)))})
                  </button>
                )}
              </div>
            )}

            {amountDue > 0 && (
              shortCashPayment ? (
                <p className="form-error">
                  El monto recibido (S/ {money(shortCashPayment.received)}) no cubre el monto en efectivo a cobrar (S/ {money(shortCashPayment.amount)}). Faltan S/ {money(shortCashPayment.amount - shortCashPayment.received)}.
                </p>
              ) : missingRequiredRef ? (
                <p className="form-error">
                  Ingresa el código de operación obligatorio para {missingRequiredRef.config?.nombre ?? missingRequiredRef.metodo}.
                </p>
              ) : Math.abs(difference) >= 0.01 ? (
                <p className="form-error">
                  La suma de medios de pago (S/ {money(paymentsTotal)}) debe coincidir exactamente con el total a cobrar (S/ {money(amountDue)}). Diferencia: S/ {money(Math.abs(difference))}.
                </p>
              ) : (
                <p className="success-panel">Pagos cuadrados: S/ {money(paymentsTotal)}.</p>
              )
            )}

            {notice && <p className="notice" role="status">{notice}</p>}
            {checkoutMode === "items" && !selectedItems.length && (
              <p className="muted">Selecciona al menos un ítem para cobrar esta parte.</p>
            )}

            <div className="button-row checkout-footer-actions">
              <button type="button" className="button button-quiet" onClick={onClose}>Cancelar</button>
              <button type="submit" className="button button-coral checkout-submit-btn" disabled={!canSubmit}>
                {busy ? "Procesando…" : `Cobrar S/ ${money(amountDue)} y emitir Nota de Venta`}
              </button>
            </div>
          </form>
        </section>
      </div>

      {activeQrRow && activeQrRow.config?.qrUrl && (
        <div
          className="modal-backdrop payment-qr-backdrop"
          role="presentation"
          onClick={() => setQrModalIndex(undefined)}
        >
          <section
            className="modal-card payment-qr-display-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="checkout-qr-modal-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="panel-heading">
              <div>
                <p className="eyebrow">Escaneo directo del cliente · {order.codigoCorto}</p>
                <h2 id="checkout-qr-modal-title">Pagar con {activeQrRow.config.nombre}</h2>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Cerrar código QR"
                onClick={() => setQrModalIndex(undefined)}
              >
                <X size={20} />
              </button>
            </div>

            <div className="payment-qr-amount-banner">
              <span>Monto exacto a pagar</span>
              <strong>S/ {money(activeQrRow.amount)}</strong>
            </div>

            <div className="payment-qr-hero">
              <div className="payment-qr-image-frame">
                <img
                  src={activeQrRow.config.qrUrl}
                  alt={`Código QR de ${activeQrRow.config.nombre} por S/ ${money(activeQrRow.amount)}`}
                />
              </div>
              {activeQrRow.config.titular && (
                <strong className="payment-qr-holder">{activeQrRow.config.titular}</strong>
              )}
              {activeQrRow.config.numeroDetalle && (
                <span className="payment-qr-number">{activeQrRow.config.numeroDetalle}</span>
              )}
            </div>

            {(activeQrRow.config.sugiereReferencia || activeQrRow.config.requiereReferencia) && (
              <label>
                {activeQrRow.config.requiereReferencia
                  ? "Código de operación (obligatorio)"
                  : "Código de operación / titular (opcional)"}
                <input
                  placeholder="Ingresa el código o nombre tras confirmar el pago"
                  value={activeQrRow.nroOperacion}
                  onChange={(event) => replacePayment(activeQrRow.index, { nroOperacion: event.target.value })}
                />
              </label>
            )}

            <div className="button-row payment-qr-modal-actions">
              <button
                type="button"
                className="button button-quiet"
                onClick={() => setQrModalIndex(undefined)}
              >
                Volver al cobro
              </button>
              <button
                type="button"
                className="button button-primary"
                disabled={!canSubmit}
                onClick={() => void submitCheckout()}
              >
                <Check size={19} /> Confirmar cobro (S/ {money(amountDue)})
              </button>
            </div>
          </section>
        </div>
      )}

      {showSupervisor && (
        <SupervisorPinModal
          onClose={() => setShowSupervisor(false)}
          onSubmitPin={({ pin, motivo }) => applyDiscount(pin, motivo)}
        />
      )}
    </>
  );
}
