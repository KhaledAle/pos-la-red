import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import type { FormaPagoConfig, Prisma, PrismaClient } from "@prisma/client";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { HttpError } from "../errors.js";

const idSchema = z.coerce.number().int().positive();
const MAX_QR_BYTES = 2_000_000;
const SAFE_QR_FILENAME = /^qr_\d+_\d+\.(png|jpg|webp)$/;

export const BASE_PAYMENT_METHODS = [
  { codigo: "EFECTIVO", nombre: "Efectivo", esEfectivo: true, esSistema: true, orden: 1, sugiereReferencia: false },
  { codigo: "YAPE", nombre: "Yape", esEfectivo: false, esSistema: true, orden: 2, sugiereReferencia: true },
  { codigo: "PLIN", nombre: "Plin", esEfectivo: false, esSistema: true, orden: 3, sugiereReferencia: true },
  { codigo: "VISA", nombre: "Tarjeta Visa", esEfectivo: false, esSistema: true, orden: 4, sugiereReferencia: true },
  { codigo: "MASTERCARD", nombre: "Tarjeta Mastercard", esEfectivo: false, esSistema: true, orden: 5, sugiereReferencia: true },
  { codigo: "TRANSFERENCIA", nombre: "Transferencia", esEfectivo: false, esSistema: true, orden: 6, sugiereReferencia: true },
] as const;

type DbClient = PrismaClient | Prisma.TransactionClient;

export function resolvePaymentQrDir(): string {
  if (process.env.LARED_USER_DATA_DIR?.trim()) {
    return join(resolve(process.env.LARED_USER_DATA_DIR.trim()), "uploads", "payment-qr");
  }
  if (process.env.WEB_DIST_PATH && process.env.APPDATA) {
    return join(resolve(process.env.APPDATA), "@lared", "desktop", "uploads", "payment-qr");
  }
  return resolve(process.cwd(), "uploads", "payment-qr");
}

export function normalizePaymentCode(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 32);
}

export function detectImageFormat(buffer: Buffer): { ext: "png" | "jpg" | "webp"; mime: string } | null {
  if (buffer.length >= 8
    && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47
    && buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a) {
    return { ext: "png", mime: "image/png" };
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: "jpg", mime: "image/jpeg" };
  }
  if (buffer.length >= 12
    && buffer.subarray(0, 4).toString("ascii") === "RIFF"
    && buffer.subarray(8, 12).toString("ascii") === "WEBP") {
    return { ext: "webp", mime: "image/webp" };
  }
  return null;
}

export async function ensureDefaultPaymentMethods(db: DbClient) {
  const count = await db.formaPagoConfig.count();
  if (count >= BASE_PAYMENT_METHODS.length) return;
  for (const pm of BASE_PAYMENT_METHODS) {
    await db.formaPagoConfig.upsert({
      where: { codigo: pm.codigo },
      update: {},
      create: {
        codigo: pm.codigo,
        nombre: pm.nombre,
        esEfectivo: pm.esEfectivo,
        esSistema: pm.esSistema,
        activo: true,
        orden: pm.orden,
        requiereReferencia: false,
        sugiereReferencia: pm.sugiereReferencia,
      },
    });
  }
}

function serializePaymentMethod(row: FormaPagoConfig) {
  return {
    id: row.id,
    codigo: row.codigo,
    nombre: row.nombre,
    esEfectivo: row.esEfectivo,
    esSistema: row.esSistema,
    activo: row.activo,
    orden: row.orden,
    qrImagePath: row.qrImagePath,
    qrUrl: row.qrImagePath
      ? `/api/uploads/payment-qr/${encodeURIComponent(row.qrImagePath)}?v=${row.updatedAt.getTime()}`
      : null,
    titular: row.titular,
    numeroDetalle: row.numeroDetalle,
    requiereReferencia: row.requiereReferencia,
    sugiereReferencia: row.sugiereReferencia,
    updatedAt: row.updatedAt,
  };
}

const createSchema = z.object({
  nombre: z.string().trim().min(2).max(80),
  codigo: z.string().trim().min(2).max(32).optional(),
  titular: z.string().trim().max(140).nullable().optional(),
  numeroDetalle: z.string().trim().max(120).nullable().optional(),
  requiereReferencia: z.boolean().default(false),
  sugiereReferencia: z.boolean().default(true),
  activo: z.boolean().default(true),
  orden: z.number().int().min(1).max(999).optional(),
});

