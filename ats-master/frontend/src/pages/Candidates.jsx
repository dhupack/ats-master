import { useEffect, useState, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../lib/api'

function Icon({ name, className = '' }) {
  return <span className={`material-symbols-outlined ${className}`}>{name}</span>
}

const SOURCE_COLORS = {
  linkedin:   'bg-blue-100 text-blue-700',
  naukri:     'bg-orange-100 text-orange-700',
  referral:   'bg-purple-100 text-purple-700',
  csv:        'bg-slate-100 text-slate-600',
  manual:     'bg-green-100 text-green-700',
  website:    'bg-teal-100 text-teal-700',
}

function SourcePill({ source }) {
  const color = SOURCE_COLORS[source] || 'bg-surface-container text-outline'
  return (
    <span className={`inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${color}`}>
      {source || 'unknown'}
    </span>
  )
}

function timeAgo(iso) {
  if (!iso) return '—'
  const h = Math.floor((Date.now() - new Date(iso)) / 3600000)
  if (h < 1) return '< 1h ago'
  if (h < 24) return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

export default function Candidates() {
  const navigate = useNavigate()
  const [candidates, setCandidates] = useState([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filterSource, setFilterSource] = useState('')
  const [search, setSearch] = useState('')

  const fetchCandidates = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams({ page, limit: 20 })
      if (filterSource) params.set('source', filterSource)
      if (search)       params.set('search', search)
      const res = await api.get(`/candidates?${params}`)
      setCandidates(res.data || [])
      setTotal(res.total || 0)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [page, filterSource, search])

  useEffect(() => { fetchCandidates() }, [fetchCandidates])

  useEffect(() => {
    const t = setTimeout(fetchCandidates, 400)
    return () => clearTimeout(t)
  }, [search]) // eslint-disable-line

  const SOURCES = ['linkedin', 'naukri', 'referral', 'csv', 'manual', 'website']

  return (
    <div className="p-8 flex gap-8 min-h-full">
      {/* Filter sidebar */}
      <aside className="w-72 shrink-0 space-y-6">
        <div>
          <h2 className="font-headline font-extrabold text-2xl text-on-surface tracking-tight mb-1">Candidates</h2>
          <p className="text-outline text-sm">{loading ? '…' : `${total} total`}</p>
        </div>

        <div className="bg-surface-container-lowest p-6 rounded-2xl signature-glow space-y-5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Filters</h3>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5 ml-1">Source</label>
            <select value={filterSource} onChange={e => { setFilterSource(e.target.value); setPage(1) }}
              className="w-full bg-surface-container-low border-none rounded-xl text-sm py-2.5 px-3 focus:ring-2 focus:ring-primary/20 outline-none">
              <option value="">All Sources</option>
              {SOURCES.map(s => <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1)}</option>)}
            </select>
          </div>
          <button onClick={() => { setFilterSource(''); setPage(1) }}
            className="text-xs font-semibold text-primary hover:underline">
            Clear filters
          </button>
        </div>

        <div className="bg-surface-container-lowest p-6 rounded-2xl signature-glow space-y-1">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">By Source</h3>
          {SOURCES.map(s => {
            const count = candidates.filter(c => c.source === s).length
            if (!count) return null
            return (
              <button key={s} onClick={() => setFilterSource(s === filterSource ? '' : s)}
                className={`w-full flex justify-between items-center text-sm py-1.5 rounded-lg px-2 transition-colors ${filterSource === s ? 'bg-primary-fixed text-primary font-semibold' : 'hover:bg-surface-container'}`}>
                <span className="capitalize">{s}</span>
                <span className="font-bold text-xs">{count}</span>
              </button>
            )
          })}
        </div>
      </aside>

      {/* Main */}
      <div className="flex-1 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div className="relative flex-1 max-w-sm">
            <Icon name="search" className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm" />
            <input type="text" value={search} onChange={e => { setSearch(e.target.value); setPage(1) }}
              placeholder="Search name or email…"
              className="w-full pl-10 pr-4 py-2.5 bg-surface-container-lowest border-none rounded-xl text-sm signature-glow focus:ring-2 focus:ring-primary/20 outline-none placeholder:text-slate-400" />
          </div>
        </div>

        {error && (
          <div className="bg-error-container text-on-error-container text-sm px-4 py-3 rounded-xl">{error}</div>
        )}

        <div className="bg-surface-container-lowest rounded-2xl signature-glow overflow-hidden">
          <div className="grid grid-cols-12 gap-4 px-6 py-4 bg-surface-container text-xs font-bold uppercase tracking-wider text-outline">
            <div className="col-span-4">Candidate</div>
            <div className="col-span-2">Phone</div>
            <div className="col-span-2">Source</div>
            <div className="col-span-2">Added</div>
            <div className="col-span-2">Status</div>
          </div>

          {loading ? (
            Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="grid grid-cols-12 gap-4 px-6 py-4 items-center animate-pulse">
                <div className="col-span-4 flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-surface-container shrink-0" />
                  <div className="space-y-2 flex-1">
                    <div className="h-3 bg-surface-container rounded w-28" />
                    <div className="h-2 bg-surface-container rounded w-36" />
                  </div>
                </div>
                <div className="col-span-2"><div className="h-3 bg-surface-container rounded w-24" /></div>
                <div className="col-span-2"><div className="h-5 bg-surface-container rounded-full w-16" /></div>
                <div className="col-span-2"><div className="h-3 bg-surface-container rounded w-16" /></div>
                <div className="col-span-2"><div className="h-5 bg-surface-container rounded-full w-16" /></div>
              </div>
            ))
          ) : candidates.length === 0 ? (
            <div className="py-16 text-center text-outline text-sm">No candidates found.</div>
          ) : (
            candidates.map((c, idx) => (
              <div key={c.id}
                onClick={() => navigate(`/candidates/${c.id}`)}
                className={`grid grid-cols-12 gap-4 px-6 py-4 items-center cursor-pointer transition-colors hover:bg-surface-container-low ${idx < candidates.length - 1 ? 'border-b border-outline-variant/5' : ''}`}>
                {/* Name + email */}
                <div className="col-span-4 flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-primary-fixed/60 flex items-center justify-center text-xs font-bold text-primary shrink-0">
                    {c.full_name?.split(' ').map(n => n[0]).join('').slice(0, 2) || '?'}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-on-surface truncate">{c.full_name}</p>
                    <p className="text-xs text-outline truncate">{c.email}</p>
                  </div>
                </div>
                {/* Phone */}
                <div className="col-span-2 text-sm text-on-surface truncate">{c.phone || <span className="text-outline">—</span>}</div>
                {/* Source */}
                <div className="col-span-2"><SourcePill source={c.source} /></div>
                {/* Added */}
                <div className="col-span-2 text-xs text-outline">{timeAgo(c.created_at)}</div>
                {/* Status */}
                <div className="col-span-2">
                  {c.do_not_call ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-error-container text-on-error-container">
                      <Icon name="do_not_disturb_on" className="text-xs" />
                      DNC
                    </span>
                  ) : (
                    <span className="inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-green-100 text-green-700">
                      Active
                    </span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Pagination */}
        {total > 20 && (
          <div className="flex justify-between items-center text-xs text-outline">
            <span>Showing {(page - 1) * 20 + 1}–{Math.min(page * 20, total)} of {total}</span>
            <div className="flex gap-2">
              <button disabled={page === 1} onClick={() => setPage(p => p - 1)}
                className="px-3 py-1.5 bg-surface-container-lowest rounded-lg disabled:opacity-40 hover:bg-surface-container transition-colors">
                ← Prev
              </button>
              <button disabled={page * 20 >= total} onClick={() => setPage(p => p + 1)}
                className="px-3 py-1.5 bg-surface-container-lowest rounded-lg disabled:opacity-40 hover:bg-surface-container transition-colors">
                Next →
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
