"use client";

import { useEffect, useId, useRef, useState } from "react";
import s from "../w27.module.css";
import styles from "./enquiry.module.css";
import { limits, prepareEnquiry, sessionDates, sessionLabel, whatsappVerified } from "./enquiry";

function Field({ id, label, value, required, optional, limit, error, hint, type, options, multiline,
  wide, onChange }) {
  const props = {
    id,
    value,
    onChange: (event) => onChange(event.target.value),
    required,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined,
  };
  return (
    <div className={wide ? `${styles.field} ${styles.wide}` : styles.field}>
      <label htmlFor={id}>
        {label}{optional && <span className={styles.optional}> ({optional})</span>}
      </label>
      {hint && <p id={`${id}-hint`} className={styles.hint}>{hint}</p>}
      {options ? (
        <select {...props}>
          {options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
        </select>
      ) : multiline ? (
        <textarea {...props} maxLength={limit} rows={3} />
      ) : (
        <input {...props} maxLength={limit} type={type ?? "text"} />
      )}
      {error && <p id={`${id}-error`} className={styles.error} role="alert">{error}</p>}
    </div>
  );
}

export default function EnquiryForm({ copy, courses, sessions = [], initialValues = {}, privacyAvailable }) {
  const id = useId();
  const formRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [type, setType] = useState("individual");
  const [draft, setDraft] = useState(initialValues);
  const [errors, setErrors] = useState({});
  const corporate = type === "corporate";
  const canOpen = privacyAvailable === true && whatsappVerified;

  useEffect(() => {
    setReady(true);
  }, []);

  function changeType(kind) {
    setType(kind);
    setDraft(({ name, phone, email, course, session }) => ({ name, phone, email, course, session }));
    setErrors({});
  }

  function change(field, value) {
    setDraft((current) => {
      if (field === "course") return { ...current, course: value, session: "" };
      return { ...current, [field]: value };
    });
    setErrors((current) => {
      const next = { ...current };
      delete next[field];
      if (field === "course") {
        delete next.area;
        delete next.session;
      }
      return next;
    });
  }

  function field(key, overrides = {}) {
    const error = copy.errors[errors[key]]?.replace("{limit}", String(limits[key]));
    return {
      id: `${id}-${key}`,
      label: copy.labels[key],
      value: draft[key] ?? "",
      optional: overrides.required === false && copy.optional,
      limit: limits[key],
      error,
      onChange: (value) => change(key, value),
      ...overrides,
    };
  }

  function submit(event) {
    event.preventDefault();
    if (!ready || !canOpen) return;

    const result = prepareEnquiry({ draft, type, courses, sessions, copy, privacyAvailable });
    setErrors(result.errors);
    if (result.href) {
      window.open(result.href, "_blank", "noopener,noreferrer");
      return;
    }

    // Wait for the field error and its description to be rendered before announcing focus.
    window.requestAnimationFrame(() => {
      formRef.current?.querySelector('[aria-invalid="true"]')?.focus();
    });
  }

  const listedCourses = courses.map(({ slug, title }) => [slug, title]);
  const matchingDates = sessionDates(sessions, draft.course);
  const dates = matchingDates.map((date) => [date, sessionLabel(date, copy.lang)]);
  const privacyHref = copy.lang === "ms" ? "/privacy/ms" : "/privacy";

  return (
    <div className={styles.panel}>
      <fieldset className={styles.mode}>
        <legend>{copy.enquiryType}</legend>
        <div className={styles.modeOptions}>
          {["individual", "corporate"].map((kind) => (
            <label key={kind} className={styles.modeChoice}>
              <input type="radio" name={`${id}-type`} value={kind} checked={type === kind}
                onChange={() => changeType(kind)} />
              <span>{copy[kind]}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <form ref={formRef} noValidate autoComplete="off" onSubmit={submit}>
        <div className={styles.fields}>
          <Field {...field("name", { required: true })} />
          {corporate && <>
            <Field {...field("role", { required: false })} />
            <Field {...field("company", { required: true, wide: true })} />
          </>}
          <Field {...field("phone", { type: "tel", required: true })} />
          <Field {...field("email", { type: "email", required: corporate })} />
          <Field {...field("course", {
            required: !corporate, optional: false, wide: true,
            options: [["", copy.chooseCourse], ...listedCourses],
          })} />
          {corporate && !draft.course && (
            <Field {...field("area", {
              label: copy.trainingArea, hint: copy.trainingAreaHint, required: true, wide: true,
            })} />
          )}
          {corporate && <>
            <Field {...field("participants", {
              required: true, options: [["", copy.chooseOption], ...Object.entries(copy.participants)],
            })} />
            <Field {...field("location", {
              required: true, options: [["", copy.chooseOption], ...Object.entries(copy.locations)],
            })} />
            <Field {...field("timeframe", { required: true, wide: true })} />
          </>}
          {(!corporate || draft.course) && (
            <Field {...field("session", {
              required: false, wide: true, options: [["", copy.datePending], ...dates],
            })} />
          )}
          <Field {...field(corporate ? "requirements" : "question", {
            required: false, multiline: true, wide: true,
          })} />
        </div>

        <div className={styles.privacy} id={`${id}-privacy`}>
          <p>{copy.privacyShort}</p>
          {privacyAvailable === true ? (
            <a className={s.link} href={privacyHref} hrefLang={copy.lang} target="_blank" rel="noopener noreferrer">
              {copy.privacyNotice}<span className={s.srOnly}>{copy.newTab}</span>
            </a>
          ) : (
            <p role="status">{copy.privacyUnavailable}</p>
          )}
          {!whatsappVerified && <p role="status">{copy.whatsappUnavailable}</p>}
        </div>
        <button type="submit" disabled={!ready || !canOpen} className={styles.submit}
          aria-describedby={`${id}-privacy`}>
          {copy.openWhatsApp}<span className={s.srOnly}>{copy.newTab}</span>
        </button>
      </form>
    </div>
  );
}
