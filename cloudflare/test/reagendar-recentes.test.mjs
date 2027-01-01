import test from "node:test";
import assert from "node:assert/strict";
import { rescheduleMissedToday } from "../src/reschedule-today.js";

test("reagendar para hoje ignora post com mais de 3 dias", async () => {
  const now = new Date("2027-01-01T13:00:00Z"), movidos = [];
  const row = (id, at) => ({ id, status: "expired", error: "approved_post_missed", scheduled_for: at, payload_json: "{}" });
  const results = [row("ontem", "2026-12-31T15:00:00Z"), row("anteontem", "2026-12-30T15:00:00Z"), row("natal", "2026-12-20T15:00:00Z")];
  const DB = { prepare: () => ({ bind: (...a) => ({ all: async () => ({ results }), run: async () => { movidos.push(a[0]); return { meta: { changes: 1 } }; } }) }) };
  const out = await rescheduleMissedToday({ DB }, "cliente", now);
  assert.equal(out.found, 2);
  assert.deepEqual(movidos, ["anteontem", "ontem"]);
});
