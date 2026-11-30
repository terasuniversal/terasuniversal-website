/**
 * T1-c R2 (SF-16) unit tests for lib/audit/training-audit-core.ts: event allow-list, actor binding, payload bounds,
 * failure reporting (never silent success) and no PII / raw error objects in logs.
 * Run: node --experimental-transform-types --no-warnings --test scripts/t1c-training-audit.test.mts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { recordTrainingAuditWith, validateTrainingAuditEvent, TRAINING_AUDIT_EVENTS, type TrainingAuditDeps } from "../lib/audit/training-audit-core.ts";

const ACTOR = { id: "aaaaaaaa-0000-4000-8000-000000000030", email: "to@rbac.invalid", is_active: true };
const ok = { action: "export" as const, entityType: "attendance", summary: "Exported attendance (csv)", metadata: { rows: 2, format: "csv" } };

function deps(over: Partial<TrainingAuditDeps> = {}) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const logs: { message: string; context: Record<string, string> }[] = [];
  const d: TrainingAuditDeps = {
    getActor: async () => ACTOR,
    rpc: async (fn, args) => { calls.push({ fn, args }); return { error: null }; },
    logError: (message, context) => logs.push({ message, context }),
    ...over,
  };
  return { d, calls, logs };
}

test("only the fixed Training export/import events are accepted", () => {
  for (const [action, entities] of Object.entries(TRAINING_AUDIT_EVENTS)) {
    for (const entityType of entities) assert.ok(validateTrainingAuditEvent({ action, entityType, summary: "x" }), `${action}:${entityType}`);
  }
  for (const bad of [
    { action: "delete", entityType: "attendance", summary: "x" },
    { action: "export", entityType: "invoices", summary: "x" },
    { action: "import", entityType: "trainers", summary: "x" },
    { action: "toString", entityType: "attendance", summary: "x" },
    { action: "__proto__", entityType: "attendance", summary: "x" },
    { action: "export", entityType: "attendance", summary: "   " },
    { action: "export", entityType: "attendance", summary: "x".repeat(301) },
    { action: "export", entityType: "attendance", summary: "x", entityId: "not-a-uuid" },
    { action: "export", entityType: "attendance", summary: "x", metadata: { nested: { a: 1 } } },
    { action: "export", entityType: "attendance", summary: "x", metadata: { "Bad-Key": 1 } },
    { action: "export", entityType: "attendance", summary: "x", metadata: { long: "y".repeat(121) } },
    { action: "export", entityType: "attendance", summary: "x", metadata: Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`k${i}`, i])) },
    { action: "export", entityType: "attendance", summary: "x", metadata: [1, 2] },
    null, "export", 42,
  ]) assert.equal(validateTrainingAuditEvent(bad), null, JSON.stringify(bad));
});

test("a valid event is written once to log_event_as_service with the session actor", async () => {
  const { d, calls } = deps();
  const r = await recordTrainingAuditWith(d, ok);
  assert.deepEqual(r, { ok: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].fn, "log_event_as_service");
  assert.deepEqual(calls[0].args, { p_actor_id: ACTOR.id, p_actor_email: ACTOR.email, p_action: "export", p_entity_type: "attendance", p_entity_id: null, p_summary: "Exported attendance (csv)", p_metadata: { rows: 2, format: "csv" } });
});

test("the event cannot override the actor (spoofing resistance)", async () => {
  const { d, calls } = deps();
  const spoof = { ...ok, actorId: "aaaaaaaa-0000-4000-8000-000000000001", p_actor_id: "aaaaaaaa-0000-4000-8000-000000000001", metadata: { rows: 1 } } as never;
  await recordTrainingAuditWith(d, spoof);
  assert.equal(calls[0].args.p_actor_id, ACTOR.id);
  assert.ok(!("actorId" in (calls[0].args.p_metadata as object)));
});

test("no verified or active actor: nothing is written and the caller gets no_actor", async () => {
  for (const getActor of [async () => null, async () => ({ ...ACTOR, is_active: false }), async () => ({ ...ACTOR, id: "x" }), async () => { throw new Error("db"); }]) {
    const { d, calls, logs } = deps({ getActor: getActor as never });
    assert.deepEqual(await recordTrainingAuditWith(d, ok), { ok: false, reason: "no_actor" });
    assert.equal(calls.length, 0);
    assert.equal(logs.length, 1);
  }
});

test("invalid event: nothing is written", async () => {
  const { d, calls } = deps();
  assert.deepEqual(await recordTrainingAuditWith(d, { ...ok, entityType: "invoices" }), { ok: false, reason: "invalid_event" });
  assert.equal(calls.length, 0);
});

test("audit write failure is reported, never silent success; logs carry no PII or raw error", async () => {
  for (const rpc of [async () => ({ error: { code: "42501", message: "permission denied", details: "secret row data" } }), async () => { throw new Error("network down with token abc"); }]) {
    const { d, logs } = deps({ rpc: rpc as never });
    assert.deepEqual(await recordTrainingAuditWith(d, ok), { ok: false, reason: "audit_failed" });
    assert.equal(logs.length, 1);
    const text = JSON.stringify(logs[0]);
    for (const leak of ["to@rbac.invalid", ACTOR.id, "secret row data", "token abc", "permission denied"]) assert.ok(!text.includes(leak), leak);
  }
});

test("the server entry point is server-only and the Training callers fail closed", () => {
  const server = readFileSync(new URL("../lib/audit/server.ts", import.meta.url), "utf8");
  assert.match(server, /^import "server-only";/m);
  assert.match(server, /getCurrentProfile\(\)/);
  assert.match(server, /createSupabaseServiceClient\(\)/);
  const routes = [
    "app/admin/(protected)/schedules/export/route.ts", "app/admin/(protected)/trainers/export/route.ts",
    "app/admin/(protected)/participants/export/route.ts", "app/admin/(protected)/attendance/[scheduleId]/export/route.ts",
    "app/admin/(protected)/assessment/[scheduleId]/export/route.ts",
  ];
  for (const p of routes) {
    const s = readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
    assert.ok(!s.includes('rpc("log_event"'), `${p} no session log_event`);
    assert.match(s, /if \(!audit\.ok\) return new NextResponse\(AUDIT_UNAVAILABLE_EXPORT, \{ status: 503 \}\);/, p);
    assert.ok(s.indexOf("recordTrainingAudit(") < s.lastIndexOf("new NextResponse(") , `${p} audit before response`);
  }
  for (const p of ["app/admin/(protected)/participants/import/importActions.ts", "app/admin/(protected)/attendance/[scheduleId]/import/importActions.ts"]) {
    const s = readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
    assert.ok(!s.includes('rpc("log_event"'), `${p} no session log_event`);
    assert.match(s, /if \(!audit\.ok\) return \{ (inserted|updated): 0, skipped: analysis\.summary\.total, message: AUDIT_UNAVAILABLE_IMPORT \};/, p);
    const write = p.includes("participants") ? s.indexOf('.from("participants").insert(') : s.indexOf('.from("attendance").upsert(');
    assert.ok(s.indexOf("recordTrainingAudit(") < write, `${p} audit before the write`);
  }
});
