import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check, CircleOff, Clock3, Coffee, ListFilter, LogIn, Printer, QrCode, RefreshCw, Volume2,
} from "lucide-react";
import type { PublicUser } from "@lared/shared";
import { api, getToken, loginPin, setToken } from "../../api.js";
import { MobileAccessQrModal } from "../../components/MobileAccessQrModal.js";
import { connectRealtime } from "./realtime.js";
import { PrintableComanda, type PrintJob } from "./PrintableComanda.js";
import type { CatalogProduct, KitchenRound, OrderItem } from "./types.js";

type SummaryLine = { nombre: string; cantidad: number };
type WakeLockNavigator = Navigator & {
  wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> };
};

function itemName(item: OrderItem) {
  return item.producto?.nombre ?? item.nombrePersonalizado ?? "Ítem";
}

function modifiersText(value: unknown) {
  if (!Array.isArray(value)) return "";
  return value.flatMap((modifier) => (
    modifier && typeof modifier === "object" && "opcion" in modifier && typeof modifier.opcion === "string"
      ? [modifier.opcion]
      : []
  )).join(", ");
}

function elapsedMinutes(sentAt: string, now: number) {
  return Math.max(0, Math.floor((now - new Date(sentAt).getTime()) / 60000));
}

function beforeName(item: OrderItem) {
  if (!item.reemplazadoDeJson || typeof item.reemplazadoDeJson !== "object") return "";
  const name = (item.reemplazadoDeJson as { nombreAnterior?: unknown }).nombreAnterior;
  return typeof name === "string" ? name : "";
}

function KitchenPinLogin({ onLogin }: { onLogin: (user: PublicUser) => void }) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(value: string) {
    if (value.length !== 4 || busy) return;
    setBusy(true);
    setError("");
    try {
      const session = await loginPin(value);
      if (!["COCINA", "ADMIN"].includes(session.user.rol.codigo)) {
        setError("Ingresa con el PIN de Cocina o Administración.");
        setPin("");
        return;
      }
      setToken(session.token);
      onLogin(session.user);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "PIN incorrecto.");
      setPin("");
    } finally {
      setBusy(false);
    }
  }

  function addDigit(value: string) {
    const updated = `${pin}${value}`.slice(0, 4);
    setPin(updated);
    if (updated.length === 4) void submit(updated);
  }

  return (
    <main className="kds-login-page">
      <section className="kds-login-card">
        <img src="/logo-la-red.jpeg" alt="Marisquería La Red" />
        <p className="eyebrow">KDS · Cocina</p>
        <h1>Iniciar turno de cocina</h1>
        <p className="muted">Ingresa el PIN de Cocina o de Administración.</p>
        <div className="pin-status" aria-live="polite">
          {Array.from({ length: 4 }, (_, index) => <span className={index < pin.length ? "pin-dot filled" : "pin-dot"} key={index} />)}
        </div>
        <div className="pin-grid">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9", "back", "0", "clear"].map((item) => (
            <button type="button" className="pin-key" key={item} disabled={busy} onClick={() => {
              if (item === "back") setPin((current) => current.slice(0, -1));
              else if (item === "clear") setPin("");
              else addDigit(item);
            }}>{item === "back" ? "⌫" : item === "clear" ? "C" : item}</button>
          ))}
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="button button-primary full-width" disabled={busy || pin.length !== 4} onClick={() => void submit(pin)}>
          <LogIn size={19} /> Ingresar a Cocina
        </button>
      </section>
    </main>
  );
}

