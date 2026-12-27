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
type Payment = { metodo: string; monto: string; recibido: string; nroOperacion: string };
const methods = ["EFECTIVO", "YAPE", "PLIN", "VISA", "MASTERCARD", "TRANSFERENCIA"];
const money = (value: string | number) => Number(value).toFixed(2);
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
  const [splitCount, setSplitCount] = useState("");
  const [splitAmount, setSplitAmount] = useState("");
  const [extraAmount, setExtraAmount] = useState("1.00");
  const [discountType, setDiscountType] = useState<"PORCENTAJE" | "MONTO" | "CORTESIA">("PORCENTAJE");
  const [discountValue, setDiscountValue] = useState("10");
  const [showSupervisor, setShowSupervisor] = useState(false);
  const [payments, setPayments] = useState<Payment[]>([{ metodo: "EFECTIVO", monto: money(order.total), recibido: money(order.total), nroOperacion: "" }]);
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
  const outstanding = Math.max(0, Number(order.total) - paidTotal);
  const selectedItems = availableItems.filter((item) => (selected[item.id] ?? 0) > 0);
  const allSelected = selectedItems.length === availableItems.length
    && selectedItems.every((item) => (selected[item.id] ?? 0) === item.available);
  const lineGross = selectedItems.reduce((sum, item) => sum + Number(item.precioUnitSnap) * (selected[item.id] ?? 0), 0);
  const allLinesGross = availableItems.reduce((sum, item) => sum + Number(item.precioUnitSnap) * item.available, 0);
  const selectionDue = !selectedItems.length ? outstanding
    : allSelected ? outstanding
      : Math.max(0, lineGross - (allLinesGross ? Number(order.descuentoMonto) * lineGross / allLinesGross : 0));
  const amountDue = splitAmount ? Math.min(Number(splitAmount), outstanding) : selectionDue;
  const paymentsTotal = payments.reduce((sum, payment) => sum + Number(payment.monto || 0), 0);

  function replacePayment(index: number, patch: Partial<Payment>) {
    setPayments((current) => current.map((payment, itemIndex) => itemIndex === index ? { ...payment, ...patch } : payment));
  }

  function addPayment() {
    if (payments.length >= 6) return;
    const remaining = Math.max(0, amountDue - paymentsTotal);
    setPayments((current) => [...current, { metodo: "YAPE", monto: money(remaining), recibido: money(remaining), nroOperacion: "" }]);
  }

  function setEqualSplit() {
    const people = Math.max(2, Math.floor(Number(splitCount) || 2));
    setSplitCount(String(people));
    setSplitAmount(money(Math.floor((outstanding / people) * 100) / 100));
    setSelected({});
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
    if (Math.abs(paymentsTotal - amountDue) >= 0.005) {
      setNotice(`Los pagos deben sumar S/ ${money(amountDue)}.`);
      return;
    }
    setBusy(true);
    try {
      const sale = await api<Sale>("/api/sales/checkout", {
        method: "POST",
        body: JSON.stringify({
          ordenId: order.id,
          version: order.version,
          ...(selectedItems.length && !splitAmount
            ? { lineas: selectedItems.map((item) => ({ ordenDetalleId: item.id, cantidad: selected[item.id]! })) }
            : { monto: amountDue }),
          pagos: payments.map((payment) => ({
            metodo: payment.metodo,
            monto: Number(payment.monto),
            ...(payment.metodo === "EFECTIVO" ? { recibido: Number(payment.recibido || payment.monto) } : {}),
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
        <section className="checkout-extra"><label>Monto de envase / táper extra<input type="number" min="0.01" step="0.01" value={extraAmount} onChange={(event) => setExtraAmount(event.target.value)} /></label><button className="button button-secondary" disabled={busy || Number(extraAmount) <= 0} onClick={() => void addExtraContainer()}><Plus size={18} /> + Envase / Táper Extra</button></section>
        <section className="checkout-discount"><h3>Descuento o cortesía</h3><div className="form-grid"><label>Tipo<select value={discountType} onChange={(event) => setDiscountType(event.target.value as typeof discountType)}><option value="PORCENTAJE">Porcentaje</option><option value="MONTO">Monto fijo (S/)</option><option value="CORTESIA">Cortesía 100%</option></select></label><label>Valor{discountType === "CORTESIA" ? <input disabled value="100%" /> : <input type="number" min="0" max={discountType === "PORCENTAJE" ? 100 : Number(order.total)} step="0.01" value={discountValue} onChange={(event) => setDiscountValue(event.target.value)} />}</label><button className="button button-quiet" disabled={busy} onClick={() => setShowSupervisor(true)}>Autorizar con PIN Admin</button></div></section>
        <section className="checkout-split"><h3>División en partes iguales</h3><div className="button-row"><label>Personas<input type="number" min="2" max="30" value={splitCount} onChange={(event) => setSplitCount(event.target.value)} placeholder="2" /></label><button className="button button-quiet" onClick={setEqualSplit}>Calcular parte</button>{splitAmount && <><strong>Parte actual: S/ {money(splitAmount)}</strong><button className="button button-quiet" onClick={() => setSplitAmount("")}>Cobrar saldo completo</button></>}</div></section>
        <section className="checkout-lines"><h3>División por ítems</h3>{availableItems.map((item) => <div className="checkout-line" key={item.id}><label><input type="checkbox" checked={Boolean(selected[item.id])} onChange={(event) => setSelected((value) => ({ ...value, [item.id]: event.target.checked ? 1 : 0 }))} />{itemName(item)} · quedan {item.available}</label>{(selected[item.id] ?? 0) > 0 && <input aria-label={`Cantidad de ${itemName(item)}`} type="number" min="1" max={item.available} value={selected[item.id] ?? 1} onChange={(event) => setSelected((value) => ({ ...value, [item.id]: Math.max(1, Math.min(item.available, Number(event.target.value))) }))} />}</div>)}</section>
        <form className="checkout-payment" onSubmit={(event) => void checkout(event)}>
          <div className="panel-heading"><h3>Pagos mixtos</h3><strong>Total: S/ {money(amountDue)}</strong></div>
          {payments.map((payment, index) => <div className="payment-row" key={index}>
            <label>Medio<select value={payment.metodo} onChange={(event) => replacePayment(index, { metodo: event.target.value })}>{methods.map((method) => <option key={method}>{method}</option>)}</select></label>
            <label>Monto<input type="number" min="0" step="0.01" value={payment.monto} onChange={(event) => replacePayment(index, { monto: event.target.value })} /></label>
            {payment.metodo === "EFECTIVO" ? <label>Recibido<input type="number" min="0" step="0.01" value={payment.recibido} onChange={(event) => replacePayment(index, { recibido: event.target.value })} /></label> : <label>Operación / titular<input value={payment.nroOperacion} onChange={(event) => replacePayment(index, { nroOperacion: event.target.value })} /></label>}
            <button type="button" className="icon-button" aria-label="Quitar medio de pago" disabled={payments.length === 1} onClick={() => setPayments((current) => current.filter((_, itemIndex) => itemIndex !== index))}><X size={18} /></button>
          </div>)}
          <div className="button-row">{payments.length < 6 && <button className="button button-quiet" type="button" onClick={addPayment}>Agregar medio de pago</button>}
            <div className="cash-quick-buttons">{[10, 20, 50, 100, 200].map((amount) => <button key={amount} type="button" className="button button-quiet" onClick={() => replacePayment(0, { metodo: "EFECTIVO", recibido: money(amount) })}>S/ {amount}</button>)}<button type="button" className="button button-quiet" onClick={() => replacePayment(0, { metodo: "EFECTIVO", recibido: money(amountDue) })}>Monto exacto</button></div>
          </div>
          <p className={Math.abs(paymentsTotal - amountDue) < 0.005 ? "success-panel" : "form-error"}>Aplicado: S/ {money(paymentsTotal)} · {payments[0]?.metodo === "EFECTIVO" ? `Vuelto en efectivo: S/ ${money(Math.max(0, Number(payments[0]?.recibido || 0) - Number(payments[0]?.monto || 0)))}` : "Verifica los montos antes de cobrar."}</p>
          {notice && <p className="notice" role="status">{notice}</p>}
          <div className="button-row"><button type="button" className="button button-quiet" onClick={onClose}>Cancelar</button><button className="button button-primary" disabled={busy || cashOpen === false || Math.abs(paymentsTotal - amountDue) >= 0.005}>{busy ? "Procesando…" : "Cobrar y emitir Nota de Venta"}</button></div>
        </form>
      </section>
    </div>
    {showSupervisor && <SupervisorPinModal onClose={() => setShowSupervisor(false)} onAuthorized={({ pin, motivo }) => void applyDiscount(pin, motivo)} />}
  </>;
}
