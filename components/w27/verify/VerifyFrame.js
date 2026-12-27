"use client";

import { createContext, useContext, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { verifyText } from "../../../content/verify";
import { WHATSAPP, PHONE } from "../content";
import W27Header from "../W27Header";
import w27 from "../w27.module.css";
import styles from "./verify.module.css";
import WhatsAppLink from "../../public/WhatsAppLink";

// GO D-1: the Website 2027 frame and the language choice of the certificate verification pages. The QR address /verify/{number}
// is unchanged and opens in English; "?lang=ms" opens in Malay. The EN/BM switch only changes the words already on the page: it
// makes no request, because every request to a result address is a new lookup and is recorded as one.
const Language = createContext("en");
const EMAIL = "training@terasuniversal.com.my";

/** Shows one of two versions that the server has already rendered. */
export function InLanguage({ en, ms }) {
  return useContext(Language) === "ms" ? ms : en;
}

/** The way back to the search page from a QR result. The result page carries its own English link and is kept unchanged; the style
 *  sheet hides that one and this link, in the chosen language, takes its place. */
function VerifyAnother() {
  const lang = useContext(Language);
  return <a className={styles.another} href={lang === "ms" ? "/verify?lang=ms" : "/verify"}>{verifyText[lang].another}</a>;
}

export function VerifySearch({ query }) {
  const lang = useContext(Language);
  const t = verifyText[lang];
  return (
    <form method="get" action="/verify" className={styles.form}>
      {lang === "ms" && <input type="hidden" name="lang" value="ms" />}
      <label htmlFor="verify-q">{t.label}</label>
      <p id="verify-hint" className={styles.hint}>{t.hint}</p>
      <div className={styles.row}>
        <input id="verify-q" name="q" defaultValue={query} aria-describedby="verify-hint" required autoComplete="off" spellCheck={false} />
        <button type="submit" className={`${w27.btn} ${w27.btnGold}`}>{t.submit}</button>
      </div>
    </form>
  );
}

export default function VerifyFrame({ headerMs, footerEn, footerMs, bodyClass, children }) {
  const [lang, setLang] = useState(useSearchParams().get("lang") === "ms" ? "ms" : "en");
  const t = verifyText[lang];
  const isResult = usePathname() !== "/verify";
  const switchLanguage = (event) => {
    const link = event.target.closest?.("a[hreflang]");
    const to = link?.getAttribute("hreflang");
    if (!link || !(to === "en" || to === "ms") || new URL(link.href).pathname !== "/verify" || !link.lang) return;
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.button) return; // a new tab opens the plain search page
    event.preventDefault();
    setLang(to);
  };
  return (
    <Language.Provider value={lang}>
      <div className={`${w27.w27} ${styles.page} ${bodyClass}`} lang={lang} onClickCapture={switchLanguage}>
        <W27Header {...(lang === "ms" && { t: headerMs })} enHref="/verify" msHref="/verify?lang=ms" />
        <main className="verify-page">
          <section className={styles.top}>
            <div className={w27.wrap}><h1>{t.title}</h1><p>{t.lead}</p></div>
          </section>
          <div className={`${w27.wrap} ${styles.content}`}>
            <div className={styles.card}>{children}{isResult && <VerifyAnother />}</div>
            <aside className={styles.side}>
              <h2>{t.where}</h2>
              <ul>{t.places.map(([name, text]) => <li key={name}><b>{name}</b>{text}</li>)}</ul>
              <h2>{t.help}</h2>
              <ul>
                <li><b>{t.email}</b><a href={`mailto:${EMAIL}`}>{EMAIL}</a></li>
                <li><b>{t.whatsapp}</b><WhatsAppLink instead={PHONE} href={WHATSAPP} target="_blank" rel="noreferrer">{PHONE}<span className={w27.srOnly}>{t.newTab}</span></WhatsAppLink></li>
              </ul>
            </aside>
          </div>
        </main>
        {lang === "ms" ? footerMs : footerEn}
      </div>
    </Language.Provider>
  );
}
