import { useState } from "react";
import { Delete, X } from "lucide-react";
import { loginPin, setToken, type Session } from "../api.js";

type Props = {
  onClose: () => void;
  onLogin: (user: Session["user"]) => void;
};

export function PinLoginModal({ onClose, onLogin }: Props) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(value: string) {
    if (value.length !== 4 || busy) return;
    setBusy(true);
    setError("");
    try {
      const session = await loginPin(value);
      setToken(session.token);
      onLogin(session.user);
    } catch (reason) {
      setPin("");
      setError(reason instanceof Error ? reason.message : "PIN incorrecto.");
    } finally {
      setBusy(false);
    }
  }

  function digit(value: string) {
    const updated = `${pin}${value}`.slice(0, 4);
    setPin(updated);
    if (updated.length === 4) void submit(updated);
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <section className="modal-card pin-modal" role="dialog" aria-modal="true" aria-labelledby="pin-change-title">
        <div className="panel-heading">
          <div><p className="eyebrow">Cambio rápido</p><h2 id="pin-change-title">Ingresa tu PIN</h2></div>
          <button className="icon-button" aria-label="Cerrar" onClick={onClose}><X size={20} /></button>
        </div>
        <div className="pin-status" aria-live="polite">
          {Array.from({ length: 4 }, (_, index) => <span className={index < pin.length ? "pin-dot filled" : "pin-dot"} key={index} />)}
        </div>
        <div className="pin-grid">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9", "back", "0", "clear"].map((item) => (
            <button className="pin-key" type="button" key={item} disabled={busy} onClick={() => {
              if (item === "back") setPin((value) => value.slice(0, -1));
              else if (item === "clear") setPin("");
              else digit(item);
            }}>
              {item === "back" ? <Delete size={22} /> : item === "clear" ? "C" : item}
            </button>
          ))}
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
      </section>
    </div>
  );
}
