import assert from "node:assert/strict";
import test from "node:test";
import { isValidKdsTransition, requiresSupervisorPin } from "./orders.js";

test("KDS only advances through the allowed FIFO states", () => {
  assert.equal(isValidKdsTransition("PENDIENTE", "EN_PREPARACION"), true);
  assert.equal(isValidKdsTransition("EN_PREPARACION", "LISTO"), true);
  assert.equal(isValidKdsTransition("LISTO", "ENTREGADO"), true);
  assert.equal(isValidKdsTransition("PENDIENTE", "LISTO"), false);
  assert.equal(isValidKdsTransition("LISTO", "EN_PREPARACION"), false);
});

test("supervisor PIN is required for cashier changes after kitchen starts", () => {
  assert.equal(requiresSupervisorPin("MOZO_CAJERO", "PENDIENTE"), false);
  assert.equal(requiresSupervisorPin("MOZO_CAJERO", "EN_PREPARACION"), true);
  assert.equal(requiresSupervisorPin("MOZO_CAJERO", "LISTO"), true);
  assert.equal(requiresSupervisorPin("ADMIN", "LISTO"), false);
  assert.equal(requiresSupervisorPin("COCINA", "EN_PREPARACION"), false);
});
