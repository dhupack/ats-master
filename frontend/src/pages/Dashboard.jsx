import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../lib/api'
import { useAuth } from '../contexts/AuthContext'
import AlertBanner from '../components/AlertBanner'

function Icon({ name, className = '' }) {
  return <span className={`material-symbols-outlined ${className}`}>{name}</span>
}

const STAGE_TONES = {
  resume_screening: 'bg-slate-100 text-slate-700',
  ai_call: 'bg-blue-50 text-blue-700',
  callback_requested: 'bg-cyan-50 text-cyan-700',
  human_call: 'bg-violet-50 text-violet-700',
  could_not_reach: 'bg-amber-100 text-amber-700',
  r1: 'bg-indigo-50 text-indigo-700',
  r2: 'bg-indigo-100 text-indigo-800',
  selected: 'bg-green-100 text-green-700',
  rejected: 'bg-red-100 text-red-700',
  on_hold: 'bg-yellow-50 text-yellow-700',
}

const OUTCOME_ROW_TONES = {
  no_response: 'bg-amber-50 text-amber-800',
  shortlisted: 'bg-green-50 text-green-800',
  not_shortlisted: 'bg-red-50 text-red-800',
  very_low_engagement: 'bg-orange-50 text-orange-800',
  not_interested: 'bg-rose-50 text-rose-800',
  callback_requested: 'bg-blue-50 text-blue-800',
}

function formatNumber(value) {
  const numeric = Number(value || 0)
  return Number.isFinite(numeric) ? numeric.toLocaleString() : '0'
}

function formatTimestamp(value) {
  if (!value) return ''
  return new Date(value).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function MetricCard({ label, value, hint, icon, tone = 'text-slate-900', emphasis = false }) {
  return (
    <div className={`app-panel p-5 ${emphasis ? 'bg-[linear-gradient(135deg,#ffffff_0%,#f4f8ff_100%)]' : ''}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">{label}</p>
          <p className={`mt-3 font-headline text-3xl font-extrabold tabular-nums ${tone}`}>{value}</p>
          {hint && <p className="mt-2 text-xs text-slate-500">{hint}</p>}
        </div>
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-100 text-slate-700">
          <Icon name={icon} className="text-lg" />
        </div>
      </div>
    </div>
  )
}

function OutcomeTable({ rows, total }) {
  return (
    <div className="app-panel overflow-hidden p-0">
      <div className="border-b border-slate-100 px-6 py-5">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">AI Call Quality</p>
        <h2 className="mt-1 font-headline text-xl font-bold text-slate-900">Bot screening outcome split</h2>
      </div>

      <div className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead className="bg-slate-50 text-left text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
            <tr>
              <th className="px-6 py-3">Bot Screening Call Status</th>
              <th className="px-6 py-3 text-right">Count</th>
              <th className="px-6 py-3 text-right">%</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} className="border-t border-slate-100">
                <td className="px-6 py-4">
                  <div className="flex items-center gap-3">
                    <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ${OUTCOME_ROW_TONES[row.key] || 'bg-slate-100 text-slate-700'}`}>
                      {row.label}
                    </span>
                  </div>
                </td>
                <td className="px-6 py-4 text-right font-semibold text-slate-900 tabular-nums">{formatNumber(row.count)}</td>
                <td className="px-6 py-4 text-right font-semibold text-slate-600 tabular-nums">{row.percentage}%</td>
              </tr>
            ))}
            <tr className="border-t-2 border-slate-300 bg-slate-50/80">
              <td className="px-6 py-4 font-bold text-slate-900">Grand Total</td>
              <td className="px-6 py-4 text-right font-bold text-slate-900 tabular-nums">{formatNumber(total)}</td>
              <td className="px-6 py-4 text-right font-bold text-slate-900 tabular-nums">100%</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}

