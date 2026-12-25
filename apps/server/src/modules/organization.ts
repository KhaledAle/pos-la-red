import type { FastifyInstance } from "fastify";
import { z } from "zod";

const organizationSelect = {
  id: true,
  nombreComercial: true,
  eslogan: true,
  titularAdmin: true,
  razonSocial: true,
  ruc: true,
  direccion: true,
  telefono: true,
  logoPath: true,
  pieTicket: true,
  modoFacturacion: true,
  nubefactUrl: true,
  tasaIgv: true,
  preciosIncluyenIgv: true,
  serieNotaVenta: true,
  serieBoleta: true,
  serieFactura: true,
  rutaBackupDrive: true,
  correoBackup: true,
  onboardingCompleto: true,
  updatedAt: true,
} as const;

const patchSchema = z.object({
  nombreComercial: z.string().trim().min(2).max(160).optional(),
  eslogan: z.string().trim().max(200).optional(),
  titularAdmin: z.string().trim().max(160).optional(),
  razonSocial: z.string().trim().max(200).nullable().optional(),
  ruc: z.string().trim().max(11).nullable().optional(),
  direccion: z.string().trim().max(240).optional(),
  telefono: z.string().trim().max(32).optional(),
  logoPath: z.string().trim().max(500).nullable().optional(),
  pieTicket: z.string().trim().max(240).optional(),
  nubefactUrl: z.string().url().nullable().optional(),
  preciosIncluyenIgv: z.boolean().optional(),
  onboardingCompleto: z.boolean().optional(),
});

export async function registerOrganizationRoutes(app: FastifyInstance) {
  app.get("/api/organization", { preHandler: app.authenticate }, async () => {
    const config = await app.prisma.organizacionConfig.findUnique({
      where: { id: 1 },
      select: organizationSelect,
    });
    if (config) return config;
    return app.prisma.organizacionConfig.create({
      data: {},
      select: organizationSelect,
    });
  });

  app.patch("/api/organization", {
    preHandler: [app.authenticate, app.authorize("organization:manage")],
  }, async (request, reply) => {
    const data = patchSchema.parse(request.body);
    if (!Object.keys(data).length) {
      return reply.code(400).send({ message: "No hay cambios para guardar." });
    }
    return app.prisma.organizacionConfig.upsert({
      where: { id: 1 },
      update: data,
      create: data,
      select: organizationSelect,
    });
  });
}
