import PremiumHeader from "../../../components/premium/PremiumHeader";
import PremiumFooter from "../../../components/premium/PremiumFooter";
import CorporateTrainingCta from "../../../components/public/CorporateTrainingCta";
import { enquiryHref } from "../../../components/public/PrimaryCtaGroup";
import BreadcrumbJsonLd from "../../../components/public/BreadcrumbJsonLd";
import DeliveryOptions from "../../../components/public/DeliveryOptions";
import IndustrySolutions from "../../../components/public/IndustrySolutions";
import { industries, findIndustry } from "../../../data/industries";
import { courseCatalog } from "../../../data/courseCatalog";
import { socialMetadata } from "../../../lib/social-metadata";
import { publicBody } from "../../../components/premium/fonts";
import bridge from "../../../components/premium/legacy-bridge.module.css";

export function generateStaticParams() { return industries.map(({ slug }) => ({ slug })); }
// S5B-1B Round 3: every industry page comes from data/industries.js at build time, so unknown slugs are rejected by
// the router with a real HTTP 404 (previously they rendered the in-page "not found" panel with HTTP 200).
export const dynamicParams = false;
function enquiryTitle(industry) {
  return `${industry.name} training enquiries`;
}

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const industry = findIndustry(slug);
  if (!industry) return { title: "Industry Solutions" };
  const title = industry.enquiryOnly ? enquiryTitle(industry) : `${industry.name} Training Solutions`;
  const path = `/industries/${industry.slug}`;
  return {
    title,
    description: industry.summary,
    alternates: { canonical: path },
    ...socialMetadata({ title: `${title} | TERAS UNIVERSAL`, description: industry.summary, path }),
  };
}

// Phase S4D-2B: the shared Premium header replaces the page's own legacy header and, as on the other Premium
// pages, sits before <main> rather than inside it. Everything inside <main> is unchanged.
export default async function IndustryPage({ params }) {
  const { slug } = await params;
  const industry = findIndustry(slug);
  if (!industry) return <main className="utility-page"><div className="container utility-container"><h1>Industry page not found</h1><p>Return to our industries overview to explore the sectors we support.</p><a className="btn btn-primary" href="/industries">View Industries</a></div></main>;

  const relevantCourses = industry.relevantCourseSlugs.map((s) => courseCatalog.find((c) => c.slug === s)).filter(Boolean);

  return (
    <>
    <PremiumHeader />
    <main className={`industry-page ${bridge.page} ${publicBody.variable}`}>
      <BreadcrumbJsonLd items={[{ name: "Home", path: "/" }, { name: "Industries", path: "/industries" }, { name: industry.name, path: `/industries/${industry.slug}` }]} />

      <section className="industry-hero">
        <div className="container">
          <nav className="course-breadcrumb" aria-label="Breadcrumb"><a href="/">Home</a><span>/</span><a href="/industries">Industries</a><span>/</span><span aria-current="page">{industry.name}</span></nav>
          <span className="eyebrow">{industry.enquiryOnly ? "Corporate enquiry" : `Corporate Solutions · ${industry.fullName}`}</span>
          <h1>{industry.enquiryOnly ? enquiryTitle(industry) : `${industry.name} Training & Competency Solutions`}</h1>
          <p>{industry.summary}</p>
          <div className="hero-actions">
            <a className="btn btn-primary" href={enquiryHref({ type: "corporate", industry: industry.slug, source: "industry-page" })}>
              {industry.enquiryOnly ? "Discuss your requirements" : `Request ${industry.name} Training`}
            </a>
            <a className="btn btn-outline" href="/corporate-training">Explore Corporate Training</a>
          </div>
        </div>
      </section>

      <section className="industry-focus-section">
        <div className="container industry-focus-grid">
          <div>
            <span className="eyebrow">Sector Focus</span>
            <h2>{industry.enquiryOnly ? "What to include" : `Built around ${industry.name.toLowerCase()} operating realities.`}</h2>
            <p>{industry.focus}</p>
          </div>
        </div>
      </section>

      {!industry.enquiryOnly && (
        <>
          <section className="training-delivery-section"><div className="container"><div className="section-heading"><span className="eyebrow">Relevant TERAS Solutions</span><h2>Connect the requirement with the right capability route.</h2></div><IndustrySolutions /></div></section>

          <section className="industry-programmes-section"><div className="container"><div className="section-heading"><span className="eyebrow">Relevant Programmes</span><h2>Training aligned with this sector.</h2></div><div className="industry-programmes-grid">{relevantCourses.map((course) => <a className="industry-programme-card" href={`/training/${course.slug}`} key={course.slug}><span className="eyebrow">{course.category}</span><h3>{course.title}</h3><p>{course.summary}</p><span className="industries-hub-link">View Programme <span aria-hidden="true">&rarr;</span></span></a>)}</div></div></section>

          <section className="training-delivery-section"><div className="container"><div className="section-heading"><span className="eyebrow">Delivery Options</span><h2>Arrange learning around the work and the team.</h2></div><DeliveryOptions /></div></section>

          {industry.clients.length > 0 && <section className="industry-clients-section"><div className="container"><div className="section-heading"><span className="eyebrow">Among Organisations We&apos;ve Supported</span><h2>Trusted across {industry.name.toLowerCase()}.</h2></div><div className="industry-clients-grid">{industry.clients.map((client) => <span key={client}>{client}</span>)}</div></div></section>}
        </>
      )}

      <section className="container">
        <CorporateTrainingCta
          industry={industry.slug}
          source="industry-page"
          title={industry.enquiryOnly ? "Have a question about training?" : `Planning ${industry.name} training for your team?`}
          text={industry.enquiryOnly ? "Tell us about your team and the work involved." : "Share the workforce, operating context and preferred delivery arrangement so TERAS can begin the right conversation."}
        />
      </section>
    </main>

      <PremiumFooter />
    </>
  );
}
