import { hostname } from "node:os";
import { connection } from "next/server";
import schedule from "../../../data/training-calendar-2027.json";
import { approvedSchedule } from "./approved";
import { sampleHolidays, sampleSessions } from "./sample-2027";
import { createYearModel } from "./year-model";
import { findCourse } from "../../../data/courseCatalog";

// Where the public pages get the sessions of the training year. GO D-2: from the approved schedule file of this site, checked by approved.js,
// never from the CRM. The file is empty until the Owner approves a schedule, and the pages then keep their present content.
// GO D-1: invented sessions, marked as invented on the page, appear only on a computer that names itself:
// TERAS_W27_CALENDAR_SAMPLE=local:<the name of this computer>. Any other value, any Vercel build or deployment (Production, Preview or
// Development) and any other computer get the approved schedule only (GO D-1B: local testing only).
const sampleHere = (env) => env.TERAS_W27_CALENDAR_SAMPLE === `local:${hostname()}` && !env.VERCEL && !env.VERCEL_ENV;
const approved = approvedSchedule(schedule);
/** True when the schedule file may not be shown (approved.js): the pages say so and do not ask the CRM instead. */
export const scheduleRefused = approved.refused;

/** For the calendar pages. With sessions to show, the page is made for each request, never stored by a build: which sessions have
 *  already started changes every day, and the sample switch is checked every time. */
export async function yearCalendarForPage() {
  if (sampleHere(process.env) || approved.sessions.length > 0) await connection();
  return getYearCalendar();
}

export function getYearCalendar(env = process.env) {
  const sample = sampleHere(env);
  return { ...(sample ? createYearModel(sampleSessions, sampleHolidays) : createYearModel(approved.sessions, approved.holidays)), sample };
}

/** For the homepages and course pages: the approved sessions still to come, as records of the shared session policy
 *  (lib/session-display.ts). They are open for enquiry only: no price, venue, seats or registration. A Supervisor level has no course page
 *  yet, so it is listed in the calendar only. The course identity is the one the catalogue gives (lib/course-session-map.ts).
 *  null while no schedule is approved: the page then keeps its present list. A refused schedule is an empty list, not null. */
export function approvedUpcoming(rows = approved, today) {
  if (rows.sessions.length === 0) return rows.refused ? [] : null;
  return createYearModel(rows.sessions, [], undefined, today).sessions.filter((row) => row.slug && !row.past).map((row) => ({
    id: row.id, course_id: findCourse(row.slug).crmCourseId ?? row.slug, title: row.title, slug: row.slug, start_date: row.start, end_date: row.end, start_time: null, end_time: null,
    venue: null, delivery_mode: null, status: "open", capacity: 0, available_seats: 0, fee: null, registration_available: false,
  }));
}
