import { useEffect, useState } from "react";
import type { PermissionKey } from "@lared/shared";
import { permissionDescriptions, permissionKeys } from "@lared/shared";
import { api } from "../api.js";

type RoleRecord = {
  id: number; codigo: string; nombre: string; activoF1: boolean; permissions: string[];
};

export function RolesPage() {
  const [roles, setRoles] = useState<RoleRecord[]>([]);
  const [notice, setNotice] = useState("");

  async function load() {
    try {
      setRoles(await api<RoleRecord[]>("/api/roles"));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudieron cargar los roles.");
    }
  }
  useEffect(() => { void load(); }, []);

  async function save(role: RoleRecord, permissions: PermissionKey[]) {
    try {
      await api(`/api/roles/${role.id}/permissions`, {
        method: "PATCH",
        body: JSON.stringify({ permissions }),
      });
      setNotice(`Permisos de ${role.nombre} guardados.`);
      await load();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudieron guardar los permisos.");
    }
  }

  return (
    <div className="page-stack">
      <div className="page-heading"><div><p className="eyebrow">Seguridad · RBAC</p><h1>Roles y permisos</h1><p className="muted">Los roles de Mozo y Cajero quedan preparados para la siguiente fase.</p></div></div>
      {roles.map((role) => <RoleEditor key={role.id} role={role} onSave={save} />)}
      {notice && <p className="notice" role="status">{notice}</p>}
    </div>
  );
}

function RoleEditor({ role, onSave }: {
  role: RoleRecord;
  onSave: (role: RoleRecord, permissions: PermissionKey[]) => Promise<void>;
}) {
  const [selected, setSelected] = useState<PermissionKey[]>(
    role.permissions.filter((permission): permission is PermissionKey => permissionKeys.includes(permission as PermissionKey)),
  );

  return (
    <section className="panel role-panel">
      <div className="panel-heading"><div><p className="eyebrow">{role.codigo}</p><h2>{role.nombre}</h2></div><span className="badge">{role.activoF1 ? "Activo en Fase 1" : "Preparado para Fase 2"}</span></div>
      <div className="permission-grid">
        {permissionKeys.map((key) => <label className="inline-check" key={key}>
          <input type="checkbox" checked={selected.includes(key)} onChange={(event) => setSelected((value) => event.target.checked ? [...value, key] : value.filter((item) => item !== key))} />
          {permissionDescriptions[key]}
        </label>)}
      </div>
      <button className="button button-secondary" onClick={() => void onSave(role, selected)}>Guardar permisos</button>
    </section>
  );
}
