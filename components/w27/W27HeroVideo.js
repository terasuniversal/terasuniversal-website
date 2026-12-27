"use client";

import { useEffect, useRef, useState } from "react";
import s from "./w27.module.css";
import Icon from "./Icons";

// Desktop hero video (C2.1 architecture). Rendered only when components/w27/media.js names an authorised video; without one
// this component is not on the page and no video is ever requested.
// The video is requested only on desktop (>1024px), with motion allowed and no data-saving signal, and only after the
// page (and its poster, the LCP image) has loaded. GO D-1B (K-20): it plays once, forward only, and holds its last frame; the
// button then replays it. The button appears once the video really plays or the browser refuses, and changes only when that does.
const KEY = "teras-hero-motion";
let choice = null; // the visitor's last choice on this visit, for browsers that refuse localStorage

const EN = { play: "Play background video", pause: "Pause background video", replay: "Replay background video" };

export default function W27HeroVideo({ hd, sd, t = EN }) {
  const video = useRef(null);
  const button = useRef(null);
  const play = useRef(null);
  const [state, setState] = useState("paused"); // playing | paused | ended, as reported by the video itself

  useEffect(() => {
    const hero = button.current?.closest("section");
    const el = video.current;
    if (!hero || !el) return undefined;
    const desktop = matchMedia("(min-width: 1025px)");
    const calm = matchMedia("(prefers-reduced-motion: reduce)");
    const lessData = matchMedia("(prefers-reduced-data: reduce)");
    const conn = navigator.connection;
    const saveData = () => conn?.saveData === true || /(^|-)2g$/.test(conn?.effectiveType || "") || lessData.matches;
    const stopped = () => { try { return (choice ?? localStorage.getItem(KEY)) === "paused"; } catch { return choice === "paused"; } };
    const allowed = () => desktop.matches && !calm.matches && !saveData();
    let loaded = false;
    let ended = false;
    let failed = false;
    let attempt = 0; // the latest play() call: an answer that arrives after the files changed, or after a newer call, is ignored
    const show = (now) => { hero.classList.add(s.hasVideo); setState(now); };

    // Back to the poster: the files are detached, so a download still running stops too.
    const unload = () => {
      hero.classList.remove(s.hasVideo, s.isPlaying);
      attempt += 1;
      if (!loaded) return;
      loaded = false;
      el.pause(); el.replaceChildren(); el.preload = "none"; el.load();
    };
    const fail = () => { failed = true; unload(); }; // no playable file: poster only, and no button that does nothing
    const load = () => {
      // 1080p where the screen shows it, 720p on small desktops and slower connections; the browser takes the first it can play.
      const large = innerWidth * devicePixelRatio >= 1440 && conn?.effectiveType !== "3g";
      const files = large
        ? [[hd.av1, 'video/mp4; codecs="av01.0.08M.08"'], [hd.h264, 'video/mp4; codecs="avc1.640028"']]
        : [[sd.av1, 'video/mp4; codecs="av01.0.05M.08"'], [sd.h264, 'video/mp4; codecs="avc1.640020"']];
      const sources = files.filter(([src]) => src).map(([src, type]) => Object.assign(document.createElement("source"), { src, type }));
      const last = sources.at(-1);
      last?.addEventListener("error", () => { if (last.parentNode === el) fail(); });
      el.replaceChildren(...sources);
      el.preload = "auto"; el.load(); loaded = true;
    };
    play.current = () => {
      if (!loaded) load();
      const mine = ++attempt;
      // From its last frame, play() starts at the beginning again. The "playing" event below reports success; when the browser
      // refuses or interrupts, the poster stays with a Play button.
      el.play().catch(() => { if (mine === attempt) show("paused"); });
    };
    const sync = () => {
      if (failed) return;
      if (!allowed()) { unload(); return; }
      if (loaded) return;
      if (ended) show("ended");
      else if (stopped()) show("paused");
      else play.current();
    };
    const on = {
      playing: () => { if (!loaded || el.paused) return; ended = false; hero.classList.add(s.isPlaying); show("playing"); },
      pause: () => { if (loaded && el.paused && !el.ended) show("paused"); },
      ended: () => { if (!loaded || !el.ended) return; ended = true; show("ended"); },
      error: () => { if (loaded) fail(); },
    };
    for (const name in on) el.addEventListener(name, on[name]);
    let idle = 0;
    const start = () => { idle = "requestIdleCallback" in window ? requestIdleCallback(sync, { timeout: 1500 }) : setTimeout(sync, 300); };
    if (document.readyState === "complete") start(); else addEventListener("load", start, { once: true });
    const signals = [desktop, calm, lessData, conn].filter((signal) => signal?.addEventListener);
    for (const signal of signals) signal.addEventListener("change", sync);
    return () => {
      removeEventListener("load", start);
      if ("cancelIdleCallback" in window) cancelIdleCallback(idle); else clearTimeout(idle);
      for (const signal of signals) signal.removeEventListener("change", sync);
      for (const name in on) el.removeEventListener(name, on[name]);
      unload();
    };
  }, [hd, sd]);

  const toggle = () => {
    choice = state === "playing" ? "paused" : "on";
    try { localStorage.setItem(KEY, choice); } catch { /* storage unavailable: the choice lasts for this visit */ }
    if (choice === "on") play.current?.();
    else video.current?.pause();
  };

  return (
    <>
      {/* Own layer above the poster and below the shade; the button stays outside it, or the hero text would cover it. */}
      <div className={`${s.heroMedia} ${s.heroVideo}`}><video ref={video} muted playsInline preload="none" aria-hidden="true" tabIndex={-1} disablePictureInPicture /></div>
      <button ref={button} className={s.motion} type="button" onClick={toggle}>
        <Icon name={{ playing: "pause", paused: "play", ended: "replay" }[state]} /><span>{{ playing: t.pause, paused: t.play, ended: t.replay }[state]}</span>
      </button>
    </>
  );
}
