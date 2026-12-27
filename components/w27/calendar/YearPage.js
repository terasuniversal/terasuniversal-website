import { header } from "../../../content/ms/w27";
import { w27Body } from "../fonts";
import W27Footer from "../W27Footer";
import W27FooterMs from "../W27FooterMs";
import W27Header from "../W27Header";
import s from "../w27.module.css";
import YearCalendar from "./YearCalendar";

// GO D-1: the whole calendar page in either language, shown only when source.js has sessions to show.
export default function YearPage({ lang, calendar }) {
  const ms = lang === "ms";
  return (
    <div className={`${s.w27} ${s.yearPage} ${w27Body.variable}`} lang={lang}>
      <W27Header {...(ms && { t: header })} enHref="/calendar" msHref="/ms/calendar" />
      <YearCalendar lang={lang} {...calendar} />
      {ms ? <W27FooterMs /> : <W27Footer />}
    </div>
  );
}
