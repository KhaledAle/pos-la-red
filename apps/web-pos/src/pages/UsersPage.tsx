import { useEffect, useState } from "react";
import { Pencil, UserPlus } from "lucide-react";
import type { PublicUser } from "@lared/shared";
import { api } from "../api.js";

type UserRecord = {
  id: number; nombre: string; username: string; activo: boolean;
  rol: { id: number; codigo: string; nombre: string };
};
type RoleRecord = {
  id: number; codigo: string; nombre: string; activoF1: boolean; permissions: string[];
};

export function UsersPage({ user }: { user: PublicUser }) {
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [roles, setRoles] = useState<RoleRecord[]>([]);
  const [form, setForm] = useState({ nombre: "", username: "", password: "", pin: "", rolId: 0 });
  const [editingId, setEditingId] = useState<number>();
  const [notice, setNotice] = useState("");

  async function load() {
    try {
      const [userResult, roleResult] = await Promise.all([
        api<UserRecord[]>("/api/users"),
        api<RoleRecord[]>("/api/roles"),
      ]);
      setUsers(userResult);
      setRoles(roleResult);
      setForm((value) => value.rolId || !roleResult[0] ? value : { ...value, rolId: roleResult[0].id });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo cargar el equipo.");
    }
  }
  useEffect(() => { void load(); }, []);

  function editUser(record: UserRecord) {
    setEditingId(record.id);
    setForm({ nombre: record.nombre, username: record.username, password: "", pin: "", rolId: record.rol.id });
  }

  async function saveUser(event: React.FormEvent) {
    event.preventDefault();
    try {
      const { password, pin, ...profile } = form;
      const body = editingId
        ? { ...profile, ...(password ? { password } : {}), ...(pin ? { pin } : {}) }
        : form;
      await api(editingId ? `/api/users/${editingId}` : "/api/users", {
        method: editingId ? "PATCH" : "POST",
        body: JSON.stringify(body),
      });
      setEditingId(undefined);
      setForm({ nombre: "", username: "", password: "", pin: "", rolId: roles[0]?.id ?? 0 });
      setNotice(editingId
        ? "Usuario actualizado. La nueva contraseña y el PIN, si se ingresaron, se almacenan hasheados."
        : "Usuario creado. La contraseña y el PIN se almacenan hasheados.");
      await load();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo crear el usuario.");
    }
  }

  async function toggleActive(record: UserRecord) {
    try {
      await api(`/api/users/${record.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ activo: !record.activo }),
      });
      setNotice(`Usuario ${record.activo ? "desactivado" : "activado"}.`);
      await load();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo cambiar el estado del usuario.");
    }
  }

  return (
    <div className="page-stack">
      <div className="page-heading"><div><p className="eyebrow">Seguridad · RBAC</p><h1>Usuarios</h1><p className="muted">Administra accesos, roles y PIN de cambio rápido.</p></div></div>
      <section className="panel">
        <div className="panel-heading"><div><p className="eyebrow">Acceso a la operación</p><h2>Personal registrado</h2></div><span className="badge">{users.length} cuentas</span></div>
        <div className="responsive-table"><table>
          <thead><tr><th>Nombre</th><th>Usuario</th><th>Rol</th><th>Estado</th><th>Acción</th></tr></thead>
          <tbody>{users.map((record) => <tr key={record.id}>
            <td>{record.nombre}{record.id === user.id && <small className="muted"> · tú</small>}</td>
            <td>{record.username}</td><td>{record.rol.nombre}</td>
            <td><span className={`status-pill ${record.activo ? "status-on" : "status-off"}`}>{record.activo ? "Activo" : "Inactivo"}</span></td>
            <td><div className="button-row"><button className="icon-button" aria-label={`Editar ${record.nombre}`} onClick={() => editUser(record)}><Pencil size={17} /></button><button className="button button-quiet" disabled={record.id === user.id} onClick={() => void toggleActive(record)}>{record.activo ? "Desactivar" : "Activar"}</button></div></td>
          </tr>)}</tbody>
        </table></div>
      </section>
      <section className="panel">
        <div className="panel-heading"><div><p className="eyebrow">{editingId ? "Edición segura" : "Alta segura"}</p><h2>{editingId ? "Editar usuario" : "Agregar usuario"}</h2></div><UserPlus size={22} /></div>
        <form className="form-grid" onSubmit={(event) => void saveUser(event)}>
          <label>Nombre completo<input required minLength={2} value={form.nombre} onChange={(event) => setForm({ ...form, nombre: event.target.value })} /></label>
          <label>Usuario<input required minLength={3} value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value })} /></label>
          <label>{editingId ? "Nueva contraseña (opcional)" : "Contraseña inicial"}<input type="password" minLength={6} required={!editingId} value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} /></label>
          <label>{editingId ? "Nuevo PIN (opcional)" : "PIN táctil (4 dígitos)"}<input inputMode="numeric" pattern={form.pin ? "[0-9]{4}" : editingId ? undefined : "[0-9]{4}"} maxLength={4} required={!editingId} value={form.pin} onChange={(event) => setForm({ ...form, pin: event.target.value.replace(/\D/g, "").slice(0, 4) })} /></label>
          <label>Rol<select required value={form.rolId} onChange={(event) => setForm({ ...form, rolId: Number(event.target.value) })}>{roles.map((role) => <option key={role.id} value={role.id}>{role.nombre}{role.activoF1 ? "" : " (Fase 2)"}</option>)}</select></label>
          <div className="form-actions"><div className="button-row">{editingId && <button className="button button-quiet" type="button" onClick={() => { setEditingId(undefined); setForm({ nombre: "", username: "", password: "", pin: "", rolId: roles[0]?.id ?? 0 }); }}>Cancelar</button>}<button className="button button-primary"><UserPlus size={18} /> {editingId ? "Guardar cambios" : "Crear usuario"}</button></div></div>
        </form>
      </section>
      {notice && <p className="notice" role="status">{notice}</p>}
    </div>
  );
}
