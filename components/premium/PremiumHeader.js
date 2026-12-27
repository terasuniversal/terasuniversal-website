import FrameHeader from "../w27/frame/FrameHeader";
import { w27Body } from "../w27/fonts";
import { header as headerMs } from "../../content/ms/w27";

// GO D-1 (Owner decision KV-4): every page that uses this shared header now shows the Website 2027 header, so the whole public
// site has one frame, one menu and one set of links. The pages themselves are unchanged. The earlier header (contact strip,
// MegaNav, MobileNav and "Upcoming" button) is the version of this file at fc001756; undoing the named edit in
// scripts/w27-d1-approved.mts brings it back exactly.
// GO D-1B: a page with its own session list (training calendar, course page) still points the header at it (`registerHref`), as before
// GO D-1. The words are about dates only; nothing invites online registration.
export default function PremiumHeader({ registerHref }) {
  return <FrameHeader ms={headerMs} bodyClass={w27Body.variable} sessionsHref={registerHref} />;
}
