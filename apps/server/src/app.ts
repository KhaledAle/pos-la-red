import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import multipart from "@fastify/multipart";
import fastifyStatic from "@fastify/static";
import rateLimit from "@fastify/rate-limit";
import { PrismaClient } from "@prisma/client";
import { Prisma } from "@prisma/client";
import { HttpError } from "./errors.js";
import Fastify, { type FastifyInstance } from "fastify";
import { ZodError } from "zod";
import type { PermissionKey } from "@lared/shared";
import "./types.js";
import { registerAuthRoutes } from "./modules/auth.js";
import { registerCatalogRoutes } from "./modules/catalog.js";
import { registerFloorRoutes } from "./modules/floors.js";
import { registerOrganizationRoutes } from "./modules/organization.js";
import { registerUserRoutes } from "./modules/users.js";
import { registerOrderRoutes } from "./modules/orders.js";
import { registerNetworkRoutes } from "./modules/network.js";
import { registerSocketPlugin } from "./plugins/socket.js";
import { registerSalesRoutes } from "./modules/sales.js";
import { registerCashShiftRoutes } from "./modules/cash-shifts.js";
import { registerInventoryRoutes } from "./modules/inventory.js";
import { registerReportRoutes } from "./modules/reports.js";
import { registerBackupRoutes } from "./modules/backups.js";
import { registerPaymentMethodRoutes } from "./modules/payment-methods.js";
import { resolve } from "node:path";

type AppOptions = {
  prisma?: PrismaClient;
  jwtSecret?: string;
  webOrigin?: string;
};

export async function buildApp(options: AppOptions = {}): Promise<FastifyInstance> {
  const jwtSecret = options.jwtSecret ?? process.env.JWT_SECRET;
  if (!jwtSecret || jwtSecret.length < 32) {
    throw new Error("JWT_SECRET must be configured with at least 32 characters.");
  }

  const app = Fastify({ logger: true, trustProxy: false });
  const prisma = options.prisma ?? new PrismaClient();
  const webOrigin = options.webOrigin ?? process.env.WEB_ORIGIN ?? "http://localhost:5173";
  app.decorate("prisma", prisma);
  app.decorateRequest("currentUser", null);

  await app.register(cors, {
    origin: (origin, callback) => {
      if (!origin || origin === webOrigin) {
        callback(null, true);
        return;
      }
      try {
        const url = new URL(origin);
        const host = url.hostname;
        const octets = host.split(".").map(Number);
        const privateHost = host === "localhost" || host === "127.0.0.1"
          || octets[0] === 10
          || octets[0] === 192 && octets[1] === 168
          || octets[0] === 172 && octets[1] !== undefined && octets[1] >= 16 && octets[1] <= 31;
        callback(null, (url.protocol === "http:" || url.protocol === "https:") && privateHost);
      } catch {
        callback(null, false);
      }
    },
  });
  await app.register(jwt, { secret: jwtSecret });
  await app.register(multipart, { limits: { fileSize: 2_000_000, files: 1 } });
  await app.register(rateLimit, { max: 1000, timeWindow: "1 minute" });
  registerSocketPlugin(app, webOrigin);

  if (process.env.WEB_DIST_PATH) {
    const webRoot = resolve(process.env.WEB_DIST_PATH);
    await app.register(fastifyStatic, { root: webRoot, prefix: "/", wildcard: false, index: false });
    app.get("/", async (_request, reply) => reply.sendFile("index.html"));
    app.get("/cocina", async (_request, reply) => reply.sendFile("index.html"));
    app.setNotFoundHandler(async (request, reply) => {
      if (request.url.startsWith("/api/") || request.url.startsWith("/socket.io/")) {
        return reply.code(404).send({ message: "No se encontró la ruta solicitada." });
      }
      return reply.sendFile("index.html");
    });
  }

  app.decorate("authenticate", async (request, reply) => {
    let subject: number;
    try {
      const payload = await request.jwtVerify<{ sub: number }>();
      subject = Number(payload.sub);
    } catch {
      await reply.code(401).send({ message: "Autenticación requerida." });
      return;
    }

    const user = await app.prisma.usuario.findUnique({
      where: { id: subject },
      include: {
        rol: {
          include: { permisos: { include: { permiso: true } } },
        },
      },
    });
    if (!user || !user.activo || !user.rol.activoF1) {
      await reply.code(401).send({ message: "La sesión ya no es válida." });
      return;
    }
    request.currentUser = {
      id: user.id,
      nombre: user.nombre,
      username: user.username,
      rol: {
        id: user.rol.id,
        codigo: user.rol.codigo,
        nombre: user.rol.nombre,
      },
      permisos: user.rol.permisos.map(({ permiso }) => permiso.clave),
    };
  });

  app.decorate("authorize", (permission: PermissionKey) => async (request, reply) => {
    if (!request.currentUser) {
      await reply.code(401).send({ message: "Autenticación requerida." });
      return;
    }
    if (!request.currentUser.permisos.includes(permission)) {
      await reply.code(403).send({ message: "No tienes permiso para esta acción." });
    }
  });

  app.get("/api/health", async () => ({ status: "ok" }));
  await registerAuthRoutes(app);
  await registerUserRoutes(app);
  await registerOrganizationRoutes(app);
  await registerFloorRoutes(app);
  await registerCatalogRoutes(app);
  await registerOrderRoutes(app);
  await registerNetworkRoutes(app);
  await registerSalesRoutes(app);
  await registerCashShiftRoutes(app);
  await registerInventoryRoutes(app);
  await registerReportRoutes(app);
  await registerBackupRoutes(app);
  await registerPaymentMethodRoutes(app);

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ZodError) {
      return reply.code(400).send({
        message: "Datos no válidos.",
        errors: error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") {
        return reply.code(409).send({ message: "Ya existe un registro con esos datos." });
      }
      if (error.code === "P2025") {
        return reply.code(404).send({ message: "No se encontró el registro solicitado." });
      }
      if (error.code === "P2003") {
        return reply.code(409).send({ message: "No se puede completar la acción por relaciones existentes." });
      }
    }
    if (error instanceof HttpError) {
      return reply.code(error.statusCode).send({
        ...(error.code ? { code: error.code } : {}),
        message: error.message,
      });
    }
    const statusCode = typeof (error as { statusCode?: unknown }).statusCode === "number"
      ? (error as { statusCode: number }).statusCode
      : undefined;
    if (statusCode === 429) {
      return reply.code(429).send({ message: "Demasiadas solicitudes seguidas. Espera unos segundos e intenta de nuevo." });
    }
    if (statusCode === 413) {
      return reply.code(413).send({ message: "El archivo supera el tamaño máximo permitido (2 MB)." });
    }
    if (statusCode && statusCode >= 400 && statusCode < 500) {
      const msg = error instanceof Error && error.message ? error.message : "Solicitud no válida.";
      return reply.code(statusCode).send({ message: msg });
    }
    app.log.error(error);
    return reply.code(500).send({ message: "Ocurrió un error interno." });
  });

  app.addHook("onClose", async () => {
    if (!options.prisma) await prisma.$disconnect();
  });
  return app;
}
