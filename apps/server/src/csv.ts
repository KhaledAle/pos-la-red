import { parse } from "csv-parse/sync";
import { z } from "zod";

const productRowSchema = z.object({
  sku: z.string().trim().min(1),
  nombre: z.string().trim().min(1),
  nombre_corto: z.string().trim().min(1),
  categoria: z.string().trim().min(1),
  precio_venta: z.string().trim().regex(/^\d+(\.\d{1,2})?$/),
  tipo_control: z.enum(["DISPONIBILIDAD", "STOCK_UNITARIO"]),
  destino_kds: z.enum(["COCINA", "BARRA_CAJA", "NINGUNO"]),
  disponible_por_defecto: z.enum(["true", "false"]),
  es_combo: z.enum(["true", "false"]),
  grupos_modificadores: z.string().trim().optional().default(""),
  stock_minimo: z.string().trim().regex(/^\d+$/),
});

export type CsvProduct = z.infer<typeof productRowSchema> & {
  rowNumber: number;
};

export type CsvIssue = { row: number; message: string };

export function parseProductCsv(text: string): {
  rows: CsvProduct[];
  errors: CsvIssue[];
} {
  let records: Record<string, string>[];
  try {
    records = parse(text, {
      bom: true,
      columns: true,
      skip_empty_lines: true,
      trim: true,
      relax_column_count: false,
    }) as Record<string, string>[];
  } catch (error) {
    return {
      rows: [],
      errors: [{ row: 0, message: error instanceof Error ? error.message : "CSV mal formado." }],
    };
  }

  const rows: CsvProduct[] = [];
  const errors: CsvIssue[] = [];
  const seenSkus = new Set<string>();

  records.forEach((record, index) => {
    const rowNumber = index + 2;
    const result = productRowSchema.safeParse(record);
    if (!result.success) {
      errors.push({
        row: rowNumber,
        message: result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; "),
      });
      return;
    }
    if (seenSkus.has(result.data.sku)) {
      errors.push({ row: rowNumber, message: `SKU duplicado: ${result.data.sku}.` });
      return;
    }
    const groups = result.data.grupos_modificadores
      .split("|")
      .map((group) => group.trim())
      .filter(Boolean);
    const unknownGroup = groups.find((group) => !["ENTRADA_COMBO", "FONDO_C2"].includes(group));
    if (unknownGroup) {
      errors.push({ row: rowNumber, message: `Grupo de modificadores desconocido: ${unknownGroup}.` });
      return;
    }
    seenSkus.add(result.data.sku);
    rows.push({ ...result.data, rowNumber });
  });

  if (records.length === 0) {
    errors.push({ row: 1, message: "El archivo no contiene productos." });
  }
  return { rows, errors };
}
