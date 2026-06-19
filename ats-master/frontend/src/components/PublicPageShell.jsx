import { Link } from 'react-router-dom'
import AxestrackLogo from './AxestrackLogo'

export default function PublicPageShell({ eyebrow, title, description, children }) {
  return (
    <div className="min-h-screen bg-surface-container-low px-4 py-10">
      <div className="mx-auto max-w-5xl">
        <div className="mb-10 flex items-center justify-between gap-4">
          <Link to="/login" className="inline-flex items-center gap-3 text-on-surface">
            <AxestrackLogo size={42} showText textClass="text-lg text-on-surface" />
          </Link>
          <div className="flex items-center gap-2 text-xs font-semibold">
            <Link to="/privacy-policy" className="rounded-full bg-surface-container px-3 py-1.5 text-outline transition-colors hover:text-on-surface">
              Privacy
            </Link>
            <Link to="/terms-of-service" className="rounded-full bg-surface-container px-3 py-1.5 text-outline transition-colors hover:text-on-surface">
              Terms
            </Link>
          </div>
        </div>

        <div className="overflow-hidden rounded-[28px] border border-white/70 bg-surface-container-lowest shadow-signature">
          <div className="bg-gradient-to-br from-slate-950 via-slate-900 to-blue-900 px-8 py-10 text-white md:px-10">
            <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-white/65">{eyebrow}</p>
            <h1 className="mt-3 font-headline text-3xl font-bold tracking-tight md:text-4xl">{title}</h1>
            <p className="mt-4 max-w-2xl text-sm leading-7 text-white/82 md:text-[15px]">{description}</p>
          </div>

          <div className="px-6 py-8 md:px-10 md:py-10">
            {children}
          </div>
        </div>
      </div>
    </div>
  )
}