const updateSchema = z.object({
  nombre: z.string().trim().min(2).max(80).optional(),
  titular: z.string().trim().max(140).nullable().optional(),
  numeroDetalle: z.string().trim().max(120).nullable().optional(),
  requiereReferencia: z.boolean().optional(),
  sugiereReferencia: z.boolean().optional(),
  activo: z.boolean().optional(),
  orden: z.number().int().min(1).max(999).optional(),
});

export async function registerPaymentMethodRoutes(app: FastifyInstance) {
  await ensureDefaultPaymentMethods(app.prisma).catch((error: unknown) => {
    app.log.warn(error, "No se pudieron verificar formas de pago al iniciar.");
  });

  app.get("/api/uploads/payment-qr/:filename", async (request, reply) => {
    const rawName = (request.params as { filename?: string }).filename ?? "";
    const safeName = basename(rawName);
    if (safeName !== rawName || !SAFE_QR_FILENAME.test(safeName)) {
      return reply.code(400).send({ message: "Nombre de archivo QR inválido." });
    }
    const filePath = join(resolvePaymentQrDir(), safeName);
    try {
      const buffer = await readFile(filePath);
      const ext = safeName.split(".").pop()?.toLowerCase();
      const mime = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
      return reply
        .header("Content-Type", mime)
        .header("Cache-Control", "private, max-age=86400")
        .send(buffer);
    } catch {
      return reply.code(404).send({ message: "Imagen QR no encontrada." });
    }
  });

  app.get("/api/payment-methods", { preHandler: app.authenticate }, async (request) => {
    const query = z.object({
      includeInactive: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
    }).parse(request.query);
    await ensureDefaultPaymentMethods(app.prisma);
    const canManage = Boolean(request.currentUser?.permisos.includes("organization:manage"));
    const rows = await app.prisma.formaPagoConfig.findMany({
      where: query.includeInactive && canManage ? {} : { activo: true },
      orderBy: [{ orden: "asc" }, { id: "asc" }],
    });
    return rows.map(serializePaymentMethod);
  });

  app.post("/api/payment-methods", {
    preHandler: [app.authenticate, app.authorize("organization:manage")],
  }, async (request, reply) => {
    const body = createSchema.parse(request.body);
    const code = normalizePaymentCode(body.codigo || body.nombre);
    if (code.length < 2) {
      throw new HttpError("El código o nombre debe tener al menos 2 caracteres alfanuméricos.", 400);
    }
    const created = await app.prisma.$transaction(async (tx) => {
      await ensureDefaultPaymentMethods(tx);
      const exists = await tx.formaPagoConfig.findUnique({ where: { codigo: code } });
      if (exists) throw new HttpError(`Ya existe una forma de pago con código ${code}.`, 409);
      const maxOrder = await tx.formaPagoConfig.aggregate({ _max: { orden: true } });
      const row = await tx.formaPagoConfig.create({
        data: {
          codigo: code,
          nombre: body.nombre,
          esEfectivo: false,
          esSistema: false,
          activo: body.activo,
          orden: body.orden ?? (maxOrder._max.orden ?? 6) + 1,
          titular: body.titular?.trim() || null,
          numeroDetalle: body.numeroDetalle?.trim() || null,
          requiereReferencia: body.requiereReferencia,
          sugiereReferencia: body.requiereReferencia ? true : body.sugiereReferencia,
        },
      });
      await tx.auditoriaEvento.create({
        data: {
          usuarioId: request.currentUser!.id,
          accion: "CREAR_FORMA_PAGO",
          entidad: "FORMA_PAGO",
          detalleJson: { id: row.id, codigo: row.codigo, nombre: row.nombre },
        },
      });
      return row;
    });
    return reply.code(201).send(serializePaymentMethod(created));
  });

  app.patch("/api/payment-methods/:id", {
    preHandler: [app.authenticate, app.authorize("organization:manage")],
  }, async (request) => {
    const id = idSchema.parse((request.params as { id: string }).id);
    const body = updateSchema.parse(request.body);
    if (!Object.keys(body).length) throw new HttpError("No hay cambios para guardar.", 400);
    const updated = await app.prisma.$transaction(async (tx) => {
      const current = await tx.formaPagoConfig.findUnique({ where: { id } });
      if (!current) throw new HttpError("Forma de pago no encontrada.", 404);
      if (current.esEfectivo && body.activo === false) {
        throw new HttpError("La forma de pago Efectivo es obligatoria y no puede desactivarse.", 400);
      }
      const nextRequires = body.requiereReferencia ?? current.requiereReferencia;
      const nextSuggests = current.esEfectivo
        ? false
        : nextRequires
          ? true
          : (body.sugiereReferencia ?? current.sugiereReferencia);
      const row = await tx.formaPagoConfig.update({
        where: { id },
        data: {
          ...(body.nombre !== undefined ? { nombre: body.nombre } : {}),
          ...(body.titular !== undefined ? { titular: body.titular?.trim() || null } : {}),
          ...(body.numeroDetalle !== undefined ? { numeroDetalle: body.numeroDetalle?.trim() || null } : {}),
          ...(body.activo !== undefined ? { activo: body.activo } : {}),
          ...(body.orden !== undefined ? { orden: body.orden } : {}),
          requiereReferencia: current.esEfectivo ? false : nextRequires,
          sugiereReferencia: nextSuggests,
        },
      });
      await tx.auditoriaEvento.create({
        data: {
          usuarioId: request.currentUser!.id,
          accion: "ACTUALIZAR_FORMA_PAGO",
          entidad: "FORMA_PAGO",
          detalleJson: { id: row.id, codigo: row.codigo, activo: row.activo, titular: row.titular, numeroDetalle: row.numeroDetalle },
        },
      });
      return row;
    });
    return serializePaymentMethod(updated);
  });

  app.post("/api/payment-methods/:id/qr", {
    preHandler: [app.authenticate, app.authorize("organization:manage")],
  }, async (request) => {
    const id = idSchema.parse((request.params as { id: string }).id);
    const current = await app.prisma.formaPagoConfig.findUnique({ where: { id } });
    if (!current) throw new HttpError("Forma de pago no encontrada.", 404);
    if (current.esEfectivo) throw new HttpError("Efectivo no utiliza código QR.", 400);

    const uploaded = await request.file();
    if (!uploaded) throw new HttpError("Selecciona una imagen de código QR.", 400);
    const buffer = await uploaded.toBuffer();
    if (uploaded.file.truncated || buffer.length > MAX_QR_BYTES) {
      throw new HttpError("La imagen supera el tamaño máximo permitido (2 MB).", 413);
    }
    if (!buffer.length) {
      throw new HttpError("El archivo de imagen está vacío.", 400);
    }
    const format = detectImageFormat(buffer);
    if (!format) {
      throw new HttpError("Formato no válido. Sube únicamente PNG, JPG o WEBP.", 415);
    }

    const dir = resolvePaymentQrDir();
    await mkdir(dir, { recursive: true });
    const filename = `qr_${id}_${Date.now()}.${format.ext}`;
    await writeFile(join(dir, filename), buffer);

    if (current.qrImagePath && current.qrImagePath !== filename && SAFE_QR_FILENAME.test(current.qrImagePath)) {
      await rm(join(dir, current.qrImagePath), { force: true }).catch(() => undefined);
    }

    const updated = await app.prisma.$transaction(async (tx) => {
      const row = await tx.formaPagoConfig.update({
        where: { id },
        data: { qrImagePath: filename },
      });
      await tx.auditoriaEvento.create({
        data: {
          usuarioId: request.currentUser!.id,
          accion: "SUBIR_QR_FORMA_PAGO",
          entidad: "FORMA_PAGO",
          detalleJson: { id: row.id, codigo: row.codigo, qrImagePath: filename },
        },
      });
      return row;
    });
    return serializePaymentMethod(updated);
  });

  app.delete("/api/payment-methods/:id/qr", {
    preHandler: [app.authenticate, app.authorize("organization:manage")],
  }, async (request) => {
    const id = idSchema.parse((request.params as { id: string }).id);
    const current = await app.prisma.formaPagoConfig.findUnique({ where: { id } });
    if (!current) throw new HttpError("Forma de pago no encontrada.", 404);

    if (current.qrImagePath && SAFE_QR_FILENAME.test(current.qrImagePath)) {
      await rm(join(resolvePaymentQrDir(), current.qrImagePath), { force: true }).catch(() => undefined);
    }

    const updated = await app.prisma.$transaction(async (tx) => {
      const row = await tx.formaPagoConfig.update({
        where: { id },
        data: { qrImagePath: null },
      });
      await tx.auditoriaEvento.create({
        data: {
          usuarioId: request.currentUser!.id,
          accion: "ELIMINAR_QR_FORMA_PAGO",
          entidad: "FORMA_PAGO",
          detalleJson: { id: row.id, codigo: row.codigo },
        },
      });
      return row;
    });
    return serializePaymentMethod(updated);
  });
}