function FunnelPanel({ items }) {
  const max = Math.max(...items.map((item) => item.count), 1)

  return (
    <div className="app-panel">
      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Funnel</p>
      <h2 className="mt-1 font-headline text-xl font-bold text-slate-900">AI to hiring conversion</h2>
      <div className="mt-6 space-y-4">
        {items.map((item, index) => {
          const width = Math.max(Math.round((item.count / max) * 100), item.count > 0 ? 8 : 0)
          return (
            <div key={item.key}>
              <div className="mb-2 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-100 text-[11px] font-bold text-slate-700">
                    {index + 1}
                  </span>
                  <span className="text-sm font-semibold text-slate-800">{item.label}</span>
                </div>
                <span className="text-sm font-bold tabular-nums text-slate-900">{formatNumber(item.count)}</span>
              </div>
              <div className="h-3 overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-[linear-gradient(90deg,#004384_0%,#2b74d8_100%)]"
                  style={{ width: `${width}%` }}
                />
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function TrendPanel({ trends }) {
  const maxValue = Math.max(
    1,
    ...trends.flatMap((item) => [item.applications, item.callAttempts, item.answered])
  )

  return (
    <div className="app-panel">
      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Trend</p>
          <h2 className="mt-1 font-headline text-xl font-bold text-slate-900">14-day activity pulse</h2>
        </div>
        <div className="flex flex-wrap gap-3 text-[11px] font-semibold text-slate-500">
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-slate-300" />Applications</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-blue-300" />AI Attempts</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />Answered</span>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-7 gap-3 md:grid-cols-14">
        {trends.map((point) => (
          <div key={point.day} className="flex min-w-0 flex-col items-center gap-2">
            <div className="flex h-40 items-end gap-1">
              <div className="w-2 rounded-t-full bg-slate-300" style={{ height: `${Math.max((point.applications / maxValue) * 100, point.applications ? 8 : 0)}%` }} />
              <div className="w-2 rounded-t-full bg-blue-300" style={{ height: `${Math.max((point.callAttempts / maxValue) * 100, point.callAttempts ? 8 : 0)}%` }} />
              <div className="w-2 rounded-t-full bg-emerald-400" style={{ height: `${Math.max((point.answered / maxValue) * 100, point.answered ? 8 : 0)}%` }} />
            </div>
            <div className="text-center">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{new Date(point.day).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</p>
              <p className="mt-1 text-[10px] text-slate-400 tabular-nums">{point.noResponse} no response</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function RiskPanel({ risk }) {
  const items = [
    {
      label: 'Follow Ups Due Today',
      value: risk.followUpsDueToday,
      tone: risk.followUpsDueToday > 0 ? 'text-amber-700' : 'text-slate-900',
      hint: 'Candidates who need action before today closes.',
    },
    {
      label: 'Overdue Follow Ups',
      value: risk.overdueFollowUps,
      tone: risk.overdueFollowUps > 0 ? 'text-red-700' : 'text-slate-900',
      hint: 'Past-due callbacks and pending outreach.',
    },
    {
      label: 'Callback Requested',
      value: risk.callbackPendingCount,
      tone: 'text-blue-700',
      hint: 'AI-screened candidates waiting for a promised reconnect.',
    },
    {
      label: 'AI Shortlisted Awaiting HR',
      value: risk.aiShortlistedAwaitingHr,
      tone: 'text-emerald-700',
      hint: 'Bot says proceed, but no human step has happened yet.',
    },
    {
      label: 'Stale AI Call Cases',
      value: risk.staleAiCases,
      tone: risk.staleAiCases > 0 ? 'text-red-700' : 'text-slate-900',
      hint: 'Still sitting in AI Call after more than 24 hours.',
    },
  ]

  return (
    <div className="app-panel">
      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Ops Risk</p>
      <h2 className="mt-1 font-headline text-xl font-bold text-slate-900">What needs attention now</h2>
      <div className="mt-6 space-y-3">
        {items.map((item) => (
          <div key={item.label} className="rounded-2xl bg-slate-50 px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-semibold text-slate-800">{item.label}</p>
              <p className={`font-headline text-2xl font-extrabold tabular-nums ${item.tone}`}>{formatNumber(item.value)}</p>
            </div>
            <p className="mt-1 text-xs text-slate-500">{item.hint}</p>
          </div>
        ))}
      </div>
    </div>
  )
}

function StagePanel({ stageBreakdown }) {
  const max = Math.max(...stageBreakdown.map((item) => item.count), 1)

  return (
    <div className="app-panel">
      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Pipeline</p>
      <h2 className="mt-1 font-headline text-xl font-bold text-slate-900">Current stage distribution</h2>
      <div className="mt-6 space-y-3">
        {stageBreakdown.map((item) => (
          <div key={item.key}>
            <div className="mb-2 flex items-center justify-between gap-3">
              <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ${STAGE_TONES[item.key] || 'bg-slate-100 text-slate-700'}`}>
                {item.label}
              </span>
              <span className="text-sm font-bold text-slate-900 tabular-nums">{formatNumber(item.count)}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-slate-300" style={{ width: `${Math.max(Math.round((item.count / max) * 100), item.count ? 8 : 0)}%` }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function RecentActivityPanel({ items }) {
  return (
    <div className="app-panel">
      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Recent Movement</p>
          <h2 className="mt-1 font-headline text-xl font-bold text-slate-900">Latest application activity</h2>
        </div>
        <span className="rounded-full bg-blue-50 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-blue-700">Live</span>
      </div>

      <div className="mt-6 space-y-3">
        {items.map((item) => (
          <div key={item.id} className="flex items-center gap-4 rounded-2xl bg-slate-50 px-4 py-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-blue-100 text-sm font-bold text-blue-700">
              {item.candidate_name.split(' ').map((part) => part[0]).join('').slice(0, 2) || '?'}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-slate-900">{item.candidate_name}</p>
              <p className="truncate text-xs text-slate-500">{item.job_title}</p>
            </div>
            <div className="shrink-0 text-right">
              <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ${STAGE_TONES[item.stage_key] || 'bg-slate-100 text-slate-700'}`}>
                {item.stage_label}
              </span>
              <p className="mt-1 text-[11px] text-slate-500">{formatTimestamp(item.updated_at)}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function LoadingDashboard() {
  return (
    <div className="app-page space-y-6">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 8 }).map((_, index) => (
          <div key={index} className="app-panel h-32 animate-pulse bg-slate-50" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.2fr_0.8fr]">
        <div className="app-panel h-96 animate-pulse bg-slate-50" />
        <div className="app-panel h-96 animate-pulse bg-slate-50" />
      </div>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.3fr_0.7fr]">
        <div className="app-panel h-80 animate-pulse bg-slate-50" />
        <div className="app-panel h-80 animate-pulse bg-slate-50" />
      </div>
    </div>
  )
}

export default function Dashboard() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [summary, setSummary] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true

    async function load() {
      setLoading(true)
      setError('')

      try {
        const data = await api.get('/dashboard/summary')
        if (active) {
          setSummary(data)
        }
      } catch (err) {
        if (active) {
          setError(err.message)
        }
      } finally {
        if (active) {
          setLoading(false)
        }
      }
    }

    load()
    return () => {
      active = false
    }
  }, [])

  const topCards = useMemo(() => {
    const cards = summary?.cards
    if (!cards) return []

    return [
      {
        label: 'AI Calls Attempted',
        value: formatNumber(cards.aiCallsAttempted),
        hint: `${formatNumber(cards.totalApplications)} active applications`,
        icon: 'smart_toy',
        tone: 'text-slate-900',
        emphasis: true,
      },
      {
        label: 'Answered Rate',
        value: `${cards.answeredRate}%`,
        hint: 'Of applications where AI calling has started.',
        icon: 'call',
        tone: 'text-emerald-700',
      },
      {
        label: 'Decisive Outcome Rate',
        value: `${cards.decisiveOutcomeRate}%`,
        hint: 'Answered calls that produced a usable screen result.',
        icon: 'insights',
        tone: 'text-blue-700',
      },
      {
        label: 'Bot Shortlist Rate',
        value: `${cards.botShortlistRate}%`,
        hint: 'Answered calls marked shortlist-ready by AI.',
        icon: 'thumb_up',
        tone: 'text-indigo-700',
      },
      {
        label: 'Could Not Reach',
        value: `${cards.couldNotReachRate}%`,
        hint: 'Share of AI-attempted applications ending in no response.',
        icon: 'phone_disabled',
        tone: 'text-amber-700',
      },
      {
        label: 'Callback Requested',
        value: formatNumber(cards.callbackRequestedCount),
        hint: 'Candidates who asked to reconnect later.',
        icon: 'event_repeat',
        tone: 'text-blue-700',
      },
      {
        label: 'Follow Ups Due Today',
        value: formatNumber(cards.followUpsDueToday),
        hint: `${formatNumber(cards.overdueFollowUps)} already overdue`,
        icon: 'event_note',
        tone: cards.followUpsDueToday > 0 ? 'text-amber-700' : 'text-slate-900',
      },
      {
        label: 'Selected This Week',
        value: formatNumber(cards.selectedThisWeek),
        hint: `${formatNumber(cards.newApplicationsToday)} new applications today`,
        icon: 'emoji_events',
        tone: 'text-green-700',
      },
    ]
  }, [summary])

  if (loading) return <LoadingDashboard />

  return (
    <div className="app-page space-y-6">
      <div className="app-page-header">
        <div>
          <p className="text-sm font-medium text-secondary">
            Welcome back{user?.name ? `, ${user.name}` : ''}
          </p>
          <h1 className="app-page-title">AI Screening Command Center</h1>
          <p className="app-page-subtitle">
            Track AI call quality, screen outcome mix, and where the hiring funnel is getting stuck.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => navigate('/applications')} className="app-button-secondary">
            <Icon name="work" className="text-sm" />
            Review Applications
          </button>
          <button type="button" onClick={() => navigate('/follow-ups')} className="app-button">
            <Icon name="event_repeat" className="text-sm" />
            Open Follow Ups
          </button>
        </div>
      </div>

      <AlertBanner message={error} />

      {summary && (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            {topCards.map((card) => (
              <MetricCard key={card.label} {...card} />
            ))}
          </div>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.15fr_0.85fr]">
            <OutcomeTable rows={summary.aiOutcomeBreakdown} total={summary.outcomeTotal} />
            <FunnelPanel items={summary.funnel} />
          </div>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.35fr_0.65fr]">
            <TrendPanel trends={summary.trends || []} />
            <RiskPanel risk={summary.risk || {}} />
          </div>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-[0.9fr_1.1fr]">
            <StagePanel stageBreakdown={(summary.stageBreakdown || []).slice(0, 7)} />
            <RecentActivityPanel items={summary.recentActivity || []} />
          </div>

          <div className="app-panel flex flex-wrap items-center justify-between gap-4 bg-[linear-gradient(135deg,#ffffff_0%,#f8fbff_100%)]">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Refresh</p>
              <p className="mt-1 text-sm text-slate-600">Dashboard snapshot generated at {formatTimestamp(summary.generated_at)}</p>
            </div>
            <button type="button" onClick={() => navigate('/exports')} className="app-button-secondary">
              <Icon name="download" className="text-sm" />
              Go To Exports
            </button>
          </div>
        </>
      )}
    </div>
  )
}
