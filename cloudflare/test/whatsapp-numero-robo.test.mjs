import test from "node:test";
import assert from "node:assert/strict";
import { numeroDoRobo } from "../src/whatsapp-agent.js";

test("robô do WhatsApp: só aceita mensagem do número dele (20/12/2026)", () => {
  const env = { WHATSAPP_PHONE_NUMBER_ID: "1415921441613824" };
  assert.equal(numeroDoRobo(env, { metadata: { phone_number_id: "1415921441613824" } }), true);
  assert.equal(numeroDoRobo(env, { metadata: { phone_number_id: "999000111" } }), false);  // WhatsApp pessoal do Rodrigo
  assert.equal(numeroDoRobo(env, {}), true);                     // Meta sem metadata: como antes
  assert.equal(numeroDoRobo({}, { metadata: { phone_number_id: "x" } }), true);
});
