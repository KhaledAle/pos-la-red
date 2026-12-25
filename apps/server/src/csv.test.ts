import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { parseProductCsv } from "./csv.js";

test("validates the supplied 78-product catalog and preserves seasonal availability", async () => {
  const csv = await readFile(
    resolve(process.cwd(), "../../prisma/data/Productos_Marisqueria_La_Red_Seed_v2.csv"),
    "utf8",
  );
  const parsed = parseProductCsv(csv);

  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.rows.length, 78);
  assert.equal(parsed.rows.filter((row) => row.disponible_por_defecto === "false").length, 9);
  assert.equal(parsed.rows.filter((row) => row.tipo_control === "STOCK_UNITARIO").length, 8);
});

test("rejects malformed rows and duplicate SKUs before import", () => {
  const header = "sku,nombre,nombre_corto,categoria,precio_venta,tipo_control,destino_kds,disponible_por_defecto,es_combo,grupos_modificadores,stock_minimo";
  const row = "SKU-1,A,B,C,12.00,DISPONIBILIDAD,COCINA,true,false,,0";
  const result = parseProductCsv(`${header}\n${row}\n${row}`);

  assert.equal(result.rows.length, 1);
  assert.match(result.errors[0]?.message ?? "", /SKU duplicado/);
});

test("rejects modifier groups that are not configured", () => {
  const header = "sku,nombre,nombre_corto,categoria,precio_venta,tipo_control,destino_kds,disponible_por_defecto,es_combo,grupos_modificadores,stock_minimo";
  const row = "SKU-1,A,B,C,12.00,DISPONIBILIDAD,COCINA,true,true,GRUPO_INEXISTENTE,0";
  const result = parseProductCsv(`${header}\n${row}`);

  assert.equal(result.rows.length, 0);
  assert.match(result.errors[0]?.message ?? "", /Grupo de modificadores desconocido/);
});
