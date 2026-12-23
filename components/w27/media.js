// Website 2027 media register (GO-W27-P1; media integration GO-W27-MEDIA-INTEGRATION, LOCAL ONLY).
// Only authentic TERAS assets. No AI, stock or externally sourced media.
//
// Release gate (MG-01..MG-06, OD-06). Every new asset carries its own release status:
//   "L"  released: files live in public/images/w27 (images) or public/media/w27 (video) and are shown everywhere.
//   other (I, A, P, B, or E = an edit of an L photograph waiting for approval): NOT released. The files are kept OUTSIDE
//        this repository and must never be added to it: no build, commit or upload of this tree can contain them. A
//        local review proxy serves them under /w27-review to a process started with TERAS_W27_MEDIA_REVIEW=local.
//        Without that switch, or on Vercel, the slot falls back to the released photograph or to its labelled
//        placeholder: fail closed, no unreleased URL reaches the page.
// Releasing an asset = move its files to the public folder above and change its status to "L" (Owner approval per asset).
//
// Hero architecture (C2.1): desktop (>1024px) plays a muted loop video over its poster; tablet and phone get a static
// image and never request the video. A slot set to null simply drops out of the <picture>/<video> markup.
//
// Server components only: client components take the logo from ./logo, so this register never enters the browser bundle.

const REVIEW = process.env.TERAS_W27_MEDIA_REVIEW === "local" && !process.env.VERCEL && !process.env.VERCEL_ENV;

const visible = (status) => status === "L" || REVIEW;
const imageDir = (status) => (status === "L" ? "/images/w27" : "/w27-review");
const videoDir = (status) => (status === "L" ? "/media/w27" : "/w27-review");

// Responsive still: AVIF and WebP at the given widths; src is the largest WebP (fallback). Null while not visible.
function still(status, name, widths, width, height, sizes, alt) {
  if (!visible(status)) return null;
  const set = (ext) => widths.map((w) => `${imageDir(status)}/${name}-${w}.${ext} ${w}w`).join(", ");
  return { src: `${imageDir(status)}/${name}-${widths[widths.length - 1]}.webp`, avif: set("avif"), webp: set("webp"), sizes, width, height, alt };
}

const L_SCAFFOLD_T095 = { src: "/images/v2/course-card-scaffolding-T095.webp", width: 888, height: 592 };
// P2-e: same L photograph, same 888x592 pixels, re-encoded as AVIF (q50) for the phone hero only (smaller LCP download).
const L_SCAFFOLD_T095_AVIF = "/images/v2/course-card-scaffolding-T095.avif";
const L_INSPECTOR_T234 = { src: "/images/v2/course-card-inspector-T234.webp", width: 700, height: 467 };
const L_WAH_T495 = { src: "/images/v2/course-card-wah-T495.webp", width: 960, height: 640 };

const HERO_VIDEO_STATUS = "I"; // drone 0003

export const heroMedia = {
  alt: "TERAS trainees working on tube scaffolding at the TERAS practical training yard in Jitra, Kedah",
  // Phones (<=760px): photograph T095, Set B edit when released, otherwise the released original.
  phone: still("E", "hero-mobile-T095", [480, 888], 888, 592, "100vw", "") ?? { ...L_SCAFFOLD_T095, avif: L_SCAFFOLD_T095_AVIF },
  // Tablets (761-1024px): drone still 0006, portrait crop.
  tablet: still("I", "hero-tablet-D0006", [768, 1080, 1440], 1440, 1920, "100vw", ""),
  // Desktop poster: first frame of the 0003 loop; it is the desktop LCP image.
  desktopPoster: visible(HERO_VIDEO_STATUS)
    ? { src: `${imageDir(HERO_VIDEO_STATUS)}/hero-0003-poster-1280.webp`, avif: [1280, 1600].map((w) => `${imageDir(HERO_VIDEO_STATUS)}/hero-0003-poster-${w}.avif ${w}w`).join(", "), sizes: "100vw", width: 1280, height: 720 }
    : null,
  desktopVideo: visible(HERO_VIDEO_STATUS)
    ? { av1: `${videoDir(HERO_VIDEO_STATUS)}/hero-0003-720p.av1.mp4`, h264: `${videoDir(HERO_VIDEO_STATUS)}/hero-0003-720p.h264.mp4` }
    : null,
  placeholder: "Hero media placeholder: authorised TERAS yard footage pending Owner release",
};

const CARD_SIZES = "(max-width: 760px) 92vw, (max-width: 1180px) 46vw, 24vw";
const ERECTOR_ALT = "Scaffold erectors working on a tube scaffold at the TERAS yard";
const INSPECTOR_ALT = "Scaffolding inspection practice on the TERAS yard";
const WAH_ALT = "Working at height training with a full-body harness";

