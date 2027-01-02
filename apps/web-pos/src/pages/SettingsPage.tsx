import { useEffect, useRef, useState } from "react";
import { Check, CircleOff, Eye, ImageUp, Pencil, Plus, QrCode, Trash2, X } from "lucide-react";
import type { PublicUser } from "@lared/shared";
import { api } from "../api.js";
import { SupervisorPinModal } from "../components/SupervisorPinModal.js";
import type { PaymentMethodConfig } from "../features/pos/types.js";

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

type ReferenceMode = "NONE" | "OPTIONAL" | "REQUIRED";
type PaymentMethodForm = {
  id?: number;
  nombre: string;
  codigo: string;
  titular: string;
  numeroDetalle: string;
  referenceMode: ReferenceMode;
  activo: boolean;
  esEfectivo: boolean;
  esSistema: boolean;
  qrUrl: string | null;
};

const blankPaymentForm: PaymentMethodForm = {
  nombre: "",
  codigo: "",
  titular: "",
  numeroDetalle: "",
  referenceMode: "OPTIONAL",
  activo: true,
  esEfectivo: false,
  esSistema: false,
  qrUrl: null,
};

const ALLOWED_QR_TYPES = ["image/png", "image/jpeg", "image/webp"];
const MAX_QR_FILE_SIZE = 2_000_000;

function toReferenceMode(item: PaymentMethodConfig): ReferenceMode {
  if (item.esEfectivo) return "NONE";
  if (item.requiereReferencia) return "REQUIRED";
  if (item.sugiereReferencia) return "OPTIONAL";
  return "NONE";
}

function fromReferenceMode(mode: ReferenceMode) {
  return {
    requiereReferencia: mode === "REQUIRED",
    sugiereReferencia: mode === "OPTIONAL" || mode === "REQUIRED",
  };
}

