import assert from "node:assert/strict";
import test from "node:test";
import { buildIlikeOrFilter, SEARCH_MAX_CODE_POINTS } from "../lib/search.ts";

// SEC-01 input contract (D-ALT-2/3/4, N162-4). Pure unit tests: no network, no Supabase.
const COLS = ["full_name", "company"] as const;
const ok = (raw: string) => {
  const r = buildIlikeOrFilter(COLS, raw);
  assert.equal(r.kind, "ok", `expected ok for ${JSON.stringify(raw)}`);
  return (r as { filter: string }).filter;
};
const invalid = (raw: string) => {
  const r = buildIlikeOrFilter(COLS, raw);
  assert.equal(r.kind, "invalid", `expected invalid for ${JSON.stringify(raw)}`);
  return (r as { message: string }).message;
};

test("empty: missing, empty and whitespace-only input is an intentional empty search", () => {
  for (const raw of [undefined, null, "", " ", "   ", "\t", "\n", " ", "　"]) {
    assert.deepEqual(buildIlikeOrFilter(COLS, raw as string | null | undefined), { kind: "empty" });
  }
});

test("valid: filter has one fixed quoted ilike term per allowlisted column", () => {
  assert.equal(ok("Ahmad"), 'full_name.ilike."%Ahmad%",company.ilike."%Ahmad%"');
});

test("trim: only leading/trailing whitespace is removed; internal whitespace is preserved", () => {
  assert.equal(ok("  Siti  Nur  "), 'full_name.ilike."%Siti  Nur%",company.ilike."%Siti  Nur%"');
});

test("literal characters: , ( ) . : ' and Unicode pass through inside the quoted value", () => {
  assert.equal(ok("XYZ (M) Sdn. Bhd., KL"), 'full_name.ilike."%XYZ (M) Sdn. Bhd., KL%",company.ilike."%XYZ (M) Sdn. Bhd., KL%"');
  assert.equal(ok("Nur'ain binti Abdullah"), `full_name.ilike."%Nur'ain binti Abdullah%",company.ilike."%Nur'ain binti Abdullah%"`);
  assert.equal(ok("Syarikat É x:y"), 'full_name.ilike."%Syarikat É x:y%",company.ilike."%Syarikat É x:y%"');
});

test("LIKE escaping first, then PostgREST quoting", () => {
  // term 50%  -> LIKE %50\%%      -> quoted "%50\\%%"
  assert.equal(ok("50%"), 'full_name.ilike."%50\\\\%%",company.ilike."%50\\\\%%"');
  // term a_b  -> LIKE %a\_b%      -> quoted "%a\\_b%"
  assert.equal(ok("a_b"), 'full_name.ilike."%a\\\\_b%",company.ilike."%a\\\\_b%"');
  // term a\b  -> LIKE %a\\b%      -> quoted "%a\\\\b%"
  assert.equal(ok("a\\b"), 'full_name.ilike."%a\\\\\\\\b%",company.ilike."%a\\\\\\\\b%"');
  // term a"b  -> LIKE %a"b%       -> quoted "%a\"b%"
  assert.equal(ok('a"b'), 'full_name.ilike."%a\\"b%",company.ilike."%a\\"b%"');
});

test("operator-like strings stay a single literal value", () => {
  for (const raw of ["x%,id.not.is.null", "a),deleted_at.not.is.null,(b", "company_name.eq.X", "x,and(status.eq.active)"]) {
    const filter = ok(raw);
    // Exactly one top-level term per column: the quoted value cannot be closed early by user input.
    const unescapedQuotes = filter.replace(/\\\\/g, "").replace(/\\"/g, "").match(/"/g) ?? [];
    assert.equal(unescapedQuotes.length, COLS.length * 2, raw);
  }
});

test("asterisk is rejected with a clear message", () => {
  for (const raw of ["*", "a*b", "**", " * "]) assert.match(invalid(raw), /\*/);
});

test("length: 100 code points is valid, 101 is invalid and never truncated", () => {
  assert.equal(SEARCH_MAX_CODE_POINTS, 100);
  ok("a".repeat(100));
  ok("a" + "😀".repeat(99)); // 100 code points but 199 UTF-16 units: counted as code points
  assert.match(invalid("a".repeat(101)), /100 characters/);
  assert.match(invalid("a" + "😀".repeat(100)), /100 characters/);
});

test("letter or digit required: punctuation-only input is invalid, not empty", () => {
  for (const raw of ["(", ")", ",", "(((", "%", "_", '"', "\\", ".", ":", "'", "😀"]) {
    assert.match(invalid(raw), /letter or number/, raw);
  }
  ok("7"); ok("é"); ok("中"); ok("%25%");
});

test("control characters are invalid", () => {
  for (const raw of ["a\u0000b", "a\tb", "a\nb", "a\u007fb"]) assert.match(invalid(raw), /control/, JSON.stringify(raw));
});

test("column allowlist must be plain identifiers", () => {
  assert.throws(() => buildIlikeOrFilter([], "a"));
  assert.throws(() => buildIlikeOrFilter(["name,id"], "a"));
  assert.throws(() => buildIlikeOrFilter(["Name"], "a"));
});
