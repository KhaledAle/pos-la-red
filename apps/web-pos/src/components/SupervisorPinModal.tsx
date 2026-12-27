import { useState } from "react";
import { api } from "../api.js";

type Props = {
  onClose: () => void;
  onAuthorized: (result: {
    supervisorId: number;
    supervisorNombre: string;
    pin: string;
    motivo: string;
  }) => void;
};

export function SupervisorPinModal({ onClose, onAuthorized }: Props) {
  const [pin, setPin] = useState("");
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function verify() {
    setBusy(true);
    setError("");
    try {
      const result = await api<{
        authorized: boolean;
        supervisorId: number;
        supervisorNombre: string;
      }>("/api/auth/verify-supervisor-pin", {
        method: "POST",
        body: JSON.stringify({ pin, motivo }),
      });
      onAuthorized({
        supervisorId: result.supervisorId,
        supervisorNombre: result.supervisorNombre,
        pin,
        motivo,
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo validar el PIN.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="supervisor-title">
        <div className="panel-heading">
          <div><p className="eyebrow">Autorización in situ</p><h2 id="supervisor-title">PIN de administrador</h2></div>
          <button className="button button-quiet" onClick={onClose}>Cerrar</button>
        </div>
        <p className="muted">El administrador autoriza la acción sin cerrar la sesión actual.</p>
        <label className="form-stack">
          Motivo obligatorio
          <textarea value={motivo} onChange={(event) => setMotivo(event.target.value)} rows={2} maxLength={500} />
        </label>
        <label className="form-stack">
          PIN de 4 dígitos
          <input inputMode="numeric" pattern="[0-9]*" maxLength={4} value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 4))} />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="button-row">
          <button className="button button-quiet" onClick={onClose}>Cancelar</button>
          <button className="button button-primary" disabled={busy || pin.length !== 4 || !motivo.trim()} onClick={() => void verify()}>
            {busy ? "Verificando…" : "Autorizar"}
          </button>
        </div>
      </section>
    </div>
  );
}
