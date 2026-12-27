import { useEffect, useMemo, useState } from "react";
import { Plus, Printer, X } from "lucide-react";
import { api } from "../../api.js";
import { SupervisorPinModal } from "../../components/SupervisorPinModal.js";
import type { ActiveOrder, OrderItem } from "./types.js";

export type SaleDetail = { ordenDetalleId: number | null; nombreSnap: string; cantidad: number; precioUnitSnap: string | number };
export type Sale = {
  id: number; serie: string; correlativo: number; subtotal: string | number; igv: string | number;
  total: string | number; estadoSunat: string; createdAt: string;
  detalles: SaleDetail[];
  pagos: Array<{ metodo: string; monto: string | number; recibido: string | number | null; vuelto: string | number | null; nroOperacion: string | null }>;
  orden: { codigoCorto: string };
};
export type Organization = { nombreComercial: string; direccion: string; telefono: string; pieTicket: string };
type Payment = { metodo: string; monto: string; recibido: string; recibidoManual: boolean; nroOperacion: string };
type CheckoutMode = "full" | "items" | "equal";
const methods = ["EFECTIVO", "YAPE", "PLIN", "VISA", "MASTERCARD", "TRANSFERENCIA"];
const money = (value: string | number) => Number(value).toFixed(2);
const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const itemName = (item: OrderItem) => item.producto?.nombre ?? item.nombrePersonalizado ?? "Ítem";

