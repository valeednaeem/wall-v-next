/**
 * Extensible automation discovery catalog — Phase 2 (voice-to-project recovery).
 *
 * The catalog backs the `discover_automation` Vapi Function tool so the
 * consultant recommends dynamically by profession/industry instead of reading
 * a fixed service menu (brief §5, §14).
 *
 * Design rules:
 * - Categories A–J come straight from the brief and are open-ended: add
 *   categories or opportunities without touching the tool contract.
 * - `availability` is grounded in what Wall-V actually runs today:
 *     operational                  → live Wall-V capability (voice agent, chat
 *                                    agent, CRM, quotations, dashboards, …)
 *     requires-configuration       → buildable with existing parts, needs setup
 *     requires-external-subscription → needs a third-party account the
 *                                    customer must approve/pay for
 *     requires-human               → delivered as a managed service by the team
 *     custom-development           → scoped and quoted custom build
 *     unsupported-restricted       → not offered (regulated professional
 *                                    decisions require qualified humans)
 * - Never promise an automation is available when it is only proposed.
 */
import type {
  AutomationCategory,
  AutomationOpportunity,
  AvailabilityState,
  VisitorRequestType,
} from "./types";

export const AUTOMATION_CATEGORIES: AutomationCategory[] = [
  { id: "A", key: "customer-communication", name: "Customer Communication", description: "Chatbots, voice agents, support automation, messaging, appointment booking, lead qualification, follow-ups." },
  { id: "B", key: "sales-crm", name: "Sales & CRM", description: "Lead generation and scoring, CRM automation, onboarding, pipeline management, quotations, retention, sales reporting." },
  { id: "C", key: "marketing", name: "Marketing", description: "Social scheduling, content generation, campaigns, email marketing, SEO, blog automation, analytics, lead nurturing." },
  { id: "D", key: "business-operations", name: "Business Operations", description: "Finance workflows, invoice and quotation workflows, document processing, data entry, approvals, inventory, orders, internal operations, reporting, notifications." },
  { id: "E", key: "human-resources", name: "Human Resources", description: "Recruitment, CV screening, interview scheduling, onboarding, attendance, HR documents, staff assistants." },
  { id: "F", key: "education", name: "Education", description: "Enrollment, course recommendations, learning systems, student support, assignments, fee reminders, certificates." },
  { id: "G", name: "E-commerce", key: "e-commerce", description: "Catalogue management, order processing, support, cart recovery, inventory alerts, recommendations, tracking." },
  { id: "H", key: "ai-intelligent-systems", name: "AI & Intelligent Systems", description: "Custom AI agents, multi-agent workflows, knowledge bases, document intelligence, research assistants, data analysis." },
  { id: "I", key: "websites-software", name: "Websites & Software", description: "Business sites, e-commerce, web/mobile apps, customer portals, ERP/CRM, dashboards, API integrations." },
  { id: "J", key: "industry-specific", name: "Industry-Specific Automation", description: "Specialized opportunities for a profession even when not listed elsewhere (real estate, healthcare, education, accounting, restaurants, recruitment, …)." },
];

/** Industry free-text → canonical key. Dynamic recognition, not a fixed dropdown. */
export const INDUSTRY_ALIASES: Record<string, string> = {
  "real estate": "real-estate", realtor: "real-estate", property: "real-estate", "estate agent": "real-estate", housing: "real-estate",
  healthcare: "healthcare", medical: "healthcare", clinic: "healthcare", "medical practice": "healthcare", dentist: "healthcare", hospital: "healthcare", pharmacy: "healthcare",
  education: "education", school: "education", "online course": "education", courses: "education", university: "education", training: "education", elearning: "education",
  "e-commerce": "ecommerce", ecommerce: "ecommerce", "online store": "ecommerce", retail: "ecommerce", shop: "ecommerce", storefront: "ecommerce",
  legal: "legal", lawyer: "legal", law: "legal", attorney: "legal", "legal services": "legal",
  accounting: "accounting", accountant: "accounting", bookkeeping: "accounting", "tax services": "accounting",
  finance: "finance", financial: "finance", banking: "finance", insurance: "insurance", lender: "finance",
  marketing: "marketing-agency", agency: "agencies", "advertising": "marketing-agency", "digital marketing": "marketing-agency", "marketing agency": "marketing-agency",
  manufacturing: "manufacturing", factory: "manufacturing", production: "manufacturing",
  logistics: "logistics", "supply chain": "logistics", shipping: "logistics", delivery: "logistics", transport: "logistics",
  restaurant: "restaurants", "food service": "restaurants", hospitality: "hospitality", hotel: "hospitality", cafe: "restaurants", "takeaway": "restaurants",
  construction: "construction", engineering: "engineering", architect: "construction", "civil engineering": "engineering",
  recruitment: "recruitment", staffing: "recruitment", "talent acquisition": "recruitment", hr: "human-resources", "human resources": "human-resources",
  freelancer: "freelancers", freelance: "freelancers", consulting: "consultancies", consultant: "consultancies", "professional services": "consultancies",
  startup: "software-startups", saas: "software-startups", "software company": "software-startups", technology: "software-startups", "it services": "software-startups",
  nonprofit: "non-profit", "non-profit": "non-profit", charity: "non-profit",
};

