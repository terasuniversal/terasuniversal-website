import s from "./w27.module.css";
import { testimonialMedia } from "./media";
import { ResponsiveImg } from "./W27Photo";
import W27TestimonialPlayer from "./W27TestimonialPlayer";

// Website 2027 homepage (P2-b, R4): the participant video testimonial slot. testimonialMedia is null until an authentic
// TERAS clip has written consent and the Owner releases it (status L, components/w27/media.js); until then
// nothing is rendered here and the section keeps one column (GO C-1). The clip loads and plays only when the visitor presses play (no autoplay, no sound before a
// click), with captions in the picture and a text transcript.
// W27 P2-f: English by default; /ms passes content/ms/w27.js testimonial (text) and its labels for the same clip.
const EN = { transcript: "Read the transcript (Malay)" };

export default function W27Testimonial({ media = testimonialMedia, t = EN }) {
  if (!media) return null;
  return (
    <figure className={s.vid}>
      <div className={s.vidFrame}><W27TestimonialPlayer media={media}><ResponsiveImg image={media.poster} /></W27TestimonialPlayer></div>
      <div>
        <figcaption>{media.caption}</figcaption>
        {media.transcript.length > 0 && (
          <details className={s.vidTranscript}>
            <summary>{t.transcript}</summary>
            <div lang={media.transcriptLang}>{media.transcript.map((line) => <p key={line}>{line}</p>)}</div>
          </details>
        )}
      </div>
    </figure>
  );
}
