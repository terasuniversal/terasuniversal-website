"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import s from "./w27.module.css";
import Icon from "./Icons";
import { LOGO } from "./media";
import { nav, PHONE, TEL, WHATSAPP } from "./content";

// Website 2027 public header (C2.1). A new component: the live PremiumHeader, MegaNav and MobileNav are not changed.
// Transparent over the hero, then a compact fixed bar once the page scrolls (both states are out of flow: no layout
// shift). Below 1241px the navigation moves into a modal menu: focus moves in, Tab is kept inside, Escape closes it and
// focus returns to the Menu button. No inline script (CSP): all behaviour is in this client component.

const NEW_TAB = <span className={s.srOnly}> (opens in a new tab)</span>;

function Lang() {
  // English is the only published language. The BM switch is shown as not yet available (no new route is created).
  return (
    <span className={s.lang} role="group" aria-label="Language">
      <span lang="en" aria-current="true">EN<span className={s.srOnly}> English</span></span>
      <span lang="ms" className={s.langOff}>BM<span className={s.srOnly}> Bahasa Melayu, not yet available</span></span>
    </span>
  );
}

export default function W27Header() {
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
          <a className={s.verify} href="/verify"><Icon name="shield" />Verify a certificate</a>
          <a className={s.hideSm} href={TEL}><Icon name="phone" />{PHONE}</a>
          <a className={s.hideSm} href={WHATSAPP} target="_blank" rel="noreferrer"><Icon name="chat" />WhatsApp{NEW_TAB}</a>
          <Lang />
        </div>
        <div className={`${s.bar} ${s.wrap}`}>
          <a className={s.logo} href="/"><img src={LOGO.src} alt="TERAS UNIVERSAL, home" width={LOGO.width} height={LOGO.height} /></a>
          <nav className={s.nav} aria-label="Main">
            {nav.map(([, href, short]) => <a key={href} href={href}>{short}</a>)}
          </nav>
          <a className={`${s.btn} ${s.btnGold} ${s.btnSm} ${s.hdrCta}`} href="/request-proposal">Request corporate proposal</a>
          <a className={s.hdrWa} href={WHATSAPP} target="_blank" rel="noreferrer" aria-label="WhatsApp TERAS (opens in a new tab)"><Icon name="chat" /></a>
          <button ref={openBtn} className={s.menuBtn} type="button" aria-expanded={open} aria-controls="w27-menu" onClick={() => setOpen(true)}><i aria-hidden="true" />Menu</button>
        </div>
      </header>

      <div ref={panel} className={s.mnav} id="w27-menu" role="dialog" aria-modal="true" aria-label="Site menu" hidden={!open} onKeyDown={onPanelKey}
        onClick={(event) => { if (event.target.closest("a")) setOpen(false); }}>
        <div className={s.wrap}>
          <div className={s.mnavTop}>
            <img src={LOGO.src} alt="TERAS UNIVERSAL" width={LOGO.width} height={LOGO.height} />
            <button ref={closeBtn} className={s.menuBtn} type="button" onClick={() => setOpen(false)}>Close</button>
          </div>
          <nav className={s.mnavList} aria-label="Main (menu)">
            {nav.map(([label, href]) => <a key={href} href={href}>{label}</a>)}
          </nav>
          <div className={s.mnavUtil}>
            <a href="/verify"><Icon name="shield" />Verify a certificate</a>
            <a href={WHATSAPP} target="_blank" rel="noreferrer"><Icon name="chat" />WhatsApp us{NEW_TAB}</a>
            <a href={TEL}><Icon name="phone" />{PHONE}</a>
            <Lang />
          </div>
          <a className={`${s.btn} ${s.btnGold}`} href="/request-proposal">Request corporate proposal</a>
          <a className={`${s.btn} ${s.btnLine}`} href="/calendar">Find a course and date</a>
        </div>
      </div>
    </>
  );
}
