"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import s from "./w27.module.css";
import Icon from "./Icons";
import { LOGO } from "./logo";
import { nav, PHONE, TEL, WHATSAPP } from "./content";
import WhatsAppLink from "../public/WhatsAppLink";

// Website 2027 public header (C2.1). A new component: the live PremiumHeader, MegaNav and MobileNav are not changed.
// Transparent over the hero, then a compact fixed bar once the page scrolls (both states are out of flow: no layout
// shift). Below 1241px the navigation moves into a modal menu: focus moves in, Tab is kept inside, Escape closes it and
// focus returns to the Menu button. No inline script (CSP): all behaviour is in this client component.

// W27 P2-f: the header text is English by default ("/" passes nothing). The Bahasa Melayu pages pass their own text object
// (content/ms/w27.js header), so no Malay text is added to the English page's JavaScript.
const EN = {
  lang: "en", home: "/", nav, language: "Language", newTab: " (opens in a new tab)", verify: "Verify a certificate",
  homeAlt: "TERAS UNIVERSAL, home", mainNav: "Main", menuNav: "Main (menu)", proposal: "Request corporate proposal", proposalHref: "/enquiry?type=corporate&source=direct",
  whatsapp: "WhatsApp us", whatsappAria: "WhatsApp TERAS (opens in a new tab)", menu: "Menu", close: "Close", findCourse: "Find a course and date", sessions: "View upcoming training",
};

// EN/BM switch: two real links between the two versions of the same page (no script, no cookie, no automatic redirect).
function Lang({ t, enHref, msHref }) {
  const current = (lang) => (t.lang === lang ? "true" : undefined);
  return (
    <span className={s.lang} role="group" aria-label={t.language}>
      <a href={enHref} lang="en" hrefLang="en" aria-current={current("en")}>EN<span className={s.srOnly}> English</span></a>
      <a href={msHref} lang="ms" hrefLang="ms" aria-current={current("ms")}>BM<span className={s.srOnly}> Bahasa Melayu</span></a>
    </span>
  );
}

export default function W27Header({ t = EN, enHref = "/", msHref = "/ms", sessionsHref }) {
  // Links from a Malay page to a page that exists only in English say so (hreflang), so software can announce it.
  const toEnglish = t.lang === "en" ? undefined : "en";
  const hl = (href) => (toEnglish && !href.startsWith("/ms") ? toEnglish : undefined);
  const newTab = <span className={s.srOnly}>{t.newTab}</span>;
  const [stuck, setStuck] = useState(false);
  const [open, setOpen] = useState(false);
  const openBtn = useRef(null);
  const closeBtn = useRef(null);
  const panel = useRef(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => { frame = 0; setStuck(window.scrollY > 140); });
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { window.removeEventListener("scroll", onScroll); if (frame) cancelAnimationFrame(frame); };
  }, []);

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    if (open) closeBtn.current?.focus();
    else if (wasOpen.current) openBtn.current?.focus();
    wasOpen.current = open;
    return () => { document.body.style.overflow = ""; };
  }, [open]);

  const onPanelKey = useCallback((event) => {
    if (event.key === "Escape") { setOpen(false); return; }
    if (event.key !== "Tab") return;
    const items = [...panel.current.querySelectorAll("a[href], button")];
    const first = items[0];
    const last = items.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }, []);

  return (
    <>
      <header className={stuck ? `${s.hdr} ${s.isStuck}` : s.hdr}>
        <div className={`${s.util} ${s.wrap}`}>
          <a className={s.verify} href={t.verifyHref ?? "/verify"}><Icon name="shield" />{t.verify}</a>
          {sessionsHref && <a className={s.hideSm} href={sessionsHref}>{t.sessions}</a>}
          <a className={s.hideSm} href={TEL}><Icon name="phone" />{PHONE}</a>
          <WhatsAppLink className={s.hideSm} href={WHATSAPP} target="_blank" rel="noreferrer"><Icon name="chat" />WhatsApp{newTab}</WhatsAppLink>
          <Lang t={t} enHref={enHref} msHref={msHref} />
        </div>
        <div className={`${s.bar} ${s.wrap}`}>
          <a className={s.logo} href={t.home}><img src={LOGO.src} alt={t.homeAlt} width={LOGO.width} height={LOGO.height} /></a>
          <nav className={s.nav} aria-label={t.mainNav}>
            {t.nav.map(([, href, short]) => <a key={href} href={href} hrefLang={hl(href)}>{short}</a>)}
          </nav>
          <a className={`${s.btn} ${s.btnGold} ${s.btnSm} ${s.hdrCta}`} href={t.proposalHref}>{t.proposal}</a>
          <WhatsAppLink className={s.hdrWa} href={WHATSAPP} target="_blank" rel="noreferrer" aria-label={t.whatsappAria}><Icon name="chat" /></WhatsAppLink>
          <button ref={openBtn} className={s.menuBtn} type="button" aria-expanded={open} aria-controls="w27-menu" onClick={() => setOpen(true)}><i aria-hidden="true" />{t.menu}</button>
        </div>
      </header>

      <div ref={panel} className={s.mnav} id="w27-menu" role="dialog" aria-modal="true" aria-label="Site menu" {...t.menuAria} hidden={!open} onKeyDown={onPanelKey}
        onClick={(event) => { if (event.target.closest("a")) setOpen(false); }}>
        <div className={s.wrap}>
          <div className={s.mnavTop}>
            <img src={LOGO.src} alt="TERAS UNIVERSAL" width={LOGO.width} height={LOGO.height} />
            <button ref={closeBtn} className={s.menuBtn} type="button" onClick={() => setOpen(false)}>{t.close}</button>
          </div>
          <nav className={s.mnavList} aria-label={t.menuNav}>
            {t.nav.map(([label, href]) => <a key={href} href={href} hrefLang={hl(href)}>{label}</a>)}
          </nav>
          <div className={s.mnavUtil}>
            <a href={t.verifyHref ?? "/verify"}><Icon name="shield" />{t.verify}</a>
            <WhatsAppLink href={WHATSAPP} target="_blank" rel="noreferrer"><Icon name="chat" />{t.whatsapp}{newTab}</WhatsAppLink>
            <a href={TEL}><Icon name="phone" />{PHONE}</a>
            <Lang t={t} enHref={enHref} msHref={msHref} />
          </div>
          <a className={`${s.btn} ${s.btnGold}`} href={t.proposalHref}>{t.proposal}</a>
          <a className={`${s.btn} ${s.btnLine}`} href={sessionsHref ?? "/calendar"} hrefLang={toEnglish}>{t.findCourse}</a>
        </div>
      </div>
    </>
  );
}
