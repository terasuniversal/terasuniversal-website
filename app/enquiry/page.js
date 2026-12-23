import EnquiryPage from "../../components/w27/enquiry/EnquiryPage";
import { getW27Calendar } from "../../components/w27/calendar-ms/calendar-model";
import { enquiry } from "../../content/en/enquiry";
import { socialMetadata } from "../../lib/social-metadata";

const social = socialMetadata({ title: `${enquiry.title} | TERAS UNIVERSAL`, description: enquiry.intro, path: "/enquiry" });

export const metadata = {
  title: enquiry.title,
  description: enquiry.intro,
  alternates: { canonical: "/enquiry", languages: { en: "/enquiry", ms: "/ms/enquiry" } },
  ...social,
};

export default async function EnglishEnquiryPage({ searchParams }) {
  const { enquirySessions } = getW27Calendar();
  return <EnquiryPage copy={enquiry} query={await searchParams} sessions={enquirySessions} />;
}
