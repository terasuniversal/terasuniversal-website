import { notFound } from "next/navigation";
import s from "../../components/w27/w27.module.css";
import { w27Body } from "../../components/w27/fonts";
import W27Header from "../../components/w27/W27Header";
import W27Hero from "../../components/w27/W27Hero";
import W27Footer from "../../components/w27/W27Footer";
import W27StickyCta from "../../components/w27/W27StickyCta";
import { programmeImages } from "../../components/w27/media";
import { articleSlugs, corporateSteps, individualSteps, industries, programmes, tracks, why, PHONE, TEL, WHATSAPP } from "../../components/w27/content";
import { isCurrent } from "../../components/home/recognitionStatus";
import { accreditations } from "../../data/companyProfile";
import { insights } from "../../data/insights";
import { courseCatalog } from "../../data/courseCatalog";
import { getUpcomingSchedules } from "../../components/w27/calendar/schedules";
import { describeSession } from "../../lib/session-display";
import { catalogueCourseForSession, catalogueDurationText } from "../../lib/course-session-map";
import { enquiryHref } from "../../components/public/PrimaryCtaGroup";
import WhatsAppLink from "../../components/public/WhatsAppLink";

// Website 2027 homepage, local preview only (GO-W27-P1). This route does not replace "/" (app/page.js and the homepage
// contracts are unchanged). It exists only in a build made with TERAS_W27_PREVIEW=on; any other build (Production and
// Preview deployments included) returns a real 404 for it. noindex, not in the sitemap, not linked from any page.
const PREVIEW_ON = process.env.TERAS_W27_PREVIEW === "on";

export const metadata = {
  title: "Website 2027 preview (local)",
  robots: { index: false, follow: false },
};

