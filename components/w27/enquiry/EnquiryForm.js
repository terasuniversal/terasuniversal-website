"use client";

import { useEffect, useId, useRef, useState } from "react";
import s from "../w27.module.css";
import styles from "./enquiry.module.css";
import { emailRecipients, enquiryChannels, limits, prepareEnquiry, sessionDates, sessionLabel, whatsappVerified } from "./enquiry";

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

export default function EnquiryForm({ copy, courses, sessions = [], initialType = "individual", initialValues = {}, privacyAvailable, onSelection }) {
  const id = useId();
  const formRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [type, setType] = useState(initialType);
  const [draft, setDraft] = useState(initialValues);
  const [errors, setErrors] = useState({});
  const [email, setEmail] = useState(null);
  const [copied, setCopied] = useState(false);
  const messageRef = useRef(null);
  const corporate = type === "corporate";
  const channels = enquiryChannels(type);
  const [primary, secondary] = channels;
  const canOpen = (channel) => ready && privacyAvailable === true && (channel === "email" || whatsappVerified);

  useEffect(() => {
    setReady(true);
  }, []);

  function changeType(kind) {
    setType(kind);
    setDraft(({ name, phone, email, course, session }) => ({ name, phone, email, course, session, area: initialValues.area }));
    setErrors({});
    setEmail(null);
    onSelection?.({ type: kind, course: draft.course, session: draft.session });
  }

  function change(field, value) {
    setEmail(null);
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
    if (field === "course") onSelection?.({ type, course: value, session: "" });
    if (field === "session") onSelection?.({ type, course: draft.course, session: value });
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

  function open(channel) {
    if (!canOpen(channel)) return;

    const result = prepareEnquiry({ draft, type, courses, sessions, copy, privacyAvailable, industry: initialValues.area });
    setErrors(result.errors);
    setCopied(false);
    if (channel === "email" && result.email) {
      setEmail(result.email);
      if (result.email.href) window.open(result.email.href, "_self");
      return;
    }
    if (channel === "whatsapp" && result.href) {
      window.open(result.href, "_blank", "noopener,noreferrer");
      return;
    }

    // Wait for the field error and its description to be rendered before announcing focus.
    window.requestAnimationFrame(() => {
      formRef.current?.querySelector('[aria-invalid="true"]')?.focus();
    });
  }

  async function copyMessage() {
    try {
      await navigator.clipboard.writeText(email.text);
      setCopied(true);
    } catch {
      messageRef.current?.select(); // the browser refused: leave the text selected for a manual copy
    }
  }

  const label = (channel) => (channel === "email" ? copy.openEmail : <>{copy.openWhatsApp}<span className={s.srOnly}>{copy.newTab}</span></>);
  const listedCourses = courses.map(({ slug, title }) => [slug, title]);
  const matchingDates = sessionDates(sessions, draft.course);
  const dates = matchingDates.map((date) => [date, sessionLabel(date, copy.lang, sessions, draft.course)]);
  const privacyHref = copy.lang === "ms" ? "/privacy/ms" : "/privacy";

  return (
    // Every control stays disabled until this component is running. A choice made earlier would show on screen but be unknown to
    // the form, its recipient and the language links.
    <fieldset role="presentation" className={styles.panel} disabled={!ready}>
      <fieldset className={styles.mode}>
        <legend>{copy.enquiryType}</legend>
        <div className={styles.modeOptions}>
          {["individual", "corporate"].map((kind) => (
            <label key={kind} className={styles.modeChoice}>
              {/* form=: with the form's autocomplete off, the browser does not restore an old choice behind the form's back. */}
              <input type="radio" form={`${id}-form`} name={`${id}-type`} value={kind} checked={type === kind}
                onChange={() => changeType(kind)} />
              <span>{copy[kind]}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <form id={`${id}-form`} ref={formRef} noValidate autoComplete="off" onSubmit={(event) => { event.preventDefault(); open(primary); }}>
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
          <p>{copy.privacyShort}{channels.includes("email") && ` ${copy.privacyEmail}`}</p>
          {privacyAvailable === true ? (
            <a className={s.link} href={privacyHref} hrefLang={copy.lang} target="_blank" rel="noopener noreferrer">
              {copy.privacyNotice}<span className={s.srOnly}>{copy.newTab}</span>
            </a>
          ) : (
            <p role="status">{copy.privacyUnavailable}</p>
          )}
          {!whatsappVerified && <p role="status">{copy.whatsappUnavailable}</p>}
        </div>
        <div className={styles.actions}>
          <button type="submit" disabled={!canOpen(primary)} className={styles.submit} aria-describedby={`${id}-privacy`}>
            {label(primary)}
          </button>
          {secondary && (
            <button type="button" disabled={!canOpen(secondary)} className={`${styles.submit} ${styles.secondary}`}
              aria-describedby={`${id}-privacy`} onClick={() => open(secondary)}>
              {label(secondary)}
            </button>
          )}
        </div>
        {channels.includes("email") && (
          <p className={styles.address}>{copy.emailAddress} {privacyAvailable === true
            ? <a href={`mailto:${emailRecipients[type]}`}>{emailRecipients[type]}</a>
            : emailRecipients[type]}</p>
        )}
        {email && (
          <div className={styles.draft}>
            <p role="status">{email.href ? copy.emailReady : copy.emailLong}</p>
            <label htmlFor={`${id}-message`}>{copy.emailMessage}</label>
            <textarea id={`${id}-message`} ref={messageRef} readOnly rows={8} value={email.text} />
            <button type="button" className={`${styles.submit} ${styles.secondary}`} onClick={copyMessage}>{copy.copyMessage}</button>
            <span role="status" className={styles.copied}>{copied ? copy.copied : ""}</span>
          </div>
        )}
      </form>
    </fieldset>
  );
}
