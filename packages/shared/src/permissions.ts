export const permissionKeys = [
  "dashboard:view",
  "floor:view",
  "floor:manage",
  "catalog:view",
  "catalog:manage",
  "catalog:availability",
  "users:manage",
  "roles:manage",
  "organization:manage",
] as const;

export type PermissionKey = (typeof permissionKeys)[number];

export const rolePermissionDefaults: Record<string, PermissionKey[]> = {
  ADMIN: [...permissionKeys],
  MOZO_CAJERO: [
    "dashboard:view",
    "floor:view",
    "catalog:view",
    "catalog:availability",
  ],
  COCINA: ["dashboard:view", "catalog:view", "catalog:availability"],
  MOZO: ["dashboard:view", "floor:view", "catalog:view"],
  CAJERO: ["dashboard:view", "floor:view", "catalog:view"],
};

export const permissionDescriptions: Record<PermissionKey, string> = {
  "dashboard:view": "Ver inicio",
  "floor:view": "Ver salón y mesas",
  "floor:manage": "Administrar sedes, pisos y distribución",
  "catalog:view": "Ver carta y productos",
  "catalog:manage": "Administrar precios, categorías y productos",
  "catalog:availability": "Cambiar disponibilidad diaria",
  "users:manage": "Administrar usuarios",
  "roles:manage": "Administrar permisos de roles",
  "organization:manage": "Administrar configuración de organización",
};
