import s from "../../../components/w27/w27.module.css";
import c from "../../../components/w27/trainingMs.module.css";
import { w27Body } from "../../../components/w27/fonts";
import W27Header from "../../../components/w27/W27Header";
import W27FooterMs from "../../../components/w27/W27FooterMs";
import W27StickyCta from "../../../components/w27/W27StickyCta";
import { PHONE, TEL, WHATSAPP } from "../../../components/w27/content";
import { final, header, newTab, sticky } from "../../../content/ms/w27";
import { courses, groups, metadata as meta, page } from "../../../content/ms/training";
import { findCourse } from "../../../data/courseCatalog";
import { socialMetadata } from "../../../lib/social-metadata";
import WhatsAppLink from "../../../components/public/WhatsAppLink";
import LanguageAlternates from "../../../components/public/LanguageAlternates";

// Bahasa Melayu programme information, /ms/training (W27 P2-f, local until a separate GO-GIT). One server-rendered page with
// every catalogue course, so a Malay reader gets duration, assessment and entry requirements without leaving the language. The
// English catalogue and course pages are not changed; each course links to its own page for booking and dates.
// It has its own canonical, and the same hreflang set as /training (GO D-3, LanguageAlternates).
const social = socialMetadata({ title: meta.title, description: meta.description, path: "/ms/training" });
export const metadata = {
  title: { absolute: meta.title },
  description: meta.description,
  alternates: { canonical: "/ms/training" },
  ...social,
  openGraph: { ...social.openGraph, locale: "ms_MY", alternateLocale: ["en_MY"] },
};

const L = page.labels;
const List = ({ items }) => <ul className={c.list}>{items.map((item) => <li key={item}>{item}</li>)}</ul>;

function Course({ slug }) {
  const t = courses[slug];
  const title = findCourse(slug).title; // the official name, from the catalogue
  const learn = t.objectives ?? t.modules;
  const facts = [[L.duration, t.duration], [L.delivery, t.delivery], [L.assessment, t.assessment], [L.completion, t.completion]].filter(([, value]) => value);
  return (
    <article className={c.course} id={slug} aria-labelledby={`${slug}-h`}>
      <div>
        <h3 id={`${slug}-h`} lang="en">{title}</h3>
        <p>{t.summary}</p>
        <dl className={c.facts}>{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        <div className={c.links}>
          <a className={`${s.btn} ${s.btnNavy} ${s.btnSm}`} href={`/ms/enquiry?course=${encodeURIComponent(slug)}&source=course-enquire`}>{page.enquire}<span className={s.srOnly}>: {title}</span></a>
          <a className={s.link} href={`/training/${slug}`} hrefLang="en">{page.courseLink}<span className={s.srOnly}>: {title}</span></a>
        </div>
      </div>
      <div>
        {t.entry && <><h4>{L.entry}</h4><List items={t.entry} /></>}
        <h4>{t.objectives ? L.learn : L.modules}</h4><List items={learn} />
        {t.objectives && t.modules !== t.objectives && <><h4>{L.modules}</h4><List items={t.modules} /></>}
        <h4>{L.audience}</h4><List items={t.audience} />
      </div>
    </article>
  );
}

export default function MalayTrainingPage() {
  return (
    <div className={`${s.w27} ${w27Body.variable}`} lang="ms">
      <LanguageAlternates en="/training" ms="/ms/training" />
      <W27Header t={header} enHref="/training" msHref="/ms/training" />
      <main>
        <section className={`${s.onNavy} ${c.top}`} aria-labelledby="w27-tr-h">
          <div className={s.wrap}>
            <p className={s.kicker}>{page.kicker}</p>
            <h1 id="w27-tr-h" className={c.title}>{page.title}</h1>
            <p className={c.lead}>{page.lead}</p>
            <p>{page.nameNote}</p>
            <div className={s.ctas} id="w27-hero-ctas"><a className={`${s.btn} ${s.btnGold}`} href="/calendar" hrefLang="en">{page.calendar}</a><a className={`${s.btn} ${s.btnLine}`} href="/ms/enquiry?type=corporate&source=direct">{page.proposal}</a></div>
            <nav className={c.jump} aria-label={page.jump}>{groups.map((g) => <a key={g.id} href={`#${g.id}`}>{g.title}</a>)}</nav>
          </div>
        </section>
        {groups.map((g, i) => (
          <section key={g.id} className={i % 2 ? `${s.sec} ${s.mist}` : s.sec} id={g.id} aria-labelledby={`${g.id}-h`}>
            <div className={s.wrap}>
              <div className={s.secHead}><div><p className={s.kicker}>{g.official}</p><h2 id={`${g.id}-h`}>{g.title}</h2><p>{g.text}</p></div></div>
              {g.slugs.map((slug) => <Course key={slug} slug={slug} />)}
              {g.slugs.length === 0 && (
                <div className={`${c.course} ${c.open}`}>
                  <div><p>{page.supervisor.text}</p><a className={s.link} href="/ms/enquiry?source=direct">{page.supervisor.link}</a></div>
                  <dl className={c.facts}>{page.supervisor.levels.map(([k, v]) => <div key={k}><dt lang="en">{k}</dt><dd>{v}</dd></div>)}</dl>
                </div>
              )}
            </div>
          </section>
        ))}
        <section className={s.final} id="contact" aria-labelledby="w27-final-h">
          <div className={s.wrap}>
            <h2 id="w27-final-h">{final.title}</h2>
            <p>{final.text}</p>
            <div className={s.ctas} id="w27-final-ctas"><a className={`${s.btn} ${s.btnGold}`} href="/ms/enquiry?type=corporate&source=direct">{final.primary}</a><a className={`${s.btn} ${s.btnLine}`} href="/ms/enquiry?source=direct">{final.secondary}</a></div>
            <p className={s.contact}>{final.contact[0]} <a href={TEL}>{PHONE}</a> · <WhatsAppLink instead={final.contact[1]} href={WHATSAPP} target="_blank" rel="noreferrer">{final.contact[1]}<span className={s.srOnly}>{newTab}</span></WhatsAppLink> {final.contact[2]}.</p>
          </div>
        </section>
      </main>
      <W27FooterMs />
      <W27StickyCta t={sticky} hrefLang="en" />
    </div>
  );
}
