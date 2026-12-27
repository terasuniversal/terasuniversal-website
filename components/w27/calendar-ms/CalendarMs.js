"use client";

import { useMemo, useState } from "react";
import { publicContact } from "../../../data/publicContact";
import { normalizeMalaysianPhone } from "../../../lib/my-phone.js";
import { privacyPublished } from "../../../lib/privacy-publication";
import { calendarW27 as copy } from "../../../content/ms/calendar-w27";
import w27 from "../w27.module.css";
import styles from "./calendar-ms.module.css";
import WhatsAppLink from "../../public/WhatsAppLink";
import {
  calendarDays, createCalendarModel, formatDateMs, localToday, monthStart, shiftDays, shiftMonth, weekStart,
} from "./calendar-model";

const officialPhone = normalizeMalaysianPhone(publicContact.phone);
const whatsappHref = officialPhone.ok && officialPhone.e164 === "+60195193834"
  ? `https://wa.me/${officialPhone.e164.slice(1)}` : null;

function SessionLink({ row, small = false }) {
  if (row.closed) return null;
  return (
    <a className={small ? styles.dayLink : `${w27.btn} ${w27.btnNavy}`}
      href={row.enquiryHref} aria-label={`${copy.enquire}: ${row.course.title}, ${formatDateMs(row.startDate)}`}>
      {small ? row.course.title : copy.enquire}
    </a>
  );
}

function EmptyNotice({ title, text, error }) {
  return (
    <div className={styles.empty} role={error ? "alert" : "status"}>
      <h2>{title}</h2>
      <p>{text}</p>
      <a href="/ms/enquiry" className={`${w27.btn} ${w27.btnNavy}`}>{copy.enquire}</a>
    </div>
  );
}

function SessionList({ rows, holidays }) {
  return (
    <>
      <ol className={styles.sessions} aria-label={copy.byCourse}>
        {rows.map((row) => (
          <li className={styles.session} key={row.id}>
            <div className={styles.date}>
              <time dateTime={row.startDate}>{formatDateMs(row.startDate)}</time>
              {row.endDate !== row.startDate && <span>hingga <time dateTime={row.endDate}>{formatDateMs(row.endDate)}</time></span>}
            </div>
            <div>
              <h3 lang="en">{row.course.title}</h3>
              <span className={styles.status}>{row.status}</span>
            </div>
            <SessionLink row={row} />
          </li>
        ))}
      </ol>
      {holidays.length > 0 && (
        <div className={styles.holidays}>
          <h3>Cuti Kedah yang disahkan</h3>
          <ul>{holidays.map((holiday) => (
            <li key={`${holiday.date}/${holiday.name}`}>{formatDateMs(holiday.date)} · {holiday.name}</li>
          ))}</ul>
        </div>
      )}
    </>
  );
}

function DateGrid({ anchor, view, rows, holidays }) {
  const days = calendarDays(anchor, view);
  return (
    <div className={styles.gridScroll} role="region" aria-label="Grid tarikh kalendar" tabIndex={0}>
      <ol className={styles.grid}>
        {days.map((date, index) => {
          const sessions = rows.filter((row) => row.startDate === date);
          const dayHolidays = holidays.filter((holiday) => holiday.date === date);
          return (
            <li key={date} className={styles.day} data-outside={view === "month" && date.slice(0, 7) !== anchor.slice(0, 7)}>
              <time dateTime={date} aria-label={formatDateMs(date)}>
                <span>{copy.weekdays[index % 7]}</span> {Number(date.slice(-2))}
              </time>
              {dayHolidays.map((holiday) => <small key={holiday.name}>{holiday.name}</small>)}
              {sessions.map((row) => row.closed
                ? <small key={row.id} lang="en">{row.course.title}</small>
                : <SessionLink key={row.id} row={row} small />)}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export default function CalendarMs({ model: suppliedModel, sessions = [], holidays = [], today = localToday(), loadError = false }) {
  const model = useMemo(() => suppliedModel ?? createCalendarModel(sessions, holidays, today),
    [suppliedModel, sessions, holidays, today]);
  const firstDate = model.sessions.find((row) => !row.closed)?.startDate ?? today;
  const [anchor, setAnchor] = useState(firstDate);
  const [view, setView] = useState("list");
  const [course, setCourse] = useState("");
  const courses = [...new Map(model.sessions.map((row) => [row.course.slug, row.course])).values()];
  const filtered = course ? model.sessions.filter((row) => row.course.slug === course) : model.sessions;
  const days = view === "list" ? [] : calendarDays(anchor, view);
  const heading = view === "month"
    ? formatDateMs(monthStart(anchor), { month: "long", year: "numeric" })
    : view === "week" ? `${formatDateMs(days[0])} – ${formatDateMs(days.at(-1))}` : copy.byCourse;
  const shift = (offset) => setAnchor(view === "month" ? shiftMonth(anchor, offset) : shiftDays(weekStart(anchor), 7 * offset));

  return (
    <main className={`${w27.w27} ${styles.page}`} lang="ms">
      <header className={styles.hero}>
        <div className={styles.wrap}>
          <nav className={styles.nav} aria-label="Navigasi kalendar">
            <a href="/ms/training">{copy.catalogue}</a>
            <a href="/calendar" hrefLang="en">{copy.alternate}</a>
          </nav>
          <h1>{copy.title}</h1>
          <p>{copy.description}</p>
        </div>
      </header>

      <section className={`${styles.wrap} ${styles.workspace}`} aria-label="Jadual latihan">
        {loadError ? <EmptyNotice title={copy.unavailable} text={copy.unavailableText} error /> :
          model.sessions.length === 0 ? <EmptyNotice title={copy.noSessions} text={copy.noSessionsText} /> :
            <>
              <div className={styles.toolbar} aria-label={copy.filters}>
                <label>{copy.course}
                  <select value={course} onChange={(event) => setCourse(event.target.value)}>
                    <option value="">{copy.allCourses}</option>
                    {courses.map((item) => <option key={item.slug} value={item.slug}>{item.title}</option>)}
                  </select>
                </label>
                <div className={styles.views} role="group" aria-label="Paparan">
                  {Object.entries(copy.views).map(([mode, label]) => (
                    <button key={mode} type="button" aria-pressed={view === mode} onClick={() => setView(mode)}>{label}</button>
                  ))}
                </div>
              </div>
              {filtered.length === 0 ? <EmptyNotice title={copy.noMatches} text={copy.noMatchesText} /> :
                <>
                  <div className={styles.period}>
                    <h2 aria-live="polite">{heading}</h2>
                    {view !== "list" && (
                      <div className={styles.views} role="group" aria-label="Tukar tempoh">
                        <button type="button" onClick={() => shift(-1)}>{copy.earlier}</button>
                        <button type="button" onClick={() => shift(1)}>{copy.later}</button>
                      </div>
                    )}
                  </div>
                  {view === "list" ? <SessionList rows={filtered} holidays={model.holidays} /> :
                    <DateGrid anchor={anchor} view={view} rows={filtered} holidays={model.holidays} />}
                </>}
            </>}

        {privacyPublished && !loadError && (
          <div className={styles.contact}>
            {whatsappHref && (
              <WhatsAppLink href={whatsappHref} target="_blank" rel="noopener noreferrer" className={`${w27.btn} ${w27.btnGold}`}>{copy.whatsapp}</WhatsAppLink>
            )}
          </div>
        )}
      </section>
    </main>
  );
}

