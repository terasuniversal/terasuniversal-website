// GO D-2 (Owner decision K-27): /contact and /request-proposal keep their address and content, but no longer carry a form that writes an
// enquiry to the CRM. In its place this panel leads to the Website 2027 enquiry form, where the visitor reviews a WhatsApp message
// (individuals) or an email (companies) and sends it personally. The earlier forms, components/ContactEnquiryForm.js and
// components/ProposalWizard.js, stay in the repository, and their API routes are not changed. Plain links: works without JavaScript.
const INDIVIDUAL = { key: "individual", title: "For yourself", text: "Ask about a course, a date or the entry requirements. Your message opens in WhatsApp, or in email if you prefer.", href: "/enquiry?source=direct", label: "Ask about a course" };
const CORPORATE = { key: "corporate", title: "For your company", text: "Tell us the training, the number of participants and where you want it. Your request opens as an email, or in WhatsApp if you prefer.", href: "/enquiry?type=corporate&source=direct", label: "Request a proposal" };

export default function EnquiryChoice({ corporateFirst = false, className }) {
  return (
    <div className={className}>
      {(corporateFirst ? [CORPORATE, INDIVIDUAL] : [INDIVIDUAL, CORPORATE]).map(({ key, title, text, href, label }, index) => (
        <div key={key} style={index > 0 ? { marginTop: 32, paddingTop: 32, borderTop: "1px solid var(--line)" } : undefined}>
          <h3 style={{ margin: "0 0 8px" }}>{title}</h3>
          <p style={{ margin: "0 0 20px", maxWidth: "60ch" }}>{text}</p>
          <a className={`btn ${index > 0 ? "btn-outline" : "btn-gold"}`} href={href}>{label}</a>
        </div>
      ))}
      <p style={{ margin: "32px 0 0" }}>You review the message before you send it. This page does not store your details.</p>
    </div>
  );
}
