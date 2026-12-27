"use client";

import { useState } from "react";
import W27Header from "../W27Header";
import s from "../w27.module.css";
import AssistPanel from "./AssistPanel";
import EnquiryForm from "./EnquiryForm";
import { enquirySearch } from "./enquiry";
import styles from "./enquiry.module.css";

// The header's EN/BM links and this page's own address follow the form: the type, course and date chosen here are still chosen
// after a language change, Back or a reload. Personal details are never part of either. The form reports a choice from its own
// change event, so the form, the links and the address all change in that one event: no click can fall in between.
export default function EnquiryView({ headerText, source, industry, children, ...form }) {
  const [selection, setSelection] = useState({ type: form.initialType, ...form.initialValues });
  const searchFor = (chosen) => enquirySearch({ ...chosen, source, industry }, form.courses, form.sessions);
  const search = searchFor(selection);

  function select(chosen) {
    setSelection(chosen);
    window.history.replaceState(null, "", window.location.pathname + searchFor(chosen)); // same history entry: Back still leaves the page
  }

  return (
    <>
      <W27Header {...(headerText && { t: headerText })} enHref={`/enquiry${search}`} msHref={`/ms/enquiry${search}`} />
      <main className={styles.main}>
        {children}
        <div className={`${s.wrap} ${styles.content}`}>
          <EnquiryForm {...form} onSelection={select} />
          <AssistPanel copy={form.copy} type={selection.type} photo={form.photo} privacyAvailable={form.privacyAvailable} />
        </div>
      </main>
    </>
  );
}
