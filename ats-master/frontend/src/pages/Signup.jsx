import { Link } from 'react-router-dom'
import AxestrackLogo from '../components/AxestrackLogo'

export default function Signup() {
  function startGoogleSignIn() {
    window.location.href = '/v1/auth/google/start'
  }

  return (
    <div className="min-h-screen bg-surface-container-low flex items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="flex justify-center mb-10">
          <AxestrackLogo size={48} showText textClass="text-xl text-on-surface" />
        </div>

        <div className="bg-surface-container-lowest rounded-2xl signature-glow p-8">
          <div className="text-center py-4">
            <div className="w-14 h-14 bg-primary/10 rounded-full flex items-center justify-center mx-auto mb-4">
              <span className="material-symbols-outlined text-primary text-3xl">admin_panel_settings</span>
            </div>
            <h2 className="font-headline font-bold text-xl text-on-surface mb-2">Google Workspace Access</h2>
            <p className="text-sm text-outline mb-6">
              Sign in with your Axestrack Google account. If it&apos;s your first time, we&apos;ll create a pending profile and an admin or recruiter lead will approve your access.
            </p>

            <button
              type="button"
              onClick={startGoogleSignIn}
              className="w-full gradient-cta text-white py-3 rounded-xl font-semibold text-sm mt-2 flex items-center justify-center gap-2"
            >
              <span className="material-symbols-outlined text-sm">login</span>
              Continue With Google
            </button>

            <div className="mt-5 rounded-xl bg-surface-container-low px-4 py-3 text-left text-xs text-outline">
              Allowed domains: <strong>axestrack.com</strong> and <strong>it.axestrack.com</strong>.
            </div>

            <p className="text-center text-xs text-outline mt-6">
              Already approved?{' '}
              <Link to="/login" className="text-primary font-semibold hover:underline">
                Go to sign in
              </Link>
            </p>

            <div className="mt-4 flex items-center justify-center gap-4 text-xs text-outline">
              <Link to="/privacy-policy" className="transition-colors hover:text-on-surface hover:underline">
                Privacy Policy
              </Link>
              <span className="text-outline/50">•</span>
              <Link to="/terms-of-service" className="transition-colors hover:text-on-surface hover:underline">
                Terms of Service
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
