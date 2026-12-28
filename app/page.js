import s from "../components/w27/w27.module.css";
import { w27Body } from "../components/w27/fonts";
import W27Header from "../components/w27/W27Header";
import W27Hero from "../components/w27/W27Hero";
import W27Footer from "../components/w27/W27Footer";
import W27StickyCta from "../components/w27/W27StickyCta";
import W27Stream from "../components/w27/W27Stream";
import W27Testimonial from "../components/w27/W27Testimonial";
import W27LegacyAnchors from "../components/w27/W27LegacyAnchors";
import LegacyAnchors from "../components/home/LegacyAnchors";
import { jkkpCredentialText } from "../components/w27/credentials";
import { Img, PhotoSlot, Panel, ResponsiveImg } from "../components/w27/W27Photo";
import { homeImages, programmeImages } from "../components/w27/media";
import { articleSlugs, corporateSteps, individualSteps, industries, programmes, tracks, why, PHONE, TEL, WHATSAPP } from "../components/w27/content";
import { insights } from "../data/insights";
import { courseCatalog } from "../data/courseCatalog";
import { getUpcomingSchedules } from "../components/w27/calendar/schedules";
import { describeSession } from "../lib/session-display";
import { catalogueCourseForSession, catalogueDurationText } from "../lib/course-session-map";
import { enquiryHref } from "../components/public/PrimaryCtaGroup";
import { toEnquiryForm } from "../components/w27/enquiry/enquiry";
import WhatsAppLink from "../components/public/WhatsAppLink";

// Website 2027 homepage (W27 P2-b, OWNER GO "W27 P2-A AND P2-B LOCAL DEVELOPMENT"; local until a separate GO-GIT, not for Production release
// until a separate Production GO). The accepted C2.1 design (W27 P1 Preview) on "/": W27 header, hero, sections, footer
// and sticky CTA, with authentic TERAS media classified L and labelled placeholders only. The previous homepage
// components stay in the repository unreferenced (Owner decision B-5 (1)); scripts/w27-approved.mts restores the
// previous app/page.js exactly. Metadata: none of its own, so "/" keeps the root layout's title, description, canonical
// and social cards, exactly as before.

// Resolve schedule cards through the catalogue's stable CRM identity first.
// The RPC slug is a database value and may use the canonical CRM naming,
// while the public catalogue can intentionally use a different route slug.
// Since S4B the rule lives in lib/course-session-map.ts, shared with the calendar and course pages.
const publicScheduleCourse = (session) => catalogueCourseForSession(session, courseCatalog);

// The session list comes from the approved schedule file only (GO D-3). It is made again every minute, so a session that has started leaves it.
export const revalidate = 60;

