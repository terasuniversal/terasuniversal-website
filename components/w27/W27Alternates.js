import { CANONICAL_ORIGIN } from "../../lib/canonical-origin";

// hreflang set of the two homepages (W27 P2-f): "/" in English, the default, and "/ms" in Bahasa Melayu. Search engines ignore
// hreflang that is not returned by both pages, so one component renders the identical set on both; React moves these <link>
// elements into <head>. It is not in the metadata API because "/" deliberately has no metadata of its own (app/page.js keeps
// the root layout's title, canonical and social cards).
export default function W27Alternates() {
  const en = CANONICAL_ORIGIN;
  return (
    <>
      <link rel="alternate" hrefLang="en-MY" href={en} />
      <link rel="alternate" hrefLang="ms-MY" href={`${CANONICAL_ORIGIN}/ms`} />
      <link rel="alternate" hrefLang="x-default" href={en} />
    </>
  );
}
