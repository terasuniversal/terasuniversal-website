"use client";

import { useSelectedLayoutSegments } from "next/navigation";

// The document element of the root layout. Every page is English except the Malay pages under /ms and the Malay Privacy Notice
// (/privacy/ms), which need lang="ms" in the server HTML too (WCAG 3.1.1), not only after hydration. The route segments are known when a page
// is prerendered, so this stays static: "/" and every other page still render exactly lang="en". A client-side move
// between "/" and "/ms" updates the attribute as well. Nothing else is inferred.
export default function HtmlLang({ className, children }) {
  const [first, second] = useSelectedLayoutSegments();
  const malay = first === "ms" || (first === "privacy" && second === "ms");
  return (
    <html lang={malay ? "ms" : "en"} className={className}>
      {children}
    </html>
  );
}
