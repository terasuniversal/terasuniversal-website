import s from "../../../components/w27/w27.module.css";
import { w27Body } from "../../../components/w27/fonts";
import W27Header from "../../../components/w27/W27Header";
import W27FooterMs from "../../../components/w27/W27FooterMs";
import CalendarMs from "../../../components/w27/calendar-ms/CalendarMs";
import { getW27Calendar } from "../../../components/w27/calendar-ms/calendar-model";
import { scheduleRefused, yearCalendarForPage } from "../../../components/w27/calendar/source";
import YearPage from "../../../components/w27/calendar/YearPage";
import { header } from "../../../content/ms/w27";
import { socialMetadata } from "../../../lib/social-metadata";
import LanguageAlternates from "../../../components/public/LanguageAlternates";

const title = "Kalendar Latihan"; // the root layout's title template adds the brand
const description = "Semak kalendar latihan TERAS dalam Bahasa Melayu dan buat pertanyaan tentang sesi.";
const social = socialMetadata({ title: `${title} | TERAS UNIVERSAL`, description, path: "/ms/calendar" });

export const metadata = {
  title,
  description,
  alternates: { canonical: "/ms/calendar" },
  ...social,
  openGraph: { ...social.openGraph, locale: "ms_MY", alternateLocale: ["en_MY"] },
};

export default async function CalendarPageMs() {
  const year = await yearCalendarForPage(); // GO D-1: empty until an approved schedule exists
  if (year.sessions.length > 0) return <YearPage lang="ms" calendar={year} />;
  const { sessions, today } = getW27Calendar();
  return (
    <div className={`${s.w27} ${w27Body.variable}`} lang="ms">
      <LanguageAlternates en="/calendar" ms="/ms/calendar" />
      <W27Header t={header} enHref="/calendar" msHref="/ms/calendar" />
      <CalendarMs model={{ sessions }} today={today} loadError={scheduleRefused} />
      <W27FooterMs />
    </div>
  );
}
