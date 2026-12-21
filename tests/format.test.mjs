import test from "node:test";
import assert from "node:assert/strict";
import { formatDay, formatInstantDay, plural } from "../src/lib/format.ts";

test("plural concuerda con 0, 1 y 2", () => {
  assert.equal(plural(0, "solicitud", "solicitudes"), "0 solicitudes");
  assert.equal(plural(1, "solicitud", "solicitudes"), "1 solicitud");
  assert.equal(plural(2, "parte seleccionado", "partes seleccionados"), "2 partes seleccionados");
});

test("formatDay no desplaza fechas puras", () => {
  assert.equal(formatDay("2026-12-21"), "21/12/2026");
  assert.equal(formatDay("2026-12-21T00:00:00.000Z"), "21/12/2026");
});

test("la emisión a medianoche UTC y la fecha académica no se confunden", () => {
  const midnight = "2026-12-21T00:00:00.000Z";
  assert.equal(formatInstantDay(midnight), "20/12/2026");
  assert.equal(formatDay(midnight), "21/12/2026");
  assert.equal(formatInstantDay("2026-12-22T02:10:00.000Z"), "21/12/2026");
  assert.equal(formatInstantDay("2026-12-22T05:00:00Z"), "22/12/2026");
  assert.equal(formatInstantDay(null), "");
  assert.equal(formatInstantDay("x"), "");
  assert.equal(formatDay(""), "");
  assert.equal(formatDay(null), "");
  assert.equal(formatDay("x"), "");
});
