import { useEffect, useMemo, useState } from "react";
import { ChefHat, Check, Copy, QrCode, Smartphone, Wifi, X } from "lucide-react";
import QRCode from "qrcode";
import { api } from "../api.js";

type NetworkInfo = {
  ip: string;
  port: number;
  webPort?: number;
  appUrl?: string;
  kdsUrl: string;
};

export function MobileAccessQrModal({
  defaultTarget = "app",
  onClose,
}: {
  defaultTarget?: "app" | "cocina";
  onClose: () => void;
}) {
  const [target, setTarget] = useState<"app" | "cocina">(defaultTarget);
  const [info, setInfo] = useState<NetworkInfo | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    api<NetworkInfo>("/api/network/info")
      .then(setInfo)
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "No se pudo detectar la red Wi-Fi local.");
      });
  }, []);

  const resolvedUrls = useMemo(() => {
    if (!info) return null;
    const browserPort = window.location.port;
    const effectivePort = browserPort ? Number(browserPort) : (info.webPort ?? info.port);
    const base = `http://${info.ip}:${effectivePort}`;
    return {
      ip: info.ip,
      port: effectivePort,
      appUrl: base,
      kdsUrl: `${base}/cocina`,
    };
  }, [info]);

  const activeUrl = target === "cocina" ? resolvedUrls?.kdsUrl ?? "" : resolvedUrls?.appUrl ?? "";

  useEffect(() => {
    if (!activeUrl) return;
    setError("");
    QRCode.toDataURL(activeUrl, {
      width: 320,
      margin: 2,
      errorCorrectionLevel: "M",
      color: { dark: "#0C3359", light: "#FFFFFF" },
    })
      .then(setQrDataUrl)
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "No se pudo generar el código QR.");
      });
  }, [activeUrl]);

  async function copyLink() {
    if (!activeUrl) return;
    try {
      await navigator.clipboard.writeText(activeUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="modal-backdrop mobile-qr-backdrop" role="presentation" onClick={onClose}>
      <section
        className="modal-card mobile-qr-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="mobile-qr-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="panel-heading">
          <div>
            <p className="eyebrow"><Wifi size={14} style={{ display: "inline", verticalAlign: "-2px" }} /> Red local Wi-Fi · Sin internet</p>
            <h2 id="mobile-qr-title">Abrir en Celular o Tablet</h2>
          </div>
          <button type="button" className="icon-button" aria-label="Cerrar código QR" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <div className="mobile-qr-tabs" role="tablist" aria-label="Destino del código QR">
          <button
            type="button"
            role="tab"
            aria-selected={target === "app"}
            className={`mobile-qr-tab ${target === "app" ? "active" : ""}`}
            onClick={() => { setTarget("app"); setCopied(false); }}
          >
            <Smartphone size={20} />
            <div>
              <strong>App General (POS / Salón)</strong>
              <small>Mozos, Caja o Administración</small>
            </div>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={target === "cocina"}
            className={`mobile-qr-tab ${target === "cocina" ? "active" : ""}`}
            onClick={() => { setTarget("cocina"); setCopied(false); }}
          >
            <ChefHat size={20} />
            <div>
              <strong>Cocina (KDS Directo)</strong>
              <small>Pantalla de comandas y timbre</small>
            </div>
          </button>
        </div>

        {error ? (
          <p className="form-error" role="alert">{error}</p>
        ) : (
          <div className="mobile-qr-stage">
            {qrDataUrl ? (
              <div className="mobile-qr-frame">
                <img src={qrDataUrl} alt={`Código QR para abrir ${target === "cocina" ? "Cocina KDS" : "POS La Red"}`} />
              </div>
            ) : (
              <div className="mobile-qr-placeholder">
                <QrCode size={42} />
                <span>Generando QR…</span>
              </div>
            )}
            <div className="mobile-qr-meta">
              <span className="badge">
                {target === "cocina" ? "Destino: Pantalla Cocina (/cocina)" : "Destino: App Completa POS"}
              </span>
              <code className="mobile-qr-url">{activeUrl || "Detectando IP local…"}</code>
              <p className="muted small-text">
                Conecta el celular a la <strong>misma red Wi-Fi</strong> de Caja y apunta la cámara directamente al código QR.
              </p>
            </div>
          </div>
        )}

        <div className="button-row mobile-qr-actions">
          {activeUrl && (
            <button type="button" className="button button-secondary" onClick={() => void copyLink()}>
              {copied ? <Check size={18} /> : <Copy size={18} />}
              {copied ? "Enlace copiado" : "Copiar enlace"}
            </button>
          )}
          <button type="button" className="button button-primary" onClick={onClose}>
            Listo, cerrar
          </button>
        </div>
      </section>
    </div>
  );
}
