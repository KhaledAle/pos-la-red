import bcrypt from "bcryptjs";
import type { FastifyInstance } from "fastify";
import { permissionKeys } from "@lared/shared";
import { z } from "zod";

const usernameSchema = z.string().trim().min(3).max(64).regex(/^[a-zA-Z0-9._-]+$/);
const pinSchema = z.string().regex(/^\d{4}$/, "El PIN debe tener exactamente 4 dígitos.");
const createUserSchema = z.object({
  nombre: z.string().trim().min(2).max(120),
  username: usernameSchema,
  password: z.string().min(6).max(128),
  pin: pinSchema,
  rolId: z.number().int().positive(),
  activo: z.boolean().optional(),
});
const patchUserSchema = createUserSchema.partial().extend({
  password: z.string().min(6).max(128).optional(),
  pin: pinSchema.optional(),
});
const idSchema = z.coerce.number().int().positive();
const permissionsSchema = z.object({
  permissions: z.array(z.enum(permissionKeys)),
});

const safeUserSelect = {
  id: true,
  nombre: true,
  username: true,
  rol: { select: { id: true, codigo: true, nombre: true } },
  activo: true,
  createdAt: true,
} as const;

export async function registerUserRoutes(app: FastifyInstance) {
  app.get("/api/users", {
    preHandler: [app.authenticate, app.authorize("users:manage")],
  }, async () => app.prisma.usuario.findMany({
    select: safeUserSelect,
    orderBy: { nombre: "asc" },
  }));

  app.post("/api/users", {
    preHandler: [app.authenticate, app.authorize("users:manage")],
  }, async (request, reply) => {
    const body = createUserSchema.parse(request.body);
    const role = await app.prisma.rol.findUnique({ where: { id: body.rolId } });
    if (!role) return reply.code(400).send({ message: "El rol seleccionado no existe." });
    const user = await app.prisma.usuario.create({
      data: {
        nombre: body.nombre,
        username: body.username,
        passwordHash: await bcrypt.hash(body.password, 12),
        pinHash: await bcrypt.hash(body.pin, 12),
        rolId: role.id,
        activo: body.activo ?? true,
      },
      select: safeUserSelect,
    });
    return reply.code(201).send(user);
  });

  app.patch("/api/users/:id", {
    preHandler: [app.authenticate, app.authorize("users:manage")],
  }, async (request, reply) => {
    const id = idSchema.parse((request.params as { id: string }).id);
    const body = patchUserSchema.parse(request.body);
    if (!Object.keys(body).length) return reply.code(400).send({ message: "No hay cambios para guardar." });
    if (id === request.currentUser?.id && body.activo === false) {
      return reply.code(400).send({ message: "No puedes desactivar tu propio usuario." });
    }
    const data: {
      nombre?: string;
      username?: string;
      rolId?: number;
      activo?: boolean;
      passwordHash?: string;
      pinHash?: string;
    } = {};
    if (body.nombre !== undefined) data.nombre = body.nombre;
    if (body.username !== undefined) data.username = body.username;
    if (body.rolId !== undefined) {
      const role = await app.prisma.rol.findUnique({ where: { id: body.rolId } });
      if (!role) return reply.code(400).send({ message: "El rol seleccionado no existe." });
      data.rolId = role.id;
    }
    if (body.activo !== undefined) data.activo = body.activo;
    if (body.password) data.passwordHash = await bcrypt.hash(body.password, 12);
    if (body.pin) data.pinHash = await bcrypt.hash(body.pin, 12);
    const user = await app.prisma.usuario.update({
      where: { id },
      data,
      select: safeUserSelect,
    });
    return user;
  });

  app.patch("/api/users/:id/status", {
    preHandler: [app.authenticate, app.authorize("users:manage")],
  }, async (request, reply) => {
    const id = idSchema.parse((request.params as { id: string }).id);
    const { activo } = z.object({ activo: z.boolean() }).parse(request.body);
    if (id === request.currentUser?.id && !activo) {
      return reply.code(400).send({ message: "No puedes desactivar tu propio usuario." });
    }
    return app.prisma.usuario.update({
      where: { id },
      data: { activo },
      select: safeUserSelect,
    });
  });

  app.get("/api/roles", {
    preHandler: [app.authenticate, app.authorize("roles:manage")],
  }, async () => app.prisma.rol.findMany({
    include: {
      permisos: { include: { permiso: { select: { id: true, clave: true, modulo: true, descripcion: true } } } },
    },
    orderBy: { id: "asc" },
  }).then((roles) => roles.map((role) => ({
    id: role.id,
    codigo: role.codigo,
    nombre: role.nombre,
    activoF1: role.activoF1,
    permissions: role.permisos.map(({ permiso }) => permiso.clave),
  }))));

  app.patch("/api/roles/:id/permissions", {
    preHandler: [app.authenticate, app.authorize("roles:manage")],
  }, async (request, reply) => {
    const id = idSchema.parse((request.params as { id: string }).id);
    const { permissions } = permissionsSchema.parse(request.body);
    const role = await app.prisma.rol.findUnique({ where: { id } });
    if (!role) return reply.code(404).send({ message: "Rol no encontrado." });
    if (
      role.codigo === "ADMIN"
      && (!permissions.includes("users:manage") || !permissions.includes("roles:manage"))
    ) {
      return reply.code(400).send({
        message: "El rol ADMIN debe conservar la administración de usuarios y permisos.",
      });
    }
    const permissionRecords = await app.prisma.permiso.findMany({
      where: { clave: { in: permissions } },
    });
    await app.prisma.$transaction([
      app.prisma.rolPermiso.deleteMany({ where: { rolId: id } }),
      ...(permissionRecords.length
        ? [app.prisma.rolPermiso.createMany({
          data: permissionRecords.map((permission) => ({
            rolId: id,
            permisoId: permission.id,
          })),
        })]
        : []),
    ]);
    return reply.send({ id, permissions: permissionRecords.map(({ clave }) => clave) });
  });
}
