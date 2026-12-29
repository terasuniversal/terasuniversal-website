import { createHash } from "node:crypto";
import { createYearModel } from "./year-model";
import { validDate } from "../calendar-ms/calendar-model";
import { OWNER_APPROVAL } from "./owner-approval";

// GO D-2: the check between data/training-calendar-2027.json and the public pages. The file holds only what the Owner has approved for
// display; it never comes from the CRM. An approval names its register entry and date, the number of sessions, and a fingerprint of the
// year and sessions, and must be the approval recorded in owner-approval.js. No approval in either file is the normal empty
// state. A file that differs from its approval in any way, that nobody recorded as approved, or that holds one session the calendar would
// refuse (on hold, not for display, wrong number of days, repeated), is refused as a whole. The pages then say that the dates are
// unavailable, or show none; they never show part of a schedule and never go back to the CRM (GO D-2A, Astra D2A-02).
// GO D-4 (Owner, 29 Dec 2026): the public calendar shows TERAS training sessions only. A file that carries anything else is refused too.
const FIELDS = ["year", "approval", "sessions"];
export const scheduleFingerprint = ({ year, sessions }) => createHash("sha256").update(JSON.stringify([year, sessions])).digest("hex");

/** Why a schedule file may not be shown; "" when it may, or when it is empty and claims nothing. */
export function scheduleProblem(file, record = OWNER_APPROVAL) {
  const { year, approval, sessions } = file ?? {};
  if (!Number.isInteger(year) || !Array.isArray(sessions)) return "the file is incomplete";
  if (Object.keys(file).some((key) => !FIELDS.includes(key))) return "the file holds something other than training sessions";
  if (approval === null && sessions.length > 0) return "the file holds data without an approval";
  if (approval === null) return record === null ? "" : "the approved schedule is missing";
  if (!/^P1-\d+$/.test(approval?.reference ?? "") || !validDate(approval.date)) return "the approval has no register entry or date";
  if (sessions.length === 0 || approval.sessions !== sessions.length) return "the number of sessions differs from the approval";
  if (approval.sha256 !== scheduleFingerprint(file)) return "the content differs from the approval";
  if (!record || ["reference", "date", "sessions", "sha256"].some((key) => record[key] !== approval[key])) return "it is not the schedule that the Owner approved";
  const model = createYearModel(sessions, year);
  if (model.sessions.length !== sessions.length) return "a session may not be shown";
  return "";
}

/** The approved sessions, or none; `refused` tells a file that may not be shown from no approval yet. */
export function approvedSchedule(file, record = OWNER_APPROVAL) {
  const problem = scheduleProblem(file, record);
  if (problem) console.error(`training calendar ${file?.year}: not shown, ${problem}`);
  return problem || !file.approval ? { sessions: [], refused: problem !== "" } : { sessions: file.sessions, refused: false };
}
