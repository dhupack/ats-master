import PublicPageShell from '../components/PublicPageShell'

const EFFECTIVE_DATE = 'April 18, 2026'

function Section({ title, children }) {
  return (
    <section className="rounded-3xl border border-slate-100 bg-white p-6 shadow-sm">
      <h2 className="font-headline text-xl font-bold text-slate-900">{title}</h2>
      <div className="mt-3 space-y-3 text-sm leading-7 text-slate-600">
        {children}
      </div>
    </section>
  )
}

export default function PrivacyPolicy() {
  return (
    <PublicPageShell
      eyebrow="Privacy Policy"
      title="Privacy Policy"
      description="This policy explains how Axestrack handles candidate, recruiter, interviewer, and Google Workspace data inside the hiring workflow application."
    >
      <div className="space-y-5">
        <div className="rounded-2xl bg-slate-50 px-5 py-4 text-sm text-slate-600">
          Effective date: <strong className="text-slate-900">{EFFECTIVE_DATE}</strong>
        </div>

        <Section title="1. What This App Does">
          <p>
            Axestrack uses this application to manage recruiting workflows, candidate communication, interview scheduling,
            feedback collection, and internal hiring coordination.
          </p>
          <p>
            The app is intended for authorized Axestrack personnel and approved interview participants only.
          </p>
        </Section>

        <Section title="2. Information We Process">
          <p>We may process the following categories of information:</p>
          <p>Candidate information such as name, email address, phone number, source, CV link, notice period, location, interview notes, and recruitment status.</p>
          <p>Internal user information such as name, work email, role, approval status, and interview assignments.</p>
          <p>Operational data such as stage history, support requests, audit logs, and scheduling activity.</p>
        </Section>

        <Section title="3. Google Workspace Data">
          <p>
            When an authorized user connects Google Workspace, the app may access limited Google account data required to:
          </p>
          <p>Send candidate-facing recruitment emails from the connected recruiter mailbox.</p>
          <p>Sync recruitment replies into the application timeline.</p>
          <p>Create interview calendar events and Google Meet links.</p>
          <p>
            Google data is used only to support these hiring workflows. It is not sold, and it is not used for advertising.
          </p>
        </Section>

        <Section title="4. How We Use Information">
          <p>We use collected data to operate the recruiting process, including candidate review, internal assignment, interview planning, communication, and hiring decisions.</p>
          <p>We also use system data for security, auditability, access control, product maintenance, and workflow troubleshooting.</p>
        </Section>

        <Section title="5. Sharing and Access">
          <p>
            Access is restricted to approved Axestrack users and assigned interview participants who need the information
            for hiring operations.
          </p>
          <p>
            Candidate details may be shared internally with recruiters, hiring stakeholders, interviewers, and administrators
            involved in the same hiring process.
          </p>
        </Section>

        <Section title="6. Storage and Security">
          <p>
            Axestrack stores workflow data, scheduling metadata, and related records in application systems used to operate the platform.
          </p>
          <p>
            Access is protected through account approval, role-based permissions, and encrypted handling of connected Google tokens where applicable.
          </p>
        </Section>

        <Section title="7. Retention">
          <p>
            Information is retained for as long as needed to support hiring operations, legal obligations, internal record keeping,
            or legitimate business administration.
          </p>
        </Section>

        <Section title="8. Google API Limited Use Statement">
          <p>
            If Google Workspace data is processed through this app, its use is limited to user-facing recruitment functions such as
            sending emails, syncing recruitment replies, and scheduling interviews.
          </p>
          <p>
            Data obtained through Google APIs is not used to develop, improve, or train generalized AI or machine learning models.
          </p>
        </Section>

        <Section title="9. Updates To This Policy">
          <p>
            Axestrack may update this policy as the recruiting product evolves. The latest published version on this page will govern ongoing use.
          </p>
        </Section>
      </div>
    </PublicPageShell>
  )
}
