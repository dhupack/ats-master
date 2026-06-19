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

export default function TermsOfService() {
  return (
    <PublicPageShell
      eyebrow="Terms Of Service"
      title="Terms of Service"
      description="These terms govern access to the Axestrack hiring workflow application by approved internal users and assigned interview participants."
    >
      <div className="space-y-5">
        <div className="rounded-2xl bg-slate-50 px-5 py-4 text-sm text-slate-600">
          Effective date: <strong className="text-slate-900">{EFFECTIVE_DATE}</strong>
        </div>

        <Section title="1. Access Scope">
          <p>
            This application is provided for internal recruiting and interviewing operations. Access is limited to approved
            Axestrack users and authorized participants who have been granted permission by Axestrack.
          </p>
        </Section>

        <Section title="2. Authorized Use">
          <p>
            You may use the app only for legitimate recruiting, scheduling, communication, and candidate evaluation activities.
          </p>
          <p>
            You agree not to misuse candidate data, bypass permissions, interfere with system integrity, or use the app for any unlawful purpose.
          </p>
        </Section>

        <Section title="3. Account Responsibility">
          <p>
            Users are responsible for maintaining the security of their work accounts and using only approved Google Workspace identities where required.
          </p>
          <p>
            Axestrack may suspend, restrict, or revoke access if an account is misused, unapproved, or no longer required.
          </p>
        </Section>

        <Section title="4. Candidate and Hiring Data">
          <p>
            Candidate information inside the app is confidential and must be used only for evaluation, communication, interview coordination,
            and related hiring operations.
          </p>
          <p>
            Users must not export, disclose, or reuse candidate data outside authorized business purposes.
          </p>
        </Section>

        <Section title="5. Google Workspace Integrations">
          <p>
            Connected Google Workspace access is used solely for approved workflow functions such as sending candidate emails, syncing email replies,
            and scheduling calendar events with Google Meet.
          </p>
          <p>
            Users must connect only accounts they are authorized to use for Axestrack hiring operations.
          </p>
        </Section>

        <Section title="6. Service Availability">
          <p>
            Axestrack may update, modify, pause, or discontinue features as the product evolves. Temporary interruptions may occur during maintenance,
            deployment, or provider-side service changes.
          </p>
        </Section>

        <Section title="7. Ownership">
          <p>
            The software, workflows, internal templates, and related operating materials remain the property of Axestrack or its licensors.
          </p>
        </Section>

        <Section title="8. Termination">
          <p>
            Access may be revoked at any time if the user no longer requires access, violates these terms, or no longer meets internal authorization requirements.
          </p>
        </Section>

        <Section title="9. Changes To These Terms">
          <p>
            Axestrack may revise these terms from time to time. Continued use of the app after updated terms are published means the revised terms apply.
          </p>
        </Section>
      </div>
    </PublicPageShell>
  )
}
