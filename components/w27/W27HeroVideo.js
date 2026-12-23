"use client";

import { useEffect, useRef, useState } from "react";
import s from "./w27.module.css";
import Icon from "./Icons";

// Desktop hero loop (C2.1 architecture). Rendered only when components/w27/media.js names an authorised video, so with
// the current register (no released video) this component is not on the page and no video is ever requested.
// The video is requested only on desktop (>1024px), with motion allowed and no data-saving signal, and only after the
// page (and its poster, the LCP image) has loaded. The visitor's pause choice is remembered.
const KEY = "teras-hero-motion";

const EN = { play: "Play background video", pause: "Pause background video" };

export default function W27HeroVideo({ av1, h264, t = EN }) {
  const video = useRef(null);
  const button = useRef(null);
  const loaded = useRef(false);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const hero = button.current?.closest("section");
    const el = video.current;
    if (!hero || !el) return undefined;
    const desktop = matchMedia("(min-width: 1025px)");
    const calm = matchMedia("(prefers-reduced-motion: reduce)");
    const lessData = matchMedia("(prefers-reduced-data: reduce)");
    const conn = navigator.connection || {};
    const saveData = () => conn.saveData === true || /(^|-)2g$/.test(conn.effectiveType || "") || lessData.matches;
    const stored = () => { try { return localStorage.getItem(KEY) === "paused"; } catch { return false; } };
    const allowed = () => desktop.matches && !calm.matches && !saveData();
    const sync = () => {
      if (!allowed()) { if (loaded.current) el.pause(); hero.classList.remove(s.hasVideo, s.isPlaying); return; }
      hero.classList.add(s.hasVideo);
      if (stored()) { setPaused(true); return; }
      if (!loaded.current) {
        for (const [src, type] of [[av1, 'video/mp4; codecs="av01.0.05M.08"'], [h264, 'video/mp4; codecs="avc1.640020"']]) {
          if (!src) continue;
          const source = document.createElement("source");
          source.src = src; source.type = type; el.append(source);
        }
        el.preload = "auto"; el.load(); loaded.current = true;
      }
      el.play().then(() => setPaused(false)).catch(() => {});
    };
    const onPlaying = () => hero.classList.add(s.isPlaying);
    el.addEventListener("playing", onPlaying);
    let idle = 0;
    const start = () => { idle = "requestIdleCallback" in window ? requestIdleCallback(sync, { timeout: 1500 }) : setTimeout(sync, 300); };
    if (document.readyState === "complete") start(); else addEventListener("load", start, { once: true });
    for (const q of [desktop, calm, lessData]) q.addEventListener("change", sync);
    button.current.syncVideo = sync;
    return () => {
      el.removeEventListener("playing", onPlaying);
      removeEventListener("load", start);
      if ("cancelIdleCallback" in window) cancelIdleCallback(idle); else clearTimeout(idle);
      for (const q of [desktop, calm, lessData]) q.removeEventListener("change", sync);
    };
  }, [av1, h264]);

  const toggle = () => {
    const pause = !paused;
    try { localStorage.setItem(KEY, pause ? "paused" : "on"); } catch { /* storage unavailable */ }
    if (pause) { video.current?.pause(); setPaused(true); } else { setPaused(false); button.current?.syncVideo?.(); }
  };

  return (
    <>
      {/* Own layer above the poster and below the shade; the button stays outside it, or the hero text would cover it. */}
      <div className={`${s.heroMedia} ${s.heroVideo}`}><video ref={video} muted loop playsInline preload="none" aria-hidden="true" tabIndex={-1} disablePictureInPicture /></div>
      <button ref={button} className={s.motion} type="button" aria-pressed={paused} onClick={toggle}>
        <Icon name={paused ? "play" : "pause"} /><span>{paused ? t.play : t.pause}</span>
      </button>
    </>
  );
}
