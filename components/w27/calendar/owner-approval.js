// GO D-2A (Astra D2A-01): the Owner's decision on the public training calendar, recorded apart from the schedule file it approves. A schedule
// file can always be made to agree with itself; it is shown only when this record names exactly the same register entry, date, number of
// sessions and fingerprint. null: no schedule is approved. The publishing tool never writes this file: the record is copied from the Owner's
// written decision, which quotes the fingerprint, and scripts/w27-d1-contract.mts changes with it. There is one record, the one in force.
// Example: { reference: "P1-nn", date: "YYYY-MM-DD", sessions: 0, sha256: "..." }
export const OWNER_APPROVAL = null;
