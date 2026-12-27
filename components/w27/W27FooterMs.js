import s from "./w27.module.css";
import { LOGO } from "./logo";
import { ADDRESS, EMAIL, PHONE, TEL } from "./content";
import { footer, OFFICIAL_SLOGAN } from "../../content/ms/w27";
import { privacyPublished } from "../../lib/privacy-publication";

// Bahasa Melayu footer (W27 P2-f): the same layout and the same gate as W27Footer.js. Separate from it because the English
// footer's links and its one Privacy link are fixed by scripts/premium-footer-contract.mts. Here the Privacy link opens the
// approved Malay notice (/privacy/ms), only while the notice is published; Terms is never linked.
const hl = (href) => (href.startsWith("/ms") || href.endsWith("lang=ms") ? undefined : "en");

export default function W27FooterMs() {
  return (
    <footer className={s.ftr}>
      <div className={`${s.wrap} ${s.ftrGrid}`}>
        <div>
          <img className={s.ftrLogo} src={LOGO.src} alt={footer.logoAlt} width={LOGO.width} height={LOGO.height} loading="lazy" decoding="async" />
          <p lang="en">{OFFICIAL_SLOGAN}</p>
          <p>{ADDRESS}</p>
          <p><a href={TEL}>{PHONE}</a><a href={`mailto:${EMAIL}`}>{EMAIL}</a></p>
          <div className={s.ftrCreds}>{footer.creds.map(([org, text]) => <span key={org}><b>{org}</b> {text}</span>)}</div>
        </div>
        {footer.groups.map(([id, title, links]) => (
          <nav key={id} className={s.ftrNav} aria-labelledby={id}><h2 id={id}>{title}</h2>
            {links.map(([label, href]) => <a key={label} href={href} hrefLang={hl(href)}>{label}</a>)}
          </nav>
        ))}
      </div>
      <div className={s.wrap}><p className={s.ftrLang}>{footer.languageNote}</p></div>
      <div className={`${s.wrap} ${s.ftrBase}`}><span>© {new Date().getFullYear()} TERAS UNIVERSAL Sdn. Bhd. {footer.registered}</span>{privacyPublished && <a className={s.ftrLegal} href={footer.privacyLink.href}>{footer.privacyLink.label}</a>}<span>{footer.place}</span></div>
    </footer>
  );
}
