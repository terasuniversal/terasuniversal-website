import { isCurrent } from "../home/recognitionStatus";
import { accreditations } from "../../data/companyProfile";

// Website 2027 homepage (P2-b): the JKKP recognition line of the "Verified credentials" band. The validity date comes
// from data/companyProfile.js (one source) and is shown only while the recognition is current (same rule as the
// existing Recognition block, components/home/recognitionStatus.js). Not a session date: session labels, dates and fees
// always come from the shared session policy (lib/session-display.ts).
const jkkp = accreditations.find((a) => a.org.startsWith("JKKP"))?.recognition;
const longDate = (iso, locale) => new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

// W27 P2-f: the same rule and date for both languages; /ms passes content/ms/w27.js credentials.jkkpText.
const EN = { locale: "en-MY", scope: "Tube scaffolding: erectors, inspectors and supervisors.", validUntil: "Recognition valid until" };

export function jkkpCredentialText(now = Date.now(), t = EN) {
  return jkkp && isCurrent(jkkp, now) ? `${t.scope} ${t.validUntil} ${longDate(jkkp.validUntil, t.locale)}.` : t.scope;
}
