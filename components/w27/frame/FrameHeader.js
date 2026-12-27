"use client";

import { usePathname } from "next/navigation";
import W27Header from "../W27Header";
import s from "../w27.module.css";
import frame from "./frame.module.css";

// GO D-1 (KV-4): the W27 header on the public pages that keep their own content. The language switch opens the same page in the
// other language where one exists, otherwise that language's homepage. The Malay Privacy Notice gets the Malay header (`ms`).
const MALAY = { "/training": "/ms/training", "/calendar": "/ms/calendar", "/privacy": "/privacy/ms", "/contact": "/ms/enquiry", "/request-proposal": "/ms/enquiry?type=corporate&source=direct" };

export default function FrameHeader({ ms, bodyClass, sessionsHref }) {
  const pathname = usePathname() ?? "/";
  const malay = pathname === "/privacy/ms";
  const enHref = malay ? "/privacy" : pathname;
  const msHref = malay ? pathname : MALAY[pathname] ?? (pathname.startsWith("/training/") ? "/ms/training" : "/ms");
  return (
    <div className={`${s.w27} ${s.frameTop} ${frame.top} ${bodyClass}`} lang={malay ? "ms" : undefined}>
      <W27Header {...(malay && { t: ms })} enHref={enHref} msHref={msHref} sessionsHref={sessionsHref} />
    </div>
  );
}
