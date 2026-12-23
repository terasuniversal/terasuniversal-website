import { courseCatalog } from "../../../data/courseCatalog";
import { privacyPublished } from "../../../lib/privacy-publication";
import { header as headerMs } from "../../../content/ms/w27";
import { w27Body } from "../fonts";
import W27Header from "../W27Header";
import W27Footer from "../W27Footer";
import W27FooterMs from "../W27FooterMs";
import s from "../w27.module.css";
import EnquiryForm from "./EnquiryForm";
import { enquiryPrefill } from "./enquiry";
import styles from "./enquiry.module.css";

const courses = courseCatalog.map(({ slug, title }) => ({ slug, title }));

export default function EnquiryPage({ copy, query, sessions = [] }) {
  const { type, course, session, source } = enquiryPrefill(query, courses, sessions);
  const ms = copy.lang === "ms";
  const localePrefix = ms ? "/ms" : "";
  const queryString = new URLSearchParams();
  if (type === "corporate") queryString.set("type", type);
  if (course) queryString.set("course", course);
  if (session) queryString.set("session", session);
  if (source) queryString.set("source", source);
  const suffix = queryString.size ? `?${queryString}` : "";

  return (
    <div className={`${s.w27} ${w27Body.variable}`} lang={copy.lang}>
      <W27Header {...(ms && { t: headerMs })} enHref={`/enquiry${suffix}`} msHref={`/ms/enquiry${suffix}`} />
      <main className={styles.main}>
        <section aria-labelledby="enquiry-title" className={`${s.onNavy} ${styles.hero}`}>
          <div className={s.wrap}>
            <h1 id="enquiry-title">{copy.title}</h1>
            <p>{copy.intro}</p>
            <nav className={styles.trainingLinks} aria-label={copy.trainingLinks}>
              <a className={s.link} href={`${localePrefix}/training`}>{copy.catalogue}</a>
              <a className={s.link} href={`${localePrefix}/calendar`}>{copy.calendar}</a>
            </nav>
          </div>
        </section>
        <div className={`${s.wrap} ${styles.content}`}>
          <EnquiryForm
            key={`${type}:${course}:${session}`}
            copy={copy}
            initialType={type}
            initialValues={{ course, session }}
            courses={courses}
            sessions={sessions}
            privacyAvailable={privacyPublished}
          />
        </div>
      </main>
      {ms ? <W27FooterMs /> : <W27Footer />}
    </div>
  );
}
