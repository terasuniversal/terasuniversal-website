// GO D-2A (Astra D2A-01): the Owner's decision on the public training calendar, recorded apart from the schedule file it approves. A schedule
// file can always be made to agree with itself; it is shown only when this record names exactly the same register entry, date, number of
// sessions and fingerprint. null: no schedule is approved. The publishing tool never writes this file: the record is copied from the Owner's
// written decision, which quotes the fingerprint, and scripts/w27-d1-contract.mts changes with it. There is one record, the one in force.
// Example: { reference: "P1-nn", date: "YYYY-MM-DD", sessions: 0, sha256: "..." }
// P1-113: OWNER GO, OFFICIAL TRAINING CALENDAR 2027 APPROVED (29 Dec 2026), all 66 sessions.
export const OWNER_APPROVAL = { reference: "P1-113", date: "2026-12-29", sessions: 66, sha256: "9dccb954c8ad15da34f05ae90091c811a739a9ea09d9344b3adf391b1a54481f" };
