import { useEffect, useState } from "react";
import { ArrowRight, Map, Package, QrCode, ShoppingCart, Users, Wallet } from "lucide-react";
import { api } from "../api.js";
import type { PageId } from "../components/Shell.js";
import { MobileAccessQrModal } from "../components/MobileAccessQrModal.js";
import type { PublicUser } from "@lared/shared";

type Props = { user: PublicUser; onPage: (page: PageId) => void };
type Summary = {
  nombreComercial: string;
  onboardingCompleto: boolean;
  products: number;
  categories: number;
  floors: number;
};

export function HomePage({ user, onPage }: Props) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [step, setStep] = useState(0);
  const [notice, setNotice] = useState("");
  const [showMobileQr, setShowMobileQr] = useState(false);

  async function load() {
    try {
      const [organization, products, categories, sites] = await Promise.all([
        api<{ nombreComercial: string; onboardingCompleto: boolean }>("/api/organization"),
        api<unknown[]>("/api/products"),
        api<unknown[]>("/api/categories"),
        api<Array<{ pisos: unknown[] }>>("/api/sedes"),
      ]);
      setSummary({
        nombreComercial: organization.nombreComercial,
        onboardingCompleto: organization.onboardingCompleto,
        products: products.length,
        categories: categories.length,
        floors: sites.reduce((total, site) => total + site.pisos.length, 0),
      });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo cargar el resumen.");
    }
  }

  useEffect(() => { void load(); }, []);

  async function finishSetup() {
    const adminPassword = window.prompt("Ingresa la contraseña del administrador para completar la configuración.");
    if (!adminPassword) return;
    try {
      await api("/api/organization", {
        method: "PATCH",
        body: JSON.stringify({ onboardingCompleto: true, adminPassword }),
      });
      setNotice("Configuración inicial completada.");
      await load();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo guardar la configuración.");
    }
  }

  const cards = [
    { title: "POS y pedidos", detail: "Salón, rondas y comandas", icon: ShoppingCart, page: "pos" as const, permission: "orders:view" },
    { title: "Cocina (KDS)", detail: "Comandas activas y preparación", icon: Package, page: "kds" as const, permission: "kds:view" },
    { title: "Carta y disponibilidad", detail: `${summary?.products ?? "—"} productos · ${summary?.categories ?? "—"} categorías`, icon: Package, page: "catalog" as const, permission: "catalog:view" },
    { title: "Salón y distribución", detail: `${summary?.floors ?? "—"} pisos configurados`, icon: Map, page: "floors" as const, permission: "floor:view" },
    { title: "Equipo", detail: user.rol.nombre, icon: Users, page: "users" as const, permission: "users:manage" },
    { title: "Caja y reportes", detail: "Turnos, inventario, ventas", icon: Wallet, page: "operations" as const, permission: "cash:manage" },
  ];

  return (
    <div className="page-stack">
      <section className="welcome-panel welcome-panel-split">
        <div>
          <p className="eyebrow">Panel de {user.rol.nombre}</p>
          <h1>Hola, {user.nombre}</h1>
        </div>
        <button
          type="button"
          className="button button-primary"
          onClick={() => setShowMobileQr(true)}
        >
          <QrCode size={19} /> Abrir App / Cocina en Celular (QR)
        </button>
      </section>

      {user.rol.codigo === "COCINA" && user.permisos.includes("kds:view") && (
        <button className="button button-primary full-width" onClick={() => onPage("kds")}>
          Abrir Comandas de Cocina (KDS)
        </button>
      )}

      {summary && !summary.onboardingCompleto && user.permisos.includes("organization:manage") && (
        <section className="setup-card">
          <div className="panel-heading">
            <div><p className="eyebrow">Asistente inicial · Paso {step + 1} de 4</p><h2>Deja La Red lista para operar</h2></div>
            <div className="step-dots">{[0, 1, 2, 3].map((item) => <span key={item} className={item <= step ? "step-dot active" : "step-dot"} />)}</div>
          </div>
          {step === 0 && <p>Confirma los datos comerciales y de contacto en configuración.</p>}
          {step === 1 && <p>Revisa las mesas del 1.er Piso y Mezanine; puedes moverlas, cambiar su tamaño y guardar.</p>}
          {step === 2 && <p>Verifica la carta: el catálogo actual tiene {summary.products} productos y {summary.categories} categorías. También puedes importar CSV.</p>}
          {step === 3 && <p>Hay usuarios iniciales con PIN protegido mediante hash. Confirma la lista de usuarios antes de finalizar.</p>}
          <div className="button-row">
            {step > 0 && <button className="button button-quiet" onClick={() => setStep((value) => value - 1)}>Anterior</button>}
            {step === 0 && user.permisos.includes("organization:manage") && <button className="button button-secondary" onClick={() => onPage("settings")}>Revisar datos</button>}
            {step === 1 && user.permisos.includes("floor:view") && <button className="button button-secondary" onClick={() => onPage("floors")}>Abrir editor de salón</button>}
            {step === 2 && user.permisos.includes("catalog:view") && <button className="button button-secondary" onClick={() => onPage("catalog")}>Revisar carta</button>}
            {step === 3 && user.permisos.includes("users:manage") && <button className="button button-secondary" onClick={() => onPage("users")}>Revisar usuarios</button>}
            {step < 3
              ? <button className="button button-primary" onClick={() => setStep((value) => value + 1)}>Continuar <ArrowRight size={17} /></button>
              : <button className="button button-primary" onClick={() => void finishSetup()}>Finalizar configuración</button>}
          </div>
        </section>
      )}

      {notice && <p className="notice" role="status">{notice}</p>}
      <section className="quick-grid">
        {cards.filter((card) => user.permisos.includes(card.permission)).map(({ title, detail, icon: Icon, page }) => (
          <button className="quick-card" key={page} onClick={() => onPage(page)}>
            <span className="quick-icon"><Icon size={22} /></span>
            <span><strong>{title}</strong><small>{detail}</small></span>
            <ArrowRight className="quick-arrow" size={19} />
          </button>
        ))}
      </section>
      <p className="muted small-text">Gestiona el salón, los pedidos y la carta desde La Red.</p>
      {showMobileQr && (
        <MobileAccessQrModal
          defaultTarget={user.rol.codigo === "COCINA" ? "cocina" : "app"}
          onClose={() => setShowMobileQr(false)}
        />
      )}
    </div>
  );
}
