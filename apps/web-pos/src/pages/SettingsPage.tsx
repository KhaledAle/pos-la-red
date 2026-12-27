import { useEffect, useState } from "react";
import type { PublicUser } from "@lared/shared";
import { api } from "../api.js";
import { SupervisorPinModal } from "../components/SupervisorPinModal.js";

type Organization = {
  nombreComercial: string; eslogan: string; titularAdmin: string;
  razonSocial: string | null; ruc: string | null; direccion: string;
  telefono: string; logoPath: string | null; pieTicket: string;
  nubefactUrl: string | null; onboardingCompleto: boolean;
  rutaBackupDrive: string;
};

const initial: Organization = {
  nombreComercial: "", eslogan: "", titularAdmin: "", razonSocial: null,
  ruc: null, direccion: "", telefono: "", logoPath: "/logo-la-red.jpeg",
  pieTicket: "", nubefactUrl: null, onboardingCompleto: false, rutaBackupDrive: "C:\\Backups_LaRed_Drive",
};

export function SettingsPage({ user }: { user: PublicUser }) {
  const [organization, setOrganization] = useState(initial);
  const [notice, setNotice] = useState("");
  const [showSupervisor, setShowSupervisor] = useState(false);
  const [authorizedSupervisor, setAuthorizedSupervisor] = useState("");
  const [unlocked, setUnlocked] = useState(false);
  const [passwordDialog, setPasswordDialog] = useState(false);
  const [adminPassword, setAdminPassword] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api<Organization>("/api/organization")
      .then(setOrganization)
      .catch((error: unknown) => setNotice(error instanceof Error ? error.message : "No se pudo cargar la organización."));
  }, []);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!unlocked) return;
    setPasswordDialog(true);
  }

  async function confirmSave(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      await api("/api/organization", {
        method: "PATCH",
        body: JSON.stringify({
          ...organization,
          adminPassword,
          razonSocial: organization.razonSocial || null,
          ruc: organization.ruc || null,
          logoPath: organization.logoPath || null,
          nubefactUrl: organization.nubefactUrl || null,
        }),
      });
      setNotice("Configuración guardada.");
      setPasswordDialog(false);
      setAdminPassword("");
      setUnlocked(false);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo guardar la configuración.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page-stack">
      <div className="page-heading"><div><p className="eyebrow">Datos comerciales</p><h1>Configuración</h1><p className="muted">Preferencias locales y estado de preparación de facturación.</p></div></div>
      <section className="panel">
        <div className="panel-heading"><div><p className="eyebrow">Organización</p><h2>Marisquería La Red</h2></div><img className="settings-logo" src="/logo-la-red.jpeg" alt="Logo de La Red" /></div>
        <form className="form-grid" onSubmit={(event) => void save(event)}>
          <label>Nombre comercial<input required disabled={!unlocked} value={organization.nombreComercial} onChange={(event) => setOrganization({ ...organization, nombreComercial: event.target.value })} /></label>
          <label>Eslogan<input disabled={!unlocked} value={organization.eslogan} onChange={(event) => setOrganization({ ...organization, eslogan: event.target.value })} /></label>
          <label>Titular administrador<input disabled={!unlocked} value={organization.titularAdmin} onChange={(event) => setOrganization({ ...organization, titularAdmin: event.target.value })} /></label>
          <label>Razón social<input disabled={!unlocked} value={organization.razonSocial ?? ""} onChange={(event) => setOrganization({ ...organization, razonSocial: event.target.value })} /></label>
          <label>RUC<input disabled={!unlocked} maxLength={11} value={organization.ruc ?? ""} onChange={(event) => setOrganization({ ...organization, ruc: event.target.value.replace(/\D/g, "") })} /></label>
          <label>Teléfono<input disabled={!unlocked} value={organization.telefono} onChange={(event) => setOrganization({ ...organization, telefono: event.target.value })} /></label>
          <label className="span-two">Dirección<input disabled={!unlocked} value={organization.direccion} onChange={(event) => setOrganization({ ...organization, direccion: event.target.value })} /></label>
          <label>Ruta del logo<input disabled={!unlocked} value={organization.logoPath ?? ""} onChange={(event) => setOrganization({ ...organization, logoPath: event.target.value })} /></label>
          <label>Pie de ticket<input disabled={!unlocked} value={organization.pieTicket} onChange={(event) => setOrganization({ ...organization, pieTicket: event.target.value })} /></label>
          <label className="span-two">URL NubeFact<input disabled={!unlocked} type="url" placeholder="Configuración reservada para una fase posterior" value={organization.nubefactUrl ?? ""} onChange={(event) => setOrganization({ ...organization, nubefactUrl: event.target.value })} /></label>
          <label className="span-two">Carpeta de backups<input disabled={!unlocked} value={organization.rutaBackupDrive} onChange={(event) => setOrganization({ ...organization, rutaBackupDrive: event.target.value })} /></label>
          <p className="muted span-two">La facturación electrónica permanece inactiva. No se almacenan tokens tributarios desde esta pantalla.</p>
          <div className="form-actions span-two">
            {!unlocked
              ? <button className="button button-secondary" type="button" disabled={user.rol.codigo !== "ADMIN"} onClick={() => setUnlocked(true)}>Desbloquear / Guardar con contraseña de administrador</button>
              : <><button className="button button-quiet" type="button" onClick={() => setUnlocked(false)}>Bloquear campos</button><button className="button button-primary">Guardar con contraseña de administrador</button></>}
          </div>
        </form>
      </section>
      <section className="panel">
        <div className="panel-heading"><div><p className="eyebrow">Seguridad de acciones sensibles</p><h2>Autorización de supervisor</h2></div></div>
        <p className="muted">Solicita PIN de un administrador activo y registra el motivo, sin cambiar al usuario que inició sesión ({user.nombre}).</p>
        <button className="button button-secondary" onClick={() => setShowSupervisor(true)}>Validar PIN de administrador</button>
        {authorizedSupervisor && <p className="success-panel">Autorizado por {authorizedSupervisor}.</p>}
      </section>
      {notice && <p className="notice" role="status">{notice}</p>}
      {passwordDialog && <div className="modal-backdrop">
        <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="organization-password-title">
          <div className="panel-heading"><div><p className="eyebrow">Verificación de identidad</p><h2 id="organization-password-title">Contraseña de administrador</h2></div></div>
          <form className="form-stack" onSubmit={(event) => void confirmSave(event)}>
            <label>Contraseña<input autoFocus type="password" autoComplete="current-password" value={adminPassword} onChange={(event) => setAdminPassword(event.target.value)} required /></label>
            <p className="muted small-text">Se requiere la contraseña de la cuenta ADMIN; el PIN no es válido para este cambio.</p>
            <div className="button-row"><button className="button button-quiet" type="button" disabled={saving} onClick={() => { setPasswordDialog(false); setAdminPassword(""); }}>Cancelar</button><button className="button button-primary" disabled={saving}>{saving ? "Guardando…" : "Confirmar y guardar"}</button></div>
          </form>
        </section>
      </div>}
      {showSupervisor && <SupervisorPinModal
        onClose={() => setShowSupervisor(false)}
        onAuthorized={({ supervisorNombre }) => {
          setAuthorizedSupervisor(supervisorNombre);
          setShowSupervisor(false);
        }}
      />}
    </div>
  );
}
