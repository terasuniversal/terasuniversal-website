import s from "./w27.module.css";
import { testimonialMedia } from "./media";

// Website 2027 homepage (P2-b, R4): the participant video testimonial slot. Structure only: no unpublished media.
// testimonialMedia stays null until an authentic TERAS clip has written consent and the Owner releases it (status L);
// until then the labelled placeholder is shown. Once released, the clip plays only when the visitor presses play
// (native controls, preload="none", no autoplay, no sound before a click), with captions and a text transcript.
export default function W27Testimonial({ media = testimonialMedia }) {
  if (!media) {
    return (
      <div className={s.vidSlot}>
        <span className={s.play} aria-hidden="true" />
        <strong>Participant video testimonial</strong>
        <span>Reserved for an authentic TERAS testimonial, shown once written consent is recorded.</span>
      </div>
    );
  }
  return (
    <figure className={s.vid}>
      <video className={s.vidPlayer} controls preload="none" playsInline poster={media.poster} width={media.width} height={media.height} aria-label={media.label}>
        {media.av1 && <source src={media.av1} type='video/mp4; codecs="av01.0.05M.08"' />}
        <source src={media.h264} type="video/mp4" />
        <track kind="captions" src={media.captions} srcLang="en" label="English" default />
      </video>
      <figcaption>{media.caption}</figcaption>
      <details className={s.vidTranscript}><summary>Read the transcript</summary><p>{media.transcript}</p></details>
    </figure>
  );
}
