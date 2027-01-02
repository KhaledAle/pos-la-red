import { useState } from "react";
import {
  LayoutDashboard, Map, Moon, Package, Settings, Shield, Sun, Users, ShoppingCart,
  LogOut, PanelLeftClose, PanelLeftOpen, KeyRound, Wallet, ChefHat, QrCode, type LucideIcon,
} from "lucide-react";
import type { PublicUser } from "@lared/shared";
import { MobileAccessQrModal } from "./MobileAccessQrModal.js";

export type PageId = "home" | "pos" | "floors" | "catalog" | "kds" | "users" | "roles" | "settings" | "operations";

const navigation: Array<{ id: PageId; label: string; icon: LucideIcon; permission?: string }> = [
  { id: "home", label: "Inicio", icon: LayoutDashboard, permission: "dashboard:view" },
  { id: "pos", label: "POS y pedidos", icon: ShoppingCart, permission: "orders:view" },
  { id: "floors", label: "Salón y mesas", icon: Map, permission: "floor:view" },
  { id: "catalog", label: "Carta y disponibilidad", icon: Package, permission: "catalog:view" },
  { id: "kds", label: "Cocina (KDS)", icon: ChefHat, permission: "kds:view" },
  { id: "users", label: "Usuarios", icon: Users, permission: "users:manage" },
  { id: "roles", label: "Roles y permisos", icon: Shield, permission: "roles:manage" },
  { id: "settings", label: "Configuración", icon: Settings, permission: "organization:manage" },
  { id: "operations", label: "Caja y reportes", icon: Wallet },
];

type Props = {
  user: PublicUser;
  page: PageId;
  theme: "light" | "dark";
  onPage: (page: PageId) => void;
  onTheme: () => void;
  onSwitchPin: () => void;
  onLogout: () => void;
  children: React.ReactNode;
};

export function Shell({ user, page, theme, onPage, onTheme, onSwitchPin, onLogout, children }: Props) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileQrOpen, setMobileQrOpen] = useState(false);
  const items = navigation.filter((item) => item.id === "operations"
    ? ["cash:manage", "inventory:manage", "suppliers:manage", "reports:view", "backups:manage"].some((permission) => user.permisos.includes(permission))
    : user.permisos.includes(item.permission ?? ""));

  return (
    <div className={`app-layout ${collapsed ? "sidebar-collapsed" : ""}`}>
      <aside className="sidebar">
        <div className="brand-row">
          <img src="/logo-la-red.jpeg" alt="Marisquería La Red" />
          <button className="icon-button collapse-button" aria-label={collapsed ? "Expandir menú" : "Contraer menú"} onClick={() => setCollapsed((value) => !value)}>
            {collapsed ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} />}
          </button>
        </div>
        <nav className="side-nav" aria-label="Navegación principal">
          {items.map(({ id, label, icon: Icon }) => (
            <button key={id} aria-label={label} className={`nav-item ${page === id ? "active" : ""}`} onClick={() => onPage(id)} title={collapsed ? label : undefined}>
              <Icon size={20} /><span>{label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <button className="nav-item" aria-label={theme === "light" ? "Activar modo noche" : "Activar modo día"} onClick={onTheme} title={theme === "light" ? "Activar modo noche" : "Activar modo día"}>
            {theme === "light" ? <Moon size={20} /> : <Sun size={20} />}<span>{theme === "light" ? "Modo noche" : "Modo día"}</span>
          </button>
          <div className="profile-block">
            <div className="avatar">{user.nombre.slice(0, 1).toUpperCase()}</div>
            {!collapsed && <div className="profile-text"><strong>{user.nombre}</strong><small>{user.rol.nombre}</small></div>}
          </div>
          <button className="nav-item" aria-label="Cambiar por PIN" onClick={onSwitchPin}><KeyRound size={20} /><span>Cambiar por PIN</span></button>
          <button className="nav-item logout-item" aria-label="Cerrar sesión" onClick={onLogout}><LogOut size={20} /><span>Cerrar sesión</span></button>
        </div>
      </aside>
      <main className="main-content">
        <header className="topbar">
          <div><p className="eyebrow">Restaurant - Marisquería</p><strong>La Red · Huancayo</strong></div>
          <div className="topbar-actions">
            <button
              type="button"
              className="button button-secondary topbar-qr-btn"
              onClick={() => setMobileQrOpen(true)}
              aria-label="Abrir código QR para conectar celular o cocina"
            >
              <QrCode size={18} />
              <span>Conectar Celular (QR)</span>
            </button>
            <div className="topbar-user"><span>{user.rol.nombre}</span><div className="avatar small">{user.nombre.slice(0, 1).toUpperCase()}</div></div>
          </div>
        </header>
        <div className="page-content">{children}</div>
      </main>
      {mobileQrOpen && (
        <MobileAccessQrModal
          defaultTarget={page === "kds" || user.rol.codigo === "COCINA" ? "cocina" : "app"}
          onClose={() => setMobileQrOpen(false)}
        />
      )}
    </div>
  );
}
