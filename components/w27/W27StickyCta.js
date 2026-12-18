"use client";

import { useEffect, useRef, useState } from "react";
import s from "./w27.module.css";
import Icon from "./Icons";
import { WHATSAPP } from "./content";

// Website 2027 sticky CTA: the C2.1 quick-action bar for phones and tablets (<=1024px; hidden by CSS on desktop).
// It appears only once the hero buttons and the final call to action are both out of view, so it never repeats a
// visible CTA, and it stays visible while it holds keyboard focus.
export default function W27StickyCta() {
  const [on, setOn] = useState(false);
  const [focused, setFocused] = useState(false);
  const bar = useRef(null);

  useEffect(() => {
    const targets = [document.getElementById("w27-hero-ctas"), document.getElementById("w27-final-ctas")].filter(Boolean);
    if (!targets.length || !("IntersectionObserver" in window)) return undefined;
    const seen = new Map(targets.map((t) => [t, true]));
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => seen.set(e.target, e.isIntersecting));
      setOn(![...seen.values()].some(Boolean) && window.scrollY > 200);
    });
    targets.forEach((t) => io.observe(t));
    return () => io.disconnect();
  }, []);

  const visible = on || focused;
  return (
    <nav ref={bar} className={visible ? `${s.mbar} ${s.mbarOn}` : s.mbar} aria-label="Quick actions"
      onFocus={() => setFocused(true)} onBlur={(e) => { if (!bar.current?.contains(e.relatedTarget)) setFocused(false); }}>
      <a className={`${s.btn} ${s.btnLine}`} href="/calendar">Find a course</a>
      <a className={`${s.btn} ${s.btnGold}`} href="/request-proposal">Get a proposal</a>
      <a className={`${s.btn} ${s.btnLine} ${s.wa}`} href={WHATSAPP} target="_blank" rel="noreferrer" aria-label="WhatsApp TERAS (opens in a new tab)"><Icon name="chat" /></a>
    </nav>
  );
}
