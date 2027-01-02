import bcrypt from "bcryptjs";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";

const loginSchema = z.object({
  username: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(256),
});
const pinSchema = z.object({ pin: z.string().regex(/^\d{4}$/) });

function authUser(user: {
  id: number;
  nombre: string;
  username: string;
  rol: {
    id: number;
    codigo: string;
    nombre: string;
    permisos: Array<{ permiso: { clave: string } }>;
  };
}) {
  return {
    id: user.id,
    nombre: user.nombre,
    username: user.username,
    rol: { id: user.rol.id, codigo: user.rol.codigo, nombre: user.rol.nombre },
    permisos: user.rol.permisos.map(({ permiso }) => permiso.clave),
  };
}

async function createSession(app: FastifyInstance, user: Parameters<typeof authUser>[0]) {
  const profile = authUser(user);
  const token = app.jwt.sign({ sub: user.id });
  return { token, user: profile };
}

async function findPinUser(request: FastifyRequest, pin: string, adminOnly = false) {
  const users = await request.server.prisma.usuario.findMany({
    where: {
      activo: true,
      rol: {
        activoF1: true,
        ...(adminOnly ? { codigo: "ADMIN" } : {}),
      },
    },
    include: {
      rol: { include: { permisos: { include: { permiso: true } } } },
    },
  });
  for (const user of users) {
    if (await bcrypt.compare(pin, user.pinHash)) return user;
  }
  return null;
}

export async function registerAuthRoutes(app: FastifyInstance) {
  app.post("/api/auth/login", {
    config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
  }, async (request, reply) => {
    const body = loginSchema.parse(request.body);
    const user = await app.prisma.usuario.findUnique({
      where: { username: body.username },
      include: { rol: { include: { permisos: { include: { permiso: true } } } } },
    });
    if (!user?.activo || !user.rol.activoF1 || !(await bcrypt.compare(body.password, user.passwordHash))) {
      return reply.code(401).send({ message: "Usuario o contraseña incorrectos." });
    }
    return createSession(app, user);
  });

  app.post("/api/auth/login-pin", {
    config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
  }, async (request, reply) => {
    const { pin } = pinSchema.parse(request.body);
    const user = await findPinUser(request, pin);
    if (!user) return reply.code(401).send({ message: "PIN incorrecto." });
    return createSession(app, user);
  });

  app.get("/api/auth/me", { preHandler: app.authenticate }, async (request) => ({
    user: request.currentUser,
  }));

  app.post("/api/auth/verify-supervisor-pin", {
    preHandler: app.authenticate,
    config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
  }, async (request, reply) => {
    const body = pinSchema.extend({ motivo: z.string().trim().min(1).max(500) }).parse(request.body);
    const supervisor = await findPinUser(request, body.pin, true);
    if (!supervisor) {
      return reply.code(403).send({ authorized: false, message: "PIN de administrador inválido." });
    }
    const operator = request.currentUser;
    if (!operator) return reply.code(401).send({ message: "Autenticación requerida." });
    await app.prisma.auditoriaEvento.create({
      data: {
        usuarioId: operator.id,
        supervisorId: supervisor.id,
        accion: "VERIFICAR_PIN_SUPERVISOR",
        entidad: "AUTORIZACION",
        motivo: body.motivo,
      },
    });
    return {
      authorized: true,
      supervisorId: supervisor.id,
      supervisorNombre: supervisor.nombre,
    };
  });
}
