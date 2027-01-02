import { useEffect, useMemo, useState } from "react";
import { api } from "../api.js";
import type { PublicUser } from "@lared/shared";
import { SupervisorPinModal } from "../components/SupervisorPinModal.js";
import { PrintableNotaVenta, type Organization, type Sale } from "../features/pos/CheckoutModal.js";

type Tab = "caja" | "inventario" | "reportes" | "backups";
type Shift = { id: number; fechaApertura: string; montoInicial: string | number; usuario: { nombre: string } } | null;
type CashCloseReport = {
  turno: {
    id: number;
    fechaApertura: string;
    fechaCierre: string | null;
    montoInicial: string | number;
    efectivoEsperado: string | number | null;
    efectivoDeclarado: string | number | null;
    diferencia: string | number | null;
    usuario: { nombre: string };
  };
  resumen: {
    notasEmitidas: number;
    ventasTotales: string | number;
    descuentos: string | number;
    ventasAnuladas: number;
    montoAnulado: string | number;
    pagos: Record<string, string | number>;
    metodosConfig?: Array<{ codigo: string; nombre: string }>;
    efectivoEsperado: string | number;
    efectivoDeclarado: string | number;
    diferencia: string | number;
    ingresos: string | number;
    egresos: string | number;
    movimientosCaja: Array<{ createdAt: string; tipo: string; concepto: string; monto: string | number }>;
    ventaLibreCantidad: number;
    ventaLibreTotal: string | number;
    modificacionesAnulaciones: number;
    envasesExtraCantidad: number;
    envasesExtraTotal: string | number;
  };
  backup?: { success: boolean; message?: string };
};
type CashSummary = {
  ventasTotales: string;
  efectivoVentas: string;
  efectivoEsperado: string;
  ingresos: string;
  egresos: string;
  pagos: Record<string, string>;
  metodosConfig?: Array<{ codigo: string; nombre: string }>;
};
type Beverage = { id: number; sku: string; nombre: string; stockActual: number; stockMinimo: number; precioVenta: string | number };
type Supplier = { id: number; razonSocial: string; ruc: string | null; telefono: string | null; contacto: string | null };
type InventoryMovement = {
  id: number; tipo: string; cantidad: number; stockAntes: number; stockDespues: number;
  referencia: string | null; createdAt: string; producto: { sku: string; nombre: string };
};
type Audit = { id: number; accion: string; entidad: string; motivo: string | null; createdAt: string; usuario: { nombre: string }; supervisor: { nombre: string } | null };
type Dashboard = {
  ventasDelDia: string; ticketPromedio: string; ordenesAtendidas: number; alertas: number;
  pagos: Record<string, string>;
  metodosConfig?: Array<{ codigo: string; nombre: string }>;
  topProductos: Array<{ nombre: string; cantidad: number; total: string }>;
  stockBajo: Beverage[];
};
type Backup = { filename: string; size: number; createdAt: string };
type ReportFloor = { id: number; nombre: string };
type ReportCategory = { id: number; nombre: string };
type ClosedShift = { id: number; fechaApertura: string; fechaCierre: string | null; efectivoEsperado: string | number | null; efectivoDeclarado: string | number | null; diferencia: string | number | null; estado: string };
const denominations = [200, 100, 50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1];
const paymentMethods = ["EFECTIVO", "YAPE", "PLIN", "VISA", "MASTERCARD", "TRANSFERENCIA"];
const currency = (value: string | number) => `S/ ${Number(value).toFixed(2)}`;
const paymentNames: Record<string, string> = {
  EFECTIVO: "Efectivo",
  YAPE: "Yape",
  PLIN: "Plin",
  VISA: "Tarjeta Visa",
  MASTERCARD: "Tarjeta Mastercard",
  TRANSFERENCIA: "Transferencia",
};

function localDate(value: Date) {
  const shifted = new Date(value.getTime() - value.getTimezoneOffset() * 60000);
  return shifted.toISOString().slice(0, 10);
}

