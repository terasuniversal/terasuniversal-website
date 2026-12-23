import EnquiryPage from "../../../components/w27/enquiry/EnquiryPage";
import { getW27Calendar } from "../../../components/w27/calendar-ms/calendar-model";
import { enquiry } from "../../../content/ms/enquiry";
import { socialMetadata } from "../../../lib/social-metadata";

const social = socialMetadata({ title: `${enquiry.title} | TERAS UNIVERSAL`, description: enquiry.intro, path: "/ms/enquiry" });

export const metadata = {
  title: enquiry.title,
  description: enquiry.intro,
  alternates: { canonical: "/ms/enquiry", languages: { en: "/enquiry", ms: "/ms/enquiry" } },
  ...social,
  openGraph: { ...social.openGraph, locale: "ms_MY", alternateLocale: ["en_MY"] },
};

export default async function MalayEnquiryPage({ searchParams }) {
  const { enquirySessions } = getW27Calendar();
  return <EnquiryPage copy={enquiry} query={await searchParams} sessions={enquirySessions} />;
}
