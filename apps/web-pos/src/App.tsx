import { useEffect, useState } from "react";
import type { PublicUser } from "@lared/shared";
import { api, getToken, setToken } from "./api.js";
import { AuthScreen } from "./components/AuthScreen.js";
import { Shell, type PageId } from "./components/Shell.js";
import { PinLoginModal } from "./components/PinLoginModal.js";
import { CatalogPage } from "./pages/CatalogPage.js";
import { FloorsPage } from "./pages/FloorsPage.js";
import { HomePage } from "./pages/HomePage.js";
import { RolesPage } from "./pages/RolesPage.js";
import { SettingsPage } from "./pages/SettingsPage.js";
import { UsersPage } from "./pages/UsersPage.js";
import { PosPage } from "./features/pos/PosPage.js";
import { OperationsPage } from "./pages/OperationsPage.js";
import { CocinaPage } from "./features/pos/CocinaPage.js";
import { useThemeStore } from "./stores/themeStore.js";

export function App() {
  const isKitchenPath = window.location.pathname.replace(/\/+$/, "") === "/cocina";
  const [user, setUser] = useState<PublicUser | null>(null);
  const [page, setPage] = useState<PageId>("home");
  const [checking, setChecking] = useState(true);
  const [startupError, setStartupError] = useState("");
  const [switchPinOpen, setSwitchPinOpen] = useState(false);
  const theme = useThemeStore((state) => state.theme);
  const toggleTheme = useThemeStore((state) => state.toggle);

  useEffect(() => {
    if (!getToken()) {
      setChecking(false);
      return;
    }
    api<{ user: PublicUser }>("/api/auth/me")
      .then(({ user: current }) => {
        setUser(current);
        if (current.rol.codigo === "COCINA") setPage("kds");
        else if (["MOZO_CAJERO", "MOZO", "CAJERO"].includes(current.rol.codigo)) setPage("pos");
      })
      .catch(() => {
        setToken(null);
        setStartupError("La sesión anterior venció. Ingresa de nuevo.");
      })
      .finally(() => setChecking(false));
  }, []);

  if (isKitchenPath) return <CocinaPage />;

  function signOut() {
    setToken(null);
    setUser(null);
    setPage("home");
  }

  function selectUser(nextUser: PublicUser) {
    setUser(nextUser);
    if (nextUser.rol.codigo === "COCINA") setPage("kds");
    else if (["MOZO_CAJERO", "MOZO", "CAJERO"].includes(nextUser.rol.codigo)) setPage("pos");
    else setPage("home");
  }

  if (checking) return <div className="loading-screen">Conectando con La Red…</div>;
  if (!user) return <><AuthScreen onLogin={selectUser} />{startupError && <p className="startup-error" role="status">{startupError}</p>}</>;

  const pageContent = {
    home: <HomePage user={user} onPage={setPage} />,
    floors: <FloorsPage user={user} />,
    catalog: <CatalogPage user={user} />,
    users: <UsersPage user={user} />,
    roles: <RolesPage />,
    settings: <SettingsPage user={user} />,
    operations: <OperationsPage user={user} />,
    pos: <PosPage user={user} onOpenCash={() => setPage("operations")} />,
    kds: <CocinaPage />,
  }[page];

  return (
    <Shell
      user={user}
      page={page}
      theme={theme}
      onPage={setPage}
      onTheme={toggleTheme}
      onSwitchPin={() => setSwitchPinOpen(true)}
      onLogout={signOut}
    >
      {pageContent}
      {switchPinOpen && <PinLoginModal onClose={() => setSwitchPinOpen(false)} onLogin={(nextUser) => { selectUser(nextUser); setSwitchPinOpen(false); }} />}
    </Shell>
  );
}
