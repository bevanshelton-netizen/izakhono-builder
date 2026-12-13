import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../migrations/0022_fortress_activation_gate_and_ikhokha_reconciliation.sql", import.meta.url), "utf8");

test("Fortress activation gate is a pure decision function and cannot recurse into onboarding", () => {
  const start = migration.indexOf("CREATE OR REPLACE FUNCTION public.pay_fortress_activation_gate");
  const end = migration.indexOf("-- iKhokha may only be processed", start);
  assert.ok(start >= 0 && end > start, "activation gate migration section exists");
  const gate = migration.slice(start, end);
  assert.doesNotMatch(gate, /ic_confirm_customer_onboarding/);
  assert.match(gate, /provider_connection_missing/);
  assert.match(gate, /provider_checkout_capability_not_confirmed/);
  assert.match(gate, /pay_live_activation_status/);
});

test("iKhokha can only use the authoritative-status overload", () => {
  assert.match(migration, /ikhokha_requires_authoritative_status_reconciliation/);
  const start = migration.indexOf("CREATE OR REPLACE FUNCTION public.pay_process_verified_provider_event(\n  p_event_id uuid,");
  const end = migration.indexOf("REVOKE ALL ON FUNCTION public.pay_ikhokha_readiness", start);
  assert.ok(start >= 0 && end > start, "authoritative iKhokha processor exists");
  const processor = migration.slice(start, end);
  assert.match(processor, /pay_ikhokha_payment_link_intents/);
  assert.match(processor, /ic_confirm_customer_onboarding/);
  assert.match(processor, /pay_fortress_activation_gate/);
  assert.match(processor, /fulfilment_released/);
});

test("readiness separates provider binding from live activation and credential proof", () => {
  const start = migration.indexOf("CREATE OR REPLACE FUNCTION public.pay_ikhokha_readiness");
  const end = migration.indexOf("-- This gate only checks", start);
  const readiness = migration.slice(start, end);
  assert.match(readiness, /provider_account_bound/);
  assert.match(readiness, /checkout_capability_confirmed/);
  assert.match(readiness, /provider_connection_ready/);
  assert.match(readiness, /live_gate/);
  assert.doesNotMatch(readiness, /credentials_present/);
  assert.doesNotMatch(readiness, /live_checkout_ready/);
});
