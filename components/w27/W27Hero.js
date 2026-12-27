import s from "./w27.module.css";
import W27HeroVideo from "./W27HeroVideo";
import { hero } from "./content";
import { heroMedia } from "./media";
import W27Alternates from "./W27Alternates";

// Responsive hero (C2.1). Static image per breakpoint through <picture> art direction: phones (<=760px), tablets
// (<=1024px), desktop poster (default). A slot without authorised media gets a transparent 1x1 source, so that width
// downloads nothing and shows the plain navy grid underneath. The desktop video island mounts only when a video is
// configured. While any slot has no media the image is treated as decorative (alt=""): the heading carries the meaning.
const BLANK = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==";

// W27 P2-f: English by default; /ms passes content/ms/w27.js hero and heroText. Both homepages carry this hero exactly once, so
// it also emits their shared hreflang set (W27Alternates).
const EN = { explore: "Explore training programmes", corporate: "Corporate training solutions", routes: "Choose your route", alt: heroMedia.alt };

export default function W27Hero({ content = hero, t = EN, hrefLang }) {
  const { phone, tablet, desktopPoster, desktopVideo, photoHero, tabletPhoto } = heroMedia;
  const complete = Boolean(phone && tablet && desktopPoster);
  const anyImage = phone || tablet || desktopPoster;
  const size = desktopPoster || tablet || phone;
  const classes = [s.hero, phone && s.hasPhoneImage, complete && s.hasAllMedia, photoHero && s.heroPhoto, tabletPhoto && s.heroTablet].filter(Boolean).join(" ");
  return (
    <section className={classes} id="top" aria-labelledby="w27-hero-h">
      <W27Alternates />
      <div className={s.heroMedia}>
        {!complete && <div className={`${s.heroPlaceholder} ${s.heroPhOnly}`} aria-hidden="true" />}
        {anyImage && (
          <picture>
            {phone?.avif && <source media="(max-width: 760px)" type="image/avif" srcSet={phone.avif} sizes={phone.sizes} />}
            <source media="(max-width: 760px)" srcSet={phone?.webp || phone?.src || BLANK} sizes={phone?.sizes} />
            {tablet?.avif && <source media="(max-width: 1024px)" type="image/avif" srcSet={tablet.avif} sizes={tablet.sizes} />}
            <source media="(max-width: 1024px)" srcSet={tablet?.webp || tablet?.src || BLANK} sizes={tablet?.sizes} />
            {desktopPoster?.avif && <source type="image/avif" srcSet={desktopPoster.avif} sizes={desktopPoster.sizes} />}
            {desktopPoster?.webp && <source type="image/webp" srcSet={desktopPoster.webp} sizes={desktopPoster.sizes} />}
            <img src={desktopPoster?.src || BLANK} alt={complete ? t.alt : ""} width={size.width} height={size.height} fetchPriority="high" decoding="async" />
          </picture>
        )}
      </div>
      <div className={s.heroShade} />
      {desktopVideo && <W27HeroVideo hd={desktopVideo.hd} sd={desktopVideo.sd} t={t.video} />}
      <div className={`${s.heroBody} ${s.wrap}`}>
        <p className={s.heroLabel}>{content.label}</p>
        <h1 id="w27-hero-h" className={s.heroTitle}>
          {content.lines.map(([word, gold], i) => <span key={word} className={gold ? s.gold : undefined}>{word}{i < content.lines.length - 1 ? " " : ""}</span>)}
        </h1>
        <p className={s.heroCopy}>{content.copy}</p>
        <div className={s.ctas} id="w27-hero-ctas">
          <a className={`${s.btn} ${s.btnGold}`} href="#programmes">{t.explore}</a>
          <a className={`${s.btn} ${s.btnLine}`} href="#journeys">{t.corporate}</a>
        </div>
      </div>
      <nav className={`${s.heroRoutes} ${s.wrap}`} aria-label={t.routes}>
        {content.routes.map((r) => (
          <a key={r.href} className={s.route} href={r.href === "/verify" && t.verifyHref ? t.verifyHref : r.href} hrefLang={r.href.startsWith("#") || (r.href === "/verify" && t.verifyHref) ? undefined : hrefLang}><small>{r.tag}</small><b>{r.title}</b><span>{r.text}</span></a>
        ))}
      </nav>
    </section>
  );
}
