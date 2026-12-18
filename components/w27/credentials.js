import { isCurrent } from "../home/recognitionStatus";
import { accreditations } from "../../data/companyProfile";

// Website 2027 homepage (P2-b): the JKKP recognition line of the "Verified credentials" band. The validity date comes
// from data/companyProfile.js (one source) and is shown only while the recognition is current (same rule as the
// existing Recognition block, components/home/recognitionStatus.js). Not a session date: session labels, dates and fees
// always come from the shared session policy (lib/session-display.ts).
const jkkp = accreditations.find((a) => a.org.startsWith("JKKP"))?.recognition;
const longDate = (iso) => new Intl.DateTimeFormat("en-MY", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

export function jkkpCredentialText(now = Date.now()) {
  return jkkp && isCurrent(jkkp, now)
    ? `Tube scaffolding: erectors, inspectors and supervisors. Recognition valid until ${longDate(jkkp.validUntil)}.`
    : "Tube scaffolding: erectors, inspectors and supervisors.";
}