/** Profession free-text → canonical key. */
export const PROFESSION_ALIASES: Record<string, string> = {
  doctor: "doctor", physician: "doctor", "general practitioner": "doctor", gp: "doctor",
  dentist: "dentist", "dental": "dentist",
  "clinic manager": "clinic-admin", "practice manager": "clinic-admin", "nurse": "clinic-admin",
  teacher: "teacher", tutor: "teacher", instructor: "teacher", professor: "teacher", educator: "teacher",
  realtor: "realtor", "real estate agent": "realtor", "property agent": "realtor", "letting agent": "realtor",
  lawyer: "lawyer", attorney: "lawyer", solicitor: "lawyer", barrister: "lawyer", "legal consultant": "lawyer",
  accountant: "accountant", "bookkeeper": "accountant", cfo: "accountant", "tax advisor": "accountant",
  recruiter: "recruiter", "talent acquisition": "recruiter", "hr manager": "hr-manager", "head of people": "hr-manager",
  "restaurant owner": "restaurant-owner", "restaurant manager": "restaurant-owner", chef: "restaurant-owner", "cafe owner": "restaurant-owner",
  "ecommerce manager": "ecommerce-manager", "store owner": "ecommerce-manager", "shop manager": "ecommerce-manager",
  "marketing manager": "marketing-manager", "marketing director": "marketing-manager", "content manager": "marketing-manager",
  "sales manager": "sales-manager", "sales director": "sales-manager", "business development": "sales-manager",
  developer: "developer", engineer: "developer", "software engineer": "developer", programmer: "developer", "cto": "developer",
  freelancer: "freelancer", designer: "freelancer", "consultant": "consultant", "business consultant": "consultant",
  student: "student", founder: "founder", entrepreneur: "founder", "business owner": "founder", ceo: "founder", manager: "manager",
};

/** Opportunity requestType defaults when none declared: everything but personal. */
const BUSINESS_ONLY: VisitorRequestType[] = ["business", "professional", "startup", "software-project", "general"];
const ALL_INTENTS: VisitorRequestType[] = ["personal", "business", "professional", "startup", "software-project", "general"];

const op = (
  id: string,
  title: string,
  problem: string,
  howItWorks: string,
  integrations: string[],
  customerInput: string[],
  availability: AvailabilityState,
  availabilityNote: string,
  categories: string[],
  industries: string[],
  professions: string[],
  keywords: string[],
  requestTypes: VisitorRequestType[] = BUSINESS_ONLY,
  capabilityId?: string
): AutomationOpportunity => ({
  id, title, problem, howItWorks, integrations, customerInput,
  availability, availabilityNote, categories, industries, professions, keywords, requestTypes, capabilityId,
});

