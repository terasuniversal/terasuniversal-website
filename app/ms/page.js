import s from "../../components/w27/w27.module.css";
import { w27Body } from "../../components/w27/fonts";
import W27Header from "../../components/w27/W27Header";
import W27Hero from "../../components/w27/W27Hero";
import W27FooterMs from "../../components/w27/W27FooterMs";
import W27StickyCta from "../../components/w27/W27StickyCta";
import W27Stream from "../../components/w27/W27Stream";
import W27Testimonial from "../../components/w27/W27Testimonial";
import { jkkpCredentialText } from "../../components/w27/credentials";
import { Img, PhotoSlot, Panel, ResponsiveImg } from "../../components/w27/W27Photo";
import { homeImages, programmeImages, testimonialMedia } from "../../components/w27/media";
import { malayDuration, malaySessionLabels } from "../../components/w27/sessionsMs";
import { articleSlugs, PHONE, TEL, WHATSAPP } from "../../components/w27/content";
import * as ms from "../../content/ms/w27";
import { insights } from "../../data/insights";
import { courseCatalog } from "../../data/courseCatalog";
import { getUpcomingSchedules } from "../../components/w27/calendar/schedules";
import { describeSession } from "../../lib/session-display";
import { catalogueCourseForSession, catalogueDurationText } from "../../lib/course-session-map";
import { enquiryHref } from "../../components/public/PrimaryCtaGroup";
import { toEnquiryForm } from "../../components/w27/enquiry/enquiry";
import { CANONICAL_ORIGIN } from "../../lib/canonical-origin";
import { socialMetadata } from "../../lib/social-metadata";
import WhatsAppLink from "../../components/public/WhatsAppLink";

// Bahasa Melayu homepage, /ms (W27 P2-f, OWNER GO "GO-W27-P2F-BILINGUAL-LOCAL"; local until a separate GO-GIT). Same C2.1
// sections, order, images, links and motion as the English homepage (app/page.js, which stays the default and is not changed);
// only the words differ, all of them from content/ms/w27.js. scripts/w27-ms-contract.mts keeps the two pages in step.
const social = socialMetadata({ title: ms.metadata.socialTitle, description: ms.metadata.description, path: "/ms" });
export const metadata = {
  title: { absolute: ms.metadata.title },
  description: ms.metadata.description,
  keywords: ms.metadata.keywords,
  // hreflang: components/w27/W27Alternates.js, rendered by the hero on "/" and here, so both pages carry the same set.
  alternates: { canonical: "/ms" },
  ...social,
  openGraph: { ...social.openGraph, locale: "ms_MY", alternateLocale: ["en_MY"] },
};

const pageSchema = {
  "@context": "https://schema.org", "@type": "WebPage", "@id": `${CANONICAL_ORIGIN}/ms#webpage`, url: `${CANONICAL_ORIGIN}/ms`,
  name: ms.metadata.title, description: ms.metadata.description, inLanguage: "ms-MY",
  isPartOf: { "@id": `${CANONICAL_ORIGIN}/#website` }, about: { "@id": `${CANONICAL_ORIGIN}/#organization` },
};

const withAlt = (images) => Object.fromEntries(Object.entries(images).map(([key, image]) => [key, image && { ...image, alt: ms.images[image.msAlt ?? key] }]));
const photos = withAlt(homeImages);
const cards = withAlt(programmeImages);
const clip = testimonialMedia && { ...testimonialMedia, ...ms.testimonial.media };
const Slot = ({ name, className }) => <PhotoSlot image={photos[name]} className={className} label={ms.panels[name]} />;
const NewTab = () => <span className={s.srOnly}>{ms.newTab}</span>;

export const revalidate = 60; // the session list, as on the English homepage

