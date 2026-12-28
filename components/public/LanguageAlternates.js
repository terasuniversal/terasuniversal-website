import { CANONICAL_ORIGIN } from "../../lib/canonical-origin";

// GO D-3: hreflang for one page that exists in English and Bahasa Melayu. Both pages render this with the same two paths, because search
// engines ignore a link that is not returned. React moves the <link> elements into <head>. The homepages have their own set (W27Alternates).
export default function LanguageAlternates({ en, ms }) {
  return (
    <>
      <link rel="alternate" hrefLang="en" href={`${CANONICAL_ORIGIN}${en}`} />
      <link rel="alternate" hrefLang="ms" href={`${CANONICAL_ORIGIN}${ms}`} />
      <link rel="alternate" hrefLang="x-default" href={`${CANONICAL_ORIGIN}${en}`} />
    </>
  );
}