export const AUTOMATION_OPPORTUNITIES: AutomationOpportunity[] = [
  // ── A. Customer communication ─────────────────────────────────────────────
  op("website-chatbot", "AI Website Chatbot", "Visitors ask the same pre-sales questions and leave without a reply after hours.",
     "An AI chat widget answers questions from your own content, qualifies the visitor, and captures the enquiry for your team.",
     ["Wall-V chat agent", "website", "CRM/inquiry inbox"], ["Website content or FAQ", "Common customer questions"],
     "operational", "Live Wall-V capability — deployable on any site.",
     ["A"], ["general"], ["general"], ["chatbot", "questions", "after hours", "website visitors", "support chat"], ALL_INTENTS, "support"),
  op("ai-voice-agent", "AI Voice Agent", "Missed calls and repetitive phone enquiries cost you customers.",
     "A natural-sounding AI agent answers calls, answers questions, qualifies the caller, and books or logs the enquiry — day or night.",
     ["Wall-V voice agent (Vapi)", "phone number", "CRM/inquiry inbox"], ["Business hours info", "Services and pricing"],
     "operational", "Live Wall-V capability — the agent you are speaking with now.",
     ["A"], ["general"], ["general"], ["phone calls", "missed calls", "call answering", "voice", "receptionist"], ALL_INTENTS),
  op("support-automation", "Customer Support Automation", "Support tickets pile up with slow, repetitive answers.",
     "AI resolves common tickets instantly and hands complex ones to your team with full context.",
     ["helpdesk", "email", "knowledge base"], ["FAQ / help content", "Ticket categories"],
     "operational", "Wall-V AI agents support this pattern today.",
     ["A"], ["general"], ["general"], ["tickets", "support", "help desk", "repetitive answers", "customer service"]),
  op("whatsapp-automation", "WhatsApp & Messaging Automation", "Customers message on WhatsApp but replies are manual and slow.",
     "Automated WhatsApp/messaging flows answer FAQs, confirm orders, and route complex chats to a human.",
     ["WhatsApp Business API", "CRM"], ["WhatsApp Business account", "Approved message templates"],
     "requires-external-subscription", "Needs a WhatsApp Business API account and an approved provider — customer-provided.",
     ["A"], ["general"], ["general"], ["whatsapp", "messaging", "sms", "messages", "instagram dm"]),
  op("email-response-automation", "Automated Email Responses", "Routine emails (quotes, status, FAQs) are written by hand repeatedly.",
     "AI drafts or sends templated replies from your rules, escalating anything unusual to a person.",
     ["email (SMTP/Google)", "CRM"], ["Email templates", "Escalation rules"],
     "requires-configuration", "Buildable with existing Wall-V mail infrastructure; needs per-client setup.",
     ["A", "D"], ["general"], ["general"], ["email replies", "auto reply", "inbox", "email responses"]),
  op("lead-qualification", "Lead Qualification", "Sales time is wasted on leads that were never going to buy.",
     "AI asks the right budget/timeline/need questions on the site, in chat or by voice, scores the lead, and passes only qualified ones on.",
     ["Wall-V CRM", "inquiry inbox", "voice/chat agent"], ["Qualification criteria", "Lead scoring rules"],
     "operational", "Wall-V lead + inquiry pipeline already exists.",
     ["A", "B"], ["general"], ["general"], ["qualify", "lead scoring", "unqualified leads", "pre-sales", "vetting leads"], ALL_INTENTS, "sales"),
  op("appointment-booking", "Appointment Booking", "Booking appointments by phone or email creates back-and-forth.",
     "An AI assistant offers available slots, confirms, and sends reminders synced to your calendar.",
     ["Google Calendar", "Outlook", "practice management systems"], ["Calendar access", "Booking rules"],
     "custom-development", "Custom build — calendar integration is scoped per client.",
     ["A"], ["healthcare", "restaurants", "hospitality", "consultancies", "real-estate", "recruitment", "education"], ["doctor", "dentist", "clinic-admin", "realtor", "consultant", "teacher", "restaurant-owner"], ["booking", "appointment", "calendar", "scheduling", "slots", "reservation"], ALL_INTENTS),
  op("follow-up-reminders", "Automated Follow-ups & Reminders", "Leads and customers are forgotten after the first conversation.",
     "Scheduled AI follow-ups by email or SMS based on where the customer is in your process.",
     ["CRM", "email/SMS"], ["Follow-up cadence", "Message tone"],
     "custom-development", "Custom workflow build on Wall-V automation.",
     ["A", "B"], ["general"], ["general"], ["follow up", "reminder", "nurture", "no response", "chase"]),

  // ── B. Sales & CRM ────────────────────────────────────────────────────────
  op("crm-automation", "CRM Automation", "Customer records are maintained by hand and go stale.",
     "AI keeps the CRM updated from conversations and emails, and nudges your team on next actions.",
     ["Wall-V CRM"], ["CRM fields you care about"], "operational", "Wall-V CRM is live.",
     ["B"], ["general"], ["general"], ["crm", "customer records", "pipeline hygiene", "data entry sales"], ALL_INTENTS, "sales"),
  op("sales-pipeline", "Sales Pipeline Management", "Deals stall because nobody sees what needs attention next.",
     "A live pipeline shows every deal's stage with automatic next-step reminders.",
     ["Wall-V CRM", "dashboards"], ["Pipeline stages"], "operational", "Wall-V CRM pipeline is live.",
     ["B"], ["general"], ["general"], ["pipeline", "deals", "sales stages", "close rate"], ALL_INTENTS, "sales"),
  op("automated-quotations-tool", "Automated Quotations", "Preparing quotes takes hours and delays the sale.",
     "AI assembles a quotation from your price list and scope rules; you approve and send.",
     ["Wall-V quotations", "price list"], ["Price list", "Quote templates"], "operational", "Wall-V quotation system exists.",
     ["B", "D"], ["general"], ["general"], ["quotation", "quote", "proposal", "estimate", "pricing"], ALL_INTENTS),
  op("sales-reporting", "Sales Reporting", "Reporting on sales performance is manual and monthly-late.",
     "Automated dashboards update from your CRM and payments in real time.",
     ["Wall-V dashboards", "CRM", "invoices"], ["Key metrics"], "operational", "Wall-V admin dashboards are live.",
     ["B", "D"], ["general"], ["general"], ["reporting", "sales numbers", "dashboard", "metrics", "kpi"], ALL_INTENTS),
  op("customer-onboarding-flow", "Customer Onboarding Automation", "New customers get inconsistent onboarding depending on who handles them.",
     "A guided flow sends the welcome steps, collects what's needed, and tracks completion.",
     ["CRM", "email", "client portal"], ["Onboarding checklist"], "custom-development", "Custom workflow build.",
     ["B"], ["general"], ["general"], ["onboarding", "new customer", "welcome", "kickoff", "getting started"]),
  op("customer-retention", "Customer Retention Workflows", "Customers churn quietly with no early warning.",
     "Signals like silence or missed renewals trigger a personal outreach sequence.",
     ["CRM", "email"], ["Churn signals", "Renewal dates"], "custom-development", "Custom build.",
     ["B"], ["general"], ["general"], ["churn", "retention", "renewal", "lapsed customers", "win back"]),

  // ── C. Marketing ──────────────────────────────────────────────────────────
  op("content-generation", "AI Content Generation", "Producing blogs, copy, and social posts is slow and inconsistent.",
     "AI drafts posts and copy in your brand voice; your team reviews and publishes.",
     ["Wall-V content tools", "website CMS"], ["Brand voice examples", "Content topics"], "operational", "Wall-V AI content capability is live.",
     ["C"], ["general"], ["general"], ["content", "blog writing", "copywriting", "posts", "articles"], ALL_INTENTS),
  op("social-scheduling", "Social Media Scheduling", "Posting to every platform manually eats hours each week.",
     "Plan and auto-schedule posts across platforms from one calendar.",
     ["Buffer/Later-type tools", "Meta/LinkedIn APIs"], ["Social accounts", "Content plan"], "requires-external-subscription", "Needs a social scheduling tool account — customer-provided.",
     ["C"], ["general"], ["general"], ["social media", "posting schedule", "instagram", "linkedin", "facebook"]),
  op("campaign-management", "Campaign Management", "Marketing campaigns lose momentum across tools and people.",
     "One coordinated workflow plans, produces, launches, and tracks a campaign end to end.",
     ["Ads platforms", "email", "analytics"], ["Campaign goals", "Budget"], "requires-human", "Wall-V managed marketing service.",
     ["C"], ["general"], ["marketing-agency", "marketing-manager", "founder"], ["campaign", "ads", "promotion", "launch campaign"]),
  op("email-marketing", "Email Marketing Automation", "Newsletters and drip campaigns are sent manually or not at all.",
     "Automated sequences nurture subscribers from signup to purchase.",
     ["Mailchimp/Resend-type providers", "CRM"], ["Email list", "Provider account"], "requires-external-subscription", "Needs an email marketing provider — customer-provided.",
     ["C", "A"], ["general"], ["marketing-manager", "founder", "ecommerce-manager"], ["newsletter", "email campaign", "drip", "mailchimp", "subscribers"]),
  op("seo-workflows", "SEO Workflows", "The site never climbs in search because SEO work is sporadic.",
     "Audits, keyword tracking, and content briefs run on a schedule with clear tasks.",
     ["Search Console", "keyword tools"], ["Target keywords"], "requires-human", "Wall-V SEO service delivered by the team.",
     ["C", "I"], ["general"], ["marketing-manager", "consultant"], ["seo", "rankings", "google ranking", "organic traffic", "keywords"]),
  op("blog-automation", "Blog Automation", "Publishing a steady blog stream is impossible with manual effort.",
     "Drafts, review, scheduling, and publishing run as one automated pipeline.",
     ["website CMS", "Wall-V content pipeline"], ["Editorial topics"], "requires-configuration", "Existing Wall-V content pipeline needs per-site setup.",
     ["C"], ["general"], ["marketing-manager", "freelancer", "consultant"], ["blog", "publishing", "editorial", "articles schedule"]),
  op("lead-nurturing", "Automated Lead Nurturing", "Warm leads go cold because nobody has time to stay in touch.",
     "AI keeps leads engaged with relevant follow-ups until they are ready to buy.",
     ["CRM", "email"], ["Lead segments"], "custom-development", "Custom workflow build.",
     ["B", "C"], ["general"], ["general"], ["nurture", "warm leads", "lead drip", "stay in touch"]),

  // ── D. Business operations ────────────────────────────────────────────────
  op("invoice-workflows", "Invoice & Quotation Workflows", "Invoices are raised late and chasing payment is awkward.",
     "Automatic invoicing from milestones or orders, with polite payment reminders.",
     ["Wall-V invoices", "payments", "email"], ["Price list", "Payment terms"], "operational", "Wall-V invoicing + reminders exist.",
     ["D", "B"], ["general"], ["accountant", "consultant", "freelancer", "founder"], ["invoice", "billing", "payment reminder", "accounts receivable"], ALL_INTENTS),
  op("document-processing", "Document Processing", "Documents are re-typed and re-filed between systems.",
     "AI extracts the key fields from PDFs/forms and puts them where they belong.",
     ["document storage", "CRM/ERP"], ["Sample documents", "Target fields"], "custom-development", "Custom build per document type.",
     ["D", "H"], ["legal", "accounting", "insurance", "construction", "healthcare"], ["lawyer", "accountant", "consultant"], ["pdf", "documents", "extraction", "forms", "paperwork"]),
  op("data-entry-automation", "Data Entry Automation", "Staff copy data between spreadsheets and systems all day.",
     "Bots move and format the data between your tools on a schedule.",
     ["spreadsheets", "CRM", "databases"], ["Source and target systems"], "custom-development", "Custom integration build.",
     ["D"], ["general"], ["general"], ["data entry", "copy paste", "spreadsheets", "manual entry", "repetitive"]),
  op("approval-workflows", "Approval Workflows", "Approvals stall in inboxes with no visibility.",
     "Structured approval chains with reminders and a full audit trail.",
     ["Wall-V change requests & approvals"], ["Approval rules"], "operational", "Wall-V approval + audit patterns exist.",
     ["D"], ["general"], ["manager", "founder", "hr-manager"], ["approval", "sign off", "authorize", "sign-off"]),
  op("inventory-management", "Inventory Management", "Stock levels are tracked inaccurately and run outs surprise you.",
     "Real-time stock tracking with automatic low-stock alerts and reorder triggers.",
     ["e-commerce platform", "spreadsheet/ERP"], ["SKU list", "Stock rules"], "custom-development", "Custom build per platform.",
     ["D", "G"], ["ecommerce", "manufacturing", "retail", "logistics"], ["ecommerce-manager", "manager"], ["inventory", "stock", "sku", "restock", "run out"]),
  op("order-processing", "Order Processing", "Orders are confirmed and tracked by hand across channels.",
     "Orders flow automatically from capture to confirmation, fulfilment, and status updates.",
     ["e-commerce platform", "email/SMS"], ["Order workflow"], "custom-development", "Custom build per platform.",
     ["D", "G"], ["ecommerce", "restaurants", "retail", "logistics"], ["ecommerce-manager", "restaurant-owner"], ["orders", "fulfilment", "order status", "processing"]),
  op("internal-notifications", "Internal Notifications & Dashboards", "Nobody knows project or operational status without asking.",
     "Live dashboards and automatic alerts when something needs attention.",
     ["Wall-V dashboards", "Wall-V notifications"], ["Key metrics"], "operational", "Wall-V dashboards + notifications are live.",
     ["D"], ["general"], ["manager", "founder"], ["dashboard", "alerts", "status", "visibility", "reporting"]),

  // ── E. Human resources ────────────────────────────────────────────────────
  op("recruitment-workflows", "Recruitment Workflows", "Hiring runs on scattered emails and forgotten follow-ups.",
     "One pipeline from application to offer with automatic stage updates for candidates and interviewers.",
     ["ATS or Wall-V CRM", "email"], ["Hiring stages"], "custom-development", "Custom build.",
     ["E", "J"], ["recruitment", "agencies", "software-startups", "human-resources"], ["recruiter", "hr-manager", "founder"], ["hiring", "recruitment", "candidates", "applicants", "job opening"], ALL_INTENTS),
  op("cv-screening", "CV Screening Assistance", "Hundreds of CVs slow hiring to a crawl.",
     "AI shortlists CVs against your criteria with transparent reasons — humans make the final call.",
     ["ATS", "email"], ["Job description", "Must-have criteria"], "custom-development", "Custom build; keeps a human in the loop.",
     ["E"], ["recruitment", "agencies", "software-startups"], ["recruiter", "hr-manager"], ["cv", "resume", "screening", "shortlist", "applications"]),
  op("interview-scheduling", "Interview Scheduling", "Scheduling interviews across calendars is tedious.",
     "AI coordinates interview slots with candidates and interviewers automatically.",
     ["Google/Outlook calendars", "email"], ["Interviewer availability"], "custom-development", "Custom calendar integration.",
     ["E"], ["recruitment", "software-startups", "agencies"], ["recruiter", "hr-manager"], ["interview", "scheduling interviews", "panel availability"]),
  op("employee-onboarding", "Employee Onboarding", "New hires get a chaotic first week.",
     "Automated checklists, document collection, and day-one preparedness.",
     ["HR docs", "email"], ["Onboarding checklist"], "custom-development", "Custom build.",
     ["E"], ["general"], ["hr-manager", "manager"], ["employee onboarding", "new hire", "first day", "onboard staff"]),
  op("attendance-hr-docs", "Attendance & HR Document Workflows", "Attendance and HR paperwork are manual and error-prone.",
     "Digital attendance capture and organized HR document handling with reminders.",
     ["HR systems", "spreadsheet"], ["Attendance policy"], "custom-development", "Custom build.",
     ["E"], ["general"], ["hr-manager", "manager"], ["attendance", "timesheet", "leave", "hr documents", "leave requests"]),
  op("internal-staff-assistant", "Internal Staff Assistant", "Staff waste time hunting policies and internal answers.",
     "An internal AI assistant answers policy/process questions from your own documents.",
     ["internal knowledge base"], ["Internal documents"], "custom-development", "Custom build on Wall-V knowledge-base agents.",
     ["E", "H"], ["general"], ["hr-manager", "manager"], ["internal assistant", "staff questions", "policies", "knowledge base staff"]),

  // ── F. Education ──────────────────────────────────────────────────────────
  op("student-enrollment", "Student Enrollment Automation", "Enrollment runs on forms, phone calls, and manual confirmations.",
     "AI guides applicants through enrollment, checks completeness, and confirms automatically.",
     ["LMS/CRM", "email"], ["Enrollment steps", "Documents required"], "custom-development", "Custom build.",
     ["F"], ["education"], ["teacher", "founder"], ["enrollment", "admissions", "registration students", "apply"], ALL_INTENTS),
  op("course-recommendations", "Course Recommendations", "Students pick the wrong courses and drop off.",
     "AI recommends courses based on goals, level, and past behavior.",
     ["LMS"], ["Course catalogue"], "custom-development", "Custom build.",
     ["F"], ["education"], ["teacher"], ["course recommendation", "which course", "learning path"]),
  op("learning-management", "Learning Management Systems", "Course delivery and progress tracking are scattered.",
     "A platform for content, assignments, progress, and certificates in one place.",
     ["custom LMS"], ["Course content"], "custom-development", "Custom build — scoped and quoted.",
     ["F", "I"], ["education", "training"], ["teacher", "founder"], ["lms", "e-learning platform", "course platform", "students portal"], ALL_INTENTS),
  op("student-support-assistant", "Student Support Assistant", "Student questions arrive at all hours and go unanswered.",
     "An AI assistant answers course and admin questions from your materials and escalates when unsure.",
     ["knowledge base", "LMS"], ["Student FAQs"], "operational", "Wall-V AI agent pattern is live.",
     ["F", "A"], ["education"], ["teacher"], ["student questions", "student support", "help desk students"]),
  op("fee-reminders-certificates", "Fee Reminders & Certificates", "Fee chasing and certificate production are manual.",
     "Automatic fee reminders and on-completion certificate generation.",
     ["billing", "LMS"], ["Fee schedule", "Certificate template"], "custom-development", "Custom build.",
     ["F", "D"], ["education", "training"], ["teacher", "founder"], ["fees", "tuition", "certificate", "reminders fees"]),

  // ── G. E-commerce ─────────────────────────────────────────────────────────
  op("catalogue-management", "Product Catalogue Management", "Product data entry and updates are slow and inconsistent.",
     "Bulk product onboarding, enrichment, and sync across channels.",
     ["e-commerce platform", "spreadsheet"], ["Product data source"], "custom-development", "Custom build per platform.",
     ["G"], ["ecommerce", "retail"], ["ecommerce-manager"], ["catalogue", "products", "listings", "product data"], ALL_INTENTS),
  op("cart-recovery", "Cart Recovery", "Shoppers abandon carts and never return.",
     "Automated reminder sequences bring shoppers back to complete the purchase.",
     ["e-commerce platform", "email/SMS"], ["Cart events", "Discount policy"], "requires-configuration", "Needs store integration + messaging provider.",
     ["G", "C"], ["ecommerce", "retail"], ["ecommerce-manager"], ["cart abandonment", "abandoned cart", "recover sales"]),
  op("product-recommendations", "Product Recommendations", "Shoppers see the same products and miss relevant ones.",
     "AI suggests products based on browsing and purchase behavior.",
     ["e-commerce platform"], ["Product catalogue", "Order history"], "custom-development", "Custom build.",
     ["G", "H"], ["ecommerce", "retail"], ["ecommerce-manager"], ["recommendations", "related products", "upsell", "cross sell"]),
  op("order-tracking", "Order Tracking", "Customers ask 'where is my order?' constantly.",
     "Automated status updates and a self-serve tracking page reduce support load.",
     ["e-commerce platform", "shipping carriers"], ["Carrier integrations"], "custom-development", "Custom build.",
     ["G", "A"], ["ecommerce", "retail", "logistics"], ["ecommerce-manager"], ["tracking", "where is my order", "shipment status", "delivery updates"]),

  // ── H. AI & intelligent systems ───────────────────────────────────────────
  op("custom-ai-agents", "Custom AI Agents", "Repetitive knowledge work needs a dedicated AI worker.",
     "Purpose-built AI agents handle a defined job (research, triage, drafting) with human oversight.",
     ["Wall-V agent platform"], ["Job definition", "Success criteria"], "operational", "Wall-V AI agent platform is live.",
     ["H"], ["general"], ["general"], ["ai agent", "ai assistant", "custom ai", "automate my job"], ALL_INTENTS),
  op("multi-agent-workflows", "Multi-Agent Workflows", "One AI isn't enough for end-to-end processes.",
     "A team of specialized agents hands work between each other under human approval gates.",
     ["Wall-V agent teams", "workflows"], ["Process map"], "operational", "Wall-V agent teams exist.",
     ["H"], ["general"], ["software-startups", "founder", "developer"], ["multi agent", "agent team", "orchestration", "ai workflow"]),
  op("ai-knowledge-base", "AI Knowledge Base", "Your expertise is trapped in documents nobody can search.",
     "AI answers questions from your own documents with citations — for staff or customers.",
     ["Wall-V knowledge base agents"], ["Documents"], "operational", "Wall-V knowledge-base capability is live.",
     ["H"], ["general"], ["general"], ["knowledge base", "docs assistant", "search documents", "faq ai", "rag"], ALL_INTENTS),
  op("document-intelligence", "Document Intelligence", "Contracts and records are read manually for key facts.",
     "AI extracts, classifies, and summarizes documents into structured data.",
     ["document storage", "CRM/ERP"], ["Sample documents"], "custom-development", "Custom build.",
     ["H", "D"], ["legal", "accounting", "insurance", "healthcare"], ["lawyer", "accountant"], ["summarize documents", "contract analysis", "extract data", "classify documents"]),
  op("research-assistant", "Research Assistant", "Market and competitor research takes days of reading.",
     "AI gathers, filters, and summarizes research into a decision-ready brief.",
     ["web search", "Wall-V AI tools"], ["Research questions"], "operational", "Wall-V AI research tools exist.",
     ["H"], ["general"], ["consultant", "founder", "marketing-manager", "student"], ["research", "competitor analysis", "market research", "summarize"], ALL_INTENTS),
  op("data-analysis", "Data Analysis & Insights", "Your data sits in exports nobody analyzes.",
     "AI turns raw data into trends, forecasts, and plain-language insights.",
     ["spreadsheets", "databases", "BI dashboards"], ["Data access"], "custom-development", "Custom build.",
     ["H", "D"], ["general"], ["founder", "manager", "accountant"], ["analytics", "data analysis", "forecast", "insights", "trends"], ALL_INTENTS),
  op("workflow-orchestration", "Intelligent Workflow Orchestration", "Processes break at the handoffs between tools and people.",
     "An orchestration layer wires your tools into one reliable flow with retries and alerts.",
     ["APIs", "Wall-V automations"], ["Process map", "System list"], "custom-development", "Custom build.",
     ["H", "D"], ["general"], ["developer", "manager", "founder"], ["orchestration", "integrate tools", "workflow", "handoffs", "zapier", "n8n"]),

  // ── I. Websites & software ────────────────────────────────────────────────
  op("business-website", "Business Website", "No credible online presence for the business.",
     "A fast, modern website that wins trust and converts visitors into enquiries.",
     ["Wall-V web development", "hosting"], ["Brand assets", "Content"], "operational", "Wall-V web development service is live.",
     ["I"], ["general"], ["general"], ["website", "site", "landing page", "web presence", "redesign"], ALL_INTENTS, "web-development"),
  op("ecommerce-website", "E-commerce Website", "You sell offline but not online.",
     "A full online store with payments, inventory, and order management.",
     ["Wall-V e-commerce builds", "payments"], ["Product catalogue", "Payment provider"], "operational", "Wall-V e-commerce service is live.",
     ["I", "G"], ["general"], ["ecommerce-manager", "founder"], ["online store", "sell online", "ecommerce site", "shopify alternative"], ALL_INTENTS, "ecommerce-development"),
  op("web-mobile-apps", "Web & Mobile Applications", "Spreadsheets and manual processes need real software.",
     "A custom web or mobile app built around how your team actually works.",
     ["Wall-V development"], ["Requirements", "Users and roles"], "operational", "Wall-V development service is live.",
     ["I"], ["general"], ["general"], ["web app", "mobile app", "application", "custom software", "portal app"], ALL_INTENTS, "saas-development"),
  op("customer-portal", "Customer Portal", "Customers can't see their own status and call to ask.",
     "A secure login portal where customers see orders, projects, invoices, and progress.",
     ["Wall-V client portal", "CRM"], ["What customers should see"], "operational", "Wall-V client portal exists.",
     ["I"], ["general"], ["general"], ["portal", "customer login", "self serve", "client area"], ALL_INTENTS),
  op("erp-crm-systems", "ERP & CRM Systems", "Business runs on disconnected spreadsheets.",
     "One system for customers, sales, orders, and reporting — or a CRM wired into what you keep.",
     ["Wall-V CRM", "integrations"], ["Core processes"], "operational", "Wall-V CRM + integrations are live.",
     ["I", "B"], ["general"], ["manager", "founder"], ["erp", "crm system", "business system", "replace spreadsheets"], ALL_INTENTS),
  op("api-integrations", "API Integrations", "Your tools don't talk to each other, so people bridge the gap.",
     "Reliable integrations between your systems with monitoring and retries.",
     ["any API", "Wall-V automations"], ["System list", "API access"], "operational", "Wall-V integration work is a live core service.",
     ["I", "H"], ["general"], ["developer", "founder", "manager"], ["api", "integration", "connect systems", "webhook", "sync between"], ALL_INTENTS),

  // ── J. Industry-specific ──────────────────────────────────────────────────
  op("realestate-lead-qualification", "Real Estate: Lead Qualification & Viewings", "Property enquiries arrive at all hours and viewing scheduling is manual.",
     "AI qualifies buyers/renters on budget and timeline, answers listing questions, and books viewings into your calendar.",
     ["Wall-V voice/chat agent", "CRM", "calendar"], ["Listing data", "Viewing slots"], "operational", "Wall-V voice + CRM + booking pattern is live.",
     ["J", "A", "B"], ["real-estate"], ["realtor"], ["property inquiries", "viewings", "listings", "buyers", "renters", "leads property"]),
  op("healthcare-admin-automation", "Healthcare: Appointment & Admin Coordination", "Admin staff spend hours on scheduling and paperwork.",
     "AI coordinates appointments, sends reminders, and handles routine administrative enquiries — no medical advice, ever.",
     ["practice management", "calendar", "SMS/email"], ["Clinic hours", "Appointment types"], "requires-human", "Deployed with human oversight; strictly non-clinical.",
     ["J", "A"], ["healthcare"], ["doctor", "dentist", "clinic-admin"], ["patients", "appointments clinic", "reminders patients", "admin workload"]),
  op("education-enrollment-support", "Education: Enrollment & Student Support", "Enrollment and student queries overwhelm small teams.",
     "AI guides applicants, answers course questions, and chases missing documents.",
     ["LMS", "CRM", "email"], ["Programs", "Enrollment rules"], "custom-development", "Custom build.",
     ["J", "F"], ["education"], ["teacher", "founder"], ["students enroll", "course queries", "applicant questions"]),
  op("accounting-document-invoicing", "Accounting: Documents, Invoices & Reminders", "Client document collection and invoice chasing dominate the week.",
     "AI collects client documents, chases missing items, raises invoices, and sends payment reminders.",
     ["accounting software", "Wall-V invoices", "email"], ["Client list", "Document checklist"], "custom-development", "Custom build on Wall-V billing.",
     ["J", "D"], ["accounting", "finance"], ["accountant", "bookkeeper"], ["client documents", "collect records", "invoice clients", "remind payments"]),
  op("restaurant-reservations-orders", "Restaurant: Reservations & Order Coordination", "Reservations and inquiries flood the phone during service.",
     "AI takes reservations, answers menu questions, and coordinates pickup/delivery orders by voice or chat.",
     ["Wall-V voice agent", "reservation system"], ["Menu", "Opening hours", "Table availability"], "operational", "Wall-V voice agent pattern is live.",
     ["J", "A", "G"], ["restaurants", "hospitality"], ["restaurant-owner"], ["reservations", "book a table", "menu questions", "orders takeaway"]),
  op("recruitment-candidate-intake", "Recruitment: Candidate Intake & Screening", "Candidate intake is manual and slow responses lose talent.",
     "AI engages candidates immediately, collects structured intake info, and schedules first interviews.",
     ["ATS/CRM", "calendar"], ["Roles hiring", "Intake questions"], "custom-development", "Custom build.",
     ["J", "E"], ["recruitment", "agencies"], ["recruiter"], ["candidate intake", "screen candidates", "first interviews", "engage candidates"]),

  // ── Restricted: the honest refusal the consultant must be able to give ────
  op("regulated-decisions", "Regulated Professional Decisions", "Some requests require a qualified human professional.",
     "Wall-V does not provide medical, legal, financial, or other regulated decisions. The agent should say so plainly and offer automation that supports (never replaces) the professional.",
     [], [], "unsupported-restricted", "Out of scope — requires a qualified human professional.",
     ["J"], ["general"], ["general"], ["diagnosis", "legal advice", "investment advice", "medical decision", "prescription"], ALL_INTENTS),
];

