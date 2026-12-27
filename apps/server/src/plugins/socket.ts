import type { FastifyInstance } from "fastify";
import { Server } from "socket.io";

function isPrivateIpv4(host: string) {
  const octets = host.split(".").map(Number);
  if (octets.length !== 4 || octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return false;
  }
  const first = octets[0]!;
  const second = octets[1]!;
  return first === 10
    || first === 192 && second === 168
    || first === 172 && second >= 16 && second <= 31
    || first === 127;
}

function allowedOrigin(origin: string | undefined, configuredOrigin: string) {
  if (!origin || origin === configuredOrigin) return true;
  try {
    const url = new URL(origin);
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    return ["localhost", "127.0.0.1", "::1"].includes(url.hostname) || isPrivateIpv4(url.hostname);
  } catch {
    return false;
  }
}

export function registerSocketPlugin(app: FastifyInstance, webOrigin: string) {
  const io = new Server(app.server, {
    serveClient: false,
    cors: {
      origin: (origin, callback) => callback(null, allowedOrigin(origin, webOrigin)),
    },
    allowRequest: (request, callback) => {
      const origin = request.headers.origin;
      callback(null, allowedOrigin(origin, webOrigin));
    },
  });
  app.decorate("io", io);

  io.use(async (socket, next) => {
    const token = socket.handshake.auth.token;
    if (typeof token !== "string" || !token) {
      next(new Error("Autenticación requerida."));
      return;
    }
    try {
      const payload = app.jwt.verify<{ sub: number }>(token);
      const user = await app.prisma.usuario.findUnique({
        where: { id: Number(payload.sub) },
        select: { id: true, activo: true, rol: { select: { codigo: true, activoF1: true } } },
      });
      if (!user?.activo || !user.rol.activoF1) {
        next(new Error("La sesión ya no es válida."));
        return;
      }
      socket.data.user = { id: user.id, rol: user.rol.codigo };
      next();
    } catch {
      next(new Error("Autenticación inválida."));
    }
  });

  io.on("connection", (socket) => {
    const user = socket.data.user as { id: number; rol: string };
    if (user.rol === "COCINA") socket.join("kds");
    else socket.join("pos");
    if (user.rol === "ADMIN") {
      socket.join("kds");
      socket.join("pos");
    }
  });

  app.addHook("onClose", async () => {
    await io.close();
  });
}
