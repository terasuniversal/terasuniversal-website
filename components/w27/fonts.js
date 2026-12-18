import localFont from "next/font/local";

// Website 2027 body face: the same self-hosted Inter file and settings as components/premium/fonts.js (Hybrid Premium
// V2), declared here so the W27 kit does not import the premium public kit (scripts/public-design-foundation-contract.mts
// limits which pages may import it). Headings use the root layout's Montserrat (--font-montserrat). No download at build.
export const w27Body = localFont({
  src: [{ path: "../../app/fonts/inter/inter-v20-latin-wght-normal.woff2", weight: "400 600", style: "normal" }],
  variable: "--font-public-body",
  display: "swap",
  adjustFontFallback: false,
  fallback: ["Inter Fallback"],
});
