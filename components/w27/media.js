// Website 2027 media register for the implementation (GO-W27-P1).
// Only authentic TERAS assets classified L (already published on the live website) are referenced. Every slot without
// an authorised asset is null and renders a clearly labelled placeholder. Drone 0003 and photograph 0006 stay in the
// isolated C2.1 design prototype until the Owner releases them; P, A and I assets are never imported here. No AI,
// stock or externally sourced media.
//
// Hero architecture (C2.1): desktop (>1024px) plays a muted loop video over its poster; tablet and phone get a static
// image and never request the video. A slot set to null simply drops out of the <picture>/<video> markup.

const L_SCAFFOLD_T095 = { src: "/images/v2/course-card-scaffolding-T095.webp", width: 888, height: 592 };
// P2-e: same L photograph, same 888x592 pixels, re-encoded as AVIF (q50) for the phone hero only (smaller LCP download).
const L_SCAFFOLD_T095_AVIF = "/images/v2/course-card-scaffolding-T095.avif";
const L_INSPECTOR_T234 = { src: "/images/v2/course-card-inspector-T234.webp", width: 700, height: 467 };
const L_WAH_T495 = { src: "/images/v2/course-card-wah-T495.webp", width: 960, height: 640 };

export const heroMedia = {
  alt: "TERAS trainees working on tube scaffolding at the TERAS practical training yard in Jitra, Kedah",
  // Phones (<=760px): L photograph T095 is wide enough (888px) for a stacked phone hero.
  phone: { ...L_SCAFFOLD_T095, avif: L_SCAFFOLD_T095_AVIF },
  // Tablet and desktop need >=1440px sources. Pending release of authorised media (0006 photograph, 0003 drone video).
  tablet: null,
  desktopPoster: null,
  // { av1: "/media/...av1.mp4", h264: "/media/...h264.mp4" } once an authorised loop is released.
  desktopVideo: null,
  placeholder: "Hero media placeholder: authorised TERAS yard footage pending Owner release",
};

export const programmeImages = {
  erector: { ...L_SCAFFOLD_T095, alt: "Scaffold erectors working on a tube scaffold at the TERAS yard" },
  inspector: { ...L_INSPECTOR_T234, alt: "Scaffolding inspection practice on the TERAS yard" },
  wah: { ...L_WAH_T495, alt: "Working at height training with a full-body harness" },
};

// Participant video testimonial (P2-b, R4): null until an authentic TERAS clip has written consent and Owner release (L).
// Then: { h264, av1?, poster, captions (.vtt), transcript, caption, label, width, height }. The two clips in
// D:\TERAS-MEDIA\VIDEO FEEDBACK are NOT released and are never referenced here.
export const testimonialMedia = null;

export const LOGO = { src: "/brand/teras-universal-logo-white.svg", width: 1184, height: 847 };
