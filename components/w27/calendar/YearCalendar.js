"use client";

import { useState } from "react";
import { calendarYear } from "../../../content/calendar-year";
import { privacyPublished } from "../../../lib/privacy-publication";
import { PHONE, TEL } from "../content";
import w27 from "../w27.module.css";
import { TRACKS, yearMonths } from "./year-model";
import styles from "./year.module.css";

// GO D-1: the year calendar. Wide screens show the whole year, one row per month and one bar per session; smaller screens show the
// same sessions as a list by month. Every session leads to an enquiry only: no registration, price, venue or seat count.
// GO D-1B: a course that the enquiry form does not list (Scaffolding Supervisor) is asked about on WhatsApp, or by phone while no Privacy
// Notice is published: WhatsApp links exist only with the notice, as in the form and in the list of components/w27/calendar-ms.
const utc = (date) => new Date(`${date}T12:00:00Z`);

export default function YearCalendar({ lang, year, sessions, holidays, sample }) {
  const t = calendarYear[lang];
  const [track, setTrack] = useState("");
  const shown = track ? sessions.filter((row) => row.track === track) : sessions;
  const months = yearMonths({ year, sessions: shown, holidays });
  const format = (date, options) => new Intl.DateTimeFormat(t.locale, { ...options, timeZone: "UTC" }).format(utc(date));
  const dates = (row) => {
    const [a, b] = [row.start, row.end];
    return a.slice(0, 7) === b.slice(0, 7)
      ? `${Number(a.slice(8))}–${Number(b.slice(8))} ${format(a, { month: "long", year: "numeric" })}`
      : `${format(a, { day: "numeric", month: "long" })} – ${format(b, { day: "numeric", month: "long", year: "numeric" })}`;
  };
  const link = (row) => (row.slug
    ? { href: `${t.prefix}/enquiry?${new URLSearchParams({ course: row.slug, session: row.start, source: "calendar" })}` }
    : privacyPublished ? { href: t.whatsapp(row.title, dates(row)), target: "_blank", rel: "noreferrer" } : { href: TEL });
  const ask = (row) => (row.slug || privacyPublished ? t.ask : `${t.ask}: ${PHONE}`);
  const name = (row) => `${ask(row)}: ${row.title}, ${dates(row)}${row.slug || !privacyPublished ? "" : ` (${t.newTab})`}`;

  return (
    <main className={styles.page} lang={lang}>
      <section className={styles.top}><div className={w27.wrap}><h1>{t.title(year)}</h1><p>{t.lead}</p></div></section>
      <div className={`${w27.wrap} ${styles.body}`}>
        {sample && <p className={styles.sample} role="note"><strong>{t.sample}</strong></p>}
        <div className={styles.tools}>
          <div className={styles.filter} role="group" aria-label={t.filter}>
            {["", ...TRACKS].map((key) => <button key={key || "all"} type="button" aria-pressed={track === key} onClick={() => setTrack(key)}>{key ? t.tracks[key] : t.all}</button>)}
          </div>
          <button type="button" className={styles.print} onClick={() => window.print()}>{t.print}</button>
        </div>
        <p className={w27.srOnly} role="status">{t.count(shown.length)}</p>
        <ul className={styles.legend}>
          {TRACKS.map((key) => <li key={key}><i className={styles[key]} />{t.legend[key]}</li>)}
          {holidays.length > 0 && <li><i className={styles.holidayKey} />{t.holiday}</li>}
          <li className={styles.wide}><i className={styles.weekendKey} />{t.weekend}</li>
        </ul>

        <section className={styles.year} aria-label={t.grid}>
          <div className={styles.dayNumbers} aria-hidden="true"><span />{Array.from({ length: 31 }, (_, i) => <span key={i}>{i + 1}</span>)}</div>
          {months.map(({ month, first, days, bars, lanes }) => (
            <div className={styles.month} key={month} style={{ gridTemplateRows: `repeat(${lanes}, 26px)` }}>
              <h2 style={{ gridRow: `1 / span ${lanes}` }}>{format(first, { month: "long" })}</h2>
              {days.filter((day) => day.weekend || day.holiday).map((day) => (
                <span key={day.day} className={`${day.weekend ? styles.weekend : ""} ${day.holiday ? styles.holiday : ""}`} style={{ gridColumn: day.day + 1, gridRow: `1 / span ${lanes}` }} title={day.holiday} />
              ))}
              {bars.map(({ row, from, to, lane, continued }) => {
                const props = { className: `${styles.bar} ${styles[row.track]}`, style: { gridColumn: `${from + 1} / ${to + 2}`, gridRow: lane }, title: `${row.title}, ${dates(row)}` };
                if (row.past) return <span key={row.id} {...props}>{row.short}</span>;
                return <a key={row.id} {...props} {...link(row)} {...(continued ? { "aria-hidden": true, tabIndex: -1 } : { "aria-label": `${row.short}, ${name(row)}` })}>{row.short}</a>;
              })}
            </div>
          ))}
        </section>

        <div className={styles.list}>
          {months.filter((item) => item.starting.length > 0).map(({ month, first, days, starting }) => (
            <section key={month} aria-labelledby={`year-m${month}`}>
              <h2 id={`year-m${month}`}>{format(first, { month: "long" })}</h2>
              <ul>
                {starting.map((row) => (
                  <li key={row.id}>
                    <i className={styles[row.track]} aria-hidden="true" />
                    <div>
                      <h3 lang="en">{row.title}</h3>
                      <p><time dateTime={row.start}>{dates(row)}</time>, {row.days} {t.days}</p>
                      {row.past ? <p>{t.started}</p> : <a {...link(row)} aria-label={name(row)}>{ask(row)}</a>}
                    </div>
                  </li>
                ))}
              </ul>
              {days.filter((day) => day.holiday).map((day) => <p className={styles.dayOff} key={day.day}>{day.day} {format(first, { month: "long" })}: {day.holiday}</p>)}
            </section>
          ))}
        </div>
        <p className={styles.note}>{t.note}</p>
      </div>
    </main>
  );
}
