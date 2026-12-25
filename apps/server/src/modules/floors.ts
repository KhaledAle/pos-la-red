import type { FastifyInstance } from "fastify";
import { z } from "zod";

const idSchema = z.coerce.number().int().positive();
const coordinatesSchema = z.object({
  posX: z.number().int().min(0),
  posY: z.number().int().min(0),
  ancho: z.number().int().min(1).max(12),
  alto: z.number().int().min(1).max(8),
});
const tableSchema = coordinatesSchema.extend({
  codigo: z.string().trim().min(1).max(12),
  capacidad: z.number().int().min(1).max(30),
  forma: z.enum(["CUADRADA", "RECTANGULAR", "CIRCULAR"]),
});
const elementSchema = coordinatesSchema.extend({
  tipo: z.enum(["ESCALERA", "BARRA", "PUERTA", "COCINA", "BANO", "PARED"]),
  etiqueta: z.string().trim().min(1).max(40),
});
const floorCreateSchema = z.object({
  sedeId: z.number().int().positive(),
  nombre: z.string().trim().min(1).max(80),
  anchoGrid: z.number().int().min(4).max(30).default(12),
  altoGrid: z.number().int().min(4).max(30).default(8),
  orden: z.number().int().min(1).default(1),
});
const layoutSchema = z.object({
  mesas: z.array(coordinatesSchema.extend({
    id: z.number().int().positive(),
    codigo: z.string().trim().min(1).max(12),
    capacidad: z.number().int().min(1).max(30),
    forma: z.enum(["CUADRADA", "RECTANGULAR", "CIRCULAR"]),
  })),
  elementos: z.array(coordinatesSchema.extend({ id: z.number().int().positive() })),
});

type Rectangle = { id: number; posX: number; posY: number; ancho: number; alto: number };

function findCollision(rectangles: Rectangle[]) {
  for (let i = 0; i < rectangles.length; i += 1) {
    for (let j = i + 1; j < rectangles.length; j += 1) {
      const a = rectangles[i]!;
      const b = rectangles[j]!;
      const overlaps = a.posX < b.posX + b.ancho
        && a.posX + a.ancho > b.posX
        && a.posY < b.posY + b.alto
        && a.posY + a.alto > b.posY;
      if (overlaps) return [a.id, b.id];
    }
  }
  return null;
}

function fitsGrid(rectangle: Rectangle, anchoGrid: number, altoGrid: number) {
  return rectangle.posX + rectangle.ancho <= anchoGrid
    && rectangle.posY + rectangle.alto <= altoGrid;
}

async function activeOrdersForTable(app: FastifyInstance, mesaId: number) {
  return app.prisma.orden.count({
    where: {
      estado: { in: ["ABIERTA", "PRECUENTA"] },
      OR: [
        { mesaPrincipalId: mesaId },
        { mesasUnidas: { some: { mesaId } } },
      ],
    },
  });
}