// Programme cards. The Supervisor card has no entry on purpose: it keeps its placeholder until an authentic photograph
// of a verified TERAS Supervisor course exists.
export const programmeImages = {
  erector: still("E", "card-erector-T095", [480, 720], 720, 480, CARD_SIZES, ERECTOR_ALT) ?? { ...L_SCAFFOLD_T095, alt: ERECTOR_ALT },
  inspector: still("E", "card-inspector-T234", [480, 720], 720, 480, CARD_SIZES, INSPECTOR_ALT) ?? { ...L_INSPECTOR_T234, alt: INSPECTOR_ALT },
  wah: still("E", "card-wah-T495", [480, 720], 720, 480, CARD_SIZES, WAH_ALT) ?? { ...L_WAH_T495, alt: WAH_ALT },
};

// Homepage section photographs. Null renders the slot's labelled placeholder (or, for finalCta, the plain navy field).
export const homeImages = {
  aboutYard: still("I", "about-yard-D0006", [480, 800, 1200], 1200, 1067, "(max-width: 760px) 92vw, (max-width: 1024px) 80vw, 44vw", "Trainees in harnesses and helmets building a tube scaffold at the TERAS yard, seen from above"),
  aboutTrainer: still("A", "about-trainer-T475", [400, 640], 640, 853, "(max-width: 760px) 44vw, (max-width: 1024px) 36vw, 20vw", "A TERAS trainer, seen from behind, watching trainees on a scaffold"),
  corporate: still("B", "journey-corporate-T674", [480, 800, 1200], 1200, 960, "(max-width: 1024px) 92vw, 46vw", "A group of trainees in helmets and full-body harnesses gathered at the TERAS yard"),
  individual: still("A", "journey-individual-T367", [480, 800, 1200], 1200, 900, "(max-width: 1024px) 92vw, 46vw", "Two trainees in harnesses working on a scaffold platform"),
  facilityAerial: still("P", "facility-aerial-D0002", [640, 1280, 1920], 1920, 1080, "(max-width: 1024px) 92vw, 72vw", "The TERAS training yard from directly above, with several scaffold structures in use"),
  facilityWah: still("A", "facility-wah-T060", [480, 720], 720, 720, "(max-width: 760px) 92vw, (max-width: 1024px) 46vw, 26vw", "Suspended scaffold structure used for working at height practice"),
  facilityInspection: still("A", "facility-inspection-T611", [480, 720], 720, 720, "(max-width: 760px) 92vw, (max-width: 1024px) 46vw, 26vw", "A trainee checking scaffold base plates and sole boards"),
  facilityClassroom: still("B", "facility-classroom-T583", [640, 1000], 1000, 750, "(max-width: 1024px) 92vw, 52vw", "A classroom session at TERAS, seen from the back of the room"),
  // Decorative background under a navy overlay: empty alt.
  finalCta: still("P", "cta-yard-D0014", [960, 1600, 1920], 1920, 1080, "100vw", ""),
};

// Participant video testimonial (P2-b, R4): shown publicly only once the clip has written consent and Owner release (L).
// The clip plays only after the visitor presses play. Its captions are burned into the picture (open captions, spoken
// Malay) and the same words follow as a text transcript, so no separate caption track is needed.
const TESTIMONIAL_STATUS = "P"; // participant clip A, Level 1
export const testimonialMedia = visible(TESTIMONIAL_STATUS)
  ? {
    av1: `${videoDir(TESTIMONIAL_STATUS)}/testimonial-a-720p.av1.mp4`,
    h264: `${videoDir(TESTIMONIAL_STATUS)}/testimonial-a-720p.h264.mp4`,
    poster: still(TESTIMONIAL_STATUS, "testimonial-poster-A", [360, 540, 720], 720, 1280, "(max-width: 760px) 80vw, 320px", ""),
    width: 720,
    height: 1280,
    label: "Participant testimonial video, Scaffolding Level 1, in Malay with Malay captions",
    play: "Play the testimonial (1 minute, in Malay)",
    caption: "A participant of the Scaffolding Level 1 course at TERAS, in their own words.",
    transcriptLang: "ms",
    // The participant's words are unreleased too: like the clip they stay outside the repository, and the local review
    // process receives them in this variable (JSON array of lines). On release (L) the approved lines go here instead.
    transcript: JSON.parse(process.env.TERAS_W27_REVIEW_TRANSCRIPT || "[]"),
  }
  : null;
