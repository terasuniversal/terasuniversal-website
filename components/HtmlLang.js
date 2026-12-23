"use client";

import { useSelectedLayoutSegment } from "next/navigation";

// The document element of the root layout. Every page is English except the Malay pages under /ms, which need
// lang="ms" in the server HTML too (WCAG 3.1.1), not only after hydration. The first route segment is known when a page
// is prerendered, so this stays static: "/" and every other page still render exactly lang="en". A client-side move
// between "/" and "/ms" updates the attribute as well. Only /ms switches the language; nothing else is inferred.
export default function HtmlLang({ className, children }) {
  const segment = useSelectedLayoutSegment();
  return (
    <html lang={segment === "ms" ? "ms" : "en"} className={className}>
      {children}
    </html>
  );
}
