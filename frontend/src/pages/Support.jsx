import { useState, useEffect, useCallback } from 'react'
import { api } from '../lib/api'
import { useAuth } from '../contexts/AuthContext'
import CreateTicketModal from '../components/CreateTicketModal'

function Icon({ name, className = '' }) {
  return <span className={`material-symbols-outlined ${className}`}>{name}</span>
}

const STATUS_META = {
  open:        { label: 'Open',        color: 'bg-blue-100 text-blue-700'    },
  in_progress: { label: 'In Progress', color: 'bg-amber-100 text-amber-700'  },
  resolved:    { label: 'Resolved',    color: 'bg-green-100 text-green-700'  },
  closed:      { label: 'Closed',      color: 'bg-slate-100 text-slate-500'  },
}

const PRIORITY_META = {
  low:    { label: 'Low',    dot: 'bg-slate-400'  },
  medium: { label: 'Medium', dot: 'bg-amber-400'  },
  high:   { label: 'High',   dot: 'bg-orange-500' },
  urgent: { label: 'Urgent', dot: 'bg-red-500'    },
}

const CATEGORY_LABELS = {
  general: 'General', bug: 'Bug / Error', access: 'Access',
  data: 'Data Issue', ai_call: 'AI Call',
}

function StatusBadge({ status }) {
  const m = STATUS_META[status] || { label: status, color: 'bg-slate-100 text-slate-500' }
  return <span className={`text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full ${m.color}`}>{m.label}</span>
}

function PriorityDot({ priority }) {
  const m = PRIORITY_META[priority] || { label: priority, dot: 'bg-slate-400' }
  return (
    <span className="flex items-center gap-1.5 text-xs text-slate-600 font-medium">
      <span className={`w-2 h-2 rounded-full ${m.dot}`} />{m.label}
    </span>
  )
}