export default async function MalayHomePage() {
  const rows = (await getUpcomingSchedules()).map((session) => {
    const course = catalogueCourseForSession(session, courseCatalog);
    const slug = course?.slug ?? null;
    const view = describeSession(session, { locale: "ms-MY" });
    const text = malaySessionLabels(view, ms.calendar.session);
    return {
      ...text,
      id: session.id,
      title: session.title,
      dateText: view.dateText,
      feeAmount: view.feeAmount,
      category: ms.calendar.session.categories[course?.category] ?? course?.category ?? "",
      courseHref: slug ? `/ms/training#${slug}` : null,
      duration: malayDuration(catalogueDurationText(course), ms.calendar.session.days),
      // The same destinations as the English homepage: registration, course page or the enquiry form (here in Malay).
      actionHref: view.action.type === "register" ? view.action.href
        : view.action.type === "details" && slug ? `/training/${slug}`
          : toEnquiryForm(enquiryHref({ course: slug ?? undefined, session: session.start_date, source: "calendar" }), "/ms"),
      actionAria: `${text.actionLabel}: ${session.title}, ${view.dateText}`,
    };
  });
  const articles = articleSlugs.map((slug) => insights.find((a) => a.slug === slug)).filter(Boolean);
  const { about, calendar, credentials: creds, facilities, final, journeys: { corporate, individual, ...journeys }, programmesText, resources, stories, tracksText, why } = ms;

  return (
    <div className={`${s.w27} ${w27Body.variable}`} lang="ms"><W27Stream>
      <W27Header t={ms.header} />
      <main>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(pageSchema).replace(/</g, "\\u003c") }} />
        <W27Hero content={ms.hero} t={ms.heroText} hrefLang="en" />

        <section className={s.creds} id="recognition" aria-labelledby="w27-creds-h">
          <div className={`${s.wrap} ${s.credsGrid}`}>
            <h2 id="w27-creds-h" className={s.credsTitle}>{creds.title}</h2>
            <div className={s.cred}><b>{creds.jkkp}</b><span>{jkkpCredentialText(Date.now(), creds.jkkpText)}</span></div>
            {[creds.hrd, creds.ssm].map(([title, text]) => <div key={title} className={s.cred}><b>{title}</b><span>{text}</span></div>)}
            <a className={`${s.cred} ${s.credVerify}`} href="/verify?lang=ms"><b>{creds.verify[0]}</b><span>{creds.verify[1]}</span></a>
          </div>
        </section>

        <section className={s.sec} id="about" aria-labelledby="w27-intro-h">
          <div className={`${s.wrap} ${s.introGrid}`}>
            <div>
              <p className={s.kicker}>{about.kicker}</p>
              <h2 id="w27-intro-h">{about.title}</h2>
              <p className={s.lead}>{about.lead}</p>
              <p className={s.sub}>{about.text}</p>
              <a className={s.link} href="/about" hrefLang="en">{about.link}</a>
            </div>
            <figure className={s.duo}>
              <Slot name="aboutYard" className={s.duoBig} />
              <Slot name="aboutTrainer" className={s.duoSmall} />
              <figcaption>{about.caption}</figcaption>
            </figure>
          </div>
        </section>

        <section className={`${s.sec} ${s.mist}`} id="journeys" aria-labelledby="w27-jr-h">
          <div className={s.wrap}>
            <div className={s.secHead}><div><p className={s.kicker}>{journeys.kicker}</p><h2 id="w27-jr-h">{journeys.title}</h2><p>{journeys.text}</p></div></div>
            <div className={s.journeys}>
              <article className={`${s.jr} ${s.jrCorp}`} id="journey-corporate" aria-labelledby="w27-jc-h">
                <Slot name="corporate" />
                <div className={s.jrBody}>
                  <p className={s.jrTag}>{corporate.tag}</p>
                  <h3 id="w27-jc-h">{corporate.title}</h3>
                  <p>{corporate.text}</p>
                  <ol className={s.steps}>{corporate.steps.map(([b, t]) => <li key={b}><b>{b}</b><span>{t}</span></li>)}</ol>
                  <div className={s.jrCtas}><a className={`${s.btn} ${s.btnGold}`} href="/ms/enquiry?type=corporate&source=direct">{corporate.primary}</a><a className={`${s.btn} ${s.btnLine}`} href="#contact">{corporate.secondary}</a></div>
                </div>
              </article>
              <article className={s.jr} id="journey-individual" aria-labelledby="w27-ji-h">
                <Slot name="individual" />
                <div className={s.jrBody}>
                  <p className={s.jrTag}>{individual.tag}</p>
                  <h3 id="w27-ji-h">{individual.title}</h3>
                  <p>{individual.text}</p>
                  <ol className={s.steps}>{individual.steps.map(([b, t]) => <li key={b}><b>{b}</b><span>{t}</span></li>)}</ol>
                  <div className={s.jrCtas}><a className={`${s.btn} ${s.btnNavy}`} href="/calendar" hrefLang="en">{individual.primary}</a><WhatsAppLink className={`${s.btn} ${s.btnGhost}`} href={WHATSAPP} target="_blank" rel="noreferrer">{individual.secondary}<NewTab /></WhatsAppLink></div>
                </div>
              </article>
            </div>
          </div>
        </section>

        <section className={s.sec} id="programmes" aria-labelledby="w27-prog-h">
          <div className={s.wrap}>
            <div className={s.secHead}><div><p className={s.kicker}>{programmesText.kicker}</p><h2 id="w27-prog-h">{programmesText.title}</h2></div><a className={s.link} href="/ms/training">{programmesText.link}</a></div>
            <div className={s.progGrid}>
              {ms.programmes.map((p) => {
                const id = `w27-p-${p.official.replace(/\W+/g, "-").toLowerCase()}`;
                return (
                  <article key={p.official} className={p.open ? `${s.prog} ${s.progOpen}` : s.prog} aria-labelledby={id}>
                    {p.image ? <Img image={cards[p.image]} /> : <Panel />}
                    <div className={s.progBody}>
                      <p className={s.cat}>{p.cat}</p>
                      <h3 id={id}>{p.name}</h3>
                      <ul>{p.rows.map(([n, d]) => <li key={n}>{n}<span className={/disahkan|skop/i.test(d) ? s.tbc : undefined}>{d}</span></li>)}</ul>
                      <p className={s.note}>{p.note}</p>
                      <a className={s.link} href={p.href}>{p.link}</a>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section className={`${s.sec} ${s.onNavy}`} id="courses" aria-labelledby="w27-tracks-h">
          <div className={s.wrap}>
            <div className={s.secHead}><div><p className={s.kicker}>{tracksText.kicker}</p><h2 id="w27-tracks-h">{tracksText.title}</h2></div></div>
            <ul className={s.rules}>{tracksText.rules.map(([b, t]) => <li key={b}><span><b>{b}</b> {t}</span></li>)}</ul>
            <div className={s.tracks}>
              {ms.tracks.map((t) => (
                <div key={t.name} className={t.open ? `${s.track} ${s.trackOpen}` : s.track}>
                  <p className={s.trackTag}>{t.tag}</p><h3>{t.name}</h3><p className={s.sub}>{t.sub}</p>
                  <ol className={s.lifts} aria-label={tracksText.levels(t.name)}>{t.levels.map(([b, sp]) => <li key={b} lang="en"><b>{b === "Intermediate" ? <>Inter&shy;mediate</> : b}</b><span>{sp}</span></li>)}</ol>
                  <p className={s.trackBase}>{t.base}</p>
                </div>
              ))}
            </div>
            <div className={s.also}><p><b>{tracksText.safety[0]}</b> {tracksText.safety[1]}</p><a className={`${s.btn} ${s.btnLine} ${s.btnSm}`} href="/ms/training#keselamatan">{tracksText.safetyLink}</a></div>
          </div>
        </section>

        <section className={s.sec} aria-labelledby="w27-why-h">
          <div className={`${s.wrap} ${s.whyGrid}`}>
            <div><p className={s.kicker}>{why.kicker}</p><h2 id="w27-why-h">{why.title}</h2><p className={s.sub}>{why.text}</p></div>
            <div className={s.whyItems}>{why.items.map(([h, p]) => <div key={h} className={s.whyItem}><h3>{h}</h3><p>{p}</p></div>)}</div>
          </div>
        </section>

        <section className={`${s.sec} ${s.onNavy}`} id="facilities" aria-labelledby="w27-facil-h">
          <div className={s.wrap}>
            <div className={s.secHead}><div><p className={s.kicker}>{facilities.kicker}</p><h2 id="w27-facil-h">{facilities.title}</h2></div><a className={s.link} href="/about#about-facilities-title" hrefLang="en">{facilities.link}</a></div>
            <div className={s.facilGrid}>
              <Slot name="facilityAerial" className={s.f1} />
              <Slot name="facilityWah" />
              <Slot name="facilityInspection" />
              <Slot name="facilityClassroom" className={s.f4} />
            </div>
          </div>
        </section>

        <section className={`${s.sec} ${s.mist}`} id="industries" aria-labelledby="w27-ind-h">
          <div className={s.wrap}>
            <div className={s.secHead}><div><p className={s.kicker}>{ms.industriesText.kicker}</p><h2 id="w27-ind-h">{ms.industriesText.title}</h2><p>{ms.industriesText.note}</p></div></div>
            <ul className={s.indGrid}>{ms.industries.map(([n, d, slug]) => <li key={slug}><a href={`/industries/${slug}`} hrefLang="en"><b>{n}</b><span>{d}</span></a></li>)}</ul>
          </div>
        </section>

        <section className={s.sec} id="upcoming-training" aria-labelledby="w27-cal-h">
          <div className={s.wrap}>
            <div className={s.secHead}><div><p className={s.kicker}>{calendar.kicker}</p><h2 id="w27-cal-h">{calendar.title}</h2></div><a className={s.link} href="/calendar" hrefLang="en">{calendar.link}</a></div>
            {rows.length > 0 ? (
              <div className={s.cal} role="table" aria-label={calendar.table}>
                <div className={`${s.calRow} ${s.calRowFee} ${s.calHead}`} role="row">{calendar.head.map((h, i) => <span key={h} role="columnheader">{i === calendar.head.length - 1 ? <span className={s.srOnly}>{h}</span> : h}</span>)}</div>
                {rows.map((row) => (
                  <div key={row.id} className={`${s.calRow} ${s.calRowFee}`} role="row">
                    <span role="cell">{row.courseHref ? <a className={s.calTitle} href={row.courseHref}><b>{row.title}</b></a> : <b>{row.title}</b>}{row.category && <span className={s.calCat}>{row.category}</span>}</span>
                    <span className={s.calDate} role="cell">{row.dateText}</span>
                    <span role="cell">{row.duration ?? calendar.noDuration}</span>
                    <span role="cell">{row.venueText}</span>
                    <span className={s.calFee} role="cell"><b>{row.feeShort}</b>{row.feeAmount ? <span className={s.calUnit}>{row.feeUnit}</span> : null}</span>
                    <span role="cell"><a className={`${s.btn} ${s.btnGold} ${s.btnSm}`} href={row.actionHref} hrefLang={row.actionHref.startsWith("/ms") ? undefined : "en"} aria-label={row.actionAria}>{row.actionText}</a></span>
                  </div>
                ))}
              </div>
            ) : (
              <div className={`${s.cal} ${s.calEmpty}`}><p>{calendar.empty}</p><div className={s.ctas}><a className={`${s.btn} ${s.btnNavy} ${s.btnSm}`} href="/calendar" hrefLang="en">{calendar.emptyLink}</a><a className={s.link} href="/ms/enquiry?source=direct">{calendar.emptyAsk}</a></div></div>
            )}
            <p className={s.calNote}>{calendar.note}</p>
          </div>
        </section>

        <section className={`${s.sec} ${s.mist}`} id="testimonials" aria-labelledby="w27-stories-h">
          <div className={`${s.wrap} ${s.storiesGrid}`}>
            <div><p className={s.kicker}>{stories.kicker}</p><h2 id="w27-stories-h">{stories.title}</h2><p>{stories.text}</p><a className={s.link} href="/stories" hrefLang="en">{stories.link}</a></div>
            <W27Testimonial media={clip} t={ms.testimonial} />
          </div>
        </section>

        <section className={s.sec} aria-labelledby="w27-res-h">
          <div className={s.wrap}>
            <div className={s.secHead}><div><p className={s.kicker}>{resources.kicker}</p><h2 id="w27-res-h">{resources.title}</h2><p className={s.sub}>{resources.note}</p></div><a className={s.link} href="/resources" hrefLang="en">{resources.link}</a></div>
            <div className={s.resGrid}>
              {articles.map((a) => <a key={a.slug} className={s.art} href={`/insights/${a.slug}`} lang="en" hrefLang="en"><span className={s.cat}>{a.category}</span><h3>{a.title}</h3><span className={s.artMeta}>{a.readTime}</span></a>)}
            </div>
          </div>
        </section>

        <section className={s.final} id="contact" aria-labelledby="w27-final-h">
          {photos.finalCta && <div className={s.finalMedia} aria-hidden="true"><ResponsiveImg image={photos.finalCta} /></div>}
          <div className={s.wrap}>
            <h2 id="w27-final-h">{final.title}</h2>
            <p>{final.text}</p>
            <div className={s.ctas} id="w27-final-ctas"><a className={`${s.btn} ${s.btnGold}`} href="/ms/enquiry?type=corporate&source=direct">{final.primary}</a><a className={`${s.btn} ${s.btnLine}`} href="/ms/enquiry?source=direct">{final.secondary}</a></div>
            <p className={s.contact}>{final.contact[0]} <a href={TEL}>{PHONE}</a> · <WhatsAppLink instead={final.contact[1]} href={WHATSAPP} target="_blank" rel="noreferrer">{final.contact[1]}<NewTab /></WhatsAppLink> {final.contact[2]}.</p>
          </div>
        </section>
      </main>
      <W27FooterMs />
      <W27StickyCta t={ms.sticky} hrefLang="en" />
    </W27Stream></div>
  );
}
