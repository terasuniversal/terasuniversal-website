// Enquiry link builder shared by the homepage, the training calendar, the course pages and the training catalogue, so
// every enquiry URL has one format (/enquiry?type=&course=&session=&industry=&source=). GO D-1 (KV-5): they open the Website 2027 enquiry
// form instead of the older /request-proposal form; type "corporate" opens it on the company side.
// Phase S4C: the file's former default export, the PrimaryCtaGroup button group, had no caller after the S4B course page
// moved to Premium V2 actions, so it was removed with its stylesheet (public-phase-one.module.css). The file keeps its
// name so the existing imports of enquiryHref stay unchanged.
export function enquiryHref({ type, course, source, session, industry } = {}) {
  const params = new URLSearchParams();
  if (type) params.set("type", type);
  if (course) params.set("course", course);
  if (session) params.set("session", session);
  if (industry) params.set("industry", industry);
  if (source) params.set("source", source);
  const query = params.toString();
  return query ? `/enquiry?${query}` : "/enquiry";
}