export async function registerFloorRoutes(app: FastifyInstance) {
  app.get("/api/sedes", { preHandler: app.authenticate }, async () =>
    app.prisma.sede.findMany({
      where: { activo: true },
      include: {
        pisos: {
          where: { activo: true },
          include: {
            mesas: { where: { activo: true }, orderBy: { id: "asc" } },
            elementosMapa: { orderBy: { id: "asc" } },
          },
          orderBy: { orden: "asc" },
        },
      },
      orderBy: { id: "asc" },
    }));

  app.post("/api/sedes", {
    preHandler: [app.authenticate, app.authorize("floor:manage")],
  }, async (request, reply) => {
    const body = z.object({
      nombre: z.string().trim().min(1).max(120),
      direccion: z.string().trim().min(1).max(240),
    }).parse(request.body);
    return reply.code(201).send({ ...await app.prisma.sede.create({ data: body }), pisos: [] });
  });

  app.patch("/api/sedes/:id", {
    preHandler: [app.authenticate, app.authorize("floor:manage")],
  }, async (request) => {
    const id = idSchema.parse((request.params as { id: string }).id);
    const body = z.object({
      nombre: z.string().trim().min(1).max(120).optional(),
      direccion: z.string().trim().min(1).max(240).optional(),
      activo: z.boolean().optional(),
    }).parse(request.body);
    return app.prisma.sede.update({ where: { id }, data: body });
  });

  app.get("/api/pisos", { preHandler: app.authenticate }, async (request, reply) => {
    const query = z.object({ sedeId: idSchema }).safeParse(request.query);
    if (!query.success) return reply.code(400).send({ message: "sedeId es obligatorio y debe ser válido." });
    return app.prisma.piso.findMany({
      where: { sedeId: query.data.sedeId, activo: true },
      include: {
        mesas: { where: { activo: true }, orderBy: { id: "asc" } },
        elementosMapa: { orderBy: { id: "asc" } },
      },
      orderBy: { orden: "asc" },
    });
  });

  app.post("/api/pisos", {
    preHandler: [app.authenticate, app.authorize("floor:manage")],
  }, async (request, reply) => {
    const body = floorCreateSchema.parse(request.body);
    const sede = await app.prisma.sede.findUnique({ where: { id: body.sedeId } });
    if (!sede?.activo) return reply.code(400).send({ message: "La sede seleccionada no está activa." });
    return reply.code(201).send(await app.prisma.piso.create({ data: body }));
  });

  app.patch("/api/pisos/:id", {
    preHandler: [app.authenticate, app.authorize("floor:manage")],
  }, async (request) => {
    const id = idSchema.parse((request.params as { id: string }).id);
    const body = z.object({
      nombre: z.string().trim().min(1).max(80).optional(),
      anchoGrid: z.number().int().min(4).max(30).optional(),
      altoGrid: z.number().int().min(4).max(30).optional(),
      orden: z.number().int().min(1).optional(),
      activo: z.boolean().optional(),
    }).parse(request.body);
    return app.prisma.piso.update({ where: { id }, data: body });
  });

  app.delete("/api/pisos/:id", {
    preHandler: [app.authenticate, app.authorize("floor:manage")],
  }, async (request, reply) => {
    const id = idSchema.parse((request.params as { id: string }).id);
    const floor = await app.prisma.piso.findUnique({
      where: { id },
      include: { mesas: { select: { id: true } } },
    });
    if (!floor) return reply.code(404).send({ message: "Piso no encontrado." });
    const tableIds = floor.mesas.map(({ id: mesaId }) => mesaId);
    const activeOrders = await app.prisma.orden.count({
      where: {
        estado: { in: ["ABIERTA", "PRECUENTA"] },
        OR: [
          { mesaPrincipalId: { in: tableIds } },
          { mesasUnidas: { some: { mesaId: { in: tableIds } } } },
        ],
      },
    });
    if (activeOrders) return reply.code(409).send({ message: "No se puede eliminar: el piso tiene órdenes activas." });
    await app.prisma.$transaction([
      app.prisma.elementoMapa.deleteMany({ where: { pisoId: id } }),
      app.prisma.mesa.deleteMany({ where: { pisoId: id } }),
      app.prisma.piso.delete({ where: { id } }),
    ]);
    return reply.code(204).send();
  });

  app.post("/api/pisos/:pisoId/mesas", {
    preHandler: [app.authenticate, app.authorize("floor:manage")],
  }, async (request, reply) => {
    const pisoId = idSchema.parse((request.params as { pisoId: string }).pisoId);
    const body = tableSchema.parse(request.body);
    const floor = await app.prisma.piso.findUnique({ where: { id: pisoId } });
    if (!floor) return reply.code(404).send({ message: "Piso no encontrado." });
    if (!fitsGrid({ id: 0, ...body }, floor.anchoGrid, floor.altoGrid)) {
      return reply.code(400).send({ message: "La mesa queda fuera de la cuadrícula." });
    }
    const existing = await app.prisma.mesa.findFirst({ where: { pisoId, codigo: body.codigo } });
    if (existing) return reply.code(409).send({ message: "Ese código de mesa ya existe en este piso." });
    const [tables, elements] = await Promise.all([
      app.prisma.mesa.findMany({ where: { pisoId, activo: true } }),
      app.prisma.elementoMapa.findMany({ where: { pisoId } }),
    ]);
    if (findCollision([{ id: 0, ...body }, ...tables, ...elements])) {
      return reply.code(409).send({ message: "La mesa se superpone con otro elemento del plano." });
    }
    return reply.code(201).send(await app.prisma.mesa.create({ data: { ...body, pisoId } }));
  });

  app.patch("/api/mesas/:id", {
    preHandler: [app.authenticate, app.authorize("floor:manage")],
  }, async (request, reply) => {
    const id = idSchema.parse((request.params as { id: string }).id);
    const body = tableSchema.partial().parse(request.body);
    const mesa = await app.prisma.mesa.findUnique({ where: { id }, include: { piso: true } });
    if (!mesa) return reply.code(404).send({ message: "Mesa no encontrada." });
    const next = {
      id,
      posX: body.posX ?? mesa.posX,
      posY: body.posY ?? mesa.posY,
      ancho: body.ancho ?? mesa.ancho,
      alto: body.alto ?? mesa.alto,
    };
    if (!fitsGrid(next, mesa.piso.anchoGrid, mesa.piso.altoGrid)) {
      return reply.code(400).send({ message: "La mesa queda fuera de la cuadrícula." });
    }
    if (body.codigo && await app.prisma.mesa.findFirst({
      where: { pisoId: mesa.pisoId, codigo: body.codigo, id: { not: id } },
    })) {
      return reply.code(409).send({ message: "Ese código de mesa ya existe en este piso." });
    }
    const [tables, elements] = await Promise.all([
      app.prisma.mesa.findMany({ where: { pisoId: mesa.pisoId, activo: true, id: { not: id } } }),
      app.prisma.elementoMapa.findMany({ where: { pisoId: mesa.pisoId } }),
    ]);
    if (findCollision([next, ...tables, ...elements])) {
      return reply.code(409).send({ message: "La mesa se superpone con otro elemento del plano." });
    }
    return app.prisma.mesa.update({ where: { id }, data: body });
  });

  app.delete("/api/mesas/:id", {
    preHandler: [app.authenticate, app.authorize("floor:manage")],
  }, async (request, reply) => {
    const id = idSchema.parse((request.params as { id: string }).id);
    if (await activeOrdersForTable(app, id)) {
      return reply.code(409).send({ message: "No se puede eliminar: la mesa tiene órdenes activas." });
    }
    await app.prisma.mesa.delete({ where: { id } });
    return reply.code(204).send();
  });

  app.post("/api/pisos/:pisoId/elementos", {
    preHandler: [app.authenticate, app.authorize("floor:manage")],
  }, async (request, reply) => {
    const pisoId = idSchema.parse((request.params as { pisoId: string }).pisoId);
    const body = elementSchema.parse(request.body);
    const floor = await app.prisma.piso.findUnique({ where: { id: pisoId } });
    if (!floor) return reply.code(404).send({ message: "Piso no encontrado." });
    if (!fitsGrid({ id: 0, ...body }, floor.anchoGrid, floor.altoGrid)) {
      return reply.code(400).send({ message: "El elemento queda fuera de la cuadrícula." });
    }
    const [tables, elements] = await Promise.all([
      app.prisma.mesa.findMany({ where: { pisoId, activo: true } }),
      app.prisma.elementoMapa.findMany({ where: { pisoId } }),
    ]);
    if (findCollision([{ id: 0, ...body }, ...tables, ...elements])) {
      return reply.code(409).send({ message: "El elemento se superpone con otro elemento del plano." });
    }
    return reply.code(201).send(await app.prisma.elementoMapa.create({ data: { ...body, pisoId } }));
  });

  app.put("/api/pisos/:pisoId/layout", {
    preHandler: [app.authenticate, app.authorize("floor:manage")],
  }, async (request, reply) => {
    const pisoId = idSchema.parse((request.params as { pisoId: string }).pisoId);
    const layout = layoutSchema.parse(request.body);
    const floor = await app.prisma.piso.findUnique({
      where: { id: pisoId },
      include: {
        mesas: { where: { activo: true } },
        elementosMapa: true,
      },
    });
    if (!floor) return reply.code(404).send({ message: "Piso no encontrado." });
    if (
      layout.mesas.length !== floor.mesas.length
      || layout.elementos.length !== floor.elementosMapa.length
    ) {
      return reply.code(400).send({ message: "El plano cambió en otra sesión. Recarga antes de guardar." });
    }
    const tablesById = new Map(floor.mesas.map((item) => [item.id, item]));
    const elementsById = new Map(floor.elementosMapa.map((item) => [item.id, item]));
    if (
      layout.mesas.some((item) => !tablesById.has(item.id))
      || layout.elementos.some((item) => !elementsById.has(item.id))
    ) {
      return reply.code(400).send({ message: "El diseño contiene elementos que no pertenecen a este piso." });
    }
    const rectangles = [...layout.mesas, ...layout.elementos];
    if (rectangles.some((item) => !fitsGrid(item, floor.anchoGrid, floor.altoGrid))) {
      return reply.code(400).send({ message: "Todos los elementos deben quedar dentro de la cuadrícula." });
    }
    const collision = findCollision(rectangles);
    if (collision) {
      return reply.code(409).send({
        message: `Los elementos ${collision[0]} y ${collision[1]} se superponen.`,
      });
    }
    const tableCodes = layout.mesas.map(({ codigo }) => codigo.toLocaleLowerCase());
    if (new Set(tableCodes).size !== tableCodes.length) {
      return reply.code(409).send({ message: "Los códigos de mesa deben ser únicos en el piso." });
    }
    await app.prisma.$transaction([
      ...layout.mesas.map(({ id, posX, posY, ancho, alto, codigo, capacidad, forma }) =>
        app.prisma.mesa.update({
          where: { id },
          data: { posX, posY, ancho, alto, codigo, capacidad, forma },
        })),
      ...layout.elementos.map(({ id, posX, posY, ancho, alto }) =>
        app.prisma.elementoMapa.update({
          where: { id },
          data: { posX, posY, ancho, alto },
        })),
    ]);
    return { saved: true };
  });
}
