"use client";

import { useEffect, useRef, useState } from "react";
import s from "./w27.module.css";

// Click-to-play testimonial. Until the visitor presses play the page shows only a lazy poster: no video is requested,
// nothing plays by itself. Without JavaScript the control is an ordinary link to the video file.
export default function W27TestimonialPlayer({ media, children }) {
  const [open, setOpen] = useState(false);
  const video = useRef(null);

  useEffect(() => {
    if (!open) return;
    video.current?.focus();
    video.current?.play().catch(() => {}); // the native controls stay available if the browser refuses
  }, [open]);

  const start = (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    setOpen(true);
  };

  if (!open) {
    return (
      <a className={s.vidOpen} href={media.h264} onClick={start}>
        {children}
        <span className={s.vidOpenBar}><span className={s.play} aria-hidden="true" /><span>{media.play}</span></span>
      </a>
    );
  }
  return (
    <video ref={video} className={s.vidPlayer} controls playsInline preload="auto" tabIndex={0} width={media.width} height={media.height} aria-label={media.label}>
      {media.av1 && <source src={media.av1} type='video/mp4; codecs="av01.0.05M.08, mp4a.40.2"' />}
      <source src={media.h264} type="video/mp4" />
    </video>
  );
}