function downloadCsv(filename: string, rows: string[][]) {
  const csv = rows.map((row) => row.map((value) => `"${value.replaceAll('"', '""')}"`).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function PrintableCashReport({ report }: { report: CashCloseReport }) {
  const { turno, resumen } = report;
  const difference = Number(resumen.diferencia);
  const differenceLabel = Math.abs(difference) < 0.005
    ? `CUADRADO (${currency(0)})`
    : difference > 0
      ? `SOBRANTE (+${currency(difference)})`
      : `FALTANTE (-${currency(Math.abs(difference))})`;
  const labelMap = new Map<string, string>(Object.entries(paymentNames));
  for (const cfg of resumen.metodosConfig ?? []) {
    labelMap.set(cfg.codigo, cfg.nombre);
  }
  for (const code of Object.keys(resumen.pagos)) {
    if (!labelMap.has(code)) labelMap.set(code, code);
  }
  const paymentRows = [...labelMap.entries()].map(([method, label]) => ({
    label,
    amount: Number(resumen.pagos[method] ?? 0),
  }));
  const totalPayments = paymentRows.reduce((total, payment) => total + payment.amount, 0);

  return <article className="print-sheet print-report z-report">
    <header className="z-report-header">
      <img src="/logo-la-red.jpeg" alt="Marisquería La Red" />
      <h1>RESTAURANT - MARISQUERÍA "LA RED"</h1>
      <strong>Sólo para conocedores</strong>
      <span>Av. Coronel Santivañez N.° 1925, San Carlos - Huancayo</span>
      <h2>CIERRE DE CAJA — REPORTE Z</h2>
    </header>
    <div className="z-report-meta">
      <p><b>Turno N.°</b><span>{turno.id}</span></p>
      <p><b>Responsable de caja</b><span>{turno.usuario.nombre}</span></p>
      <p><b>Apertura</b><span>{new Date(turno.fechaApertura).toLocaleString("es-PE")}</span></p>
      <p><b>Cierre</b><span>{turno.fechaCierre ? new Date(turno.fechaCierre).toLocaleString("es-PE") : "—"}</span></p>
    </div>
    <section className="z-report-section">
      <h3>1. Resumen de ventas del turno</h3>
      <table><tbody>
        <tr><th>Notas de venta emitidas</th><td>{resumen.notasEmitidas}</td></tr>
        <tr><th>Descuentos y cortesías aplicados</th><td>{currency(resumen.descuentos)}</td></tr>
        <tr><th>Ventas anuladas</th><td>{resumen.ventasAnuladas} · {currency(resumen.montoAnulado)}</td></tr>
        <tr className="z-report-total"><th>Total ventas netas del turno</th><td>{currency(resumen.ventasTotales)}</td></tr>
      </tbody></table>
    </section>
    <section className="z-report-section">
      <h3>2. Desglose por medio de pago</h3>
      <table><thead><tr><th>Medio de pago</th><th>Monto (S/)</th></tr></thead><tbody>
        {paymentRows.map((payment) => <tr key={payment.label}><td>{payment.label}</td><td>{currency(payment.amount)}</td></tr>)}
        <tr className="z-report-total"><th>Total cobrado</th><td>{currency(totalPayments)}</td></tr>
      </tbody></table>
    </section>
    <section className="z-report-section">
      <h3>3. Arqueo de efectivo en caja física</h3>
      <table><tbody>
        <tr><th>(+) Fondo inicial de apertura</th><td>{currency(turno.montoInicial)}</td></tr>
        <tr><th>(+) Cobros en efectivo</th><td>{currency(resumen.pagos.EFECTIVO ?? 0)}</td></tr>
        <tr><th>(+) Ingresos de caja chica</th><td>{currency(resumen.ingresos)}</td></tr>
        <tr><th>(−) Egresos de caja chica</th><td>− {currency(resumen.egresos)}</td></tr>
        <tr className="z-report-total"><th>(=) Efectivo esperado en caja</th><td>{currency(resumen.efectivoEsperado)}</td></tr>
        <tr><th>Efectivo contado / declarado</th><td>{currency(resumen.efectivoDeclarado)}</td></tr>
        <tr className="z-report-difference"><th>Diferencia de arqueo</th><td>{differenceLabel}</td></tr>
      </tbody></table>
    </section>
    <section className="z-report-section">
      <h3>4. Movimientos de caja chica</h3>
      {resumen.movimientosCaja.length
        ? <table><thead><tr><th>Hora</th><th>Tipo</th><th>Concepto</th><th>Monto</th></tr></thead><tbody>
          {resumen.movimientosCaja.map((movement, index) => <tr key={`${movement.createdAt}-${index}`}><td>{new Date(movement.createdAt).toLocaleTimeString("es-PE")}</td><td>{movement.tipo === "INGRESO" ? "Ingreso" : "Egreso"}</td><td>{movement.concepto}</td><td>{currency(movement.monto)}</td></tr>)}
        </tbody></table>
        : <p>No se registraron movimientos de caja chica.</p>}
    </section>
    <section className="z-report-section">
      <h3>5. Control de auditoría del turno</h3>
      <table><tbody>
        <tr><th>Ítems de venta libre / fuera de carta</th><td>{resumen.ventaLibreCantidad} · {currency(resumen.ventaLibreTotal)}</td></tr>
        <tr><th>Modificaciones y anulaciones de platos</th><td>{resumen.modificacionesAnulaciones}</td></tr>
        <tr><th>Envases / tápers extra cobrados</th><td>{resumen.envasesExtraCantidad} · {currency(resumen.envasesExtraTotal)}</td></tr>
      </tbody></table>
    </section>
    <footer className="z-report-signatures">
      <div><span>Firma Cajero / Operador</span><i /></div>
      <div><span>V.° B.° Administración (Jesús Janampa Guzmán)</span><i /></div>
    </footer>
  </article>;
}

export function OperationsPage({ user }: { user: PublicUser }) {
  const allowedTabs: Tab[] = [
    ...(user.permisos.includes("cash:manage") ? ["caja" as const] : []),
    ...(user.permisos.includes("inventory:manage") || user.permisos.includes("suppliers:manage") ? ["inventario" as const] : []),
    ...(user.permisos.includes("reports:view") ? ["reportes" as const] : []),
    ...(user.permisos.includes("backups:manage") ? ["backups" as const] : []),
  ];
  const [tab, setTab] = useState<Tab>(allowedTabs[0] ?? "caja");
  const [notice, setNotice] = useState("");
  const [shift, setShift] = useState<Shift>(null);
  const [summary, setSummary] = useState<CashSummary>();
  const [openingAmount, setOpeningAmount] = useState("0.00");
  const [movement, setMovement] = useState({ tipo: "EGRESO", monto: "", concepto: "" });
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [closeReport, setCloseReport] = useState<CashCloseReport>();
  const [beverages, setBeverages] = useState<Beverage[]>([]);
  const [inventoryMovements, setInventoryMovements] = useState<InventoryMovement[]>([]);
  const [selectedBeverage, setSelectedBeverage] = useState("");
  const [stockAction, setStockAction] = useState({ tipo: "ENTRADA", cantidad: "", referencia: "" });
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [supplierForm, setSupplierForm] = useState({ razonSocial: "", ruc: "", contacto: "", telefono: "" });
  const [editingSupplierId, setEditingSupplierId] = useState<number>();
  const [from, setFrom] = useState(localDate(new Date()));
  const [to, setTo] = useState(localDate(new Date()));
  const [pisoId, setPisoId] = useState("");
  const [categoriaId, setCategoriaId] = useState("");
  const [turnoId, setTurnoId] = useState("");
  const [metodo, setMetodo] = useState("");
  const [reportFloors, setReportFloors] = useState<ReportFloor[]>([]);
  const [reportCategories, setReportCategories] = useState<ReportCategory[]>([]);
  const [configuredMethods, setConfiguredMethods] = useState<Array<{ codigo: string; nombre: string }>>(
    paymentMethods.map((code) => ({ codigo: code, nombre: paymentNames[code] ?? code })),
  );
  const [closedShifts, setClosedShifts] = useState<ClosedShift[]>([]);
  const [dashboard, setDashboard] = useState<Dashboard>();
  const [sales, setSales] = useState<Sale[]>([]);
  const [audit, setAudit] = useState<Audit[]>([]);
  const [backups, setBackups] = useState<Backup[]>([]);
  const [saleToCancel, setSaleToCancel] = useState<number>();
  const [printSale, setPrintSale] = useState<{ sale: Sale; organization: Organization }>();
  const [busy, setBusy] = useState(false);

  async function loadCash() {
    if (!user.permisos.includes("cash:manage")) return;
    const active = await api<Shift>("/api/cash-shifts/current");
    setShift(active);
    if (active) setSummary(await api<CashSummary>("/api/cash-shifts/current/summary"));
    else setSummary(undefined);
  }

  async function loadInventory() {
    if (user.permisos.includes("inventory:manage")) {
      const [products, movements] = await Promise.all([
        api<Beverage[]>("/api/inventory/beverages"),
        api<InventoryMovement[]>("/api/inventory/movements"),
      ]);
      setBeverages(products);
      setSelectedBeverage((value) => value || String(products[0]?.id ?? ""));
      setInventoryMovements(movements);
    }
    if (user.permisos.includes("suppliers:manage")) {
      setSuppliers(await api<Supplier[]>("/api/suppliers"));
    }
  }

  async function loadReports() {
    if (!user.permisos.includes("reports:view")) return;
    const start = new Date(`${from}T00:00:00`).toISOString();
    const end = new Date(`${to}T23:59:59.999`).toISOString();
    const params = new URLSearchParams({ desde: start, hasta: end });
    if (pisoId) params.set("pisoId", pisoId);
    if (categoriaId) params.set("categoriaId", categoriaId);
    if (turnoId) params.set("turnoId", turnoId);
    if (metodo) params.set("metodo", metodo);
    const query = params.toString();
    const [stats, salesData, auditData, categoryData, sites, shifts] = await Promise.all([
      api<Dashboard>(`/api/reports/dashboard?${query}`),
      api<Sale[]>(`/api/sales?${query}`),
      api<Audit[]>(`/api/reports/audit?${params.toString()}`),
      api<ReportCategory[]>("/api/categories"),
      api<Array<{ pisos: ReportFloor[] }>>("/api/sedes"),
      user.permisos.includes("cash:manage")
        ? api<ClosedShift[]>(`/api/cash-shifts?desde=${encodeURIComponent(start)}&hasta=${encodeURIComponent(end)}`)
        : Promise.resolve([] as ClosedShift[]),
    ]);
    setDashboard(stats);
    setSales(salesData);
    setAudit(auditData);
    setReportCategories(categoryData);
    setReportFloors(sites.flatMap((site) => site.pisos));
    setClosedShifts(shifts);
  }

  async function loadBackups() {
    if (user.permisos.includes("backups:manage")) setBackups(await api<Backup[]>("/api/backups"));
  }

  async function load() {
    try {
      await Promise.all([
        loadCash(),
        loadInventory(),
        loadReports(),
        loadBackups(),
        api<Array<{ codigo: string; nombre: string }>>("/api/payment-methods?includeInactive=true")
          .then((rows) => { if (rows.length) setConfiguredMethods(rows); })
          .catch(() => undefined),
      ]);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo cargar el módulo.");
    }
  }

  useEffect(() => { void load(); }, []);

  async function openShift(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await api("/api/cash-shifts/open", { method: "POST", body: JSON.stringify({ montoInicial: Number(openingAmount) }) });
      setNotice("Turno de caja abierto.");
      await loadCash();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo abrir la caja.");
    } finally { setBusy(false); }
  }

  async function addMovement(event: React.FormEvent) {
    event.preventDefault();
    if (!shift) return;
    const remainingCash = Number(summary?.efectivoEsperado ?? 0) - Number(movement.monto || 0);
    if (movement.tipo === "EGRESO" && remainingCash < 0
      && !window.confirm(`Este egreso dejaría el efectivo esperado en ${currency(remainingCash)}. ¿Deseas registrarlo de todos modos?`)) {
      return;
    }
    setBusy(true);
    try {
      await api(`/api/cash-shifts/${shift.id}/movements`, { method: "POST", body: JSON.stringify({ ...movement, monto: Number(movement.monto) }) });
      setMovement({ ...movement, monto: "", concepto: "" });
      setNotice("Movimiento de caja chica registrado.");
      await loadCash();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo registrar el movimiento.");
    } finally { setBusy(false); }
  }

  async function closeShift() {
    if (!shift || !window.confirm("¿Confirmas el cierre de caja Z? Esta acción cierra el turno.")) return;
    setBusy(true);
    try {
      const result = await api<CashCloseReport>(`/api/cash-shifts/${shift.id}/close`, {
        method: "POST",
        body: JSON.stringify({ conteo: Object.fromEntries(Object.entries(counts).map(([denomination, count]) => [denomination, Number(count || 0)])) }),
      });
      setCloseReport(result);
      setShift(null);
      setSummary(undefined);
      setNotice(result.backup?.success
        ? "Turno cerrado. El backup de PostgreSQL se generó correctamente."
        : `Turno cerrado. No se pudo completar el backup: ${result.backup?.message ?? "revisa la configuración."}`);
      window.setTimeout(() => window.print(), 150);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo cerrar el turno.");
    } finally { setBusy(false); }
  }

  async function moveStock(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await api("/api/inventory/movements", {
        method: "POST",
        body: JSON.stringify({
          productoId: Number(selectedBeverage),
          tipo: stockAction.tipo,
          ...(stockAction.tipo === "ENTRADA"
            ? { cantidad: Number(stockAction.cantidad) }
            : { stockObjetivo: Number(stockAction.cantidad) }),
          referencia: stockAction.referencia || undefined,
        }),
      });
      setNotice("Inventario de bebidas actualizado.");
      setStockAction({ ...stockAction, cantidad: "", referencia: "" });
      await loadInventory();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo actualizar el stock.");
    } finally { setBusy(false); }
  }

  async function saveSupplier(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const body = {
        ...supplierForm,
        ruc: supplierForm.ruc || null,
        contacto: supplierForm.contacto || null,
        telefono: supplierForm.telefono || null,
      };
      await api(editingSupplierId ? `/api/suppliers/${editingSupplierId}` : "/api/suppliers", {
        method: editingSupplierId ? "PATCH" : "POST",
        body: JSON.stringify(body),
      });
      setSupplierForm({ razonSocial: "", ruc: "", contacto: "", telefono: "" });
      setEditingSupplierId(undefined);
      setNotice(editingSupplierId ? "Proveedor actualizado." : "Proveedor registrado.");
      await loadInventory();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo guardar el proveedor.");
    } finally { setBusy(false); }
  }

  function editSupplier(supplier: Supplier) {
    setSupplierForm({
      razonSocial: supplier.razonSocial,
      ruc: supplier.ruc ?? "",
      contacto: supplier.contacto ?? "",
      telefono: supplier.telefono ?? "",
    });
    setEditingSupplierId(supplier.id);
  }

  async function runBackup() {
    setBusy(true);
    try {
      const result = await api<Backup>("/api/backups/run", { method: "POST", body: "{}" });
      setNotice(`Backup creado: ${result.filename}`);
      await loadBackups();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Falló el backup.");
    } finally { setBusy(false); }
  }

  async function printExistingSale(id: number) {
    try {
      const [sale, organization] = await Promise.all([
        api<Sale>(`/api/sales/${id}`),
        api<Organization>("/api/organization"),
      ]);
      setPrintSale({ sale, organization });
      window.setTimeout(() => window.print(), 150);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo cargar la nota de venta.");
    }
  }

  async function cancelSale(id: number, pin: string, reason: string) {
    setBusy(true);
    try {
      await api(`/api/sales/${id}/cancel`, {
        method: "POST",
        body: JSON.stringify({ motivo: reason, supervisorPin: pin }),
      });
      setSaleToCancel(undefined);
      setNotice("Nota anulada, stock revertido y acción auditada.");
      await loadReports();
    } catch (error) {
      throw error;
    } finally { setBusy(false); }
  }

  function methodLabel(code: string) {
    return configuredMethods.find((m) => m.codigo === code)?.nombre ?? paymentNames[code] ?? code;
  }

  const cashCount = useMemo(() => denominations.reduce(
    (total, denomination) => total + denomination * Number(counts[String(denomination)] || 0), 0,
  ), [counts]);

  return (
    <div className="page-stack">
      <div className="page-heading"><div><p className="eyebrow">Operación · Fase 3</p><h1>Caja y administración</h1></div><button className="button button-quiet" onClick={() => void load()}>Actualizar</button></div>
      <nav className="pos-tabs" aria-label="Módulos de caja">
        {allowedTabs.map((item) => <button key={item} className={`pos-tab ${tab === item ? "active" : ""}`} onClick={() => setTab(item)}>{item === "caja" ? "Caja" : item === "inventario" ? "Bebidas y proveedores" : item === "reportes" ? "Dashboard y reportes" : "Backups"}</button>)}
      </nav>

      {tab === "caja" && user.permisos.includes("cash:manage") && (
        <div className="page-stack">
          {!shift ? <section className="panel"><h2>Apertura de turno</h2><p className="muted">Solo puede existir un turno de caja abierto. El primer turno del día reinicia la disponibilidad de la carta.</p><form className="button-row" onSubmit={(event) => void openShift(event)}><label>Fondo inicial (S/)<input type="number" min="0" step="0.10" value={openingAmount} onChange={(event) => setOpeningAmount(event.target.value)} required /></label><button className="button button-primary" disabled={busy}>Abrir caja</button></form></section> : <>
            <section className="panel">
              <div className="panel-heading"><div><p className="eyebrow">Turno #{shift.id} · {shift.usuario.nombre}</p><h2>Turno abierto</h2></div><span className="status-pill status-on">EN CURSO</span></div>
              <div className="stats-row">
                <article className="stat-card"><span>Ventas</span><strong>{currency(summary?.ventasTotales ?? 0)}</strong></article>
                <article className="stat-card"><span>Efectivo esperado</span><strong>{currency(summary?.efectivoEsperado ?? 0)}</strong></article>
                <article className="stat-card"><span>Fondo inicial</span><strong>{currency(shift.montoInicial)}</strong></article>
                <article className="stat-card"><span>Yape / Plin</span><strong>{currency(summary?.pagos.YAPE ?? 0)} / {currency(summary?.pagos.PLIN ?? 0)}</strong></article>
              </div>
              <h3>Corte parcial · X</h3><div className="payment-breakdown">{Object.entries(summary?.pagos ?? {}).map(([method, total]) => <span key={method}>{methodLabel(method)}: <b>{currency(total)}</b></span>)}</div>
            </section>
            <section className="panel"><h2>Caja chica</h2><form className="form-grid" onSubmit={(event) => void addMovement(event)}>
              <label>Tipo<select value={movement.tipo} onChange={(event) => setMovement({ ...movement, tipo: event.target.value })}><option value="INGRESO">Ingreso</option><option value="EGRESO">Egreso</option></select></label>
              <label>Monto (S/)<input type="number" min="0.01" step="0.01" value={movement.monto} onChange={(event) => setMovement({ ...movement, monto: event.target.value })} required /></label>
              <label className="span-two">Concepto<input value={movement.concepto} onChange={(event) => setMovement({ ...movement, concepto: event.target.value })} maxLength={240} required /></label>
              <button className="button button-secondary span-two" disabled={busy}>Registrar movimiento</button>
            </form></section>
            <section className="panel"><div className="panel-heading"><div><p className="eyebrow">Arqueo Z</p><h2>Conteo de efectivo</h2></div><strong>Conteo: {currency(cashCount)}</strong></div>
              <div className="denomination-grid">{denominations.map((value) => <label key={value}>S/ {value.toFixed(value < 1 ? 2 : 0)}<input type="number" min="0" step="1" value={counts[String(value)] ?? ""} onChange={(event) => setCounts({ ...counts, [String(value)]: event.target.value })} /></label>)}</div>
              <button className="button button-danger" disabled={busy} onClick={() => void closeShift()}>Cerrar caja · Generar reporte Z y backup</button>
            </section>
          </>}
        </div>
      )}

      {tab === "inventario" && (user.permisos.includes("inventory:manage") || user.permisos.includes("suppliers:manage")) && <div className="page-stack">
        {user.permisos.includes("inventory:manage") && <>
          <section className="panel"><div className="panel-heading"><div><p className="eyebrow">Solo STOCK_UNITARIO</p><h2>Bebidas envasadas</h2></div></div>
            <div className="responsive-table"><table><thead><tr><th>SKU</th><th>Producto</th><th>Precio</th><th>Stock</th><th>Alerta</th></tr></thead><tbody>{beverages.map((item) => <tr key={item.id}><td>{item.sku}</td><td>{item.nombre}</td><td>{currency(item.precioVenta)}</td><td>{item.stockActual}</td><td><span className={`status-pill ${item.stockActual === 0 ? "status-off" : item.stockActual <= item.stockMinimo ? "stock-warning" : "status-on"}`}>{item.stockActual === 0 ? "Agotado" : item.stockActual <= item.stockMinimo ? "Stock bajo" : "Disponible"}</span></td></tr>)}</tbody></table></div>
          </section>
          <section className="panel"><h2>Entrada o ajuste de stock</h2><form className="form-grid" onSubmit={(event) => void moveStock(event)}>
            <label>Bebida<select value={selectedBeverage} onChange={(event) => setSelectedBeverage(event.target.value)}>{beverages.map((item) => <option key={item.id} value={item.id}>{item.nombre} · stock {item.stockActual}</option>)}</select></label>
            <label>Operación<select value={stockAction.tipo} onChange={(event) => setStockAction({ ...stockAction, tipo: event.target.value })}><option value="ENTRADA">Entrada</option><option value="AJUSTE">Ajuste a stock final</option></select></label>
            <label>{stockAction.tipo === "ENTRADA" ? "Unidades recibidas" : "Stock final"}<input type="number" min={stockAction.tipo === "ENTRADA" ? 1 : 0} step="1" value={stockAction.cantidad} onChange={(event) => setStockAction({ ...stockAction, cantidad: event.target.value })} required /></label>
            <label>Referencia / proveedor<input value={stockAction.referencia} onChange={(event) => setStockAction({ ...stockAction, referencia: event.target.value })} maxLength={240} /></label>
            <button className="button button-primary span-two" disabled={busy || !beverages.length}>Guardar movimiento de inventario</button>
          </form></section>
          <section className="panel"><div className="panel-heading"><div><p className="eyebrow">Últimos {inventoryMovements.length} movimientos</p><h2>Historial de inventario</h2></div></div>
            <div className="responsive-table"><table><thead><tr><th>Fecha</th><th>Bebida</th><th>Tipo</th><th>Variación</th><th>Antes</th><th>Después</th><th>Referencia</th></tr></thead><tbody>{inventoryMovements.map((item) => <tr key={item.id}><td>{new Date(item.createdAt).toLocaleString("es-PE")}</td><td>{item.producto.nombre}</td><td>{item.tipo}</td><td>{item.cantidad > 0 ? "+" : ""}{item.cantidad}</td><td>{item.stockAntes}</td><td>{item.stockDespues}</td><td>{item.referencia ?? "—"}</td></tr>)}</tbody></table></div>
          </section>
        </>}
        {user.permisos.includes("suppliers:manage") && <section className="panel"><h2>Proveedores</h2><form className="form-grid" onSubmit={(event) => void saveSupplier(event)}>
          <label>Razón social<input value={supplierForm.razonSocial} onChange={(event) => setSupplierForm({ ...supplierForm, razonSocial: event.target.value })} required /></label><label>RUC<input maxLength={11} value={supplierForm.ruc} onChange={(event) => setSupplierForm({ ...supplierForm, ruc: event.target.value.replace(/\D/g, "") })} /></label><label>Contacto<input value={supplierForm.contacto} onChange={(event) => setSupplierForm({ ...supplierForm, contacto: event.target.value })} /></label><label>Teléfono<input value={supplierForm.telefono} onChange={(event) => setSupplierForm({ ...supplierForm, telefono: event.target.value })} /></label>
          <div className="button-row span-two"><button className="button button-secondary" disabled={busy}>{editingSupplierId ? "Guardar cambios" : "Agregar proveedor"}</button>{editingSupplierId && <button className="button button-quiet" type="button" disabled={busy} onClick={() => { setEditingSupplierId(undefined); setSupplierForm({ razonSocial: "", ruc: "", contacto: "", telefono: "" }); }}>Cancelar edición</button>}</div>
        </form><div className="responsive-table"><table><thead><tr><th>Razón social</th><th>RUC</th><th>Contacto</th><th>Teléfono</th><th>Acciones</th></tr></thead><tbody>{suppliers.map((supplier) => <tr key={supplier.id}><td>{supplier.razonSocial}</td><td>{supplier.ruc ?? "—"}</td><td>{supplier.contacto ?? "—"}</td><td>{supplier.telefono ?? "—"}</td><td><button className="button button-quiet" disabled={busy} onClick={() => editSupplier(supplier)}>Editar</button></td></tr>)}</tbody></table></div></section>}
      </div>}

      {tab === "reportes" && user.permisos.includes("reports:view") && <div className="page-stack">
        <section className="panel"><div className="form-grid"><label>Desde<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label><label>Hasta<input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label><label>Piso<select value={pisoId} onChange={(event) => setPisoId(event.target.value)}><option value="">Todos</option>{reportFloors.map((floor) => <option value={floor.id} key={floor.id}>{floor.nombre}</option>)}</select></label><label>Categoría<select value={categoriaId} onChange={(event) => setCategoriaId(event.target.value)}><option value="">Todas</option>{reportCategories.map((category) => <option value={category.id} key={category.id}>{category.nombre}</option>)}</select></label><label>Turno<select value={turnoId} onChange={(event) => setTurnoId(event.target.value)}><option value="">Todos</option>{closedShifts.map((shift) => <option value={shift.id} key={shift.id}>Turno #{shift.id} · {new Date(shift.fechaApertura).toLocaleString("es-PE")}</option>)}</select></label><label>Medio de pago<select value={metodo} onChange={(event) => setMetodo(event.target.value)}><option value="">Todos</option>{configuredMethods.map((method) => <option key={method.codigo} value={method.codigo}>{method.nombre}</option>)}</select></label><div className="button-row"><button className="button button-primary" onClick={() => void loadReports()}>Consultar período</button><button className="button button-quiet" onClick={() => window.print()}>Imprimir / PDF</button></div></div></section>
        {dashboard && <section className="panel"><h2>Resumen gastronómico</h2><div className="stats-row"><article className="stat-card"><span>Ventas</span><strong>{currency(dashboard.ventasDelDia)}</strong></article><article className="stat-card"><span>Ticket promedio</span><strong>{currency(dashboard.ticketPromedio)}</strong></article><article className="stat-card"><span>Órdenes atendidas</span><strong>{dashboard.ordenesAtendidas}</strong></article><article className="stat-card"><span>Alertas auditadas</span><strong>{dashboard.alertas}</strong></article></div>
          <h3>Medios de pago</h3><div className="payment-breakdown">{Object.entries(dashboard.pagos).map(([method, total]) => <span key={method}>{methodLabel(method)}: <b>{currency(total)}</b></span>)}</div>
          <h3>Top 10 productos e ítems fuera de carta</h3><ol>{dashboard.topProductos.map((product) => <li key={product.nombre}>{product.nombre} · {product.cantidad} · {currency(product.total)}</li>)}</ol>
          {!!dashboard.stockBajo.length && <p className="form-error">Stock bajo: {dashboard.stockBajo.map((item) => `${item.nombre} (${item.stockActual})`).join(", ")}</p>}
        </section>}
        <section className="panel"><div className="panel-heading"><h2>Ventas detalladas</h2><button className="button button-secondary" onClick={() => downloadCsv("ventas-lared.csv", [["Nota", "Fecha", "Orden", "Total", "Estado", "Medios"], ...sales.map((sale) => [`${sale.serie}-${String(sale.correlativo).padStart(6, "0")}`, new Date(sale.createdAt).toLocaleString("es-PE"), sale.orden.codigoCorto, String(sale.total), sale.estadoSunat, sale.pagos.map((payment) => `${payment.metodo} ${payment.monto}`).join(" | ")])])}>Exportar CSV</button></div>
          <div className="responsive-table"><table><thead><tr><th>Nota</th><th>Fecha</th><th>Orden</th><th>Total</th><th>Pago</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>{sales.map((sale) => <tr key={sale.id}><td>{sale.serie}-{String(sale.correlativo).padStart(6, "0")}</td><td>{new Date(sale.createdAt).toLocaleString("es-PE")}</td><td>{sale.orden.codigoCorto}</td><td>{currency(sale.total)}</td><td>{sale.pagos.map((item) => item.formaPago?.nombre ?? methodLabel(item.metodo)).join(", ")}</td><td>{sale.estadoSunat}</td><td><div className="button-row"><button className="button button-quiet" onClick={() => void printExistingSale(sale.id)}>Reimprimir</button>{sale.estadoSunat !== "ANULADO" && user.permisos.includes("sales:manage") && <button className="button button-danger" disabled={busy} onClick={() => setSaleToCancel(sale.id)}>Anular</button>}</div></td></tr>)}</tbody></table></div>
        </section>
        <section className="panel"><div className="panel-heading"><h2>Bitácora de auditoría</h2><button className="button button-quiet" onClick={() => downloadCsv("auditoria-lared.csv", [["Fecha", "Acción", "Entidad", "Operador", "Supervisor", "Motivo"], ...audit.map((entry) => [new Date(entry.createdAt).toLocaleString("es-PE"), entry.accion, entry.entidad, entry.usuario.nombre, entry.supervisor?.nombre ?? "", entry.motivo ?? ""])])}>Exportar auditoría CSV</button></div><div className="responsive-table"><table><thead><tr><th>Fecha</th><th>Acción</th><th>Operador</th><th>Supervisor</th><th>Motivo</th></tr></thead><tbody>{audit.map((entry) => <tr key={entry.id}><td>{new Date(entry.createdAt).toLocaleString("es-PE")}</td><td>{entry.accion}</td><td>{entry.usuario.nombre}</td><td>{entry.supervisor?.nombre ?? "—"}</td><td>{entry.motivo ?? "—"}</td></tr>)}</tbody></table></div></section>
        <section className="panel"><h2>Historial de cierres Z</h2><div className="responsive-table"><table><thead><tr><th>Turno</th><th>Apertura</th><th>Cierre</th><th>Efectivo esperado</th><th>Declarado</th><th>Diferencia</th></tr></thead><tbody>{closedShifts.filter((shift) => shift.estado === "CERRADO").map((shift) => <tr key={shift.id}><td>#{shift.id}</td><td>{new Date(shift.fechaApertura).toLocaleString("es-PE")}</td><td>{shift.fechaCierre ? new Date(shift.fechaCierre).toLocaleString("es-PE") : "—"}</td><td>{currency(shift.efectivoEsperado ?? 0)}</td><td>{currency(shift.efectivoDeclarado ?? 0)}</td><td>{currency(shift.diferencia ?? 0)}</td></tr>)}</tbody></table></div></section>
      </div>}

      {tab === "backups" && user.permisos.includes("backups:manage") && <section className="panel"><div className="panel-heading"><div><p className="eyebrow">PostgreSQL · Google Drive for Desktop</p><h2>Copias de seguridad</h2></div><button className="button button-primary" disabled={busy} onClick={() => void runBackup()}>Respaldar ahora</button></div><p className="muted">La carpeta de destino configurada debe estar sincronizada por Google Drive for Desktop en esta PC.</p><div className="responsive-table"><table><thead><tr><th>Archivo</th><th>Fecha</th><th>Tamaño</th></tr></thead><tbody>{backups.map((backup) => <tr key={backup.filename}><td>{backup.filename}</td><td>{new Date(backup.createdAt).toLocaleString("es-PE")}</td><td>{(backup.size / 1024 / 1024).toFixed(2)} MB</td></tr>)}</tbody></table></div></section>}

      {notice && <p className="notice" role="status">{notice}</p>}
      {closeReport && <PrintableCashReport report={closeReport} />}
      {saleToCancel !== undefined && (
        <SupervisorPinModal
          onClose={() => setSaleToCancel(undefined)}
          onSubmitPin={({ pin, motivo }) => cancelSale(saleToCancel, pin, motivo)}
        />
      )}
      {printSale && <PrintableNotaVenta sale={printSale.sale} organization={printSale.organization} />}
    </div>
  );
}
