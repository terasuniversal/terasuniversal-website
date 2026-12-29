import { normalizeMalaysianPhone } from "../../../lib/my-phone.js";
import { publicContact } from "../../../data/publicContact.js";
import { industries } from "../../../data/industries.js";

// Which page the visitor came from, and (GO D-1B) the industry page they were reading. Both are fixed words from these lists.
const SOURCES = ["calendar", "course-enquire", "direct", "course-schedule", "training-catalogue", "training-hero", "training-corporate",
  "corporate-training", "industries-hub", "industry-page"];
const INDUSTRIES = industries.map(({ slug }) => slug);
const PARTICIPANTS = ["2-10", "11-25", "26-50", "51+"];
const LOCATIONS = ["teras", "site"];
const INDIVIDUAL_FIELDS = ["name", "phone", "email", "course", "session", "question"];
const CORPORATE_FIELDS = [
  "name", "role", "company", "phone", "email", "courseOrArea", "industry", "participants",
  "location", "timeframe", "session", "requirements",
];

// Email destinations, confirmed by the Owner as active and monitored (GO C-1A). They are the draft's "To" address only: the
// visitor sends it from their own email app. null turns that channel off and the form offers WhatsApp only.
export const emailRecipients = { individual: "admin@terasuniversal.com.my", corporate: "training@terasuniversal.com.my" };
// Owner decision (GO C-1): individuals use WhatsApp first and email second; companies use email first and WhatsApp second.
const CHANNELS = { individual: ["whatsapp", "email"], corporate: ["email", "whatsapp"] };
// Some systems silently drop a longer mailto link. The message is then offered for copying instead of being cut.
const MAILTO_MAX = 1900;

export const limits = {
  name: 100, role: 100, company: 100, phone: 32, email: 254,
  area: 120, timeframe: 120, question: 500, requirements: 500,
};

const officialPhone = normalizeMalaysianPhone(publicContact.phone);
export const whatsappVerified = officialPhone.ok && officialPhone.e164 === "+60195193834";

/** The channels offered for an enquiry type, in the Owner's order; email only when its recipient is confirmed. */
export function enquiryChannels(type, recipients = emailRecipients) {
  return CHANNELS[type].filter((channel) => channel !== "email" || Boolean(recipients[type]));
}

function emailDraft(to, subject, lines) {
  const href = `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines.join("\r\n"))}`;
  return { to, subject, text: lines.join("\n"), href: href.length <= MAILTO_MAX ? href : null };
}

function oneLine(value) {
  // A value may not introduce a new label or override surrounding display direction.
  return value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ").trim();
}

function isoDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function sessionDates(sessions, course) {
  if (!course) return [];
  const counts = new Map();
  for (const row of sessions) {
    if (row?.course !== course || !isoDate(row.start_date)) continue;
    counts.set(row.start_date, (counts.get(row.start_date) ?? 0) + 1);
  }
  return [...counts.keys()].filter((day) => counts.get(day) === 1).sort();
}

/** A date as the reader sees it. A session with a note (GO D-4: "Foreigner") carries it in the form and in the message to TERAS. */
export function sessionLabel(value, lang, sessions = [], course = "") {
  const note = sessions.find((row) => row?.course === course && row.start_date === value)?.note;
  const day = new Intl.DateTimeFormat(lang === "ms" ? "ms-MY" : "en-MY", {
    dateStyle: "long",
    timeZone: "Asia/Kuala_Lumpur",
  }).format(new Date(`${value}T00:00:00Z`));
  return note ? `${day}, ${note}` : day;
}

/** The session rows build their link with the site's one enquiryHref(); this opens the same course and date in the W27 form. */
export function toEnquiryForm(href, prefix = "") {
  return `${prefix}/enquiry${new URL(href, "https://example.invalid").search}`;
}