export function CocinaPage() {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [rounds, setRounds] = useState<KitchenRound[]>([]);
  const [summary, setSummary] = useState<SummaryLine[]>([]);
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [notice, setNotice] = useState("");
  const [started, setStarted] = useState(false);
  const [connected, setConnected] = useState(false);
  const [showReconnect, setShowReconnect] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [showAvailability, setShowAvailability] = useState(false);
  const [availabilitySearch, setAvailabilitySearch] = useState("");
  const [now, setNow] = useState(Date.now());
  const [busyRoundId, setBusyRoundId] = useState<number>();
  const [printJob, setPrintJob] = useState<PrintJob>();
  const [showMobileQr, setShowMobileQr] = useState(false);
  const audioContext = useRef<AudioContext | null>(null);
  const reconnectTimer = useRef<number | undefined>(undefined);
  const wakeLock = useRef<{ release: () => Promise<void> } | undefined>(undefined);

  const loadRounds = useCallback(async () => {
    try {
      const [active, totals] = await Promise.all([
        api<KitchenRound[]>("/api/kds/rounds/active"),
        api<SummaryLine[]>("/api/kds/summary"),
      ]);
      setRounds(active);
      setSummary(totals);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudieron cargar las comandas.");
    }
  }, []);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setChecking(false);
      return;
    }
    api<{ user: PublicUser }>("/api/auth/me")
      .then(({ user: current }) => {
        if (["COCINA", "ADMIN"].includes(current.rol.codigo)) setUser(current);
        else setToken(null);
      })
      .catch(() => setToken(null))
      .finally(() => setChecking(false));
  }, []);

  useEffect(() => {
    if (!user) return;
    void loadRounds();
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    let socket: ReturnType<typeof connectRealtime>;
    try {
      socket = connectRealtime();
      socket.on("connect", () => {
        setConnected(true);
        setShowReconnect(false);
        if (reconnectTimer.current) window.clearTimeout(reconnectTimer.current);
      });
      const disconnected = () => {
        setConnected(false);
        if (reconnectTimer.current) window.clearTimeout(reconnectTimer.current);
        reconnectTimer.current = window.setTimeout(() => setShowReconnect(true), 5000);
      };
      socket.on("disconnect", disconnected);
      socket.on("connect_error", disconnected);
      socket.on("kds:new-round", (round: KitchenRound) => {
        if (started) playTone("new");
        setNotice(`Nueva comanda · Ronda #${round.nroRonda}.`);
        void loadRounds();
      });
      socket.on("kds:round-modified", () => {
        if (started) playTone("alert");
        setNotice("Pedido modificado: revisa el detalle Antes → Después.");
        void loadRounds();
      });
      socket.on("kds:item-cancelled", () => {
        if (started) playTone("alert");
        setNotice("Se anuló un ítem de una ronda activa.");
        void loadRounds();
      });
      socket.on("kds:table-moved", (event: { mesa?: string }) => {
        setNotice(`Orden movida${event.mesa ? ` a ${event.mesa}` : ""}.`);
        void loadRounds();
      });
      socket.on("catalog:availability-changed", (product: { id: number; disponibleHoy: boolean }) => {
        setProducts((current) => current.map((item) => item.id === product.id
          ? { ...item, disponibleHoy: product.disponibleHoy }
          : item));
      });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo conectar con Caja.");
      return () => window.clearInterval(timer);
    }
    return () => {
      window.clearInterval(timer);
      if (reconnectTimer.current) window.clearTimeout(reconnectTimer.current);
      socket.disconnect();
    };
  }, [user, loadRounds, started]);

  useEffect(() => () => {
    void wakeLock.current?.release();
    audioContext.current?.close();
  }, []);

  function playTone(kind: "new" | "alert" | "ready") {
    const context = audioContext.current;
    if (!context || context.state !== "running") return;
    const frequencies = kind === "alert" ? [440, 330, 440] : kind === "ready" ? [660] : [660, 880];
    frequencies.forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.16, context.currentTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.18);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(context.currentTime + index * 0.17);
      oscillator.stop(context.currentTime + index * 0.17 + 0.2);
    });
  }

  async function startShift() {
    try {
      const context = new AudioContext();
      audioContext.current = context;
      await context.resume();
      const wakeLockApi = navigator as WakeLockNavigator;
      if (wakeLockApi.wakeLock) {
        try {
          wakeLock.current = await wakeLockApi.wakeLock.request("screen");
        } catch {
          setNotice("El navegador no permitió mantener la pantalla activa. Activa «Mantener pantalla activa al cargar» en el teléfono.");
        }
      } else {
        setNotice("Activa «Mantener pantalla activa al cargar» en el navegador del Redmi Note para evitar que se apague la pantalla.");
      }
      setStarted(true);
      playTone("new");
      if ("vibrate" in navigator) navigator.vibrate([200, 100, 200]);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo activar el audio del dispositivo.");
    }
  }

  async function updateRound(round: KitchenRound) {
    if (busyRoundId) return;
    const nextState = round.estadoKds === "PENDIENTE"
      ? "EN_PREPARACION"
      : round.estadoKds === "EN_PREPARACION"
        ? "LISTO"
        : round.estadoKds === "LISTO"
          ? "ENTREGADO"
          : null;
    if (!nextState) return;
    setBusyRoundId(round.id);
    try {
      await api(`/api/kds/rounds/${round.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ estadoKds: nextState, version: round.orden.version }),
      });
      if (nextState === "LISTO" && "vibrate" in navigator) navigator.vibrate([100, 80, 100]);
      await loadRounds();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo actualizar el estado de la ronda.");
      await loadRounds();
    } finally {
      setBusyRoundId(undefined);
    }
  }

  async function toggleAvailability(product: CatalogProduct) {
    try {
      const updated = await api<{ id: number; disponibleHoy: boolean }>(`/api/products/${product.id}/availability`, {
        method: "PATCH",
        body: JSON.stringify({ disponibleHoy: !product.disponibleHoy }),
      });
      setProducts((current) => current.map((item) => item.id === updated.id
        ? { ...item, disponibleHoy: updated.disponibleHoy }
        : item));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo cambiar la disponibilidad.");
    }
  }

  async function openAvailability() {
    setShowAvailability((current) => !current);
    if (!products.length) {
      try {
        setProducts(await api<CatalogProduct[]>("/api/products"));
      } catch (error) {
        setNotice(error instanceof Error ? error.message : "No se pudo cargar la carta.");
      }
    }
  }

  function printRound(round: KitchenRound) {
    const order = round.orden;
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

  if (checking) return <div className="loading-screen">Verificando acceso de Cocina…</div>;
  if (!user) return <KitchenPinLogin onLogin={setUser} />;

  const visibleProducts = products.filter((product) => (
    `${product.nombre} ${product.nombreCorto} ${product.sku}`.toLocaleLowerCase().includes(availabilitySearch.toLocaleLowerCase())
  ));

  return (
    <main className="kds-page">
      {showReconnect && !connected && <div className="kds-reconnect-banner">Reconectando con Caja…</div>}
      <header className="kds-header">
        <div className="kds-brand"><img src="/logo-la-red.jpeg" alt="" /><div><p className="eyebrow">KDS · Wi-Fi local</p><h1>Cocina</h1></div></div>
        <div className="button-row">
          <span className={`kds-connection ${connected ? "connected" : "disconnected"}`}>{connected ? "Conectado" : "Sin conexión"}</span>
          <button className="button button-quiet" onClick={() => setShowMobileQr(true)} aria-label="Mostrar código QR para celular"><QrCode size={18} /> QR Celular</button>
          <button className="button button-quiet" onClick={() => void loadRounds()} aria-label="Actualizar comandas"><RefreshCw size={18} /></button>
          <button className="button button-quiet" onClick={() => setShowSummary((current) => !current)}><ListFilter size={18} /> Resumen ({summary.reduce((total, item) => total + item.cantidad, 0)})</button>
          <button className="button button-secondary" onClick={() => void openAvailability()}><CircleOff size={18} /> Agotado Hoy (86)</button>
        </div>
      </header>

      {!started && (
        <section className="kds-shift-prompt">
          <div><Volume2 size={26} /><div><h2>Inicia el turno para activar las alertas</h2><p>El navegador necesita un toque para habilitar timbre, vibración y pantalla activa.</p></div></div>
          <button className="button button-primary" onClick={() => void startShift()}><Coffee size={19} /> Iniciar Turno Cocina (Activar Timbre y Pantalla Activa)</button>
        </section>
      )}
      {notice && <p className="notice" role="status">{notice}</p>}

      {showSummary && (
        <section className="kds-summary-panel">
          <div className="panel-heading"><div><p className="eyebrow">Pendientes + en preparación</p><h2>Resumen (Total Platos)</h2></div><button className="button button-quiet" onClick={() => setShowSummary(false)}>Cerrar</button></div>
          {summary.length ? <div className="kds-summary-list">{summary.map((line) => <div key={line.nombre}><strong>{line.cantidad}×</strong><span>{line.nombre}</span></div>)}</div> : <p className="muted">No hay platos pendientes ni en preparación.</p>}
        </section>
      )}

      {showAvailability && (
        <section className="kds-availability-panel">
          <div className="panel-heading"><div><p className="eyebrow">Carta en tiempo real</p><h2>Agotado Hoy (86)</h2></div><button className="button button-quiet" onClick={() => setShowAvailability(false)}>Cerrar</button></div>
          <label className="pos-search"><SearchIcon /> <input value={availabilitySearch} onChange={(event) => setAvailabilitySearch(event.target.value)} placeholder="Buscar plato" /></label>
          <div className="kds-availability-list">
            {visibleProducts.map((product) => (
              <button className={`availability-chip ${product.disponibleHoy ? "available" : "unavailable"}`} key={product.id} onClick={() => void toggleAvailability(product)}>
                {product.disponibleHoy ? <Check size={17} /> : <CircleOff size={17} />}{product.nombreCorto}
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="kds-round-list">
        {!rounds.length && <p className="empty-state">No hay comandas activas. Caja aparecerá aquí al enviar una ronda.</p>}
        {rounds.map((round) => {
          const age = elapsedMinutes(round.enviadoAt, now);
          const timerClass = age < 15 ? "timer-green" : age <= 25 ? "timer-amber" : "timer-red";
          const place = round.orden.tipo === "MESA"
            ? `${round.orden.mesaPrincipal?.codigo ?? "Mesa"} · ${round.orden.mesaPrincipal?.piso.nombre ?? ""}`
            : round.orden.tipo === "PARA_LLEVAR" ? "PARA LLEVAR" : "DELIVERY";
          return (
            <article key={round.id} className={`kds-round-card ${round.estadoKds.toLowerCase()} ${round.alertaModificado ? "has-modification" : ""}`}>
              {round.alertaModificado && <div className="kds-modified-banner">PEDIDO MODIFICADO · revisa Antes → Después</div>}
              <header className="kds-round-header">
                <div><strong>{place}</strong><span>Ronda #{round.nroRonda} · {new Date(round.enviadoAt).toLocaleTimeString("es-PE", { hour: "2-digit", minute: "2-digit" })}</span><small>Mozo: {round.orden.usuario.nombre}</small></div>
                <div className="kds-round-time"><Clock3 size={18} /><strong className={timerClass}>{age} min</strong></div>
              </header>
              <div className="kds-dish-list">
                {round.detalles.map((item) => (
                  <div key={item.id} className={`kds-dish ${item.estadoItem === "ANULADO" ? "cancelled" : ""}`}>
                    <strong className="kds-quantity">{item.cantidad}×</strong>
                    <div className="kds-dish-detail">
                      <strong>{itemName(item)}</strong>
                      {item.estadoItem === "MODIFICADO" && beforeName(item) && <p className="kds-before-after"><del>{beforeName(item)}</del><span>→</span><b>{itemName(item)}</b></p>}
                      {modifiersText(item.modificadoresJson) && <p className="kds-modifier">{modifiersText(item.modificadoresJson)}</p>}
                      {item.notaCocina && <p className="kds-kitchen-note">{item.notaCocina}</p>}
                      {item.estadoItem === "ANULADO" && <span className="kds-cancelled-label">ANULADO</span>}
                    </div>
                  </div>
                ))}
              </div>
              <footer className="kds-round-actions">
                <span className={`kds-status-label ${round.estadoKds.toLowerCase()}`}>{round.estadoKds.replace("_", " ")}</span>
                <button className="button button-secondary" onClick={() => printRound(round)}><Printer size={18} /> Imprimir Comanda</button>
                {round.estadoKds === "PENDIENTE" && <button className="button button-primary" disabled={busyRoundId === round.id} onClick={() => void updateRound(round)}>EMPEZAR</button>}
                {round.estadoKds === "EN_PREPARACION" && <button className="button button-success" disabled={busyRoundId === round.id} onClick={() => void updateRound(round)}><Check size={18} /> MARCAR LISTO</button>}
                {round.estadoKds === "LISTO" && <button className="button button-quiet" disabled={busyRoundId === round.id} onClick={() => void updateRound(round)}><Check size={18} /> DESPACHAR</button>}
              </footer>
            </article>
          );
        })}
      </section>
      {printJob && <PrintableComanda job={printJob} />}
      {showMobileQr && <MobileAccessQrModal defaultTarget="cocina" onClose={() => setShowMobileQr(false)} />}
      {!started && connected && <span className="sr-only">Timbre pendiente de habilitar</span>}
    </main>
  );
}

function SearchIcon() {
  return <span aria-hidden="true">⌕</span>;
}
