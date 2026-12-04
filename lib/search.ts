/** Sanitize free-text input before interpolating it into a PostgREST .or() filter. */
export function sanitizeSearchTerm(value: string): string {
  return value.replace(/[%_,()]/g, " ").trim();
}

export const SEARCH_MAX_CODE_POINTS = 100;

export type IlikeOrFilter =
  | { kind: "empty" }
  | { kind: "invalid"; message: string }
  | { kind: "ok"; filter: string };

const COLUMN_NAME = /^[a-z_][a-z0-9_]*$/;

/**
 * SEC-01: builds a PostgREST `.or()` filter matching `raw` as a case-insensitive literal substring of
 * each allowlisted column. sanitizeSearchTerm turns `,` `(` `)` into spaces, which loses real names
 * such as "XYZ (M) Sdn Bhd" and lets punctuation-only input fall through to an unfiltered list. Here the
 * value is double-quoted so `,` `(` `)` stay literal, LIKE metacharacters are escaped so `%` `_` `\`
 * match themselves, and anything unusable is reported as invalid rather than dropped.
 */
export function buildIlikeOrFilter(columns: readonly string[], raw: string | null | undefined): IlikeOrFilter {
  if (columns.length === 0 || columns.some((column) => !COLUMN_NAME.test(column))) {
    throw new Error("buildIlikeOrFilter: invalid column allowlist");
  }
  // String.prototype.trim strips leading/trailing ECMAScript whitespace and line terminators only; internal
  // whitespace stays part of the term.
  const term = (raw ?? "").trim();
  if (term === "") return { kind: "empty" };
  // Counted in Unicode code points so a name outside the BMP is not penalised for UTF-16 surrogate pairs.
  if ([...term].length > SEARCH_MAX_CODE_POINTS) {
    return { kind: "invalid", message: `Search must be ${SEARCH_MAX_CODE_POINTS} characters or fewer.` };
  }
  if (/\p{Cc}/u.test(term)) return { kind: "invalid", message: "Search contains unsupported control characters." };
  // PostgREST rewrites `*` to the LIKE wildcard `%` for like/ilike, so it can never be matched literally.
  if (term.includes("*")) return { kind: "invalid", message: "Search cannot contain the * character." };
  if (!/[\p{L}\p{N}]/u.test(term)) return { kind: "invalid", message: "Search must include at least one letter or number." };

  // LIKE escaping first (`\` before `%` and `_`), then PostgREST quoting (`\` before `"`).
  const likePattern = `%${term.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_")}%`;
  const quoted = `"${likePattern.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  return { kind: "ok", filter: columns.map((column) => `${column}.ilike.${quoted}`).join(",") };
}