const jkkp = accreditations.find((a) => a.org.startsWith("JKKP"))?.recognition;
const longDate = (iso) => new Intl.DateTimeFormat("en-MY", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

function Placeholder({ title, text, className = "" }) {
  return <div className={`${s.ph} ${className}`}><strong>{title}</strong>{text}</div>;
}

function Img({ image, className = "" }) {
  return <div className={`${s.photo} ${className}`}><img src={image.src} alt={image.alt} width={image.width} height={image.height} loading="lazy" decoding="async" /></div>;
}

export default async function W27PreviewPage() {
  if (!PREVIEW_ON) notFound();

  // Same schedule source and session policy as the homepage and calendar (components/w27/calendar/schedules, lib/session-display).
  // Without Supabase settings (local build) the list is empty and the section shows its empty state.
  const sessions = (await getUpcomingSchedules()).slice(0, 3).map((session) => {
    const course = catalogueCourseForSession(session, courseCatalog);
    const view = describeSession(session);
    const href = view.action.type === "register" ? view.action.href
      : view.action.type === "details" && course ? `/training/${course.slug}`
        : enquiryHref({ course: course?.slug, session: session.start_date, source: "homepage-sessions" });
    return { id: session.id, title: session.title, category: course?.category ?? "", dateText: view.dateText, duration: catalogueDurationText(course) ?? "See course page", venue: view.venueText, href, label: view.action.shortLabel };
  });
  const jkkpText = jkkp && isCurrent(jkkp)
    ? `Tube scaffolding: erectors, inspectors and supervisors. Recognition valid until ${longDate(jkkp.validUntil)}.`
    : "Tube scaffolding: erectors, inspectors and supervisors.";
  const articles = articleSlugs.map((slug) => insights.find((a) => a.slug === slug)).filter(Boolean);

  return (
    <div className={`${s.w27} ${w27Body.variable}`}>
      <W27Header />
      <main>
        <W27Hero />

        <section className={s.creds} aria-labelledby="w27-creds-h">
          <div className={`${s.wrap} ${s.credsGrid}`}>
            <h2 id="w27-creds-h" className={s.credsTitle}>Verified credentials</h2>
            <div className={s.cred}><b>JKKP (DOSH) Recognised Training Centre</b><span>{jkkpText}</span></div>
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
              <Placeholder className={s.duoBig} title="Photo to come" text="Authentic TERAS yard photograph, pending Owner release" />
              <Placeholder className={s.duoSmall} title="Photo to come" text="TERAS trainer, with written consent" />
              <figcaption>The TERAS practical training yard, Jitra, Kedah.</figcaption>
            </figure>
          </div>
        </section>

        <section className={`${s.sec} ${s.mist}`} id="journeys" aria-labelledby="w27-jr-h">
          <div className={s.wrap}>
            <div className={s.secHead}><div><p className={s.kicker}>Two ways to train</p><h2 id="w27-jr-h">For your workforce, or for your own next step.</h2><p>Companies and individuals follow different routes. Choose yours.</p></div></div>
            <div className={s.journeys}>
              <article className={`${s.jr} ${s.jrCorp}`} id="journey-corporate" aria-labelledby="w27-jc-h">
                <Placeholder title="Photo to come" text="Authentic TERAS group training photograph, pending Owner release" />
                <div className={s.jrBody}>
                  <p className={s.jrTag}>For companies</p>
                  <h3 id="w27-jc-h">Corporate training solutions</h3>
                  <p>Workforce programmes at your site or at our yard, scoped to your headcount, schedule and site requirements. HRD Corp claimable where eligible.</p>
                  <ol className={s.steps}>{corporateSteps.map(([b, t]) => <li key={b}><b>{b}</b><span>{t}</span></li>)}</ol>
                  <div className={s.jrCtas}><a className={`${s.btn} ${s.btnGold}`} href="/request-proposal">Request a corporate proposal</a><a className={`${s.btn} ${s.btnLine}`} href="/contact">Talk to our team</a></div>
                </div>
              </article>
              <article className={s.jr} id="journey-individual" aria-labelledby="w27-ji-h">
                <Placeholder title="Photo to come" text="Authentic TERAS trainee photograph, pending Owner release" />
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
                    {p.image ? <Img image={programmeImages[p.image]} /> : <Placeholder title="Photo to come" text="Authentic TERAS supervisor training photograph required" />}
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

        <section className={`${s.sec} ${s.onNavy}`} id="tracks" aria-labelledby="w27-tracks-h">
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
              <Placeholder className={s.f1} title="Photo to come" text="Aerial view of the TERAS training yard, pending Owner release" />
              <Placeholder title="Photo to come" text="Working at height structure" />
              <Placeholder title="Photo to come" text="Inspection practice" />
              <Placeholder className={s.f4} title="Photo to come" text="TERAS classroom, without identifiable participants or with written consent" />
            </div>
          </div>
        </section>

        <section className={`${s.sec} ${s.mist}`} id="industries" aria-labelledby="w27-ind-h">
          <div className={s.wrap}>
            <div className={s.secHead}><div><p className={s.kicker}>Industries</p><h2 id="w27-ind-h">Industries we support.</h2></div></div>
            <ul className={s.indGrid}>{industries.map(([n, d, slug]) => <li key={slug}><a href={`/industries/${slug}`}><b>{n}</b><span>{d}</span></a></li>)}</ul>
          </div>
        </section>

        <section className={s.sec} id="calendar" aria-labelledby="w27-cal-h">
          <div className={s.wrap}>
            <div className={s.secHead}><div><p className={s.kicker}>Training calendar</p><h2 id="w27-cal-h">Upcoming training programmes.</h2></div><a className={s.link} href="/calendar">Full training calendar</a></div>
            {sessions.length ? (
              <div className={s.cal} role="table" aria-label="Upcoming programmes">
                <div className={`${s.calRow} ${s.calHead}`} role="row"><span role="columnheader">Programme</span><span role="columnheader">Dates</span><span role="columnheader">Duration</span><span role="columnheader">Venue</span><span role="columnheader"><span className={s.srOnly}>Action</span></span></div>
                {sessions.map((r) => (
                  <div key={r.id} className={s.calRow} role="row">
                    <span role="cell"><b>{r.title}</b>{r.category && <span className={s.calCat}>{r.category}</span>}</span>
                    <span className={s.calDate} role="cell">{r.dateText}</span><span role="cell">{r.duration}</span><span role="cell">{r.venue}</span>
                    <span role="cell"><a className={`${s.btn} ${s.btnGold} ${s.btnSm}`} href={r.href}>{r.label}<span className={s.srOnly}>: {r.title}, {r.dateText}</span></a></span>
                  </div>
                ))}
              </div>
            ) : (
              <div className={`${s.cal} ${s.calEmpty}`}><p>Upcoming class dates are published in the training calendar.</p><a className={`${s.btn} ${s.btnNavy} ${s.btnSm}`} href="/calendar">See the training calendar</a></div>
            )}
            <p className={s.calNote}>Dates come from the live TERAS training calendar. Companies booking a group can request a dedicated class.</p>
          </div>
        </section>

        <section className={`${s.sec} ${s.mist}`} aria-labelledby="w27-stories-h">
          <div className={`${s.wrap} ${s.storiesGrid}`}>
            <div><p className={s.kicker}>Testimonials</p><h2 id="w27-stories-h">Stories from the yard.</h2><p>Participant and client stories are published only after they approve the wording and the use of their name and image.</p><a className={s.link} href="/stories">Read success stories</a></div>
            <div className={s.vidSlot}><span className={s.play} aria-hidden="true" /><strong>Participant video testimonial</strong><span>Reserved for an authentic TERAS testimonial, shown once written consent is recorded.</span></div>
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
          <div className={s.wrap}>
            <h2 id="w27-final-h">Ready to plan the next class, or the next workforce programme?</h2>
            <p>Tell us who needs training, where and when. We will come back with the right programme and a proposal.</p>
            <div className={s.ctas} id="w27-final-ctas"><a className={`${s.btn} ${s.btnGold}`} href="/request-proposal">Request a corporate proposal</a><a className={`${s.btn} ${s.btnLine}`} href="/calendar">Register interest in a course</a></div>
            <p className={s.contact}>Or call <a href={TEL}>{PHONE}</a> · <WhatsAppLink instead="WhatsApp us" href={WHATSAPP} target="_blank" rel="noreferrer">WhatsApp us<span className={s.srOnly}> (opens in a new tab)</span></WhatsAppLink> during office hours</p>
          </div>
        </section>
      </main>
      <W27Footer />
      <W27StickyCta />
    </div>
  );
}