export function enquiryPrefill(query, courses, sessions) {
  const course = courses.find(({ slug }) => slug === query?.course)?.slug ?? "";
  const type = query?.type === "corporate" ? "corporate" : "individual"; // the corporate buttons open the company form
  return {
    type,
    course,
    session: sessionDates(sessions, course).includes(query?.session) ? query.session : "",
    source: SOURCES.includes(query?.source) ? query.source : "",
    ...(type === "corporate" && INDUSTRIES.includes(query?.industry) && { industry: query.industry }),
  };
}

/**
 * The query that reopens the form with the same choices in the other language. Built only from the checked values that
 * enquiryPrefill() accepts, so a name, phone, email, company or free text can never reach the address bar.
 */
export function enquirySearch(selection, courses, sessions) {
  const { type, course, session, source, industry } = enquiryPrefill(selection, courses, sessions);
  const search = new URLSearchParams();
  if (type === "corporate") search.set("type", type);
  if (course) search.set("course", course);
  if (session) search.set("session", session);
  if (industry) search.set("industry", industry);
  if (source) search.set("source", source);
  return search.size ? `?${search}` : "";
}

/**
 * Validates a draft and prepares the message for both channels. Nothing is sent, stored or requested here: `href` opens
 * WhatsApp and `email` is a draft for the visitor's own email app. Both stay null while there are errors or no Privacy Notice.
 */
export function prepareEnquiry({ draft, type, courses, sessions = [], copy, privacyAvailable, recipients = emailRecipients, industry }) {
  const corporate = type === "corporate";
  const course = courses.find(({ slug }) => slug === draft.course);
  const errors = {};
  const values = {};
  const fields = corporate
    ? ["name", "company", "phone", "email", "role", "area", "timeframe", "requirements"]
    : ["name", "phone", "email", "question"];
  const required = corporate
    ? ["name", "company", "phone", "email", "area", "timeframe"]
    : ["name", "phone"];

  for (const field of fields) {
    if (field === "area" && course) continue;
    const raw = draft[field] ?? "";
    values[field] = oneLine(raw);
    if (raw.length > limits[field]) errors[field] = "maxLength";
    else if (required.includes(field) && !values[field]) errors[field] = "required";
  }

  const phone = normalizeMalaysianPhone(values.phone);
  if (values.phone && !phone.ok) errors.phone ??= "phone";
  if (values.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) errors.email ??= "email";
  if (!course && (!corporate || draft.course)) errors.course = "course";
  if (draft.session && (!course || !sessionDates(sessions, course.slug).includes(draft.session))) {
    errors.session = "session";
  }
  if (corporate) {
    if (!PARTICIPANTS.includes(draft.participants)) errors.participants = "option";
    if (!LOCATIONS.includes(draft.location)) errors.location = "option";
  }
  if (Object.keys(errors).length || privacyAvailable !== true) return { errors, href: null, email: null };

  const messageValues = {
    ...values,
    phone: phone.e164,
    course: course?.title,
    courseOrArea: course?.title ?? values.area,
    // The industry page the visitor came from fills the training area. A chosen course replaces the area in the message, so the
    // industry then gets its own line, unless the visitor had changed it.
    industry: course && industry && draft.area === industry ? industry : "",
    session: draft.session ? sessionLabel(draft.session, copy.lang, sessions, course?.slug) : "",
    participants: copy.participants[draft.participants],
    location: copy.locations[draft.location],
  };
  const labels = corporate ? CORPORATE_FIELDS : INDIVIDUAL_FIELDS;
  const lines = labels
    .filter((field) => messageValues[field] && oneLine(messageValues[field]))
    .map((field) => `${copy.labels[field]}: ${oneLine(messageValues[field])}`);
  const message = [copy.titles[type], ...lines];
  let href = null;
  if (whatsappVerified) {
    const url = new URL(`https://wa.me/${officialPhone.e164.slice(1)}`);
    url.searchParams.set("text", message.join("\n"));
    href = url.href;
  }
  const to = recipients[type];
  const subject = `${copy.titles[type]}: ${oneLine(messageValues.courseOrArea)}`;
  return { errors, href, email: to ? emailDraft(to, subject, message) : null };
}
