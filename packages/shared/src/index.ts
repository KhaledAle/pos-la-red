export * from "./permissions.js";

export type PublicUser = {
  id: number;
  nombre: string;
  username: string;
  rol: { id: number; codigo: string; nombre: string };
  permisos: string[];
};
