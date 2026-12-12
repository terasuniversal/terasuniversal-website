// Fixed, data-free query values carried across a redirect when the primary write succeeded but
// a follow-up write did not. Only these exact values are recognised; anything else is ignored,
// so a URL can never inject text into the page.
export const ACTIVITY_UNSAVED_NOTICE = "activity-unsaved";
export const LINK_FAILED_NOTICE = "link-failed";

export const ACTIVITY_UNSAVED_MESSAGE =
  "The record was saved, but its entry in the activity timeline could not be recorded. Refresh to check before making further changes.";
export const OPPORTUNITY_LINK_FAILED_MESSAGE = "Tidak dapat disimpan. Cuba lagi.";

export function withNotice(path: string, notice: string): string {
  return `${path}${path.includes("?") ? "&" : "?"}notice=${notice}`;
}

// SF-UX02 ONB-1 (plan v1.1 R-6): fixed outcomes of the two company-link RPCs. The RPCs raise fixed onb1_* messages;
// only those exact messages are mapped, everything else falls back to the generic LINK_FAILED message, so no database
// text ever reaches the page. already_linked_same is reported, never shown as a fresh success.
export const LINK_NOTICES = {
  "link-same": { tone: "info", message: "Opportunity ini sudah dipautkan kepada syarikat ini." },
  "link-other": { tone: "error", message: "Opportunity ini sudah dipautkan kepada syarikat lain." },
  "link-not-found": { tone: "error", message: "Opportunity tidak dijumpai atau anda tiada akses." },
  "link-closed": { tone: "error", message: "Opportunity ini telah ditutup; pautan tidak dibenarkan." },
  "link-company-missing": { tone: "error", message: "Syarikat tidak dijumpai atau telah dipadam." },
  "link-forbidden": { tone: "error", message: "Anda tiada kebenaran untuk tindakan ini." },
  [LINK_FAILED_NOTICE]: { tone: "error", message: OPPORTUNITY_LINK_FAILED_MESSAGE },
} as const satisfies Record<string, { tone: "info" | "error"; message: string }>;
export type LinkNotice = keyof typeof LINK_NOTICES;

export const COMPANY_DUPLICATE_MESSAGE = "Syarikat yang sama sudah wujud. Gunakan Link Existing Company.";

/** Maps a company-link RPC error ({ code, message }) to one fixed notice key. */
export function companyLinkNotice(error: { code?: string | null; message?: string | null }): LinkNotice {
  if (error.code === "42501") return "link-forbidden";
  switch (error.message) {
    case "onb1_already_linked": return "link-other";
    case "onb1_opportunity_not_found": return "link-not-found";
    case "onb1_opportunity_closed":
    case "onb1_opportunity_cancelled": return "link-closed";
    case "onb1_company_not_found": return "link-company-missing";
    default: return LINK_FAILED_NOTICE;
  }
}

export function isLinkNotice(value: unknown): value is LinkNotice {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(LINK_NOTICES, value);
}
