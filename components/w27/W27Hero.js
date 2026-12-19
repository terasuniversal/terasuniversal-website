import s from "./w27.module.css";
import W27HeroVideo from "./W27HeroVideo";
import { hero } from "./content";
import { heroMedia } from "./media";

// Responsive hero (C2.1). Static image per breakpoint through <picture> art direction: phones (<=760px), tablets
// (<=1024px), desktop poster (default). A slot without authorised media gets a transparent 1x1 source, so that width
// downloads nothing and shows the labelled placeholder underneath. The desktop video island mounts only when a video is
// configured. While any slot is still a placeholder the image is treated as decorative (alt=""): the heading carries
// the meaning and the placeholder label is visible text.
const BLANK = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==";

export default function W27Hero() {
  const { phone, tablet, desktopPoster, desktopVideo } = heroMedia;
  const complete = Boolean(phone && tablet && desktopPoster);
  const anyImage = phone || tablet || desktopPoster;
  const size = desktopPoster || tablet || phone;
  const classes = [s.hero, phone && s.hasPhoneImage].filter(Boolean).join(" ");
  return (
    <section className={classes} id="top" aria-labelledby="w27-hero-h">
      <div className={s.heroMedia}>
        {!complete && <div className={`${s.heroPlaceholder} ${s.heroPhOnly}`} aria-hidden="true" />}
        {anyImage && (
          <picture>
            {phone?.avif && <source media="(max-width: 760px)" type="image/avif" srcSet={phone.avif} />}
            <source media="(max-width: 760px)" srcSet={phone?.src || BLANK} />
            <source media="(max-width: 1024px)" srcSet={tablet?.src || BLANK} />
            <img src={desktopPoster?.src || BLANK} alt={complete ? heroMedia.alt : ""} width={size.width} height={size.height} fetchPriority="high" decoding="async" />
          </picture>
        )}
        {desktopVideo && <W27HeroVideo av1={desktopVideo.av1} h264={desktopVideo.h264} />}
      </div>
      <div className={s.heroShade} />
      {!complete && <p className={s.heroPhLabel}>{heroMedia.placeholder}</p>}
      <div className={`${s.heroBody} ${s.wrap}`}>
        <p className={s.heroLabel}>{hero.label}</p>
        <h1 id="w27-hero-h" className={s.heroTitle}>
          {hero.lines.map(([word, gold], i) => <span key={word} className={gold ? s.gold : undefined}>{word}{i < hero.lines.length - 1 ? " " : ""}</span>)}
        </h1>
        <p className={s.heroCopy}>{hero.copy}</p>
        <div className={s.ctas} id="w27-hero-ctas">
          <a className={`${s.btn} ${s.btnGold}`} href="#programmes">Explore training programmes</a>
          <a className={`${s.btn} ${s.btnLine}`} href="#journeys">Corporate training solutions</a>
        </div>
      </div>
      <nav className={`${s.heroRoutes} ${s.wrap}`} aria-label="Choose your route">
        {hero.routes.map((r) => (
          <a key={r.href} className={s.route} href={r.href}><small>{r.tag}</small><b>{r.title}</b><span>{r.text}</span></a>
        ))}
      </nav>
    </section>
  );
}
