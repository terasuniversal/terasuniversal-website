import { courseCatalog } from "../../../data/courseCatalog";
import { findIndustry } from "../../../data/industries";
import { privacyPublished } from "../../../lib/privacy-publication";
import { header as headerMs } from "../../../content/ms/w27";
import { w27Body } from "../fonts";
import W27Footer from "../W27Footer";
import W27FooterMs from "../W27FooterMs";
import s from "../w27.module.css";
import { assistImage } from "../media";
import { getYearCalendar } from "../calendar/source";
import EnquiryView from "./EnquiryView";
import { enquiryPrefill } from "./enquiry";
import styles from "./enquiry.module.css";

const courses = courseCatalog.map(({ slug, title }) => ({ slug, title }));

// GO D-1: the dates of the year calendar can be chosen in the form too (none until an approved schedule exists).
const yearDates = () => getYearCalendar().sessions.filter((row) => row.slug && !row.past).map((row) => ({ course: row.slug, start_date: row.start, ...(row.note && { note: row.note }) }));

export default function EnquiryPage({ copy, query, sessions: listed = [] }) {
  const sessions = [...listed, ...yearDates()];
  const { type, course, session, source, industry } = enquiryPrefill(query, courses, sessions);
  // The industry the visitor was reading about fills the training area of a company enquiry; it stays editable.
  const area = industry && (copy.industries?.[industry] ?? findIndustry(industry).name);
  const ms = copy.lang === "ms";
  const localePrefix = ms ? "/ms" : "";

  return (
    <div className={`${s.w27} ${w27Body.variable}`} lang={copy.lang}>
      <EnquiryView
        key={`${type}:${course}:${session}`}
        headerText={ms ? headerMs : undefined}
        source={source}
        industry={industry}
        copy={copy}
        initialType={type}
        initialValues={{ course, session, area }}
        courses={courses}
        sessions={sessions}
        privacyAvailable={privacyPublished}
        photo={assistImage}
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
