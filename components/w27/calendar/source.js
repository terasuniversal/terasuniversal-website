import { hostname } from "node:os";
import { connection } from "next/server";
import { sampleHolidays, sampleSessions } from "./sample-2027";
import { createYearModel } from "./year-model";

// GO D-1: where the year calendar gets its sessions. There is no approved public schedule yet (calendar import is on HOLD), so the
// real source is empty and the pages keep their present content. Invented sessions, marked as invented on the page, appear only on
// a computer that names itself: TERAS_W27_CALENDAR_SAMPLE=local:<the name of this computer>. Any other value, any Vercel build or
// deployment (Production, Preview or Development) and any other computer get the real, empty source (GO D-1B: local testing only).
const sampleHere = (env) => env.TERAS_W27_CALENDAR_SAMPLE === `local:${hostname()}` && !env.VERCEL && !env.VERCEL_ENV;

/** For pages: with the sample on, the page is made for each request, never stored by a build, so the switch is checked every time. */
export async function yearCalendarForPage() {
  if (sampleHere(process.env)) await connection();
  return getYearCalendar();
}

export function getYearCalendar(env = process.env) {
  const sample = sampleHere(env);
  return { ...(sample ? createYearModel(sampleSessions, sampleHolidays) : createYearModel()), sample };
}
