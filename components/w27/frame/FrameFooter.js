"use client";

import { usePathname } from "next/navigation";

// GO D-1 (KV-4): the Malay Privacy Notice shows the Malay footer; every other framed page shows the English one. Both are rendered
// on the server and passed in, so neither footer becomes client code.
export default function FrameFooter({ en, ms }) {
  return usePathname() === "/privacy/ms" ? ms : en;
}
