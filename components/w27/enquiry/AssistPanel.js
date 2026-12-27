import { ADDRESS, PHONE, TEL, WHATSAPP } from "../content";
import Icon from "../Icons";
import { emailRecipients, enquiryChannels, whatsappVerified } from "./enquiry";
import styles from "./enquiry.module.css";

// GO D-1: contact help beside the enquiry form. It follows the form's Individual / Corporate choice: the same channels, in the same
// order and with the same recipient as the form. Plain links only: nothing is prefilled, sent, stored or requested, and no opening
// hours, response times or staff names are stated. Without a Privacy Notice the email address and the WhatsApp number are plain text, as in the form (C-4A).
export default function AssistPanel({ copy, type, photo, privacyAvailable }) {
  const t = copy.assist;
  const email = emailRecipients[type];
  const channel = {
    whatsapp: whatsappVerified && { key: "whatsapp", icon: "chat", label: t.whatsapp, value: PHONE, href: privacyAvailable === true ? WHATSAPP : null, newTab: true },
    email: email && { key: "email", icon: "mail", label: t.email, value: email, href: privacyAvailable === true ? `mailto:${email}` : null },
  };
  const rows = [
    ...enquiryChannels(type).map((name) => channel[name]),
    { key: "phone", icon: "phone", label: t.phone, value: PHONE, href: TEL },
    { key: "yard", icon: "pin", label: t.yard, value: ADDRESS, href: null },
  ].filter(Boolean);

  return (
    <aside className={styles.assist} aria-labelledby="enquiry-assist-title">
      {photo && <picture><source type="image/avif" srcSet={photo.avif} sizes={photo.sizes} /><img className={styles.assistPhoto} src={photo.src} srcSet={photo.webp} sizes={photo.sizes} alt="" width={photo.width} height={photo.height} loading="lazy" decoding="async" /></picture>}
      <div className={styles.assistBody}>
        <h2 id="enquiry-assist-title">{t.title}</h2>
        <p aria-live="polite">{t.text[type]}</p>
        <ul className={styles.channels}>
          {rows.map(({ key, icon, label, value, href, newTab }) => {
            const inner = <><Icon name={icon} /><small>{label}</small><b>{value}</b></>;
            return (
              <li key={key}>
                {href
                  ? <a href={href} {...(newTab && { target: "_blank", rel: "noreferrer" })}>{inner}{newTab && <span className={styles.srOnly}>{copy.newTab}</span>}</a>
                  : <div>{inner}</div>}
              </li>
            );
          })}
        </ul>
        <h3>{t.next}</h3>
        <ol className={styles.steps}>
          {t.steps[type].map(([title, text]) => <li key={title}><span><b>{title}</b><br />{text}</span></li>)}
        </ol>
      </div>
    </aside>
  );
}
