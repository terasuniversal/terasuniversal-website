import { findCourse } from "../../../data/courseCatalog";
import { validDate, localToday, shiftDays } from "../calendar-ms/calendar-model";

// GO D-1: the model behind the year calendar. A session is shown only when it is approved for display, is not on hold, and its dates
// agree with the training days of its programme (Owner decision: two days for every Supervisor level). Anything else is left
// out, never guessed. Official course names stay in English in both languages. The three Supervisor levels have no course page
// yet (slug null), so an enquiry about them opens a WhatsApp draft instead of a form that cannot name them.
export const PROGRAMMES = {
  BSE: { slug: "basic-scaffolder-level-1", track: "erector", days: 10, short: "Basic (L1)" },
  ISE: { slug: "intermediate-scaffolder-level-2", track: "erector", days: 10, short: "Intermediate (L2)" },
  ASE: { slug: "advanced-scaffolder-level-3", track: "erector", days: 10, short: "Advanced (L3)" },
  BSI: { slug: "scaffolding-inspector-basic", track: "inspector", days: 2, short: "Bas" },
  ISI: { slug: "scaffolding-inspector-intermediate", track: "inspector", days: 2, short: "Int" },
  ASI: { slug: "scaffolding-inspector-advanced", track: "inspector", days: 2, short: "Adv" },
  BSS: { slug: null, title: "Scaffolding Supervisor (Basic)", track: "supervisor", days: 2, short: "Bas" },
  ISS: { slug: null, title: "Scaffolding Supervisor (Intermediate)", track: "supervisor", days: 2, short: "Int" },
  ASS: { slug: null, title: "Scaffolding Supervisor (Advanced)", track: "supervisor", days: 2, short: "Adv" },
  // Owner decision, 29 Dec 2026: the same course, for foreign participants. The note is shown wherever the session is, so nobody takes it for an ordinary date.
  BSEF: { slug: "basic-scaffolder-level-1", note: "Foreigner", track: "erector", days: 10, short: "Basic (L1), Foreigner" },
};
export const TRACKS = ["erector", "inspector", "supervisor"];

const monthOf = (date) => Number(date.slice(5, 7));
const dayOf = (date) => Number(date.slice(8));

export function createYearModel(rows = [], year = 2027, today = localToday()) {
  const ids = new Map();
  for (const row of rows) ids.set(row?.id, (ids.get(row?.id) ?? 0) + 1);
  const sessions = rows.flatMap((row) => {
    const programme = PROGRAMMES[row?.programme];
    if (!programme || !row.id || ids.get(row.id) !== 1 || row.publicDisplay !== true || row.hold !== false) return [];
    if (!validDate(row.start_date) || !validDate(row.end_date) || !row.start_date.startsWith(`${year}-`) || !row.end_date.startsWith(`${year}-`)) return [];
    if (shiftDays(row.start_date, programme.days - 1) !== row.end_date) return [];
    const { note } = programme, name = programme.slug ? findCourse(programme.slug)?.title : programme.title, title = name && note ? `${name}, ${note}` : name;
    return title ? [{ id: row.id, slug: programme.slug, title, ...(note && { note }), track: programme.track, days: programme.days, short: programme.short, start: row.start_date, end: row.end_date, past: row.start_date <= today }] : [];
  }).sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
  return { year, sessions };
}

/** One row per month: its days, and the bars of the sessions running in it, placed on as many lanes as they need. */
export function yearMonths({ year, sessions }) {
  return Array.from({ length: 12 }, (_, index) => {
    const month = index + 1;
    const prefix = `${year}-${String(month).padStart(2, "0")}`;
    const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const days = Array.from({ length: count }, (_, i) => {
      const weekday = new Date(`${prefix}-${String(i + 1).padStart(2, "0")}T12:00:00Z`).getUTCDay();
      return { day: i + 1, weekend: weekday === 5 || weekday === 6 };
    });
    const lanes = [];
    const bars = sessions.filter((row) => monthOf(row.start) <= month && monthOf(row.end) >= month).map((row) => {
      const from = monthOf(row.start) === month ? dayOf(row.start) : 1;
      const to = monthOf(row.end) === month ? dayOf(row.end) : count;
      let lane = lanes.findIndex((last) => last < from);
      if (lane < 0) lane = lanes.push(0) - 1;
      lanes[lane] = to;
      return { row, from, to, lane: lane + 1, continued: monthOf(row.start) !== month };
    });
    return { month, first: `${prefix}-01`, days, bars, lanes: Math.max(lanes.length, 1), starting: sessions.filter((row) => monthOf(row.start) === month) };
  });
}
