# SF-UX02 B2-M4: root cause and QA gap (8 Dec 2026)

## Defect
Gate P probe PB-2 on Staging (ledger 104) found the defect.

In `app.audit_document_settings_version()` (B2-M1), six lines take this form:

```sql
v_changed := v_changed || 'quotation_validity_days';
```

- `v_changed` is `text[]`.
- PostgreSQL's operator resolution for `text[] || unknown` picks `array || array` (`anyarray || anyarray`). It then parses the untyped literal as an array literal, which raises `22P02 malformed array literal`.
- The AFTER INSERT trigger runs inside the RPC transaction. So every save of version 2 or later that changes at least one field fails, and the whole save rolls back.

These saves were not affected:
- Version 1 builds the list with `array[...]`.
- A no-op version 2 appends nothing.

No data was written in a wrong state. The failure is closed: nothing is saved and nothing is audited.

## Fix (B2-M4, forward-only)
- The six lines become `'<field>'::text`. That resolves to `text[] || text`, the element append.
- Nothing else in the body changes. The M4 body is the M1 body with exactly those six casts; the contract checks this.
- Signature, SECURITY DEFINER, `search_path ''`, owner, grants and trigger are all unchanged.
- M1–M3 are not edited. They are applied on Staging, and the contract checks they are byte-identical to 4e838fdb.
- **Guards:**
  - M4 runs only on the exact M1 body (md5 `07c58244…`) or its own M4 body (md5 `ebfac967…`, a no-op).
  - The rollback runs only on the M4 body or the M1 body, and restores the M1 body byte-for-byte.

## Why QA §316 missed it
1. **§316 local QA was static only.**
   - The contract (`test:sfux02-b2`) parsed the SQL text and checked guards, md5s, grants and rollback shape.
   - `tsc` checked the app.
   - None of it ran M1 in a real PostgreSQL. The fault is a type-resolution error that happens only when the statement executes, so no static check could see it.
2. **The planned runtime tests were all at Staging (Gate P).**
   - PB-2 was the first execution of a version-2 save with a changed field, and it worked as designed by catching the defect before Gate B.
   - The B2 contract header said so explicitly: "Database behaviour ... is NOT covered here; it is tested at B2-STAGING".
3. **No local database was used for B2.**
   - The available local harness (4 Dec Staging snapshot) predates B1. B1 M1/M2 and B2 M2/M3 cannot apply on it, so it was not set up.
   - B2-M1 itself applies on it cleanly. That is how the M4 regression runs now.

## Corrective controls added
- **Local PostgreSQL regression** (`b2_m4_regression_v1.sql`):
  - Isolated Docker container (`--network none`), synthetic rows only, always rolled back.
  - Covers each of the six fields alone at version 2, a version-3 multi-field change, no-op and keep_current, audit integrity, append-only, and permission denials.
  - Result: before M4, 7 PASS / 8 FAIL with 22P02. After M4, 25/25. After rollback, red again; after re-apply, green.
- **Gate P PB-2B** (probes v2): the same matrix through the API path on Staging. Without M4 it fails at the first version-2 change, as shown locally.
- **Contract section 15:**
  - M4 = M1 plus the six casts only.
  - Guard and postcondition md5s are pinned.
  - The rollback restores the M1 body byte-for-byte.
  - M1–M3 and their rollbacks are byte-identical to 4e838fdb.
- **Process rule for this programme:** any new or changed PL/pgSQL body is executed at least once against a local PostgreSQL before a Staging gate. Static contracts are necessary but not sufficient.

## Not covered locally (stated limitation)
The local snapshot cannot apply B1 or B2-M2/M3. These remain Staging-only evidence:
- PB-4 (snapshot, issue, M3 defaults);
- PB-5 (concurrency);
- the full rollback dry-run (M4 → M3 → M2 freeze-only → M1).

The M4 part of the dry-run was executed locally through the same embedded text.