export default function Support() {
  const { user, can } = useAuth()
  const canEdit = can('tickets_edit')

  const [tickets, setTickets]       = useState([])
  const [selected, setSelected]     = useState(null)
  const [tab, setTab]               = useState('open')
  const [loading, setLoading]       = useState(true)
  const [showCreate, setShowCreate] = useState(false)
  const [users, setUsers]           = useState([])
  const [saving, setSaving]         = useState(false)
  const [resolution, setResolution] = useState('')

  const fetchTickets = useCallback(async () => {
    setLoading(true)
    try {
      const params = tab === 'all' ? '' : `?status=${tab}`
      const data = await api.get(`/support-tickets${params}`)
      setTickets(data || [])
    } finally {
      setLoading(false)
    }
  }, [tab])

  useEffect(() => { fetchTickets() }, [fetchTickets])

  useEffect(() => {
    if (canEdit) {
      api.get('/users?status=active').then(setUsers).catch(() => {})
    }
  }, [canEdit])

  // keep selected ticket in sync after refresh
  useEffect(() => {
    if (selected) {
      const fresh = tickets.find(t => t.id === selected.id)
      if (fresh) setSelected(fresh)
    }
  }, [tickets]) // eslint-disable-line

  async function updateTicket(id, updates) {
    setSaving(true)
    try {
      const updated = await api.patch(`/support-tickets/${id}`, updates)
      setTickets(ts => ts.map(t => t.id === id ? updated : t))
      setSelected(updated)
    } finally {
      setSaving(false)
    }
  }

  async function submitResolution() {
    await updateTicket(selected.id, {
      resolution,
      status: 'resolved',
    })
    setResolution('')
  }

  return (
    <div className="flex h-[calc(100vh-4rem)] overflow-hidden">
      {/* ── Left panel: ticket list ── */}
      <div className="w-96 shrink-0 border-r border-slate-200 bg-white flex flex-col">
        {/* Header */}
        <div className="p-5 border-b border-slate-100">
          <div className="flex items-center justify-between mb-4">
            <h1 className="text-lg font-bold text-slate-900 font-headline">Support</h1>
            <button
              onClick={() => setShowCreate(true)}
              className="flex items-center gap-1.5 gradient-cta text-white text-xs font-semibold px-3 py-2 rounded-xl"
            >
              <Icon name="add" className="text-sm" />New Ticket
            </button>
          </div>
          {/* Status tabs */}
          <div className="flex gap-1 bg-slate-100 p-1 rounded-xl">
            {['open', 'in_progress', 'resolved', 'all'].map(s => (
              <button key={s} onClick={() => setTab(s)}
                className={`flex-1 py-1.5 rounded-lg text-[11px] font-semibold capitalize transition-[background-color,color,box-shadow] duration-150 ${
                  tab === s ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
                }`}>
                {s === 'in_progress' ? 'Active' : s.charAt(0).toUpperCase() + s.slice(1)}
              </button>
            ))}
          </div>
        </div>

        {/* List */}
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="flex items-center justify-center py-16 text-slate-400">
              <span className="w-5 h-5 border-2 border-slate-300 border-t-primary rounded-full animate-spin mr-2" />Loading…
            </div>
          ) : tickets.length === 0 ? (
            <div className="text-center py-16 text-slate-400">
              <Icon name="confirmation_number" className="text-4xl mb-2 block" />
              No {tab === 'all' ? '' : tab} tickets
            </div>
          ) : (
            tickets.map(t => (
              <button key={t.id} onClick={() => setSelected(t)}
                className={`w-full text-left p-4 border-b border-slate-50 hover:bg-slate-50 transition-colors ${selected?.id === t.id ? 'bg-primary/5 border-l-2 border-l-primary' : ''}`}>
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <p className="text-sm font-semibold text-slate-900 line-clamp-1">{t.title}</p>
                  <StatusBadge status={t.status} />
                </div>
                <div className="flex items-center gap-3">
                  <PriorityDot priority={t.priority} />
                  <span className="text-[10px] text-slate-400 font-medium">{CATEGORY_LABELS[t.category] || t.category}</span>
                  <span className="text-[10px] text-slate-400 ml-auto">{new Date(t.created_at).toLocaleDateString()}</span>
                </div>
                {t.creator && (
                  <p className="text-[10px] text-slate-400 mt-1">by {t.creator.name}</p>
                )}
              </button>
            ))
          )}
        </div>
      </div>

      {/* ── Right panel: ticket detail ── */}
      <div className="flex-1 overflow-y-auto bg-slate-50">
        {!selected ? (
          <div className="flex flex-col items-center justify-center h-full text-slate-400">
            <Icon name="confirmation_number" className="text-5xl mb-3" />
            <p className="text-sm font-medium">Select a ticket to view details</p>
          </div>
        ) : (
          <div className="p-8 max-w-2xl">
            {/* Ticket header */}
            <div className="bg-white rounded-2xl shadow-sm p-6 mb-5">
              <div className="flex items-start justify-between gap-4 mb-4">
                <h2 className="text-xl font-bold text-slate-900 font-headline leading-snug">{selected.title}</h2>
                <StatusBadge status={selected.status} />
              </div>

              <div className="flex flex-wrap gap-4 text-xs mb-4">
                <div className="flex items-center gap-1.5">
                  <Icon name="person" className="text-slate-400 text-sm" />
                  <span className="text-slate-600">
                    <span className="font-semibold">Raised by:</span> {selected.creator?.name || '—'}
                    <span className="text-slate-400 ml-1">({selected.creator?.email})</span>
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Icon name="schedule" className="text-slate-400 text-sm" />
                  <span className="text-slate-600">{new Date(selected.created_at).toLocaleString()}</span>
                </div>
              </div>

              <div className="flex flex-wrap gap-3 mb-4">
                <PriorityDot priority={selected.priority} />
                <span className="text-xs bg-slate-100 text-slate-600 px-2.5 py-1 rounded-full font-medium">
                  {CATEGORY_LABELS[selected.category] || selected.category}
                </span>
              </div>

              {selected.description && (
                <div className="bg-slate-50 rounded-xl p-4 text-sm text-slate-700 whitespace-pre-wrap">
                  {selected.description}
                </div>
              )}
            </div>

            {/* Assignment + status (editors only) */}
            {canEdit && (
              <div className="bg-white rounded-2xl shadow-sm p-6 mb-5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-4">Manage Ticket</h3>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 mb-1.5">Assigned To</label>
                    <select
                      value={selected.assigned_to || ''}
                      onChange={e => updateTicket(selected.id, { assigned_to: e.target.value || null })}
                      className="w-full bg-slate-50 border-none rounded-xl text-sm py-2.5 px-3 outline-none"
                    >
                      <option value="">Unassigned</option>
                      {users.filter(u => ['admin', 'recruiter_lead', 'ai_specialist'].includes(u.role)).map(u => (
                        <option key={u.id} value={u.id}>{u.name} ({u.role})</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 mb-1.5">Status</label>
                    <select
                      value={selected.status}
                      onChange={e => updateTicket(selected.id, { status: e.target.value })}
                      className="w-full bg-slate-50 border-none rounded-xl text-sm py-2.5 px-3 outline-none"
                    >
                      {Object.entries(STATUS_META).map(([k, v]) => (
                        <option key={k} value={k}>{v.label}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {selected.assignee && (
                  <div className="mt-3 flex items-center gap-2 text-xs text-slate-500">
                    <Icon name="assignment_ind" className="text-sm" />
                    Currently assigned to <strong className="text-slate-700">{selected.assignee.name}</strong>
                    {selected.assignee.email && <span className="text-slate-400">· {selected.assignee.email}</span>}
                  </div>
                )}
              </div>
            )}

            {/* Resolution */}
            {canEdit && (
              <div className="bg-white rounded-2xl shadow-sm p-6 mb-5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-4">Resolution</h3>

                {selected.resolution ? (
                  <div>
                    <div className="bg-green-50 border border-green-100 rounded-xl p-4 text-sm text-green-800 whitespace-pre-wrap mb-3">
                      {selected.resolution}
                    </div>
                    {selected.resolved_at && (
                      <p className="text-xs text-slate-400">
                        <Icon name="check_circle" className="text-green-500 text-sm mr-1" />
                        Resolved on {new Date(selected.resolved_at).toLocaleString()}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    <textarea
                      rows={4}
                      value={resolution}
                      onChange={e => setResolution(e.target.value)}
                      placeholder="Describe how the issue was resolved…"
                      className="w-full bg-slate-50 border-none rounded-xl text-sm py-3 px-4 outline-none resize-none placeholder:text-slate-400"
                    />
                    <button
                      onClick={submitResolution}
                      disabled={!resolution.trim() || saving}
                      className="gradient-cta text-white text-sm font-semibold px-5 py-2.5 rounded-xl disabled:opacity-50 flex items-center gap-2"
                    >
                      {saving && <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />}
                      Mark as Resolved
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* View-only resolution for non-editors */}
            {!canEdit && selected.resolution && (
              <div className="bg-white rounded-2xl shadow-sm p-6 mb-5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">Resolution</h3>
                <div className="bg-green-50 border border-green-100 rounded-xl p-4 text-sm text-green-800 whitespace-pre-wrap">
                  {selected.resolution}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {showCreate && (
        <CreateTicketModal
          onClose={() => setShowCreate(false)}
          onCreated={() => { fetchTickets(); setShowCreate(false) }}
        />
      )}
    </div>
  )
}
