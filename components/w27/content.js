// Website 2027 (GO-W27-P1, local only): homepage content for the accepted conditional C2.1 design.
// Every value comes from the C2.1 prototype (phase1/c21/build-c21.mjs), which in turn took durations from
// data/courseCatalog.js and contact details from data/publicContact.js. Nothing here is invented: unknown values
// say "To be confirmed". Links point at existing public URLs only (no new routes, no changed slugs).
import { publicContact } from "../../data/publicContact";

export const PHONE = publicContact.phone;
export const TEL = `tel:${publicContact.phone.replace(/[^\d+]/g, "")}`;
export const WHATSAPP = "https://wa.me/60195193834";
export const EMAIL = publicContact.email;
export const ADDRESS = publicContact.businessAddress.oneLine;

// [full label (menu), href, short label (desktop bar)]
export const nav = [
  ["Training programmes", "/training", "Training"],
  ["Corporate solutions", "/corporate-training", "Corporate solutions"],
  ["Training calendar", "/calendar", "Calendar"],
  ["Industries", "/industries", "Industries"],
  ["Facilities", "/about#about-facilities-title", "Facilities"],
  ["About TERAS", "/about", "About"],
  ["Contact", "/contact", "Contact"],
];

export const hero = {
  label: "Industrial Safety & Technical Competency",
  lines: [["Building", false], ["competence.", false], ["Creating", true], ["opportunities.", true]],
  copy: "Developing competent individuals and strengthening industrial workforces through practical training, technical expertise and industry-focused learning solutions.",
  routes: [
    { tag: "For individuals", title: "Train for your next role", text: "Find a course, check entry requirements, pick a date.", href: "#journey-individual" },
    { tag: "For companies", title: "Train your workforce", text: "Request a proposal scoped to your team, site and schedule.", href: "#journey-corporate" },
    { tag: "For employers", title: "Verify a TERAS certificate", text: "Check a certificate number online.", href: "/verify" },
  ],
};

export const programmes = [
  { cat: "Scaffolding · Track 1", name: "Scaffold Erector", href: "/training/basic-scaffolder-level-1", image: "erector",
    rows: [["Basic (Level 1)", "10 days"], ["Intermediate (Level 2)", "10 days"], ["Advanced (Level 3)", "10 days"]], note: "Each level has its own entry requirements." },
  { cat: "Scaffolding · Track 2", name: "Scaffolding Inspector", href: "/training/scaffolding-inspector-basic", image: "inspector",
    rows: [["Basic", "2 days"], ["Intermediate", "2 days"], ["Advanced", "2 days"]], note: "A separate programme, not a step after Advanced Erector." },
  { cat: "Scaffolding · Track 3", name: "Scaffolding Supervisor", href: "/training", image: null, open: true,
    rows: [["Basic", "To be confirmed"], ["Intermediate", "To be confirmed"], ["Advanced", "To be confirmed"]], note: "Duration and entry requirements to be confirmed." },
  { cat: "Separate category", name: "Industrial Safety Training", href: "/training/working-at-height", image: "wah",
    rows: [["Working at Height", "2 days"], ["Confined Space Safety", "By scope"], ["Safety Passport", "By scope"], ["Lifting Awareness", "By scope"]], note: "Not part of the scaffolding tracks." },
];

export const tracks = [
  { tag: "Track 1", name: "Scaffold Erector", sub: "Three levels · 10 days each", levels: [["Basic", "Level 1"], ["Intermediate", "Level 2"], ["Advanced", "Level 3"]], base: "Starts at Basic (Level 1)" },
  { tag: "Track 2", name: "Scaffolding Inspector", sub: "Three levels · 2 days each", levels: [["Basic", "Inspector"], ["Intermediate", "Inspector"], ["Advanced", "Inspector"]], base: "Starts at Basic Inspector" },
  { tag: "Track 3", name: "Scaffolding Supervisor", sub: "Three levels · duration and entry requirements to be confirmed", levels: [["Basic", "Supervisor"], ["Intermediate", "Supervisor"], ["Advanced", "Supervisor"]], base: "Entry requirements to be confirmed", open: true },
];

export const industries = [
  ["Oil & Gas", "Maintenance, construction and offshore work", "oil-gas"],
  ["Construction", "Scaffolding, working at height and site safety", "construction"],
  ["Petrochemical", "Scaffolding, confined space and working at height", "petrochemical"],
  ["Power & Utilities", "Working at height, confined space, safety passport", "power-utilities"],
  ["Manufacturing", "Practical safety and technical training", "manufacturing"],
  ["Marine & Offshore", "Scaffolding, working at height, confined space", "marine-offshore"],
  ["Heavy Industry", "Scaffolding, lifting awareness, safety passport", "heavy-industry"],
  ["Government & GLC", "HRD Corp claimable training", "government-glc"],
];

export const why = [
  ["Recognised for tube scaffolding", "A JKKP (DOSH) Recognised Training Centre for tube scaffold erectors, inspectors and supervisors."],
  ["A practical yard of our own", "Full-size tube scaffold structures in Jitra, Kedah, used for every practical session."],
  ["HRD Corp claimable", "Eligible programmes can be funded through HRD Corp schemes."],
  ["Certificates you can check", "Every TERAS certificate can be verified online by employers and clients."],
];

export const corporateSteps = [
  ["Tell us what your team needs", "Programmes, headcount, location and preferred dates."],
  ["Receive a tailored proposal", "Scope, schedule and HRD Corp claim guidance where eligible."],
  ["Confirm dates and venue", "At your site or at the TERAS yard in Jitra."],
  ["Training and assessment", "Practical sessions under instructor supervision."],
  ["Certificates you can verify", "Your clients can check every certificate online."],
];

export const individualSteps = [
  ["Find your programme", "Choose a track and the level that matches your experience."],
  ["Check the entry requirements", "Each level lists its own requirements."],
  ["Pick a date", "See upcoming classes in the training calendar."],
  ["Register your interest", "Send an enquiry online or message us on WhatsApp."],
  ["Attend and get assessed", "A certificate is awarded on successful completion and can be verified online."],
];

// Three of the existing published articles (data/insights.js), same as the C2.1 prototype.
export const articleSlugs = ["scaffolding-inspection-basics", "working-at-height-risk-awareness", "competency-based-training"];
