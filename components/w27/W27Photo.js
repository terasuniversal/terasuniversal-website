import s from "./w27.module.css";

// Photograph slots for the Website 2027 homepage. A slot without a visible asset (components/w27/media.js release gate)
// renders a plain navy panel (GO C-1, KO-16): never internal wording, at most a short public label. Photographs below the hero load lazily and declare their size (no layout shift).

export function Panel({ label, className = "" }) {
  return <div className={`${s.ph} ${className}`} aria-hidden={label ? undefined : "true"}>{label && <strong>{label}</strong>}</div>;
}

export function ResponsiveImg({ image }) {
  const img = <img src={image.src} alt={image.alt} width={image.width} height={image.height} loading="lazy" decoding="async" />;
  if (!image.avif) return img;
  return (
    <picture>
      <source type="image/avif" srcSet={image.avif} sizes={image.sizes} />
      <source type="image/webp" srcSet={image.webp} sizes={image.sizes} />
      {img}
    </picture>
  );
}

export function Img({ image, className = "" }) {
  return <div className={`${s.photo} ${className}`}><ResponsiveImg image={image} /></div>;
}

export function PhotoSlot({ image, label, className }) {
  return image ? <Img image={image} className={className} /> : <Panel label={label} className={className} />;
}
