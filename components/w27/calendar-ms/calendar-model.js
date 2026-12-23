import { findCourse } from "../../../data/courseCatalog";
import { describeSession } from "../../../lib/session-display";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const HOLIDAY_EXCLUSIONS = new Set(["2027-01-01", "2027-02-09", "2027-05-02"]);
const ZONE = "Asia/Kuala_Lumpur";
const SESSION_STATUSES = new Set(["open", "full", "cancelled", "completed", "in_progress"]);
const STATUS = {
  open: "Pertanyaan dibuka",
  enquiry: "Pertanyaan dibuka",
  full: "Penuh",
  cancelled: "Dibatalkan",
  completed: "Selesai",
  in_progress: "Sedang berlangsung",
};

function dayObject(date) {
  return new Date(`${date}T12:00:00Z`);
}

export function validDate(date) {
  if (typeof date !== "string" || !DATE.test(date)) return false;
  const parsed = dayObject(date);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

export function localToday(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function formatDateMs(date, options = { dateStyle: "long" }) {
  return new Intl.DateTimeFormat("ms-MY", { ...options, timeZone: ZONE }).format(dayObject(date));
}

export function shiftDays(date, offset) {
  const day = dayObject(date);
  day.setUTCDate(day.getUTCDate() + offset);
  return day.toISOString().slice(0, 10);
}

export function weekStart(date) {
  return shiftDays(date, -dayObject(date).getUTCDay());
}

export function monthStart(date) {
  return `${date.slice(0, 7)}-01`;
}

export function shiftMonth(date, offset) {
  const day = dayObject(monthStart(date));
  day.setUTCMonth(day.getUTCMonth() + offset);
  return day.toISOString().slice(0, 10);
}

export function calendarDays(anchor, view) {
  const firstDay = weekStart(view === "month" ? monthStart(anchor) : anchor);
  const count = view === "week" ? 7 : Math.ceil(
    (dayObject(monthStart(anchor)).getUTCDay()
      + dayObject(shiftDays(shiftMonth(anchor, 1), -1)).getUTCDate()) / 7,
  ) * 7;
  return Array.from({ length: count }, (_, index) => shiftDays(firstDay, index));
}

export function createCalendarModel(sessions = [], holidays = [], today = localToday()) {
  const selections = new Map();
  const sessionIds = new Map();
  const conflictingDates = new Set();
  const sessionRows = Array.isArray(sessions) ? sessions : [];
  const referenceDay = validDate(today) ? today : undefined;

  // A malformed copy of an ID still makes the original identity ambiguous.
  for (const row of sessionRows) {
    const id = typeof row?.id === "string" ? row.id.trim() : "";
    if (id) sessionIds.set(id, (sessionIds.get(id) ?? 0) + 1);
  }

  const usable = sessionRows.flatMap((row) => {
    if (row?.publicDisplay !== true || !validDate(row.start_date)) return [];
    const course = findCourse(row.slug);
    if (!course) return [];

    const key = `${course.slug}/${row.start_date}`;
    if (sessionIds.get(row.id) !== 1 || !SESSION_STATUSES.has(row.status)
      || typeof row.pendingOperationalConfirmation !== "boolean"
      || !Number.isSafeInteger(row.capacity) || row.capacity <= 0
      || !Number.isSafeInteger(row.available_seats) || row.available_seats < 0 || row.available_seats > row.capacity
      || !validDate(row.end_date) || row.end_date < row.start_date) {
      // Removing an invalid public row must not make another row on that date appear unique.
      conflictingDates.add(key);
      return [];
    }

    const pending = row.pendingOperationalConfirmation === true;
    // Only the availability policy is used. This calendar has no prices, venues or registration.
    const view = describeSession({
      id: row.id, start_date: row.start_date, end_date: row.end_date, status: row.status,
      capacity: row.capacity, available_seats: row.available_seats, registration_available: false,
    }, { today: referenceDay, locale: "ms-MY" });
    const openForDate = referenceDay !== undefined && row.pendingOperationalConfirmation === false
      && row.available_seats > 0 && view.state !== "closed" && view.state !== "full";
    if (openForDate) {
      selections.set(key, (selections.get(key) ?? 0) + 1);
    }
    return [{
      id: row.id, course: { slug: course.slug, title: course.title },
      startDate: row.start_date, endDate: row.end_date,
      status: pending ? "Menunggu pengesahan operasi" : STATUS[view.statusKey] || "Pertanyaan dibuka",
      openForDate, closed: view.state === "closed", pending,
    }];
  }).sort((a, b) => a.startDate.localeCompare(b.startDate)
    || a.course.slug.localeCompare(b.course.slug) || a.id.localeCompare(b.id));

  const displaySessions = usable.map((row) => {
    const key = `${row.course.slug}/${row.startDate}`;
    const single = row.openForDate && !conflictingDates.has(key) && selections.get(key) === 1;
    const params = new URLSearchParams({ course: row.course.slug });
    if (single) params.set("session", row.startDate);
    params.set("source", "calendar");
    return { ...row, forEnquiry: single, enquiryHref: `/ms/enquiry?${params}` };
  });
  const holidayRows = Array.isArray(holidays) ? holidays : [];
  const displayHolidays = holidayRows
    .filter((row) => row && row.publicDisplay === true && row.confirmed === true
      && typeof row.name === "string" && row.name.trim() && validDate(row.date) && !HOLIDAY_EXCLUSIONS.has(row.date))
    .map(({ date, name }) => ({ date, name }));
  return {
    sessions: displaySessions,
    holidays: displayHolidays,
    enquirySessions: displaySessions.filter((row) => row.forEnquiry)
      .map((row) => ({ course: row.course.slug, start_date: row.startDate })),
  };
}

export function getW27Calendar() {
  const today = localToday();
  // getUpcomingSchedules is capped and does not carry W27 display approval.
  // Until an approved source is available, all three routes share the empty model.
  return { ...createCalendarModel([], [], today), today };
}

