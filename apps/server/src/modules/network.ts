import { networkInterfaces } from "node:os";
import type { FastifyInstance } from "fastify";
import { HttpError } from "../errors.js";

function isPrivateIpv4(address: string) {
  const [first, second] = address.split(".").map(Number);
  return first === 10
    || first === 192 && second === 168
    || first === 172 && second !== undefined && second >= 16 && second <= 31;
}

function findLanAddress() {
  const interfaces = Object.entries(networkInterfaces())
    .flatMap(([name, addresses]) => (addresses ?? [])
      .filter((address) => address.family === "IPv4" && !address.internal && isPrivateIpv4(address.address))
      .map((address) => ({ name, address: address.address })));
  interfaces.sort((a, b) => {
    const priority = (name: string) => /wi-?fi|wlan|ethernet/i.test(name) ? 0 : 1;
    return priority(a.name) - priority(b.name);
  });
  return interfaces[0]?.address;
}

export async function registerNetworkRoutes(app: FastifyInstance) {
  app.get("/api/network/info", { preHandler: app.authenticate }, async (request) => {
    const user = request.currentUser;
    if (!user?.permisos.some((permission) => ["orders:view", "kds:view"].includes(permission))) {
      throw new HttpError("No tienes permiso para consultar la conexión de cocina.", 403);
    }
    const ip = findLanAddress();
    if (!ip) throw new HttpError("No se encontró una dirección IPv4 Wi-Fi/Ethernet activa.", 503);
    const apiPort = Number(process.env.WEB_DIST_PATH ? process.env.PORT ?? 3001 : 3002);
    const webPort = Number(process.env.WEB_PORT ?? (process.env.WEB_DIST_PATH ? apiPort : 5173));
    return {
      ip,
      port: apiPort,
      kdsUrl: `http://${ip}:${webPort}/cocina`,
    };
  });
}
