import { useState } from "react";
import { ArrowLeft, Delete, LockKeyhole, LogIn } from "lucide-react";
import { login, loginPin, setToken, type Session } from "../api.js";

type Props = { onLogin: (user: Session["user"]) => void };

export function AuthScreen({ onLogin }: Props) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [pinMode, setPinMode] = useState(false);
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function acceptSession(session: Session) {
    setToken(session.token);
    onLogin(session.user);
    setError("");
    setPin("");
  }

  async function submitPassword(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await acceptSession(await login(username, password));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo iniciar sesión.");
    } finally {
      setBusy(false);
    }
  }

  async function submitPin(value: string) {
    if (value.length !== 4 || busy) return;
    setBusy(true);
    setError("");
    try {
      await acceptSession(await loginPin(value));
      setPinMode(false);
    } catch (reason) {
      setPin("");
      setError(reason instanceof Error ? reason.message : "PIN incorrecto.");
    } finally {
      setBusy(false);
    }
  }

  function addDigit(digit: string) {
    const value = `${pin}${digit}`.slice(0, 4);
    setPin(value);
    if (value.length === 4) void submitPin(value);
  }

  return (
    <main className="auth-page">
      <section className="auth-card">
        <img className="auth-logo" src="/logo-la-red.jpeg" alt="Marisquería La Red" />
        <p className="eyebrow">Sistema de punto de venta</p>
        <h1>Bienvenido a La Red</h1>
        <p className="muted">Ingresa para continuar con la operación del restaurante.</p>

        {!pinMode ? (
          <form className="form-stack" onSubmit={submitPassword}>
            <label>
              Usuario
              <input autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} required />
            </label>
            <label>
              Contraseña
              <input type={showPassword ? "text" : "password"} autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
            </label>
            <label className="checkbox-row">
              <input type="checkbox" checked={showPassword} onChange={(event) => setShowPassword(event.target.checked)} />
              Ver contraseña
            </label>
            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="button button-primary full-width" type="submit" disabled={busy}>
              <LogIn size={19} /> {busy ? "Ingresando…" : "Ingresar"}
            </button>
            <button className="button button-quiet full-width" type="button" onClick={() => { setPinMode(true); setError(""); }}>
              <LockKeyhole size={18} /> Cambio rápido por PIN
            </button>
          </form>
        ) : (
          <div className="form-stack pin-screen">
            <div className="pin-status" aria-live="polite">
              {Array.from({ length: 4 }, (_, index) => (
                <span className={index < pin.length ? "pin-dot filled" : "pin-dot"} key={index} />
              ))}
            </div>
            <div className="pin-grid" aria-label="Teclado numérico">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9", "back", "0", "clear"].map((item) => (
                <button
                  className="pin-key"
                  key={item}
                  type="button"
                  disabled={busy}
                  aria-label={item === "back" ? "Borrar último dígito" : item === "clear" ? "Limpiar PIN" : item}
                  onClick={() => {
                    if (item === "back") setPin((value) => value.slice(0, -1));
                    else if (item === "clear") setPin("");
                    else addDigit(item);
                  }}
                >
                  {item === "back" ? <Delete size={22} /> : item === "clear" ? "C" : item}
                </button>
              ))}
            </div>
            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="button button-quiet full-width" type="button" onClick={() => { setPinMode(false); setPin(""); setError(""); }}>
              <ArrowLeft size={18} /> Volver al usuario y contraseña
            </button>
          </div>
        )}
        <p className="auth-footer">Operación local · Interfaz en español (Perú)</p>
      </section>
    </main>
  );
}
