import { useState } from "react";
import { Delete, X } from "lucide-react";
import { api } from "../api.js";

type AuthorizedResult = {
  supervisorId: number;
  supervisorNombre: string;
  pin: string;
  motivo: string;
};

type Props = {
  onClose: () => void;
  onAuthorized?: (result: AuthorizedResult) => void;
  onSubmitPin?: (data: { pin: string; motivo: string }) => Promise<void>;
};

export function SupervisorPinModal({ onClose, onAuthorized, onSubmitPin }: Props) {
  const [pin, setPin] = useState("");
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function verify(pinToUse = pin) {
    if (pinToUse.length !== 4 || !motivo.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      if (onSubmitPin) {
        await onSubmitPin({ pin: pinToUse, motivo: motivo.trim() });
        return;
      }
      const result = await api<{
        authorized: boolean;
        supervisorId: number;
        supervisorNombre: string;
      }>("/api/auth/verify-supervisor-pin", {
        method: "POST",
        body: JSON.stringify({ pin: pinToUse, motivo: motivo.trim() }),
      });
      onAuthorized?.({
        supervisorId: result.supervisorId,
        supervisorNombre: result.supervisorNombre,
        pin: pinToUse,
        motivo: motivo.trim(),
      });
    } catch (reason) {
      setPin("");
      setError(reason instanceof Error ? reason.message : "No se pudo validar el PIN.");
    } finally {
      setBusy(false);
    }
  }

  function pressKey(item: string) {
    if (busy) return;
    if (item === "back") {
      setPin((current) => current.slice(0, -1));
      return;
    }
    if (item === "clear") {
      setPin("");
      return;
    }
    const next = `${pin}${item}`.slice(0, 4);
    setPin(next);
    if (next.length === 4 && motivo.trim()) {
      void verify(next);
    }
  }

  return (
    <div className="modal-backdrop supervisor-backdrop" role="presentation">
      <section className="modal-card supervisor-modal" role="dialog" aria-modal="true" aria-labelledby="supervisor-title">
        <div className="panel-heading">
          <div><p className="eyebrow">Autorización in situ</p><h2 id="supervisor-title">PIN de administrador</h2></div>
          <button type="button" className="icon-button" aria-label="Cerrar autorización" onClick={onClose}><X size={20} /></button>
        </div>
        <label className="form-stack">
          Motivo obligatorio
          <textarea
            autoFocus
            value={motivo}
            onChange={(event) => setMotivo(event.target.value)}
            rows={2}
            maxLength={500}
            placeholder="Indica el motivo de la autorización…"
          />
        </label>
        <label className="form-stack">
          PIN de 4 dígitos
          <input
            type="password"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={4}
            placeholder="••••"
            value={pin}
            onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 4))}
          />
        </label>
        <div className="pin-grid supervisor-pin-grid" aria-label="Teclado numérico de supervisor">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9", "back", "0", "clear"].map((item) => (
            <button
              type="button"
              className="pin-key"
              key={item}
              disabled={busy}
              onClick={() => pressKey(item)}
            >
              {item === "back" ? <Delete size={20} /> : item === "clear" ? "C" : item}
            </button>
          ))}
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="button-row">
          <button type="button" className="button button-quiet" onClick={onClose}>Cancelar</button>
          <button
            type="button"
            className="button button-primary"
            disabled={busy || pin.length !== 4 || !motivo.trim()}
            onClick={() => void verify()}
          >
            {busy ? "Verificando…" : "Autorizar"}
          </button>
        </div>
      </section>
    </div>
  );
}
