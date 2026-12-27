import { privacyPublished } from "../../lib/privacy-publication";

// GO D-1B: the only way a public page links to WhatsApp. A WhatsApp link passes the visitor to a third party (Meta), so it exists
// only while the Privacy Notice is published, as in the enquiry form (C-4A). Without the notice the link is not rendered; `instead`
// is what the page shows in its place (nothing, or plain text where the sentence or the number still has to be read).
export default function WhatsAppLink({ instead = null, children, ...link }) {
  return privacyPublished ? <a {...link}>{children}</a> : instead;
}
