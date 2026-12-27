import s from "./w27.module.css";
import { LOGO } from "./logo";
import { ADDRESS, EMAIL, PHONE, TEL } from "./content";
import { footerContent } from "../../content/en/footer";
import { privacyPublished } from "../../lib/privacy-publication";

// Website 2027 corporate footer (C2.1). A new component: PremiumFooter is not changed. Every link is an existing public
// URL. W27 P2-c (OWNER GO, B-5 decision 3): the one legal link is the published Privacy Notice, rendered exactly like
// PremiumFooter: the shared footerContent.privacyLink, only while lib/privacy-publication.js privacyPublished is true
// (scripts/premium-footer-contract.mts). Terms stays an unapproved draft and is never linked.
export default function W27Footer() {
  return (
    <footer className={s.ftr}>
      <div className={`${s.wrap} ${s.ftrGrid}`}>
        <div>
          <img className={s.ftrLogo} src={LOGO.src} alt="TERAS UNIVERSAL" width={LOGO.width} height={LOGO.height} loading="lazy" decoding="async" />
          <p>{ADDRESS}</p>
          <p><a href={TEL}>{PHONE}</a><a href={`mailto:${EMAIL}`}>{EMAIL}</a></p>
          <div className={s.ftrCreds}><span><b>JKKP (DOSH)</b> Recognised Training Centre, tube scaffolding</span><span><b>HRD Corp</b> Registered Training Provider</span></div>
        </div>
        <nav className={s.ftrNav} aria-labelledby="w27-f-train"><h2 id="w27-f-train">Training</h2>
          <a href="/training">Training catalogue</a><a href="/calendar">Training calendar</a>
          <a href="/training/basic-scaffolder-level-1">Scaffold Erector</a><a href="/training/scaffolding-inspector-basic">Scaffolding Inspector</a>
          <a href="/training">Scaffolding Supervisor</a><a href="/training/working-at-height">Industrial Safety Training</a>
        </nav>
        <nav className={s.ftrNav} aria-labelledby="w27-f-co"><h2 id="w27-f-co">Company</h2>
          <a href="/about">About TERAS</a><a href="/corporate-training">Corporate solutions</a><a href="/industries">Industries</a>
          <a href="/about#about-facilities-title">Facilities</a><a href="/resources">Resources</a>
          <a href="/services">Services</a><a href="/insights">News &amp; articles</a><a href="/stories">Stories</a><a href="/gallery">Gallery</a>
        </nav>
        <nav className={s.ftrNav} aria-labelledby="w27-f-help"><h2 id="w27-f-help">Help</h2>
          <a href="/verify">Verify a certificate</a><a href="/enquiry">Contact</a><a href="/faq">FAQ</a><a href="/search">Search</a>
        </nav>
      </div>
      <div className={`${s.wrap} ${s.ftrBase}`}><span>© {new Date().getFullYear()} TERAS UNIVERSAL Sdn. Bhd. Registered with SSM since 2012.</span>{privacyPublished && <a className={s.ftrLegal} href={footerContent.privacyLink.href}>{footerContent.privacyLink.label}</a>}<span>Jitra, Kedah, Malaysia</span></div>
    </footer>
  );
}
