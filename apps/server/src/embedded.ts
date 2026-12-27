import { buildApp } from "./app.js";

export async function startEmbeddedServer() {
  const app = await buildApp();
  try {
    await app.prisma.$connect();
    await app.listen({
      host: process.env.HOST ?? "0.0.0.0",
      port: Number(process.env.PORT ?? 3001),
    });
    return app;
  } catch (error) {
    await app.close();
    throw error;
  }
}