export function SettingsPage({ user }: { user: PublicUser }) {
  const canManage = user.permisos.includes("organization:manage");
  const [organization, setOrganization] = useState(initial);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodConfig[]>([]);
  const [pmForm, setPmForm] = useState<PaymentMethodForm>();
  const [pendingQrFile, setPendingQrFile] = useState<File | null>(null);
  const [pendingQrPreview, setPendingQrPreview] = useState<string | null>(null);
  const [previewQrMethod, setPreviewQrMethod] = useState<PaymentMethodConfig>();
  const [pmBusy, setPmBusy] = useState(false);
  const [pmError, setPmError] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [notice, setNotice] = useState("");
  const [showSupervisor, setShowSupervisor] = useState(false);
  const [authorizedSupervisor, setAuthorizedSupervisor] = useState("");
  const [unlocked, setUnlocked] = useState(false);
  const [passwordDialog, setPasswordDialog] = useState(false);
  const [adminPassword, setAdminPassword] = useState("");
  const [saving, setSaving] = useState(false);

  async function loadPaymentMethods() {
    const methods = await api<PaymentMethodConfig[]>("/api/payment-methods?includeInactive=true");
    setPaymentMethods(methods);
  }

  useEffect(() => {
    Promise.all([
      api<Organization>("/api/organization").then(setOrganization),
      loadPaymentMethods(),
    ]).catch((error: unknown) => setNotice(error instanceof Error ? error.message : "No se pudo cargar la configuración."));
  }, []);

  useEffect(() => () => {
    if (pendingQrPreview) URL.revokeObjectURL(pendingQrPreview);
  }, [pendingQrPreview]);

  function clearPendingQr() {
    if (pendingQrPreview) URL.revokeObjectURL(pendingQrPreview);
    setPendingQrFile(null);
    setPendingQrPreview(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function openNewPaymentMethod() {
    clearPendingQr();
    setPmError("");
    setPmForm({ ...blankPaymentForm });
  }

  function openEditPaymentMethod(method: PaymentMethodConfig) {
    clearPendingQr();
    setPmError("");
    setPmForm({
      id: method.id,
      nombre: method.nombre,
      codigo: method.codigo,
      titular: method.titular ?? "",
      numeroDetalle: method.numeroDetalle ?? "",
      referenceMode: toReferenceMode(method),
      activo: method.activo,
      esEfectivo: method.esEfectivo,
      esSistema: method.esSistema,
      qrUrl: method.qrUrl,
    });
  }

  function handleSelectQrFile(event: React.ChangeEvent<HTMLInputElement>) {
    setPmError("");
    const file = event.target.files?.[0];
    if (!file) return;
    if (!ALLOWED_QR_TYPES.includes(file.type)) {
      setPmError("Formato no permitido. Selecciona una imagen PNG, JPG o WEBP.");
      event.target.value = "";
      return;
    }
    if (file.size > MAX_QR_FILE_SIZE) {
      setPmError("La imagen supera los 2 MB permitidos.");
      event.target.value = "";
      return;
    }
    if (pendingQrPreview) URL.revokeObjectURL(pendingQrPreview);
    setPendingQrFile(file);
    setPendingQrPreview(URL.createObjectURL(file));
  }

  async function savePaymentMethod(event: React.FormEvent) {
    event.preventDefault();
    if (!pmForm) return;
    setPmBusy(true);
    setPmError("");
    try {
      const refFlags = pmForm.esEfectivo
        ? { requiereReferencia: false, sugiereReferencia: false }
        : fromReferenceMode(pmForm.referenceMode);
      let saved: PaymentMethodConfig;
      if (pmForm.id) {
        saved = await api<PaymentMethodConfig>(`/api/payment-methods/${pmForm.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            nombre: pmForm.nombre.trim(),
            titular: pmForm.titular.trim() || null,
            numeroDetalle: pmForm.numeroDetalle.trim() || null,
            activo: pmForm.esEfectivo ? true : pmForm.activo,
            ...refFlags,
          }),
        });
      } else {
        saved = await api<PaymentMethodConfig>("/api/payment-methods", {
          method: "POST",
          body: JSON.stringify({
            nombre: pmForm.nombre.trim(),
            ...(pmForm.codigo.trim() ? { codigo: pmForm.codigo.trim() } : {}),
            titular: pmForm.titular.trim() || null,
            numeroDetalle: pmForm.numeroDetalle.trim() || null,
            activo: pmForm.activo,
            ...refFlags,
          }),
        });
      }

      if (pendingQrFile && !saved.esEfectivo) {
        const formData = new FormData();
        formData.append("file", pendingQrFile);
        saved = await api<PaymentMethodConfig>(`/api/payment-methods/${saved.id}/qr`, {
          method: "POST",
          body: formData,
        });
      }

      await loadPaymentMethods();
      clearPendingQr();
      setPmForm(undefined);
      setNotice(`Forma de pago «${saved.nombre}» guardada correctamente.`);
    } catch (error) {
      setPmError(error instanceof Error ? error.message : "No se pudo guardar la forma de pago.");
    } finally {
      setPmBusy(false);
    }
  }

  async function removePaymentQr() {
    if (!pmForm?.id) {
      clearPendingQr();
      return;
    }
    setPmBusy(true);
    setPmError("");
    try {
      const updated = await api<PaymentMethodConfig>(`/api/payment-methods/${pmForm.id}/qr`, {
        method: "DELETE",
      });
      clearPendingQr();
      setPmForm((current) => current ? { ...current, qrUrl: updated.qrUrl } : undefined);
      await loadPaymentMethods();
      setNotice(`Imagen QR eliminada de «${updated.nombre}».`);
    } catch (error) {
      setPmError(error instanceof Error ? error.message : "No se pudo eliminar la imagen QR.");
    } finally {
      setPmBusy(false);
    }
  }

  async function togglePaymentMethodActive(method: PaymentMethodConfig) {
    if (method.esEfectivo) return;
    setPmBusy(true);
    try {
      const updated = await api<PaymentMethodConfig>(`/api/payment-methods/${method.id}`, {
        method: "PATCH",
        body: JSON.stringify({ activo: !method.activo }),
      });
      setPaymentMethods((current) => current.map((item) => item.id === updated.id ? updated : item));
      setNotice(`Forma de pago «${updated.nombre}» ${updated.activo ? "activada" : "desactivada"}.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo actualizar el estado.");
    } finally {
      setPmBusy(false);
    }
  }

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
      <div className="page-heading">
        <div>
          <p className="eyebrow">Datos comerciales y caja</p>
          <h1>Configuración</h1>
          <p className="muted">Formas de pago con código QR (Yape / Plin / otros), datos del local y seguridad.</p>
        </div>
      </div>

      <section className="panel" aria-labelledby="payment-methods-heading">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">Cobro rápido en caja · Offline</p>
            <h2 id="payment-methods-heading">Formas de pago y códigos QR</h2>
          </div>
          {canManage && (
            <button type="button" className="button button-primary" onClick={openNewPaymentMethod}>
              <Plus size={18} /> Añadir forma de pago
            </button>
          )}
        </div>
        <p className="muted">
          Configura las formas de pago disponibles en el modal de cobro y sube la imagen QR de <strong>Yape</strong>, <strong>Plin</strong> u otras billeteras digitales para mostrarla en pantalla con el monto exacto.
        </p>

        <div className="pm-admin-grid">
          {paymentMethods.map((method) => (
            <article key={method.id} className={`pm-admin-card ${!method.activo ? "is-inactive" : ""}`}>
              <div className="pm-admin-top">
                <div>
                  <div className="pm-admin-badges">
                    <span className={`status-pill ${method.activo ? "status-on" : "status-off"}`}>
                      {method.activo ? "Activo" : "Inactivo"}
                    </span>
                    <small className="pm-code-tag">{method.codigo}</small>
                    {method.qrUrl && <span className="badge pm-qr-badge"><QrCode size={13} /> Con QR</span>}
                  </div>
                  <h3>{method.nombre}</h3>
                </div>
                {method.qrUrl && (
                  <button
                    type="button"
                    className="pm-qr-thumb-btn"
                    title={`Ver QR de ${method.nombre}`}
                    onClick={() => setPreviewQrMethod(method)}
                  >
                    <img src={method.qrUrl} alt={`QR ${method.nombre}`} />
                  </button>
                )}
              </div>

              <div className="pm-admin-details">
                {method.esEfectivo ? (
                  <small>Cálculo automático de efectivo recibido, billetes rápidos y vuelto.</small>
                ) : (
                  <>
                    <small><strong>Titular:</strong> {method.titular || "—"}</small>
                    <small><strong>Número / detalle:</strong> {method.numeroDetalle || "—"}</small>
                    <small>
                      <strong>Operación:</strong>{" "}
                      {method.requiereReferencia
                        ? "Obligatoria al cobrar"
                        : method.sugiereReferencia
                          ? "Opcional / sugerida"
                          : "No solicita"}
                    </small>
                  </>
                )}
              </div>

              {canManage && (
                <div className="button-row pm-admin-actions">
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => openEditPaymentMethod(method)}
                  >
                    <Pencil size={16} /> {method.esEfectivo ? "Editar" : "Configurar / QR"}
                  </button>
                  {method.qrUrl && (
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Ver QR de ${method.nombre}`}
                      onClick={() => setPreviewQrMethod(method)}
                    >
                      <Eye size={18} />
                    </button>
                  )}
                  {!method.esEfectivo && (
                    <button
                      type="button"
                      className={`button ${method.activo ? "button-quiet" : "button-success"}`}
                      disabled={pmBusy}
                      onClick={() => void togglePaymentMethodActive(method)}
                    >
                      {method.activo ? <CircleOff size={16} /> : <Check size={16} />}
                      {method.activo ? "Desactivar" : "Activar"}
                    </button>
                  )}
                </div>
              )}
            </article>
          ))}
        </div>
      </section>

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

      {pmForm && (
        <div className="modal-backdrop" role="presentation">
          <section className="modal-card pm-editor-modal" role="dialog" aria-modal="true" aria-labelledby="pm-editor-title">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">{pmForm.id ? `Código: ${pmForm.codigo}` : "Nueva forma de pago"}</p>
                <h2 id="pm-editor-title">{pmForm.id ? `Configurar ${pmForm.nombre}` : "Añadir forma de pago"}</h2>
              </div>
              <button type="button" className="icon-button" aria-label="Cerrar" onClick={() => { clearPendingQr(); setPmForm(undefined); }}>
                <X size={20} />
              </button>
            </div>

            <form className="form-stack" onSubmit={(event) => void savePaymentMethod(event)}>
              <div className="form-grid">
                <label className={pmForm.id ? "span-two" : ""}>
                  Nombre visible en Caja
                  <input
                    required
                    maxLength={80}
                    placeholder="Ej. Yape, Plin, Izipay QR"
                    value={pmForm.nombre}
                    onChange={(event) => setPmForm({ ...pmForm, nombre: event.target.value })}
                  />
                </label>
                {!pmForm.id && (
                  <label>
                    Código interno (opcional)
                    <input
                      maxLength={32}
                      placeholder="Auto (ej. IZIPAY_QR)"
                      value={pmForm.codigo}
                      onChange={(event) => setPmForm({ ...pmForm, codigo: event.target.value.toUpperCase() })}
                    />
                  </label>
                )}
              </div>

              {!pmForm.esEfectivo && (
                <>
                  <div className="form-grid">
                    <label>
                      Titular (debajo del QR)
                      <input
                        maxLength={140}
                        placeholder="Ej. Marisquería La Red / Jesús Janampa"
                        value={pmForm.titular}
                        onChange={(event) => setPmForm({ ...pmForm, titular: event.target.value })}
                      />
                    </label>
                    <label>
                      Número / detalle
                      <input
                        maxLength={120}
                        placeholder="Ej. 936 335 981"
                        value={pmForm.numeroDetalle}
                        onChange={(event) => setPmForm({ ...pmForm, numeroDetalle: event.target.value })}
                      />
                    </label>
                  </div>

                  <label>
                    Código de operación o referencia al cobrar
                    <select
                      value={pmForm.referenceMode}
                      onChange={(event) => setPmForm({ ...pmForm, referenceMode: event.target.value as ReferenceMode })}
                    >
                      <option value="OPTIONAL">Opcional / sugerir campo de operación</option>
                      <option value="REQUIRED">Obligatorio exigir N.° de operación</option>
                      <option value="NONE">No mostrar campo de operación</option>
                    </select>
                  </label>

                  <div className="pm-qr-upload-box">
                    <div className="pm-qr-upload-info">
                      <strong>Imagen de código QR (PNG, JPG o WEBP · máx. 2 MB)</strong>
                      <small className="muted">
                        Se guarda localmente sin internet y se mostrará en grande con el monto exacto al cobrar.
                      </small>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="sr-only"
                        id="pm-qr-file-input"
                        onChange={handleSelectQrFile}
                      />
                      <div className="button-row">
                        <label htmlFor="pm-qr-file-input" className="button button-secondary">
                          <ImageUp size={18} />
                          {pendingQrPreview || pmForm.qrUrl ? "Reemplazar imagen QR" : "Subir imagen QR"}
                        </label>
                        {(pendingQrPreview || pmForm.qrUrl) && (
                          <button
                            type="button"
                            className="button button-danger"
                            disabled={pmBusy}
                            onClick={() => void removePaymentQr()}
                          >
                            <Trash2 size={16} /> Eliminar QR
                          </button>
                        )}
                      </div>
                    </div>

                    {(pendingQrPreview || pmForm.qrUrl) && (
                      <div className="pm-qr-preview-card">
                        <img src={pendingQrPreview ?? pmForm.qrUrl!} alt={`Vista previa QR ${pmForm.nombre}`} />
                        <small>{pendingQrFile ? pendingQrFile.name : "QR actual"}</small>
                      </div>
                    )}
                  </div>

                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={pmForm.activo}
                      onChange={(event) => setPmForm({ ...pmForm, activo: event.target.checked })}
                    />
                    Disponible para cobrar en Caja
                  </label>
                </>
              )}

              {pmError && <p className="form-error" role="alert">{pmError}</p>}

              <div className="button-row">
                <button
                  type="button"
                  className="button button-quiet"
                  disabled={pmBusy}
                  onClick={() => { clearPendingQr(); setPmForm(undefined); }}
                >
                  Cancelar
                </button>
                <button type="submit" className="button button-primary" disabled={pmBusy || !pmForm.nombre.trim()}>
                  {pmBusy ? "Guardando…" : "Guardar forma de pago"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {previewQrMethod && previewQrMethod.qrUrl && (
        <div className="modal-backdrop" role="presentation" onClick={() => setPreviewQrMethod(undefined)}>
          <section
            className="modal-card payment-qr-display-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="preview-qr-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="panel-heading">
              <div>
                <p className="eyebrow">Vista previa de mostrador</p>
                <h2 id="preview-qr-title">Pago con {previewQrMethod.nombre}</h2>
              </div>
              <button type="button" className="icon-button" aria-label="Cerrar vista previa" onClick={() => setPreviewQrMethod(undefined)}>
                <X size={20} />
              </button>
            </div>
            <div className="payment-qr-hero">
              <div className="payment-qr-image-frame">
                <img src={previewQrMethod.qrUrl} alt={`Código QR de ${previewQrMethod.nombre}`} />
              </div>
              {previewQrMethod.titular && <strong className="payment-qr-holder">{previewQrMethod.titular}</strong>}
              {previewQrMethod.numeroDetalle && <span className="payment-qr-number">{previewQrMethod.numeroDetalle}</span>}
            </div>
            <button type="button" className="button button-primary full-width" onClick={() => setPreviewQrMethod(undefined)}>
              Cerrar vista previa
            </button>
          </section>
        </div>
      )}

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
