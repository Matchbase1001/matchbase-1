import { brand } from "@/config/brand";

const CONTACT = "admin@matchbase.com.au";

/**
 * Privacy policy written from the product as it is built.
 * A lawyer should confirm the operator's details, the small-business position, and the provider contracts before this is treated as legal advice.
 */
export function PrivacyPolicy() {
  return (
    <article className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
      <p className="text-sm text-muted-foreground">Effective 28 December 2026</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight text-navy">Privacy policy</h1>
      <div className="mt-6 space-y-4 text-[15px] leading-relaxed text-muted-foreground [&_h2]:mt-10 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-foreground [&_h3]:mt-6 [&_h3]:text-base [&_h3]:font-semibold [&_h3]:text-foreground [&_li]:mt-1 [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">
        <h2>1. Introduction</h2>
        <p>
          {brand.legalName} operates Matchbase, an Australia-first platform at https://matchbase.com.au. Matchbase is built to cover recruitment and, where a workplace uses those tools, employment administration: hiring, applications, scheduling, time, and related records. This policy explains what personal information Matchbase collects, why, who can see it, and the choices you have.
        </p>
        <p>This policy applies to:</p>
        <ul>
          <li>candidates and other people looking for work;</li>
          <li>employers, organisation owners, administrators, recruiters and hiring managers;</li>
          <li>workers and employees whose workplace uses Matchbase;</li>
          <li>people invited into an organisation or asked to confirm employment; and</li>
          <li>visitors to the public website and to a shared job link.</li>
        </ul>
        <p>
          Matchbase handles personal information in order to provide that service, including by giving an employer the application a candidate chooses to send. This policy is written on the basis that the Australian Privacy Principles (APPs) in the Privacy Act 1988 (Cth) apply. Some small businesses are exempt from the APPs. A business that discloses personal information about another person for a benefit, service or advantage is one of the cases the exemption does not cover. A lawyer should confirm how that applies to the legal entity that operates Matchbase. We do not rely on a startup or size exemption to avoid this policy.
        </p>
        <p>
          The privacy contact for Matchbase is {CONTACT}. The registered office address and the operating company&apos;s ABN are not published in the product configuration and should be added here when confirmed. Until then, email is the contact method.
        </p>

        <h2>2. Information we collect</h2>
        <h3>2.1 Information you provide</h3>
        <p>We collect information you type, upload, or confirm while using Matchbase. What that includes depends on whether you are a candidate, an employer, or a worker in a workplace that uses the employment tools.</p>
        <h3>2.2 Account registration and authentication</h3>
        <p>Creating an account asks for your name, email address, and a password, or the details shared by Google or Apple if you use those sign-in options. We email a one-time code to confirm an address when you sign up with a password. We store a hash of the password, not the password itself. We also store an account identifier, your role, and which organisation you belong to if you are an employer. Session cookies keep you signed in. We do not keep a separate public history of every login for you to browse. Signup and sign-in are rate-limited, which means we briefly record that an attempt was made from an email address or network address so the form cannot be hammered.</p>
        <h3>2.3 Candidate profile information</h3>
        <p>A candidate profile can include your name, preferred name, phone number, email, location, headline, summary, skills, interests, work rights, search status, availability, work preferences, notification settings, and a profile photo if you add one. You choose what to put in the profile. A photo is not required to apply.</p>
        <h3>2.4 Resumes, employment history and qualifications</h3>
        <p>You can add employment history, education, qualifications, and a resume file. Uploaded resume files are stored. Matchbase does not run a general document parser over every upload. If you paste text and use a suggestion, that suggestion is drawn from words and dates in the text, or, when an optional model is switched on, from a short check of that text against skills you already listed. Qualifications you type are stored as you entered them. A qualification on a profile is not, by itself, a check that the document is genuine.</p>
        <h3>2.5 Job applications and recruitment information</h3>
        <p>When you apply, we store the job, your answers to that job&apos;s questions, the time you applied, the stage the employer sets, messages about the application, and any clarification you answer. Interview proposals can include a time, format, and place or a note that a video link is not connected to a calendar. Offers and onboarding records, where the employer uses them, are stored with the application. An employer can also invite you to a job. Accepting an invitation is a choice.</p>
        <h3>2.6 Employer and organisation information</h3>
        <p>An employer account includes the organisation name, the owner&apos;s name and email, and the people the owner invites. Invitations record the invited email and the role offered. Each member has a permission set. That set decides which jobs, people, billing, and workplace tools they can open. We store the organisation the member belongs to. We do not give every staff member of an employer access to every record.</p>
        <h3>2.7 ABN and business verification information</h3>
        <p>Employer signup and business verification ask for an Australian Business Number. When the Australian Business Register service is available, we send the ABN to the Register and store the result we are allowed to show: whether the ABN is active, the legal name, entity type, GST registration, business names, and the date registered. We do not store the access key used to call the Register. An active ABN shows that a business record exists. It does not prove that the person creating the account is allowed to represent that business. A later verification form asks for the representative&apos;s name, position, work email, phone, and a short explanation of how they are connected to the business. Identity document capture on that form is not switched on. You can continue the business check without it.</p>
        <h3>2.8 Workplace and employment information</h3>
        <p>Where an organisation uses the workplace tools, records can include the worker&apos;s name, contact details, role, workplace, roster, shifts, attendance, leave, timesheets, pay rules, and notes. Date of birth can be entered on an employee record. It is optional. Payroll screens can hold tax, bank, and superannuation fields. Those fields are designed to sit in a restricted vault. Live capture of tax file numbers and bank details stays gated until that vault is switched on for production. Ordinary job applications do not ask for a tax file number or bank account.</p>
        <h3>2.8a Clock-in location and QR codes</h3>
        <p>When you clock in or out in the Matchbase app, the app reads your phone&apos;s location once, at that moment, to check you are at the workplace. It does not track your location at other times or in the background. The position, its accuracy and the result of the check are saved with the clock-in record so your employer can see that it was checked. If your workplace uses a clock-in tablet, you scan its QR code with the app&apos;s camera. The camera is only used while the scanner is open, and no picture is saved: only the code is read, to show you were at that tablet at that time.</p>
        <h3>2.9 Communications and notifications</h3>
        <p>We store messages you send inside Matchbase, including hiring messages and, where it is available, workplace messages. In-app notifications record the title, text, and link. Email is used for the signup code and, when an email provider is connected, for messages the product is built to send. If email is not connected, Matchbase shows the notice inside the product and does not pretend an email was delivered. In team chat you can report a message or block a person. A report sends the message, who sent it and the reason you chose to the business&apos;s managers and to Matchbase support. A block is saved with your account so that person&apos;s messages are hidden for you and they can&apos;t message you directly.</p>
        <h3>2.10 Payment and subscription information</h3>
        <p>Employer plans and Matchbase Premium, when billing is switched on, are charged by Stripe. Matchbase receives and stores the Stripe customer and subscription identifiers, the plan, the status, whether cancellation is set for the end of the period, and invoice records Stripe sends. Card numbers, card security codes, and full payment-card details are entered in Stripe Checkout or the Stripe billing portal. Matchbase does not store them.</p>
        <h3>2.11 Information collected automatically</h3>
        <p>Serving a page creates ordinary server logs, which can include the address of the page, the time, and a network address. We use that to run and protect the service. We do not run a separate advertising or product-analytics tracker in the application code.</p>
        <h3>2.12 Device, browser and technical information</h3>
        <p>Your browser sends its usual technical data with each request. We use cookies described in section 9. The theme you pick and whether the sidebar is collapsed are stored in your browser&apos;s local storage, on your device, not in your Matchbase profile.</p>
        <h3>2.13 Cookies and similar technologies</h3>
        <p>Cookies are described in section 9. They are used to keep you signed in, to finish Google or Apple sign-in, and to remember that a signup code was issued. They are not used for advertising.</p>
        <h3>2.14 Information received from third parties</h3>
        <p>Google or Apple may share your name and email when you choose those sign-in options, if the provider has verified the email. The Australian Business Register returns business details for an ABN we look up. Stripe sends subscription and invoice events. If identity checking is switched on, the identity provider returns the outcome of a check the person started. A person you nominate to confirm a job can reply with that confirmation only. We do not buy marketing lists.</p>
        <h3>2.15 Rules-based results and optional model output</h3>
        <p>The hiring match is a rules engine. It records, for each requirement the employer wrote, whether the information on the application meets it, misses it, or is unknown, and a score for the preferred requirements the employer weighted. Unknown information is not treated as a fail. The engine does not use your photograph, your name, or protected characteristics, and it does not infer personality. Separately, if an AI provider is switched on, two optional features can send text to that provider: a short skill check against skills already extracted from text you wrote, and Premium writing help that is limited to facts already on the profile. The default is that no AI provider is connected. Those features are not the match score.</p>
        <h3>2.16 Information we may collect later</h3>
        <p>Identity document checks, live tax-file-number and bank capture, and further workplace tools exist in the product in a limited or switched-off form. If we start collecting a new kind of information, or we start using a computer program in a way that significantly affects you, we will update this policy before relying on that collection.</p>

        <h2>3. How we use your information</h2>
        <h3>3.1 Providing and operating Matchbase</h3>
        <p>We use personal information to run the accounts, jobs, applications, messages, and workplace records you use.</p>
        <h3>3.2 Creating and managing accounts</h3>
        <p>We use your name, email, and sign-in details to create the account, send the confirmation code, let you back in, and reset a password when you ask.</p>
        <h3>3.3 Connecting candidates and employers</h3>
        <p>We use an application, or an invitation you accept, to connect you with that employer. We do not give every employer on Matchbase a search of every candidate.</p>
        <h3>3.4 Recruitment and job applications</h3>
        <p>We use application answers, profile details you submit with the application, and later messages so the employer can read the application and move it through their process. The employer decides whether to interview, offer, or decline.</p>
        <h3>3.5 Candidate matching and recommendations</h3>
        <p>For a job, the rules engine compares the employer&apos;s requirements with the facts on the application and profile: availability, skills, qualifications, work rights, pay expectations, location, start date, and the answers you gave. It explains each result. Employers can filter and sort with those results. A missing fact produces a question rather than a silent rejection.</p>
        <h3>3.6 Automated screening</h3>
        <p>From 10 December 2026, the Privacy Act asks us to describe computer programs that make, or substantially and directly contribute to, a decision that could significantly affect you, where your personal information is used in that program. The rules engine is that kind of program for shortlisting. Section 7 sets out the kinds of information and the kinds of decisions. It does not hire you and it does not reject you on its own.</p>
        <h3>3.7 Business verification and fraud prevention</h3>
        <p>We use the ABN check and the representative&apos;s details to decide whether an organisation can publish a public job. Until Matchbase has verified authority to represent the business, jobs stay in draft. We also use rate limits and staff review to reduce fake organisations and repeated signup attempts.</p>
        <h3>3.8 Workplace management</h3>
        <p>If you work somewhere that uses Matchbase, authorised people in that organisation use your employment record to roster, record time, handle leave, and run the employment. They see the records their permission set allows. They do not receive your private job-search profile except where you have applied to that organisation or the information is part of the employment record.</p>
        <h3>3.9 Scheduling, rostering and timesheets</h3>
        <p>Shift times, attendance, breaks, and timesheets are used to show the roster and to prepare pay figures where payroll is in use. Pay figures in the product are calculations for the workplace. They are not a statement that money has been paid to your bank unless the workplace has actually paid you.</p>
        <h3>3.10 Payments and subscriptions</h3>
        <p>We use Stripe identifiers and subscription status to turn a paid plan or Premium on or off, to show invoices, and to honour a cancellation at the end of a period. We do not use payment-card numbers, because we do not have them.</p>
        <h3>3.11 Communication and notifications</h3>
        <p>We use your email and in-app notices for account codes, application messages, invitations, and workplace notices the product generates. These are messages about the service you are using.</p>
        <h3>3.12 Platform security</h3>
        <p>We use account identifiers, session cookies, and rate-limit records to keep people inside their own account and organisation.</p>
        <h3>3.13 Analytics and performance</h3>
        <p>We do not run a third-party analytics product in the application. We use operational logs to see whether the service is up and to fix faults.</p>
        <h3>3.14 Product improvement</h3>
        <p>We may look at how features are used, in a form that does not name you, to decide what to fix. We do not use your application or profile to train a Matchbase model.</p>
        <h3>3.15 Legal and regulatory compliance</h3>
        <p>We use information where we need it to respond to a lawful request, to handle a privacy complaint, or to keep a record we are required to keep. Tax file numbers, if a workplace later stores them in the vault, are used for that workplace&apos;s payroll obligations and not as Matchbase&apos;s account number.</p>

        <h2>4. How we share your information</h2>
        <h3>4.1 Sharing between candidates and employers</h3>
        <p>An application is shared with the organisation that posted the job. It is not shared with other employers because you applied. A profile becomes visible to other employers only if you turn on discovery, and even then the preview is limited until you accept an invitation.</p>
        <h3>4.2 Information visible to employers</h3>
        <p>The hiring organisation can see the application, the answers, the resume you attached, the match explanation for that job, and the messages on that application. People inside the organisation see this only if their permissions include it. A hiring manager can be limited to the jobs they are assigned.</p>
        <h3>4.3 Information visible to candidates</h3>
        <p>You can see your profile, your applications, their stage, messages sent to you, and invitations. You can see the job the employer published. You cannot see other candidates&apos; applications.</p>
        <h3>4.4 Employer organisation administrators</h3>
        <p>Owners and people with administration permissions can invite members, change permissions, and open the records those permissions include, including billing if billing permission is granted. Billing permission does not include card numbers.</p>
        <h3>4.5 Internal company workspaces</h3>
        <p>Workplace tools are scoped to the organisation. Another employer on Matchbase cannot open that workplace.</p>
        <h3>4.6 Recruitment and application information</h3>
        <p>Matchbase staff who operate the admin portal can open records where that is needed to review a business, moderate a listing, or support the service. That access is not a right for an employer to see other employers&apos; candidates.</p>
        <h3>4.7 Workplace and employment information</h3>
        <p>Managers see roster, time, and employment details for people in their workplace according to permission. They do not get a free search of a worker&apos;s applications to other employers.</p>
        <h3>4.8 Third-party service providers</h3>
        <p>We use other companies to run the service. They may process personal information only so we can provide the function described:</p>
        <ul>
          <li>Supabase, for the database and for production sign-in;</li>
          <li>Vercel, to host the website;</li>
          <li>Resend or Postmark, when email is connected, to deliver messages such as signup codes;</li>
          <li>Stripe, when billing is connected, to take payment;</li>
          <li>the Australian Business Register, to look up an ABN;</li>
          <li>Google and Apple, when you choose those sign-in buttons;</li>
          <li>Persona, only if identity checking is switched on, for a check the person starts; and</li>
          <li>OpenAI or Anthropic, only if that optional text feature is switched on.</li>
        </ul>
        <h3>4.9 AI and technology providers</h3>
        <p>The match score is calculated inside Matchbase. It is not sent to an AI provider. Optional text features, when switched on, send the text needed for that feature to OpenAI or Anthropic and receive a reply. We do not send your profile to those providers for advertising.</p>
        <h3>4.10 Payment providers</h3>
        <p>Stripe receives the email and the subscription details needed to charge the plan, and shows the card form on Stripe&apos;s page. Stripe&apos;s own privacy policy covers the card data.</p>
        <h3>4.11 Verification providers</h3>
        <p>The Australian Business Register receives the ABN. Persona, when enabled, receives the check the person starts on Persona&apos;s hosted flow. We store the outcome, not a private copy of the access key.</p>
        <h3>4.12 Legal and regulatory disclosures</h3>
        <p>We may disclose information if the law requires it, or if a regulator or court with authority asks. Under the Notifiable Data Breaches scheme, if an eligible data breach occurs we will notify the Office of the Australian Information Commissioner and the people affected, as the Privacy Act requires.</p>
        <h3>4.13 Business transfers</h3>
        <p>If Matchbase is sold or restructured, personal information may transfer to the successor, who will need to handle it under a privacy policy of this kind. We will tell you if that happens and the law requires notice.</p>
        <h3>4.14 With your consent</h3>
        <p>We share information in the ways above as part of the service. Where a feature is optional, such as making a profile discoverable or starting an identity check, we rely on you turning it on. You can turn discovery off later. Turning it off does not pull back information an employer already received because you applied or accepted an invitation.</p>
        <p>We do not sell personal information.</p>

        <h2>5. Candidate privacy and profile visibility</h2>
        <p>Employers do not have a manual search across all candidate profiles. A candidate is shown to an employer through a path the candidate joined:</p>
        <ul>
          <li>you opened a job and applied;</li>
          <li>the employer invited you and you accepted; or</li>
          <li>you turned on discovery, in which case an employer can see a preview that leaves out contact details until you accept an invitation.</li>
        </ul>
        <p>Applying does not publish you to other employers. The match result the employer sees is the rules explanation for that job, including which requirements are met, missing, or unknown. A verification badge, where one exists, shows the status of a check. It does not mean other candidates are blocked from applying. You can apply without an identity check. Identity checking is not required, and where the screen says it is not available, it is not available.</p>
        <p>You can edit your profile, pause discovery, and request deletion from your privacy settings. You can download a copy of your candidate data from those settings. An employer may keep the application you already sent, because that organisation needs it for the hiring process you entered. Deleting your Matchbase account does not automatically wipe the copy an employer is allowed to keep for that process.</p>

        <h2>6. Employer and organisation privacy</h2>
        <p>An organisation account holds the business name, ABN check, members, jobs, applications, and workplace records. The owner invites other people. Each person&apos;s permissions decide what they can open. Matchbase does not treat an employer login as permission to read every candidate on the platform.</p>
        <p>Publishing a public job waits until Matchbase has verified that the account may represent the business. The ABN check is the first step. Staff then review the representative&apos;s explanation. Verification can be granted, left pending, or restricted. A restricted organisation cannot keep public jobs open.</p>
        <p>Employers are responsible for the job requirements they write, for the hiring decisions they make, and for using candidate information only for the recruitment or employment purpose it was given for. Matchbase screens against the requirements the employer configured. It does not make the hiring decision.</p>
        <p>If the organisation uses workplace tools, authorised managers can see employment information for their workers. That access is part of running the workplace, not a right to the worker&apos;s separate job-search activity with other employers.</p>

        <h2>7. Automated processing and candidate matching</h2>
        <p>This section is the statement required by Australian Privacy Principles 1.7 and 1.8 where a computer program uses personal information in a decision that could significantly affect someone&apos;s rights or interests.</p>
        <p>The program is Matchbase&apos;s rules engine. It is pre-written rules, not a machine-learning model. No AI provider receives the facts used for this score.</p>
        <p>The kinds of personal information used in that program are the job-related facts the candidate has provided and the requirements the employer configured: availability and shifts, skills, qualifications, work rights, pay expectations, location relative to the job, start date, years of experience where the employer asked, and the candidate&apos;s answers to that job&apos;s questions. Photographs, names, and protected characteristics are not inputs to the score.</p>
        <p>Decisions made solely by the program:</p>
        <ul>
          <li>whether each essential requirement is recorded as met, not met, or unknown;</li>
          <li>whether missing information should produce a clarification question rather than a rejection; and</li>
          <li>a preferred score from the weights the employer set.</li>
        </ul>
        <p>Decisions the program substantially informs, and a person still makes:</p>
        <ul>
          <li>which applications an employer treats as ready for review;</li>
          <li>whether to ask a follow-up question, interview, offer, or decline.</li>
        </ul>
        <p>The program does not decide to hire, to reject, or to grant a visa or a qualification. Unknown information is not counted as failure. A person at the employer makes the hiring decision. You can ask us what the engine recorded for an application by emailing {CONTACT}. We can explain the requirement results. We do not have a hidden model to describe, because this score is not a model.</p>
        <p>Optional OpenAI or Anthropic features, when switched on, write or narrow text. They do not change the match score. Matchbase does not use customer information to train its own model. We do not authorise those providers to use the text to train their general models. If neither provider is configured, the text stays inside Matchbase and the skill suggestion uses the on-platform word list only.</p>

        <h2>8. Verification and trust</h2>
        <p>Business verification has two different meanings in the product. An ABN check, when the Register answers, shows that the number is active and what name the Register holds. A later staff review records whether Matchbase accepts that the account may represent that business. Only the second status allows a public job. Neither status is a promise that the business will pay you, hire you, or treat you lawfully.</p>
        <p>Candidate identity checking is optional and is not required to apply. The in-product identity step for employers currently says it is not available, and the business form can continue without it. If Persona is later switched on, the person starts the check on Persona&apos;s page, and Matchbase stores the result. A passed check is evidence about that check. It is not a guarantee of identity for every purpose, and a missing check does not block an application.</p>
        <p>Employment confirmation, where you use it, sends a limited question to a person you name. They are asked to confirm the role, not to read the rest of your profile. A reply is a statement from that person. It can be wrong. You can ask us to correct a status that is wrong by emailing {CONTACT} or by editing the underlying profile details.</p>
        <p>Qualifications you add are self-reported unless a source is recorded on the entry. Matchbase does not currently check licences against a government register.</p>

        <h2>9. Cookies and tracking technologies</h2>
        <p>Matchbase uses cookies that the service needs in order to work:</p>
        <ul>
          <li>a session cookie so you stay signed in;</li>
          <li>cookies Supabase sets when production sign-in is in use;</li>
          <li>a short-lived cookie while Google or Apple sign-in is in progress;</li>
          <li>cookies that remember a signup code was issued and that the code was confirmed, without storing the code itself in a form you can read; and</li>
          <li>a cookie that marks a practice-account session on a preview site only.</li>
        </ul>
        <p>These cookies are httpOnly where they carry the session or the signup proof, so page scripts cannot read them. We do not set advertising cookies, and we do not use a third-party analytics cookie. Your theme and sidebar preference stay in local storage on your device. You can clear cookies in your browser. Clearing them signs you out. There is no separate cookie-banner choice, because the cookies in use are the ones required to run the account.</p>

        <h2>10. Data storage and security</h2>
        <p>Account, job, application, and workplace records are stored in Supabase when the service is running in production mode, and the site is hosted on Vercel. Passwords are stored as hashes. Session cookies are httpOnly. Access inside an organisation follows the permission set on the member. Matchbase staff access for review and support is separate from employer access.</p>
        <p>Some payroll fields are designed for a restricted vault. That vault is not the store used for ordinary applications. We do not claim that every file and every database column is encrypted by Matchbase itself. Supabase and Vercel provide their own infrastructure protections. We will not describe internal keys or configuration here.</p>
        <p>No service can promise that a breach will never happen. If there is an eligible data breach under the Privacy Act, we will notify the Office of the Australian Information Commissioner and the people at risk.</p>

        <h2>11. International data transfers</h2>
        <p>Matchbase is aimed at people and employers in Australia. The providers in section 4.8 can process information outside Australia. We have not configured the product to guarantee that every copy stays in Australia, and this policy does not claim that.</p>
        <p>Supabase, Vercel, Stripe, Google, Apple, Resend, Postmark, Persona, OpenAI, and Anthropic are companies that can hold or transmit data in countries other than Australia, depending on the project region and the provider&apos;s own regions. The Australian Business Register is an Australian government service. Before disclosing personal information overseas, Australian Privacy Principle 8 requires reasonable steps so the overseas recipient handles the information in a way that is consistent with the APPs, unless an exception applies. We take those steps through the providers&apos; contracts and by limiting what we send. We only send an ABN to the Register, card data stays with Stripe, and AI providers receive text only when that optional feature is on.</p>
        <p>If you want to know which of these providers currently applies to your account, email {CONTACT}. Whether a given provider is connected depends on the live configuration, not on this policy alone.</p>

        <h2>12. Data retention and deletion</h2>
        <p>We keep personal information for as long as the account is open and for as long as we need it for the hiring or employment purpose, a dispute, or a legal duty. We do not publish a single number of days for every record. Different records have different reasons to remain.</p>
        <ul>
          <li>Accounts remain until you delete them, subject to the exceptions below.</li>
          <li>Applications and hiring messages can remain with the employer for that recruitment process after you close your account.</li>
          <li>Resumes stay with the profile, and a copy can remain on an application already sent.</li>
          <li>ABN checks and verification notes stay with the organisation while the organisation account exists and while we need them to explain a verification decision.</li>
          <li>Workplace rosters, timesheets, and pay records can be kept for the employer&apos;s record-keeping duties. Those periods come from tax and employment law, not from a Matchbase marketing choice.</li>
          <li>Stripe keeps payment records under Stripe&apos;s policy. We keep the subscription and invoice references we need to show what was billed.</li>
          <li>Server logs and backups are kept for a limited operational period and then overwritten in the ordinary course. We cannot delete a single person from a backup on the same day. Backups age out.</li>
        </ul>
        <p>You can delete your account at any time in the Matchbase app (Account, then Delete my account) or on the website (Settings, then Delete my account). Deleting removes your sign-in, your profile, résumé, photo, saved documents, job alerts, phone notification settings and team access straight away. Applications you already sent stay with that employer for that recruitment process. If you worked for an employer through Matchbase, that employer keeps its own employee record, your hours, timesheets and pay, because employment and tax law require it, but it is no longer linked to a login. If you are the only owner of a business that has other people in it, you need to make someone else an owner first, or contact us to close the business. Backups age out as described above.</p>

        <h2>13. Your privacy rights and choices</h2>
        <p>Under the Australian Privacy Principles you can ask for access to personal information we hold about you (APP 12) and ask for a correction (APP 13). We will respond to an access or correction request within 30 days, or tell you if we need longer or if we refuse and why. If we refuse, we will tell you how to complain.</p>
        <p>You can do a lot of this yourself:</p>
        <ul>
          <li>edit your candidate profile, photo, availability, and privacy settings;</li>
          <li>download your candidate data from the privacy page;</li>
          <li>turn discovery on or off;</li>
          <li>request deletion;</li>
          <li>employers can edit organisation details and correct an ABN by going through the check again; and</li>
          <li>workers can ask their employer to correct an employment record, and can ask us if the employer will not.</li>
        </ul>
        <p>You cannot use Matchbase anonymously if you want to apply or hire, because the other party needs to know who you are (APP 2). Reading a public job link does not require an account. Creating an account does.</p>
        <p>Consent you gave for an optional feature, such as discovery, can be withdrawn. Withdrawal does not undo an application already delivered. To complain, use section 18.</p>

        <h2>14. Children&apos;s privacy</h2>
        <p>Matchbase is a work and hiring service. It is not directed at children under 15. Signup does not ask for a date of birth and does not run an age check. A workplace employee record can store a date of birth if the employer enters one. If we learn that a child under 15 has created an account, we will close it and delete the personal information we do not need to keep. People under 18 who are lawfully able to work may still use a workplace record their employer creates. That is the employer&apos;s responsibility as well as ours.</p>

        <h2>15. Direct marketing and communications</h2>
        <p>We send messages that are part of the service: signup codes, application and invitation notices, and workplace notices. Those are not marketing. The Spam Act 2003 (Cth) still matters for any commercial electronic message. Matchbase does not run a separate marketing mailing list in the product today. If we later send news or offers, we will only do that with consent or another permission the Spam Act allows, and each message will tell you how to unsubscribe. You can ignore a signup code you did not ask for. Asking for the code is what triggers the email.</p>
        <p>In-app notification settings on your profile control which product notices you see. They do not switch off a message we must send about security or your account.</p>

        <h2>16. Third-party websites and integrations</h2>
        <p>Job ads and messages may contain links to sites we do not run. Those sites have their own privacy policies. Google and Apple sign-in, Stripe Checkout, the Australian Business Register, and Persona&apos;s hosted check, when it is on, are services those organisations control once you are on their page. Payroll and roster tools inside Matchbase are part of Matchbase. We do not currently connect a third-party payroll clearing house as a live lodgement. A calendar file can be downloaded for an interview. We do not sync your calendar for you.</p>

        <h2>17. Changes to this privacy policy</h2>
        <p>We will update this page when our practices change. The date at the top will change. If a change is significant, for example a new kind of collection or a new computer program that can significantly affect you, we will also put a notice in the product or send it to the email on your account before we rely on the new practice. The updated policy applies from the date on the page unless the notice says a later date.</p>

        <h2>18. Privacy complaints and contact</h2>
        <p>
          Email {CONTACT} with your name, the email on your account, and what you want corrected, accessed, or investigated. We will acknowledge the complaint and look at what happened. If you are not satisfied with the outcome, or if 30 days have passed since an access or correction request without a proper response, you can contact the Office of the Australian Information Commissioner at oaic.gov.au. The OAIC can be asked to investigate a privacy complaint.
        </p>
        <p>Please do not send identity documents or a tax file number in the first email. We will tell you if we need anything further, and by which channel.</p>

        <h2>19. Definitions</h2>
        <p>
          <strong className="text-foreground">Personal information</strong> means information or an opinion about an identified person, or a person who is reasonably identifiable, whether the information is true or not, and whether it is recorded in a material form or not. This is the meaning in the Privacy Act 1988 (Cth).
        </p>
        <p>
          <strong className="text-foreground">Sensitive information</strong> includes health information, and certain other categories in the Privacy Act, and government identifiers such as a tax file number. A profile photo is personal information. We do not ask candidates for health information in order to apply. A workplace may later hold health-related leave details or a tax file number in employment tools. Those are handled as sensitive and are not part of the public job application.
        </p>
        <p>
          <strong className="text-foreground">Candidate</strong> means a person with a job-seeker account, including someone who applies for a job.
        </p>
        <p>
          <strong className="text-foreground">Employer</strong> means an organisation account and the people who act for it on Matchbase.
        </p>
        <p>
          <strong className="text-foreground">Organisation</strong> means the business record those people belong to, including its jobs, members, and workplace.
        </p>
        <p>
          <strong className="text-foreground">Account</strong> means the sign-in record for a person, whether they are a candidate, an employer member, a worker, or a Matchbase administrator.
        </p>
        <p>
          <strong className="text-foreground">Services</strong> means the Matchbase website and the recruitment and workplace functions we actually provide.
        </p>
        <p>
          <strong className="text-foreground">Automated decision-making</strong> means a computer program that makes a decision, or does something substantially and directly related to a decision, using personal information, where the outcome could significantly affect a person. In Matchbase that program is the rules engine described in section 7. Optional text models are not that decision.
        </p>
        <p>
          <strong className="text-foreground">Verification</strong> means a recorded check, such as an ABN lookup or a staff decision about authority. It is not a promise that a person or business is trustworthy.
        </p>
        <p>
          <strong className="text-foreground">Third-party service provider</strong> means a company listed in section 4.8 that processes information so Matchbase can run.
        </p>
        <p>
          <strong className="text-foreground">Australian Privacy Principles</strong> means the principles in Schedule 1 to the Privacy Act 1988 (Cth), including openness (APP 1), anonymity (APP 2), collection (APP 3 and 4), notice (APP 5), use and disclosure (APP 6), direct marketing (APP 7), overseas disclosure (APP 8), government identifiers (APP 9), quality (APP 10), security (APP 11), access (APP 12), and correction (APP 13).
        </p>
      </div>
    </article>
  );
}
