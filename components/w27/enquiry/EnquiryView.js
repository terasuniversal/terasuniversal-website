"use client";

import { useEffect, useRef, useState } from "react";
import W27Header from "../W27Header";
import s from "../w27.module.css";
import EnquiryForm from "./EnquiryForm";
import { enquirySearch } from "./enquiry";
import styles from "./enquiry.module.css";

// The header's EN/BM links and this page's own address follow the form: the type, course and date chosen here are still chosen
// after a language change, Back or a reload. Personal details are never part of either.
export default function EnquiryView({ headerText, source, children, ...form }) {
  const [selection, setSelection] = useState({ type: form.initialType, ...form.initialValues });
  const search = enquirySearch({ ...selection, source }, form.courses, form.sessions);
  const shown = useRef(search);

  useEffect(() => {
    if (shown.current === search) return;
    shown.current = search;
    window.history.replaceState(null, "", window.location.pathname + search); // same history entry: Back still leaves the page
  }, [search]);

  return (
    <>
      <W27Header {...(headerText && { t: headerText })} enHref={`/enquiry${search}`} msHref={`/ms/enquiry${search}`} />
      <main className={styles.main}>
        {children}
        <div className={`${s.wrap} ${styles.content}`}>
          <EnquiryForm {...form} onSelection={setSelection} />
        </div>
      </main>
    </>
  );
}
