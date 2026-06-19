import { useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import AxestrackLogo from './AxestrackLogo'
import CreateTicketModal from './CreateTicketModal'
import Tooltip from './Tooltip'

const NAV_ITEMS = [
  { to: '/', icon: 'dashboard', label: 'Dashboard' },
  { to: '/candidates', icon: 'group', label: 'Candidates', roles: ['admin', 'recruiter_lead', 'recruiter'] },
  { to: '/applications', icon: 'description', label: 'Applications', roles: ['admin', 'recruiter_lead', 'recruiter', 'interviewer'] },
  { to: '/jobs', icon: 'work', label: 'Job Openings', roles: ['admin', 'recruiter_lead', 'recruiter'] },
  { to: '/follow-ups', icon: 'event_repeat', label: 'Follow Ups', roles: ['admin', 'recruiter_lead', 'recruiter'] },
  { to: '/exports', icon: 'ios_share', label: 'Exports' },
  { to: '/bots', icon: 'smart_toy', label: 'Bot Manager', roles: ['admin', 'ai_specialist'] },
  { to: '/users', icon: 'manage_accounts', label: 'Users', roles: ['admin', 'recruiter_lead'] },
  { to: '/settings', icon: 'settings', label: 'Settings', roles: ['admin', 'recruiter_lead', 'recruiter', 'ai_specialist'] },
]

const ROLE_LABELS = {
  admin: 'Admin',
  recruiter_lead: 'Recruiter Lead',
  recruiter: 'Recruiter',
  interviewer: 'Interviewer',
  ai_specialist: 'AI Specialist',
}

function Icon({ name, className = '' }) {
  return <span className={`material-symbols-outlined ${className}`}>{name}</span>
}

function IconActionButton({ label, icon, onClick }) {
  return (
    <Tooltip label={label}>
      <button type="button" aria-label={label} onClick={onClick} className="app-icon-button">
        <Icon name={icon} className="text-[20px]" />
      </button>
    </Tooltip>
  )
}

export default function Layout() {
  const location = useLocation()
  const navigate = useNavigate()
  const { user, logout } = useAuth()
  const [avatarOpen, setAvatarOpen] = useState(false)
  const [ticketModal, setTicketModal] = useState(false)
  const avatarRef = useRef(null)

  useEffect(() => {
    function handleClick(event) {
      if (avatarRef.current && !avatarRef.current.contains(event.target)) {
        setAvatarOpen(false)
      }
    }

    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [])

  function handleLogout() {
    logout()
    navigate('/login')
  }

  const visibleNav = NAV_ITEMS.filter((item) => !item.roles || item.roles.includes(user?.role))

  const current = visibleNav.find((item) =>
    item.to === '/' ? location.pathname === '/' : location.pathname.startsWith(item.to)
  )

  return (
    <div className="flex min-h-screen bg-background">
      <aside className="fixed left-0 top-0 z-40 flex h-screen w-64 flex-col gap-1 border-r border-slate-100 bg-white px-3 py-4">
        <div className="mb-4 px-3 py-3">
          <AxestrackLogo size={36} showText textClass="text-[15px] font-semibold text-slate-900 tracking-tight" />
        </div>

        <nav className="flex-1 space-y-0.5">
          {visibleNav.map(({ to, icon, label }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                `flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13.5px] transition-colors duration-150 ${
                  isActive
                    ? 'bg-blue-50 font-semibold text-blue-700'
                    : 'font-medium text-slate-500 hover:bg-slate-50 hover:text-slate-800'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    className="material-symbols-outlined text-[18px]"
                    style={isActive ? { fontVariationSettings: "'FILL' 1, 'wght' 500, 'GRAD' 0, 'opsz' 20" } : { fontVariationSettings: "'FILL' 0, 'wght' 350, 'GRAD' 0, 'opsz' 20" }}
                    aria-hidden="true"
                  >
                    {icon}
                  </span>
                  <span>{label}</span>
                </>
              )}
            </NavLink>
          ))}
        </nav>

        {['admin', 'recruiter_lead', 'recruiter'].includes(user?.role) && (
          <div className="mt-3 px-1">
            <button type="button" onClick={() => navigate('/jobs?create=1')} className="app-button w-full text-[13px]">
              <Icon name="add" className="text-[18px]" />
              Create Job
            </button>
          </div>
        )}

        <div className="mt-2 border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[13.5px] font-medium text-red-500 transition-colors duration-150 hover:bg-red-50"
          >
            <Icon name="logout" className="text-[18px]" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      <header className="glass-nav fixed left-64 right-0 top-0 z-30 flex h-14 items-center justify-between px-6">
        <div className="flex flex-1 items-center gap-5">
          <h2 className="hidden shrink-0 font-headline text-[15px] font-semibold tracking-tight text-slate-800 md:block">
            {current?.label ?? 'Workspace'}
          </h2>
          <div className="group relative w-72">
            <Icon name="search" className="absolute left-3 top-1/2 -translate-y-1/2 text-[18px] text-slate-400 transition-colors group-focus-within:text-slate-600" />
            <input
              type="text"
              aria-label="Search candidates or applications"
              placeholder="Search candidates, applications…"
              className="w-full rounded-lg border border-slate-200 bg-slate-100 py-1.5 pl-9 pr-4 text-[13px] text-slate-700 transition-[background-color,border-color,box-shadow,color] duration-150 focus:border-blue-300 focus:bg-white focus:outline-none focus:ring-4 focus:ring-blue-100/70"
            />
          </div>
        </div>

        <div className="flex items-center gap-1">
          <IconActionButton label="Notifications" icon="notifications" onClick={() => {}} />
          <IconActionButton label="Help & Documentation" icon="help" onClick={() => navigate('/help')} />
          <IconActionButton label="Create Support Ticket" icon="confirmation_number" onClick={() => setTicketModal(true)} />
          <div className="mx-2 h-5 w-px bg-slate-200" />

          <div className="relative flex items-center gap-2.5" ref={avatarRef}>
            <div className="text-right">
              <p className="text-[13px] font-semibold leading-none text-slate-800">{user?.name || 'User'}</p>
              <p className="mt-0.5 text-[11px] text-slate-400">{ROLE_LABELS[user?.role] || user?.role}</p>
            </div>

            <button
              type="button"
              aria-label="Open account menu"
              onClick={() => setAvatarOpen((open) => !open)}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-600 text-[12px] font-bold text-white transition-[background-color,transform] duration-150 hover:bg-blue-700 active:scale-95"
            >
              {user?.name?.split(' ').map((name) => name[0]).join('').slice(0, 2).toUpperCase() || 'U'}
            </button>

            {avatarOpen && (
              <div
                className="absolute right-0 top-11 z-50 w-56 rounded-xl border border-slate-100/80 bg-white py-1 shadow-lg"
                style={{ boxShadow: '0 4px 24px rgba(0,0,0,0.08), 0 0 0 1px rgba(0,0,0,0.04)' }}
              >
                <div className="mb-0.5 border-b border-slate-100 px-3.5 py-2.5">
                  <p className="truncate text-[12.5px] font-semibold text-slate-900">{user?.name}</p>
                  <p className="mt-0.5 truncate text-[11px] text-slate-400">{user?.email}</p>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2 text-[13px] text-red-500 transition-colors hover:bg-red-50"
                >
                  <span className="material-symbols-outlined text-[16px]">logout</span>
                  Sign Out
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="ml-64 min-h-screen flex-1 bg-surface-container-low pt-14">
        <Outlet />
      </main>

      {ticketModal && (
        <CreateTicketModal
          onClose={() => setTicketModal(false)}
          onCreated={() => setTicketModal(false)}
        />
      )}
    </div>
  )
}