export const AVAILABILITY_NEXT_STEP: Record<AvailabilityState, string> = {
  operational: "Ready now — Wall-V can prepare a first demo of this automation.",
  "requires-configuration": "Feasible with existing Wall-V parts; needs a short configuration step first.",
  "requires-human": "Delivered as a Wall-V managed service with our team involved.",
  "requires-external-subscription": "Possible, but needs an external subscription the customer must approve.",
  "custom-development": "A custom build — needs scoping and a quotation.",
  "unsupported-restricted": "Not offered by Wall-V; requires a qualified human professional.",
};

export const AVAILABILITY_EXPLANATION: Record<AvailabilityState, string> = {
  operational: "Available and operational at Wall-V today.",
  "requires-configuration": "Available but requires configuration before it can run.",
  "requires-human": "Available but requires human involvement from the Wall-V team.",
  "requires-external-subscription": "Requires an external subscription or third-party account.",
  "custom-development": "A custom development opportunity — built new for this customer.",
  "unsupported-restricted": "Unsupported or restricted — do not promise it.",
};

export function normalizeIndustry(raw?: string): string | null {
  const value = raw?.trim().toLowerCase();
  if (!value) return null;
  if (INDUSTRY_ALIASES[value]) return INDUSTRY_ALIASES[value];
  for (const [alias, key] of Object.entries(INDUSTRY_ALIASES)) {
    if (value.includes(alias) || alias.includes(value)) return key;
  }
  return value.replace(/\s+/g, "-");
}

export function normalizeProfession(raw?: string): string | null {
  const value = raw?.trim().toLowerCase();
  if (!value) return null;
  if (PROFESSION_ALIASES[value]) return PROFESSION_ALIASES[value];
  for (const [alias, key] of Object.entries(PROFESSION_ALIASES)) {
    if (value.includes(alias) || alias.includes(value)) return key;
  }
  return value.replace(/\s+/g, "-");
}
