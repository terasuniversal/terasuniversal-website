import "./globals.css";
import "./fonts/fallbacks.css";
import Analytics from "../components/Analytics";
import StickyCta from "../components/StickyCta";
import SkipLink from "../components/SkipLink";
import HtmlLang from "../components/HtmlLang";
import localFont from "next/font/local";
import { CANONICAL_ORIGIN } from "../lib/canonical-origin";

// Self-hosted Latin subsets (SIL OFL 1.1; sources, versions and SHA-256 in app/fonts/README.md).
// Loaded from the repository so a build never depends on Google Fonts being reachable. The
// fallback faces come from fonts/fallbacks.css and keep the previous fallback metrics.
const montserrat = localFont({
  src: [{ path: "./fonts/montserrat/montserrat-v31-latin-wght-normal.woff2", weight: "600 800", style: "normal" }],
  variable: "--font-montserrat",
  display: "swap",
  adjustFontFallback: false,
  fallback: ["Montserrat Fallback"],
});
const poppins = localFont({
  src: [
    { path: "./fonts/poppins/poppins-v24-latin-400.woff2", weight: "400", style: "normal" },
    { path: "./fonts/poppins/poppins-v24-latin-500.woff2", weight: "500", style: "normal" },
    { path: "./fonts/poppins/poppins-v24-latin-600.woff2", weight: "600", style: "normal" },
    { path: "./fonts/poppins/poppins-v24-latin-700.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-poppins",
  display: "swap",
  adjustFontFallback: false,
  fallback: ["Poppins Fallback"],
});

export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0B2C56",
};

const googleSiteVerification = process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION || undefined;
const bingVerification = process.env.NEXT_PUBLIC_BING_VERIFICATION || undefined;

export const metadata = {
  metadataBase: new URL(CANONICAL_ORIGIN),
  title: { default: "TERAS UNIVERSAL SDN. BHD. | Industrial Safety Training & Technical Competency Malaysia", template: "%s | TERAS UNIVERSAL" },
  description: "TERAS UNIVERSAL SDN. BHD. provides practical industrial safety training, technical competency development, consultancy and workforce solutions for safety-critical organisations in Malaysia.",
  keywords: ["industrial safety training Malaysia", "safety training Kedah", "scaffolding training", "working at height training", "competency development", "corporate training Malaysia", "industrial safety consultancy", "HSE consultancy Malaysia", "workforce development Malaysia", "TERAS UNIVERSAL"],
  authors: [{ name: "TERAS UNIVERSAL SDN. BHD." }],
  creator: "TERAS UNIVERSAL SDN. BHD.",
  publisher: "TERAS UNIVERSAL SDN. BHD.",
  verification: { google: googleSiteVerification, other: { "msvalidate.01": bingVerification } },
  alternates: { canonical: "/" },
  openGraph: { type: "website", locale: "en_MY", url: CANONICAL_ORIGIN, siteName: "TERAS UNIVERSAL SDN. BHD.", title: "TERAS UNIVERSAL | Building Competence. Creating Opportunities.", description: "Industrial Safety Training & Consultancy for a competent, disciplined and industry-ready workforce.", images: [{ url: "/opengraph-image.png", width: 1200, height: 630, alt: "TERAS UNIVERSAL SDN. BHD." }] },
  twitter: { card: "summary_large_image", title: "TERAS UNIVERSAL | Industrial Safety Training & Consultancy", description: "Building Competence. Creating Opportunities.", images: ["/twitter-image.png"] },
  icons: { icon: [{ url: "/favicon.png", sizes: "64x64", type: "image/png" }], apple: [{ url: "/apple-icon.png", sizes: "180x180", type: "image/png" }] },
  manifest: "/manifest.webmanifest",
  category: "business",
};

const organizationSchema = {
  "@context": "https://schema.org",
  "@type": "Organization",
  "@id": `${CANONICAL_ORIGIN}/#organization`,
  name: "TERAS UNIVERSAL SDN. BHD.",
  url: CANONICAL_ORIGIN,
  logo: `${CANONICAL_ORIGIN}/teras-universal-logo.png`,
  email: "admin@terasuniversal.com.my",
  telephone: "+60 19-519 3834",
  address: { "@type": "PostalAddress", streetAddress: "Lot 1961, Kampung Tanah Merah, Tanah Merah Dalam", addressLocality: "Jitra", addressRegion: "Kedah", postalCode: "06000", addressCountry: "MY" },
};
const localBusinessSchema = {
  "@context": "https://schema.org",
  "@type": "LocalBusiness",
  "@id": `${CANONICAL_ORIGIN}/#localbusiness`,
  name: "TERAS UNIVERSAL SDN. BHD.",
  url: CANONICAL_ORIGIN,
  image: `${CANONICAL_ORIGIN}/opengraph-image.png`,
  email: "admin@terasuniversal.com.my",
  telephone: "+60 19-519 3834",
  address: { "@type": "PostalAddress", streetAddress: "Lot 1961, Kampung Tanah Merah, Tanah Merah Dalam", addressLocality: "Jitra", addressRegion: "Kedah", postalCode: "06000", addressCountry: "MY" },
  openingHoursSpecification: [{ "@type": "OpeningHoursSpecification", dayOfWeek: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday"], opens: "08:30", closes: "17:30" }],
};
const websiteSchema = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  "@id": `${CANONICAL_ORIGIN}/#website`,
  name: "TERAS UNIVERSAL SDN. BHD.",
  url: CANONICAL_ORIGIN,
  publisher: { "@id": `${CANONICAL_ORIGIN}/#organization` },
  inLanguage: "en-MY",
};

export default function RootLayout({ children }) {
  return (
    <HtmlLang className={montserrat.variable + " " + poppins.variable}>
        <head>
  <link rel="prefetch" href="/about" />
        <link rel="prefetch" href="/services" />
        <link rel="prefetch" href="/training" />
        <link rel="prefetch" href="/contact" />
      </head>
      <body>
        <SkipLink />
        <div id="main-content">{children}</div>
        <StickyCta />
        <Analytics />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify([organizationSchema, localBusinessSchema, websiteSchema]) }} />
      </body>
    </HtmlLang>
  );
}
