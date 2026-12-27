import styles from "./public-phase-two.module.css";
import { enquiryHref } from "./PrimaryCtaGroup";
import WhatsAppLink from "./WhatsAppLink";

const phone = "60195193834";

export default function CorporateTrainingCta({ industry, source = "corporate-training", title = "Build the right capability for your workforce.", text = "Tell us about your workforce, operating environment and preferred delivery arrangement." }) {
  const proposalHref = enquiryHref({ type: "corporate", industry, source }); // GO D-1 (KV-5): the company enquiry form
  const message = industry
    ? `Hi TERAS, saya ingin bertanya tentang latihan untuk industri ${industry.replace(/-/g, " ")}.`
    : "Hi TERAS, saya ingin bertanya tentang latihan korporat.";

  return (
    <section className={styles.corporateCta}>
      <div>
        <span className="eyebrow">Corporate &amp; Custom Solutions</span>
        <h2>{title}</h2>
        <p>{text}</p>
      </div>
      <div className={styles.ctaActions}>
        <a className={styles.primaryAction} href={proposalHref}>Request Corporate Training</a>
        <WhatsAppLink className={styles.secondaryAction} href={`https://wa.me/${phone}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">Talk to TERAS</WhatsAppLink>
      </div>
    </section>
  );
}
