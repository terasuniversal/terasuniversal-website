import { formatPublicVerificationDate, resolveTrainingPeriod } from "../../lib/public-verification-training";
import { formatMalaysiaDateTime } from "../../lib/date-time";
import { verifyText } from "../../content/verify";
import { header as headerMs } from "../../content/ms/w27";
import W27Footer from "../../components/w27/W27Footer";
import W27FooterMs from "../../components/w27/W27FooterMs";
import { w27Body } from "../../components/w27/fonts";
import VerifyFrame, { InLanguage } from "../../components/w27/verify/VerifyFrame";
import styles from "../../components/w27/verify/verify.module.css";

/**
 * Public verification result card (server component, no client JS).
 * Renders ONLY publicly-safe fields returned by verify_and_log.
 */
export interface VerifyRow {
  found: boolean;
  certificate_number: string;
  holder_name: string;
  participant_code_masked: string | null;
  company: string | null;
  course_title: string | null;
  /** Backward-compatible field retained while Production uses the old RPC. */
  training_date?: string | null;
  training_start_date?: string | null;
  training_end_date?: string | null;
  issue_date: string | null;
  expiry_date: string | null;
  status: string;
  is_valid: boolean;
  verified_at: string;
}

const MONTHS: [RegExp, string][] = [["January", "Januari"], ["February", "Februari"], ["March", "Mac"], ["May", "Mei"], ["June", "Jun"], ["July", "Julai"], ["August", "Ogos"], ["October", "Oktober"], ["December", "Disember"]]
  .map(([en, ms]) => [new RegExp(`\\b${en}\\b`, "g"), ms]);
/** The same formatted date in Malay: only the month names and am/pm change, so both languages always state the same date. */
const inMalay = (text: string) => MONTHS.reduce((out, [en, ms]) => out.replace(en, ms), text).replace(/ am$/, " PG").replace(/ pm$/, " PTG");
const formatDate = (value: string | null) => formatPublicVerificationDate(value) ?? "—";
const LABELS = {
  en: { number: "Certificate no.", holder: "Participant", code: "Participant ID", company: "Company", course: "Course", period: "Training Period", issued: "Issue date", expires: "Expiry date", checked: "Verified" },
  ms: { number: "No. sijil", holder: "Peserta", code: "ID peserta", company: "Syarikat", course: "Kursus", period: "Tempoh latihan", issued: "Tarikh dikeluarkan", expires: "Tarikh luput", checked: "Disemak pada" },
};
type Lang = keyof typeof LABELS;

function ResultCard({ result, failure, lang }: { result: VerifyRow | null; failure?: "runtime"; lang: Lang }) {
  const t = verifyText[lang];
  const label = LABELS[lang];
  const date = (text: string) => (lang === "ms" ? inMalay(text) : text);
  // Not found / disabled → generic invalid message (no data leak). A failed lookup is never shown as "not found".
  if (!result) {
    return (
      <div className={`${styles.result} ${failure ? styles.failure : ""}`} role="status">
        <div className={styles.head}><Mark /><h2>{failure ? t.states.failure : t.states.missing}</h2></div>
        <p className={styles.note}>{failure ? t.notes.failure : t.notes.missing}</p>
      </div>
    );
  }

  const valid = result.is_valid;
  const statusLabel =
    valid ? t.states.valid
    : result.status === "revoked" ? t.states.revoked
    : result.status === "expired" ? t.states.expired
    : t.states.other(result.status);
  const trainingPeriod = resolveTrainingPeriod(result);
  const rows: [string, string][] = [
    [label.number, result.certificate_number],
    [label.holder, result.holder_name],
    ...(result.participant_code_masked ? [[label.code, result.participant_code_masked] as [string, string]] : []),
    ...(result.company ? [[label.company, result.company] as [string, string]] : []),
    [label.course, result.course_title ?? "—"],
    ...(trainingPeriod ? [[label.period, date(trainingPeriod.display)] as [string, string]] : []),
    [label.issued, date(formatDate(result.issue_date))],
    ...(result.expiry_date ? [[label.expires, date(formatDate(result.expiry_date))] as [string, string]] : []),
    [label.checked, date(formatMalaysiaDateTime(result.verified_at))],
  ];

  return (
    <div className={`${styles.result} ${valid ? styles.valid : ""}`} role="status">
      <div className={styles.head}><Mark valid={valid} /><h2>{statusLabel}</h2></div>
      <dl>{rows.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
      {!valid && <p className={styles.note}>{t.notes.invalid}</p>}
    </div>
  );
}

function Mark({ valid = false }: { valid?: boolean }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d={valid ? "M7.5 12.5l3 3 6-6.5" : "M12 7v6M12 16.5v.5"} /></svg>;
}

/** GO D-1: the one lookup result in both languages; the visitor's language choice shows one of them (no second lookup). */
export function VerificationResult(props: { result: VerifyRow | null; failure?: "runtime" }) {
  return <InLanguage en={<ResultCard {...props} lang="en" />} ms={<ResultCard {...props} lang="ms" />} />;
}

/** Shared shell used by both verify pages. */
export function VerifyShell({ children }: { children: React.ReactNode }) {
  return (
    <VerifyFrame headerMs={headerMs} footerEn={<W27Footer />} footerMs={<W27FooterMs />} bodyClass={w27Body.variable}>
      {children}
    </VerifyFrame>
  );
}

/** IP + user-agent → passed to verify_and_log for the audit log. */
export function firstIp(forwarded: string | null): string | null {
  if (!forwarded) return null;
  return forwarded.split(",")[0].trim() || null;
}