export default async function HomePage() {
  const upcomingSchedules = await getUpcomingSchedules();
  // Labels, fee, venue fallback, availability and the action come from the shared session policy (lib/session-display.ts),
  // the same one the training calendar and course pages use. The duration is the catalogue's own value, shown only when
  // the catalogue states it as a number of days. CRM is the single source: nothing here invents a date, fee or seat.
  const scheduleRows = upcomingSchedules.map((session) => {
    const course = publicScheduleCourse(session);
    const scheduleSlug = course?.slug ?? null;
    const view = describeSession(session);
    const actionHref = view.action.type === "register"
      ? view.action.href
      : view.action.type === "details" && scheduleSlug
        ? `/training/${scheduleSlug}`
        : toEnquiryForm(enquiryHref({ course: scheduleSlug ?? undefined, session: session.start_date, source: "calendar" }));
    return {
      id: session.id,
      startDate: session.start_date,
      dateText: view.dateText,
      title: session.title,
      category: course?.category ?? "",
      courseHref: scheduleSlug ? `/training/${scheduleSlug}` : null,
      duration: catalogueDurationText(course),
      venueText: view.venueText,
      feeShort: view.feeShort,
      feeAmount: view.feeAmount,
      feeUnit: view.feeUnit,
      actionType: view.action.type,
      actionHref,
      actionLabel: view.action.shortLabel,
      // The visible text must be part of the accessible name (WCAG 2.5.3, axe label-content-name-mismatch): when the short
      // label is not contained in the full label ("Ask about next date" vs "Ask about the next date"), show the full label.
      actionText: view.action.label.includes(view.action.shortLabel) ? view.action.shortLabel : view.action.label,
      actionAria: `${view.action.label}: ${session.title}, ${view.dateText}`,
    };
  });
  const articles = articleSlugs.map((slug) => insights.find((a) => a.slug === slug)).filter(Boolean);

  // The W27 header sits before <main> so it is the page's banner landmark; the footer sits after </main>.
  return (
    <div className={`${s.w27} ${w27Body.variable}`}><W27Stream>
      <W27Header />
      <main>
        <LegacyAnchors />
        <W27LegacyAnchors />
        <W27Hero />

        <section className={s.creds} id="recognition" aria-labelledby="w27-creds-h">
          <div className={`${s.wrap} ${s.credsGrid}`}>
            <h2 id="w27-creds-h" className={s.credsTitle}>Verified credentials</h2>
            <div className={s.cred}><b>JKKP (DOSH) Recognised Training Centre</b><span>{jkkpCredentialText()}</span></div>
            <div className={s.cred}><b>HRD Corp Registered Training Provider</b><span>Eligible programmes are claimable under HRD Corp schemes.</span></div>
            <div className={s.cred}><b>Registered with SSM since 2012</b><span>TERAS UNIVERSAL Sdn. Bhd., Jitra, Kedah.</span></div>
            <a className={`${s.cred} ${s.credVerify}`} href="/verify"><b>Check a TERAS certificate</b><span>Verify a certificate number online.</span></a>
          </div>
        </section>

        <section className={s.sec} id="about" aria-labelledby="w27-intro-h">
          <div className={`${s.wrap} ${s.introGrid}`}>
            <div>
              <p className={s.kicker}>About TERAS UNIVERSAL</p>
              <h2 id="w27-intro-h">Training that is practised on real scaffolds, not just explained.</h2>
              <p className={s.lead}>TERAS UNIVERSAL trains scaffolders, inspectors, supervisors and safety-critical workers at its own practical yard in Jitra, Kedah.</p>
              <p className={s.sub}>Participants build, inspect and work on full-size tube scaffold structures under instructor supervision, then carry that competence back to their sites. Companies use TERAS to prepare workforces for site requirements; individuals use it to earn the competency that opens the next job.</p>
              <a className={s.link} href="/about">About TERAS</a>
            </div>
            <figure className={s.duo}>
              <PhotoSlot image={homeImages.aboutYard} className={s.duoBig} />
              <PhotoSlot image={homeImages.aboutTrainer} className={s.duoSmall} />
              <figcaption>Practical training with TERAS: scaffold inspection and working at height.</figcaption>
            </figure>
          </div>
        </section>

        <section className={`${s.sec} ${s.mist}`} id="journeys" aria-labelledby="w27-jr-h">
          <div className={s.wrap}>
            <div className={s.secHead}><div><p className={s.kicker}>Two ways to train</p><h2 id="w27-jr-h">For your workforce, or for your own next step.</h2><p>Companies and individuals follow different routes. Choose yours.</p></div></div>
            <div className={s.journeys}>
              <article className={`${s.jr} ${s.jrCorp}`} id="journey-corporate" aria-labelledby="w27-jc-h">
                <PhotoSlot image={homeImages.corporate} />
                <div className={s.jrBody}>
                  <p className={s.jrTag}>For companies</p>
                  <h3 id="w27-jc-h">Corporate training solutions</h3>
                  <p>Workforce programmes at your site or at our yard, scoped to your headcount, schedule and site requirements. HRD Corp claimable where eligible.</p>
                  <ol className={s.steps}>{corporateSteps.map(([b, t]) => <li key={b}><b>{b}</b><span>{t}</span></li>)}</ol>
                  <div className={s.jrCtas}><a className={`${s.btn} ${s.btnGold}`} href="/enquiry?type=corporate&source=direct">Request a corporate proposal</a><a className={`${s.btn} ${s.btnLine}`} href="#contact">Talk to our team</a></div>
                </div>
              </article>
              <article className={s.jr} id="journey-individual" aria-labelledby="w27-ji-h">
                <PhotoSlot image={homeImages.individual} />
                <div className={s.jrBody}>
                  <p className={s.jrTag}>For individuals</p>
                  <h3 id="w27-ji-h">Public classes</h3>
                  <p>Join a scheduled class to earn your scaffolding or safety competency, then move up within your track when you are ready.</p>
                  <ol className={s.steps}>{individualSteps.map(([b, t]) => <li key={b}><b>{b}</b><span>{t}</span></li>)}</ol>
                  <div className={s.jrCtas}><a className={`${s.btn} ${s.btnNavy}`} href="/calendar">Find a course and date</a><WhatsAppLink className={`${s.btn} ${s.btnGhost}`} href={WHATSAPP} target="_blank" rel="noreferrer">WhatsApp us<span className={s.srOnly}> (opens in a new tab)</span></WhatsAppLink></div>
                </div>
              </article>
            </div>
          </div>
        </section>

        <section className={s.sec} id="programmes" aria-labelledby="w27-prog-h">
          <div className={s.wrap}>
            <div className={s.secHead}><div><p className={s.kicker}>Training programmes</p><h2 id="w27-prog-h">Four programme areas, each with its own entry requirements.</h2></div><a className={s.link} href="/training">Full training catalogue</a></div>
            <div className={s.progGrid}>
              {programmes.map((p) => {
                const id = `w27-p-${p.name.replace(/\W+/g, "-").toLowerCase()}`;
                return (
                  <article key={p.name} className={p.open ? `${s.prog} ${s.progOpen}` : s.prog} aria-labelledby={id}>
                    {p.image ? <Img image={programmeImages[p.image]} /> : <Panel />}
                    <div className={s.progBody}>
                      <p className={s.cat}>{p.cat}</p>
                      <h3 id={id}>{p.name}</h3>
                      <ul>{p.rows.map(([n, d]) => <li key={n}>{n}<span className={/confirm|scope/i.test(d) ? s.tbc : undefined}>{d}</span></li>)}</ul>
                      <p className={s.note}>{p.note}</p>
                      <a className={s.link} href={p.href}>View {p.name} programmes</a>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section className={`${s.sec} ${s.onNavy}`} id="courses" aria-labelledby="w27-tracks-h">
          <div className={s.wrap}>
            <div className={s.secHead}><div><p className={s.kicker}>Competency tracks</p><h2 id="w27-tracks-h">Three scaffolding tracks. Each stands on its own.</h2></div></div>
            <ul className={s.rules}>
              <li><span><b>Separate tracks.</b> Erector, Inspector and Supervisor are separate programmes. Completing one track does not enrol you in another.</span></li>
              <li><span><b>No automatic progression.</b> Inspector and Supervisor are not automatic steps after Advanced Erector.</span></li>
              <li><span><b>Levels within a track.</b> Each level has its own entry requirements, published on its programme page.</span></li>
            </ul>
            <div className={s.tracks}>
              {tracks.map((t) => (
                <div key={t.name} className={t.open ? `${s.track} ${s.trackOpen}` : s.track}>
                  <p className={s.trackTag}>{t.tag}</p><h3>{t.name}</h3><p className={s.sub}>{t.sub}</p>
                  <ol className={s.lifts} aria-label={`${t.name} levels`}>{t.levels.map(([b, sp]) => <li key={b}><b>{b === "Intermediate" ? <>Inter&shy;mediate</> : b}</b><span>{sp}</span></li>)}</ol>
                  <p className={s.trackBase}>{t.base}</p>
                </div>
              ))}
            </div>
            <div className={s.also}><p><b>Industrial Safety Training</b> is a separate programme category: Working at Height, Confined Space Safety, Safety Passport and Lifting Awareness.</p><a className={`${s.btn} ${s.btnLine} ${s.btnSm}`} href="/training">See industrial safety programmes</a></div>
          </div>
        </section>

        <section className={s.sec} aria-labelledby="w27-why-h">
          <div className={`${s.wrap} ${s.whyGrid}`}>
            <div><p className={s.kicker}>Why TERAS</p><h2 id="w27-why-h">Why companies and trainees choose TERAS.</h2><p className={s.sub}>Competence is proven on a structure, not on a slide.</p></div>
            <div className={s.whyItems}>{why.map(([h, p]) => <div key={h} className={s.whyItem}><h3>{h}</h3><p>{p}</p></div>)}</div>
          </div>
        </section>

        <section className={`${s.sec} ${s.onNavy}`} id="facilities" aria-labelledby="w27-facil-h">
          <div className={s.wrap}>
            <div className={s.secHead}><div><p className={s.kicker}>Training facilities</p><h2 id="w27-facil-h">A full-size practical yard in Jitra, Kedah.</h2></div><a className={s.link} href="/about#about-facilities-title">Visit the facilities page</a></div>
            <div className={s.facilGrid}>
              <PhotoSlot image={homeImages.facilityAerial} className={s.f1} label="Practical training yard" />
              <PhotoSlot image={homeImages.facilityWah} label="Working at height structure" />
              <PhotoSlot image={homeImages.facilityInspection} label="Inspection practice" />
              <PhotoSlot image={homeImages.facilityClassroom} className={s.f4} label="Classroom" />
            </div>
          </div>
        </section>

        <section className={`${s.sec} ${s.mist}`} id="industries" aria-labelledby="w27-ind-h">
          <div className={s.wrap}>
            <div className={s.secHead}><div><p className={s.kicker}>Industries</p><h2 id="w27-ind-h">Industries we support.</h2></div></div>
            <ul className={s.indGrid}>{industries.map(([n, d, slug]) => <li key={slug}><a href={`/industries/${slug}`}><b>{n}</b><span>{d}</span></a></li>)}</ul>
          </div>
        </section>

        <section className={s.sec} id="upcoming-training" aria-labelledby="w27-cal-h">
          <div className={s.wrap}>
            <div className={s.secHead}><div><p className={s.kicker}>Training calendar</p><h2 id="w27-cal-h">Upcoming training programmes.</h2></div><a className={s.link} href="/calendar">Full training calendar</a></div>
            {scheduleRows.length > 0 ? (
              <div className={s.cal} role="table" aria-label="Upcoming programmes">
                <div className={`${s.calRow} ${s.calRowFee} ${s.calHead}`} role="row"><span role="columnheader">Programme</span><span role="columnheader">Dates</span><span role="columnheader">Duration</span><span role="columnheader">Venue</span><span role="columnheader">Fee</span><span role="columnheader"><span className={s.srOnly}>Action</span></span></div>
                {scheduleRows.map((row) => (
                  <div key={row.id} className={`${s.calRow} ${s.calRowFee}`} role="row">
                    <span role="cell">{row.courseHref ? <a className={s.calTitle} href={row.courseHref}><b>{row.title}</b></a> : <b>{row.title}</b>}{row.category && <span className={s.calCat}>{row.category}</span>}</span>
                    <span className={s.calDate} role="cell">{row.dateText}</span>
                    <span role="cell">{row.duration ?? "See course page"}</span>
                    <span role="cell">{row.venueText}</span>
                    <span className={s.calFee} role="cell"><b>{row.feeShort}</b>{row.feeAmount ? <span className={s.calUnit}>{row.feeUnit}</span> : null}</span>
                    <span role="cell"><a className={`${s.btn} ${s.btnGold} ${s.btnSm}`} href={row.actionHref} aria-label={row.actionAria}>{row.actionText}</a></span>
                  </div>
                ))}
              </div>
            ) : (
              <div className={`${s.cal} ${s.calEmpty}`}><p>The next class dates are being confirmed. Ask TERAS about a course or the date you prefer.</p><div className={s.ctas}><a className={`${s.btn} ${s.btnNavy} ${s.btnSm}`} href="/calendar">See the training calendar</a><a className={s.link} href="/enquiry?source=direct">Ask about a date</a></div></div>
            )}
            <p className={s.calNote}>TERAS confirms the venue, time and fee when you enquire. Companies booking a group can request a dedicated class.</p>
          </div>
        </section>

        <section className={`${s.sec} ${s.mist}`} id="testimonials" aria-labelledby="w27-stories-h">
          <div className={`${s.wrap} ${s.storiesGrid}`}>
            <div><p className={s.kicker}>Testimonials</p><h2 id="w27-stories-h">Stories from the yard.</h2><p>Participant and client stories are published only after they approve the wording and the use of their name and image.</p><a className={s.link} href="/stories">Read success stories</a></div>
            <W27Testimonial />
          </div>
        </section>

        <section className={s.sec} aria-labelledby="w27-res-h">
          <div className={s.wrap}>
            <div className={s.secHead}><div><p className={s.kicker}>Resources</p><h2 id="w27-res-h">Resources and latest articles.</h2></div><a className={s.link} href="/resources">All resources</a></div>
            <div className={s.resGrid}>
              {articles.map((a) => <a key={a.slug} className={s.art} href={`/insights/${a.slug}`}><span className={s.cat}>{a.category}</span><h3>{a.title}</h3><span className={s.artMeta}>{a.readTime}</span></a>)}
            </div>
          </div>
        </section>

        <section className={s.final} id="contact" aria-labelledby="w27-final-h">
          {homeImages.finalCta && <div className={s.finalMedia} aria-hidden="true"><ResponsiveImg image={homeImages.finalCta} /></div>}
          <div className={s.wrap}>
            <h2 id="w27-final-h">Ready to plan the next class, or the next workforce programme?</h2>
            <p>Tell us who needs training, where and when. We will come back with the right programme and a proposal.</p>
            <div className={s.ctas} id="w27-final-ctas"><a className={`${s.btn} ${s.btnGold}`} href="/enquiry?type=corporate&source=direct">Request a corporate proposal</a><a className={`${s.btn} ${s.btnLine}`} href="/enquiry?source=direct">Register interest in a course</a></div>
            <p className={s.contact}>Or call <a href={TEL}>{PHONE}</a> · <WhatsAppLink instead="WhatsApp us" href={WHATSAPP} target="_blank" rel="noreferrer">WhatsApp us<span className={s.srOnly}> (opens in a new tab)</span></WhatsAppLink> during office hours</p>
          </div>
        </section>
      </main>
      <W27Footer />
      <W27StickyCta />
    </W27Stream></div>
  );
}
