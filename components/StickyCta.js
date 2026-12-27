"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

// The bar steps aside while the visitor reads down the page, fills a form or
// reaches the footer, so it never sits over headings, fields or footer links.
// It also stays out of the first screen, where every hero already carries its
// own calls to action, and appears on an upward scroll once past it. On phones
// the contact actions live in the header (MobileNav), so the bar is not shown.
const SCROLL_DELTA = 8;
const FIRST_SCREEN = 0.75;

export default function StickyCta() {
  const pathname = usePathname();
  const [scrollHidden, setScrollHidden] = useState(true);
  const [blockingInView, setBlockingInView] = useState(false);
  const [fieldFocused, setFieldFocused] = useState(false);
  const [barFocused, setBarFocused] = useState(false);
  const barRef = useRef(null);

  useEffect(() => {
    let lastY = window.scrollY;
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const y = window.scrollY;
        if (y < window.innerHeight * FIRST_SCREEN || y > lastY + SCROLL_DELTA) setScrollHidden(true);
        else if (y < lastY - SCROLL_DELTA) setScrollHidden(false);
        if (Math.abs(y - lastY) > SCROLL_DELTA) lastY = y;
      });
    };
    setScrollHidden(true);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [pathname]);

  useEffect(() => {
    const targets = document.querySelectorAll("#main-content form, #main-content footer, #main-content .calendar-controls");
    setBlockingInView(false);
    if (!targets.length || !("IntersectionObserver" in window)) return undefined;
    const visible = new Set();
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => (entry.isIntersecting ? visible.add(entry.target) : visible.delete(entry.target)));
      setBlockingInView(visible.size > 0);
    });
    targets.forEach((target) => observer.observe(target));
    return () => observer.disconnect();
  }, [pathname]);

  useEffect(() => {
    const onFocusIn = (event) => {
      setFieldFocused(event.target instanceof HTMLElement && event.target.matches("input, textarea, select"));
      setBarFocused(Boolean(barRef.current?.contains(event.target)));
    };
    // Judge by where focus is going, so a move between controls inside the bar
    // never clears barFocused (and makes the bar inert) in between.
    const onFocusOut = (event) => {
      const next = event.relatedTarget;
      // Focus leaving the window also reports no related target, but the
      // control still owns focus; keep the bar as it is.
      if (!next && !document.hasFocus()) return;
      setFieldFocused(next instanceof HTMLElement && next.matches("input, textarea, select"));
      setBarFocused(Boolean(next && barRef.current?.contains(next)));
    };
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    return () => {
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, []);

  // GO-W27-P1 (Owner-approved, local preview only): the Website 2027 preview page carries its own sticky CTA
  // (components/w27/W27StickyCta.js), so the legacy bar steps aside there to avoid two stacked bars.
  // W27 P2-b (Owner decision B-5 (4)): the Website 2027 homepage "/" carries the same W27 sticky CTA, so the legacy bar
  // steps aside on "/" too. It is unchanged on every other route.
  // W27 P2-f: the Bahasa Melayu pages (/ms and below) carry the same W27 sticky CTA in Malay.
  // C-1A: the English enquiry page is the form itself; the bar would lead away from it to the old proposal form.
  // C4DA-01: Vercel renders the homepage under its internal path "/index", so that is the homepage "/" too.
  if (pathname === "/verify" || pathname?.startsWith("/verify/") || pathname === "/w27-preview" || pathname === "/ms" || pathname?.startsWith("/ms/") || pathname === "/enquiry" || pathname === "/index" || pathname === "/") {
    return null;
  }

  // Never hide (and make inert) the bar while it holds keyboard focus, or the
  // focus would be dropped to the page body.
  const hidden = (scrollHidden || blockingInView || fieldFocused) && !barFocused;

  return (
    <aside ref={barRef} className={hidden ? "sticky-cta is-hidden" : "sticky-cta"} aria-label="Quick contact options" inert={hidden || undefined}>
      <a className="sticky-cta-proposal" href="/enquiry?type=corporate&source=direct">Request Proposal</a>
    </aside>
  );
}
