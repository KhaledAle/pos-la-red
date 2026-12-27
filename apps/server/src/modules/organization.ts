import bcrypt from "bcryptjs";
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
  adminPassword: z.string().min(1).max(256),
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
  rutaBackupDrive: z.string().trim().min(1).max(500).optional(),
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
    const body = patchSchema.parse(request.body);
    const user = request.currentUser;
    if (!user || user.rol.codigo !== "ADMIN") {
      return reply.code(403).send({ message: "Solo un administrador puede actualizar la organización." });
    }
    const admin = await app.prisma.usuario.findUnique({
      where: { id: user.id },
      select: { passwordHash: true, rol: { select: { codigo: true } } },
    });
    if (!admin || admin.rol.codigo !== "ADMIN" || !(await bcrypt.compare(body.adminPassword, admin.passwordHash))) {
      return reply.code(403).send({ message: "La contraseña del administrador es incorrecta." });
    }
    const { adminPassword: _adminPassword, ...data } = body;
    if (!Object.keys(data).length) {
      return reply.code(400).send({ message: "No hay cambios para guardar." });
    }
    return app.prisma.$transaction(async (tx) => {
      const config = await tx.organizacionConfig.upsert({
        where: { id: 1 },
        update: data,
        create: data,
        select: organizationSelect,
      });
      await tx.auditoriaEvento.create({
        data: {
          usuarioId: user.id,
          accion: "ACTUALIZAR_CONFIG_ORG",
          entidad: "ORGANIZACION",
          detalleJson: data,
        },
      });
      return config;
    });
  });
}