export function PrintableNotaVenta({ sale, organization }: { sale: Sale; organization: Organization }) {
  return <article className="print-sheet">
    <header><img src="/logo-la-red.jpeg" alt="La Red" /><h1>{organization.nombreComercial}</h1><span>{organization.direccion}</span><span>{organization.telefono}</span>
      <strong>NOTA DE VENTA · {sale.serie}-{String(sale.correlativo).padStart(6, "0")}</strong><span>Orden: {sale.orden.codigoCorto}</span><span>{new Date(sale.createdAt).toLocaleString("es-PE")}</span></header>
    <hr />
    <ul>{sale.detalles.map((detail, index) => <li key={`${detail.ordenDetalleId ?? "split"}-${index}`}><span>{detail.cantidad} × {detail.nombreSnap}</span><b>S/ {money(Number(detail.precioUnitSnap) * detail.cantidad)}</b></li>)}</ul>
    <hr /><p>Subtotal: S/ {money(sale.subtotal)}</p><p>IGV incluido (18%): S/ {money(sale.igv)}</p><h2>Total: S/ {money(sale.total)}</h2>
    {sale.pagos.map((payment, index) => <p key={index}>{payment.metodo}: S/ {money(payment.monto)}{payment.vuelto && Number(payment.vuelto) > 0 ? ` · Vuelto: S/ ${money(payment.vuelto)}` : ""}{payment.nroOperacion ? ` · Op. ${payment.nroOperacion}` : ""}</p>)}
    <footer>{organization.pieTicket}</footer>
  </article>;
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
  onSale: (sale: Sale) => void;
}) {
  const [saleHistory, setSaleHistory] = useState<Sale[]>([]);
  const [selected, setSelected] = useState<Record<number, number>>({});
  const [checkoutMode, setCheckoutMode] = useState<CheckoutMode>("full");
  const [splitCount, setSplitCount] = useState("");
  const [splitAmount, setSplitAmount] = useState("");
  const [extraAmount, setExtraAmount] = useState("1.00");
  const [discountType, setDiscountType] = useState<"PORCENTAJE" | "MONTO" | "CORTESIA">("PORCENTAJE");
  const [discountValue, setDiscountValue] = useState("10");
  const [showSupervisor, setShowSupervisor] = useState(false);
  const [payments, setPayments] = useState<Payment[]>([{ metodo: "EFECTIVO", monto: money(order.total), recibido: money(order.total), recibidoManual: false, nroOperacion: "" }]);
  const [organization, setOrganization] = useState<Organization>({ nombreComercial: "Marisquería La Red", direccion: "", telefono: "", pieTicket: "¡Gracias por su preferencia!" });
  const [cashOpen, setCashOpen] = useState<boolean>();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void Promise.all([
      api<Sale[]>(`/api/sales?ordenId=${order.id}`).then(setSaleHistory),
      api<{ id: number } | null>("/api/cash-shifts/current").then((shift) => setCashOpen(Boolean(shift))),
      api<Organization>("/api/organization").then(setOrganization),
    ]).catch((error: unknown) => setNotice(error instanceof Error ? error.message : "No se pudo cargar el cobro."));
  }, [order.id]);

  const items = useMemo(() => [...order.detalles, ...order.rondas.flatMap((round) => round.detalles)]
    .filter((item) => item.estadoItem !== "ANULADO"), [order]);
  const paidQuantities = useMemo(() => {
    const quantities = new Map<number, number>();
    for (const sale of saleHistory.filter((item) => item.estadoSunat !== "ANULADO")) {
      for (const detail of sale.detalles) {
        if (detail.ordenDetalleId !== null) quantities.set(detail.ordenDetalleId, (quantities.get(detail.ordenDetalleId) ?? 0) + detail.cantidad);
      }
    }
    return quantities;
  }, [saleHistory]);
  const availableItems = items.map((item) => ({ ...item, available: Math.max(0, item.cantidad - (paidQuantities.get(item.id) ?? 0)) }))
    .filter((item) => item.available > 0);
  const paidTotal = saleHistory.filter((sale) => sale.estadoSunat !== "ANULADO").reduce((sum, sale) => sum + Number(sale.total), 0);
  const outstanding = round2(Math.max(0, Number(order.total) - paidTotal));
  const selectedItems = availableItems.filter((item) => (selected[item.id] ?? 0) > 0);
  const allSelected = selectedItems.length === availableItems.length
    && selectedItems.every((item) => (selected[item.id] ?? 0) === item.available);
  const lineGross = selectedItems.reduce((sum, item) => sum + Number(item.precioUnitSnap) * (selected[item.id] ?? 0), 0);
  const allLinesGross = availableItems.reduce((sum, item) => sum + Number(item.precioUnitSnap) * item.available, 0);
  const selectionDue = !selectedItems.length ? 0
    : allSelected ? outstanding
      : round2(Math.max(0, lineGross - (allLinesGross ? Number(order.descuentoMonto) * lineGross / allLinesGross : 0)));
  const amountDue = round2(Math.min(
    checkoutMode === "items" ? selectionDue : checkoutMode === "equal" ? Number(splitAmount || 0) : outstanding,
    outstanding,
  ));
  const freeCourtesy = Number(order.total) === 0 && Number(order.descuentoMonto) > 0;
  const paymentRows = payments.map((payment, index) => {
    const amount = payments.length === 1 ? amountDue : Number(payment.monto || 0);
    const received = payment.recibidoManual ? Number(payment.recibido || 0) : amount;
    return { ...payment, index, amount: round2(amount), received: round2(received) };
  });
  const paymentsTotal = round2(paymentRows.reduce((sum, payment) => sum + payment.amount, 0));
  const shortCashPayment = paymentRows.find((payment) => payment.metodo === "EFECTIVO" && payment.received < payment.amount);
  const difference = round2(paymentsTotal - amountDue);
  const plateSubtotal = items.reduce((sum, item) => sum + Number(item.precioUnitSnap) * item.cantidad, 0);
  const extraCharges = Number(order.costoEnvase) + Number(order.costoEnvaseExtra) + Number(order.costoDelivery);

  function replacePayment(index: number, patch: Partial<Payment>) {
    setPayments((current) => current.map((payment, itemIndex) => itemIndex === index ? { ...payment, ...patch } : payment));
  }

  function changePaymentAmount(index: number, value: string) {
    setPayments((current) => {
      const next = current.map((payment, itemIndex) => itemIndex === index ? { ...payment, monto: value } : payment);
      if (next.length > 1) {
        const balanceIndex = index === next.length - 1 ? 0 : next.length - 1;
        const others = next.reduce((sum, payment, itemIndex) => itemIndex === balanceIndex ? sum : sum + Number(payment.monto || 0), 0);
        next[balanceIndex] = { ...next[balanceIndex]!, monto: money(Math.max(0, round2(amountDue - others))) };
      }
      return next;
    });
  }

  function addPayment() {
    if (payments.length >= 6) return;
    setPayments((current) => [
      ...current.map((payment, index) => index === 0 && current.length === 1 ? { ...payment, monto: money(amountDue) } : payment),
      { metodo: "YAPE", monto: "0.00", recibido: "0.00", recibidoManual: false, nroOperacion: "" },
    ]);
  }

  function completePaymentBalance() {
    if (payments.length < 2) return;
    const others = payments.slice(0, -1).reduce((sum, payment) => sum + Number(payment.monto || 0), 0);
    changePaymentAmount(payments.length - 1, money(Math.max(0, round2(amountDue - others))));
  }

  function setEqualSplit() {
    const people = Math.max(2, Math.floor(Number(splitCount) || 2));
    setSplitCount(String(people));
    setSplitAmount(money(round2(Math.floor((outstanding / people) * 100) / 100)));
    setSelected({});
    setCheckoutMode("equal");
  }

  async function addExtraContainer() {
    setBusy(true);
    try {
      const updated = await api<ActiveOrder>(`/api/orders/${order.id}/container-extra`, {
        method: "POST",
        body: JSON.stringify({ version: order.version, monto: Number(extraAmount) }),
      });
      onOrderUpdated(updated);
      setSplitAmount("");
      setNotice("Envase / táper extra agregado al total de la orden.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo agregar el envase extra.");
    } finally { setBusy(false); }
  }

  async function applyDiscount(pin: string, reason: string) {
    setBusy(true);
    try {
      const updated = await api<ActiveOrder>(`/api/orders/${order.id}/discount`, {
        method: "POST",
        body: JSON.stringify({
          version: order.version,
          tipo: discountType,
          valor: Number(discountValue),
          motivo: reason,
          supervisorPin: pin,
        }),
      });
      onOrderUpdated(updated);
      setShowSupervisor(false);
      setNotice("Descuento autorizado y auditado.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo aplicar el descuento.");
      setShowSupervisor(false);
    } finally { setBusy(false); }
  }

  async function checkout(event: React.FormEvent) {
    event.preventDefault();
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
      setNotice(`El monto recibido (S/ ${money(shortCashPayment.received)}) no cubre el monto en efectivo a cobrar (S/ ${money(shortCashPayment.amount)}). Faltan S/ ${money(missing)}.`);
      return;
    }
    if (Math.abs(difference) >= 0.01) {
      setNotice(`La suma de medios de pago (S/ ${money(paymentsTotal)}) debe coincidir exactamente con el total a cobrar (S/ ${money(amountDue)}). Diferencia: S/ ${money(Math.abs(difference))}.`);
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
          pagos: freeCourtesy ? [] : paymentRows.map((payment) => ({
            metodo: payment.metodo,
            monto: payment.amount,
            ...(payment.metodo === "EFECTIVO" ? { recibido: payment.received } : {}),
            ...(payment.nroOperacion ? { nroOperacion: payment.nroOperacion } : {}),
          })),
        }),
      });
      setSaleHistory((current) => [...current, sale]);
      onSale(sale);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo completar el cobro.");
    } finally { setBusy(false); }
  }

  return <>
    <div className="modal-backdrop pos-order-backdrop">
      <section className="modal-card checkout-modal" role="dialog" aria-modal="true" aria-labelledby="checkout-title">
        <div className="panel-heading"><div><p className="eyebrow">{order.codigoCorto} · Saldo S/ {money(outstanding)}</p><h2 id="checkout-title">Cobro y división de cuenta</h2></div><button className="icon-button" aria-label="Cerrar cobro" onClick={onClose}><X /></button></div>
        {cashOpen === false && <p className="form-error">No existe un turno de caja abierto. Abre Caja antes de continuar con el cobro.</p>}
        <section className="checkout-financial-summary">
          <div><span>Subtotal platos</span><strong>S/ {money(plateSubtotal)}</strong></div>
          <div><span>Envases / tápers / delivery</span><strong>S/ {money(extraCharges)}</strong></div>
          <div><span>Descuento autorizado</span><strong>− S/ {money(order.descuentoMonto)}</strong></div>
          <h3>{checkoutMode === "full" ? "TOTAL A COBRAR" : "TOTAL DE ESTA PARTE"} <strong>S/ {money(amountDue)}</strong></h3>
        </section>
        <section className="checkout-extra">
          <label>Monto manual (S/)<input type="number" min="0.01" step="0.01" value={extraAmount} onChange={(event) => setExtraAmount(event.target.value)} /></label>
          <div className="button-row"><button type="button" className="button button-quiet" onClick={() => setExtraAmount("1.00")}>S/ 1.00</button><button type="button" className="button button-quiet" onClick={() => setExtraAmount("2.00")}>S/ 2.00</button><button type="button" className="button button-secondary" disabled={busy || Number(extraAmount) <= 0} onClick={() => void addExtraContainer()}><Plus size={18} /> + Envase / Táper Extra</button></div>
        </section>
        <section className="checkout-discount"><h3>Descuento o cortesía</h3><div className="form-grid"><label>Tipo<select value={discountType} onChange={(event) => setDiscountType(event.target.value as typeof discountType)}><option value="PORCENTAJE">Porcentaje</option><option value="MONTO">Monto fijo (S/)</option><option value="CORTESIA">Cortesía 100%</option></select></label><label>Valor{discountType === "CORTESIA" ? <input disabled value="100%" /> : <input type="number" min="0" max={discountType === "PORCENTAJE" ? 100 : Number(order.total)} step="0.01" value={discountValue} onChange={(event) => setDiscountValue(event.target.value)} />}</label><button className="button button-quiet" disabled={busy} onClick={() => setShowSupervisor(true)}>Autorizar con PIN Admin</button></div></section>
        <nav className="checkout-mode-tabs" aria-label="Modo de cobro">
          <button type="button" className={checkoutMode === "full" ? "active" : ""} onClick={() => { setCheckoutMode("full"); setSelected({}); setSplitAmount(""); }}>Cuenta completa</button>
          <button type="button" className={checkoutMode === "items" ? "active" : ""} onClick={() => { setCheckoutMode("items"); setSelected({}); setSplitAmount(""); }}>Dividir por ítems</button>
          <button type="button" className={checkoutMode === "equal" ? "active" : ""} onClick={() => { setCheckoutMode("equal"); setSelected({}); setSplitAmount(""); }}>Partes iguales</button>
        </nav>
        {checkoutMode === "items" && <section className="checkout-lines">
          <h3>Selecciona los ítems que paga este cliente</h3>
          {availableItems.map((item) => {
            const quantity = selected[item.id] ?? 0;
            return <article className={`checkout-line-card ${quantity ? "selected" : ""}`} key={item.id}>
              <div><strong>{itemName(item)}</strong><span>S/ {money(item.precioUnitSnap)} c/u · Pendientes: {item.available}</span></div>
              {item.available === 1
                ? <label className="checkout-item-toggle"><input type="checkbox" checked={quantity === 1} onChange={(event) => setSelected((current) => ({ ...current, [item.id]: event.target.checked ? 1 : 0 }))} /><span>Pagar este plato</span></label>
                : <div className="checkout-stepper"><button type="button" aria-label={`Quitar una unidad de ${itemName(item)}`} disabled={quantity === 0} onClick={() => setSelected((current) => ({ ...current, [item.id]: Math.max(0, quantity - 1) }))}>−</button><strong>{quantity}</strong><button type="button" aria-label={`Agregar una unidad de ${itemName(item)}`} disabled={quantity >= item.available} onClick={() => setSelected((current) => ({ ...current, [item.id]: Math.min(item.available, quantity + 1) }))}>+</button></div>}
            </article>;
          })}
          <p className="checkout-selection-summary">Seleccionado para esta Nota de Venta: <strong>S/ {money(amountDue)}</strong> · Quedarán <strong>S/ {money(Math.max(0, outstanding - amountDue))}</strong> pendientes en la mesa.</p>
        </section>}
        {checkoutMode === "equal" && <section className="checkout-split"><h3>Partes iguales</h3><div className="button-row"><label>Personas<input type="number" min="2" max="30" value={splitCount} onChange={(event) => setSplitCount(event.target.value)} placeholder="2" /></label><button type="button" className="button button-quiet" onClick={setEqualSplit}>Calcular parte</button>{splitAmount && <><strong>Parte: S/ {money(splitAmount)} · Restante luego: S/ {money(Math.max(0, outstanding - amountDue))}</strong><button type="button" className="button button-quiet" onClick={() => { setCheckoutMode("full"); setSplitAmount(""); }}>Cobrar saldo completo</button></>}</div></section>}
        <form className="checkout-payment" onSubmit={(event) => void checkout(event)}>
          <div className="panel-heading"><h3>Medios de pago</h3><strong>Total: S/ {money(amountDue)}</strong></div>
          {freeCourtesy && amountDue === 0 ? <p className="success-panel">Cortesía autorizada. No se requiere medio de pago.</p> : paymentRows.map((payment) => <div className="payment-card" key={payment.index}>
            <div className="payment-row">
              <label>Medio<select value={payment.metodo} onChange={(event) => replacePayment(payment.index, { metodo: event.target.value, recibido: money(payment.amount), recibidoManual: false })}>{methods.map((method) => <option key={method}>{method}</option>)}</select></label>
              <label>Monto<input type="number" min="0" step="0.01" readOnly={payments.length === 1} value={payments.length === 1 ? money(amountDue) : payment.monto} onChange={(event) => changePaymentAmount(payment.index, event.target.value)} /></label>
              {payment.metodo === "EFECTIVO" ? <label>Recibido<input type="number" min="0" step="0.01" value={money(payment.received)} onChange={(event) => replacePayment(payment.index, { recibido: event.target.value, recibidoManual: true })} /></label> : <label>Operación / titular<input value={payment.nroOperacion} onChange={(event) => replacePayment(payment.index, { nroOperacion: event.target.value })} /></label>}
              <button type="button" className="icon-button" aria-label="Quitar medio de pago" disabled={payments.length === 1} onClick={() => setPayments((current) => current.filter((_, itemIndex) => itemIndex !== payment.index))}><X size={18} /></button>
            </div>
            {payment.metodo === "EFECTIVO" && <><div className="cash-quick-buttons">{[10, 20, 50, 100, 200].map((amount) => <button key={amount} type="button" className="button button-quiet" onClick={() => replacePayment(payment.index, { recibido: money(amount), recibidoManual: true })}>S/ {amount}</button>)}<button type="button" className="button button-quiet" onClick={() => replacePayment(payment.index, { recibido: money(payment.amount), recibidoManual: false })}>Monto exacto</button></div><p className="muted">Vuelto: <strong>S/ {money(Math.max(0, round2(payment.received - payment.amount)))}</strong></p></>}
          </div>)}
          <div className="button-row">{payments.length < 6 && <button className="button button-quiet" type="button" onClick={addPayment}>Agregar medio de pago</button>}
            {payments.length > 1 && <button className="button button-secondary" type="button" onClick={completePaymentBalance}>Completar saldo (S/ {money(Math.max(0, amountDue - payments.slice(0, -1).reduce((sum, payment) => sum + Number(payment.monto || 0), 0)))})</button>}
          </div>
          {amountDue > 0 && (shortCashPayment
            ? <p className="form-error">El monto recibido (S/ {money(shortCashPayment.received)}) no cubre el monto en efectivo a cobrar (S/ {money(shortCashPayment.amount)}). Faltan S/ {money(shortCashPayment.amount - shortCashPayment.received)}.</p>
            : Math.abs(difference) >= 0.01
              ? <p className="form-error">La suma de medios de pago (S/ {money(paymentsTotal)}) debe coincidir exactamente con el total a cobrar (S/ {money(amountDue)}). Diferencia: S/ {money(Math.abs(difference))}.</p>
              : <p className="success-panel">Pagos aplicados: S/ {money(paymentsTotal)}.</p>)}
          {notice && <p className="notice" role="status">{notice}</p>}
          {checkoutMode === "items" && !selectedItems.length && <p className="muted">Selecciona al menos un ítem para cobrar esta parte.</p>}
          <div className="button-row"><button type="button" className="button button-quiet" onClick={onClose}>Cancelar</button><button className="button button-primary" disabled={busy || cashOpen !== true || (amountDue <= 0 && !freeCourtesy) || (checkoutMode === "items" && !selectedItems.length && !freeCourtesy) || Boolean(shortCashPayment) || Math.abs(difference) >= 0.01}>{busy ? "Procesando…" : "Cobrar y emitir Nota de Venta"}</button></div>
        </form>
      </section>
    </div>
    {showSupervisor && <SupervisorPinModal onClose={() => setShowSupervisor(false)} onAuthorized={({ pin, motivo }) => void applyDiscount(pin, motivo)} />}
  </>;
}
