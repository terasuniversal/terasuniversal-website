import { courseCatalog } from "../../../data/courseCatalog";
import { privacyPublished } from "../../../lib/privacy-publication";
import { header as headerMs } from "../../../content/ms/w27";
import { w27Body } from "../fonts";
import W27Footer from "../W27Footer";
import W27FooterMs from "../W27FooterMs";
import s from "../w27.module.css";
import EnquiryView from "./EnquiryView";
import { enquiryPrefill } from "./enquiry";
import styles from "./enquiry.module.css";

const courses = courseCatalog.map(({ slug, title }) => ({ slug, title }));

export default function EnquiryPage({ copy, query, sessions = [] }) {
  const { type, course, session, source } = enquiryPrefill(query, courses, sessions);
  const ms = copy.lang === "ms";
  const localePrefix = ms ? "/ms" : "";

  return (
    <div className={`${s.w27} ${w27Body.variable}`} lang={copy.lang}>
      <EnquiryView
        key={`${type}:${course}:${session}`}
        headerText={ms ? headerMs : undefined}
        source={source}
        copy={copy}
        initialType={type}
        initialValues={{ course, session }}
        courses={courses}
        sessions={sessions}
        privacyAvailable={privacyPublished}
      >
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
      </EnquiryView>
      {ms ? <W27FooterMs /> : <W27Footer />}
    </div>
  );
}
