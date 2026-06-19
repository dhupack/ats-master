import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api'
import { useAuth } from '../contexts/AuthContext'
import AlertBanner from '../components/AlertBanner'
import ConfirmDialog from '../components/ConfirmDialog'

const ROLE_LABELS = {
  admin: 'Admin',
  recruiter_lead: 'Recruiter Lead',
  recruiter: 'Recruiter',
  interviewer: 'Interviewer',
  ai_specialist: 'AI Specialist',
}

const STATUS_BADGE = {
  active: 'bg-green-100 text-green-700',
  pending: 'bg-amber-100 text-amber-700',
  suspended: 'bg-red-100 text-red-700',
}

function Badge({ status }) {
  return (
    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${STATUS_BADGE[status] ?? 'bg-slate-100 text-slate-600'}`}>
      {status}
    </span>
  )
}

function defaultsToInterviewAccess(role) {
  return ['admin', 'recruiter_lead', 'recruiter', 'interviewer'].includes(role)
}

export default function Users() {
  const { user: me } = useAuth()
  const [users, setUsers] = useState([])
  const [tab, setTab] = useState('pending')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')
  const [approveRole, setApproveRole] = useState({})
  const [confirmAction, setConfirmAction] = useState(null)
  const [submitting, setSubmitting] = useState(false)

  const fetchUsers = useCallback(async () => {
    setLoading(true)
    setError('')

    try {
      const data = await api.get(`/users?status=${tab}`)
      setUsers(data)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [tab])

  useEffect(() => {
    fetchUsers()
  }, [fetchUsers])

  async function handleApprove(userId) {
    const role = approveRole[userId] || 'recruiter'
    setSubmitting(true)
    setError('')

    try {
      await api.patch(`/users/${userId}/approve`, { role })
      setFeedback('User approved successfully.')
      await fetchUsers()
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  function requestSuspend(user) {
    setConfirmAction({
      type: 'suspend',
      userId: user.id,
      title: 'Suspend this user?',
      description: `This removes ${user.name}'s access until an admin reactivates the account.`,
      confirmLabel: 'Suspend User',
    })
  }

  function requestDelete(user) {
    setConfirmAction({
      type: 'delete',
      userId: user.id,
      title: 'Remove this user?',
      description: `This permanently deletes ${user.name}'s account and cannot be undone.`,
      confirmLabel: 'Remove User',
    })
  }

  async function handleConfirmedAction() {
    if (!confirmAction) return

    setSubmitting(true)
    setError('')

    try {
      if (confirmAction.type === 'suspend') {
        await api.patch(`/users/${confirmAction.userId}/suspend`, {})
        setFeedback('User suspended successfully.')
      } else if (confirmAction.type === 'delete') {
        await api.del(`/users/${confirmAction.userId}`)
        setFeedback('User removed successfully.')
      }

      setConfirmAction(null)
      await fetchUsers()
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  async function handleRoleChange(userId, role) {
    setError('')

    try {
      await api.patch(`/users/${userId}`, { role })
      setFeedback('User role updated.')
      await fetchUsers()
    } catch (err) {
      setError(err.message)
    }
  }

  const availableRoles = me?.role === 'admin'
    ? ['admin', 'recruiter_lead', 'recruiter', 'interviewer', 'ai_specialist']
    : ['recruiter_lead', 'recruiter', 'interviewer']
  const canDelete = me?.role === 'admin'
  const canSuspend = me?.role === 'admin'
  const canEditRoles = ['admin', 'recruiter_lead'].includes(me?.role)

  return (
    <div className="app-page">
      <div className="mb-8">
        <h1 className="app-page-title text-2xl">User Management</h1>
        <p className="app-page-subtitle">Approve access requests and keep workspace permissions clean.</p>
      </div>

      <div className="mb-6 flex w-fit gap-1 rounded-xl bg-slate-100 p-1">
        {['pending', 'active', 'suspended'].map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => {
              setTab(value)
              setFeedback('')
            }}
            className={`app-chip-toggle capitalize ${tab === value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
          >
            {value}
            {value === 'pending' && users.length > 0 && tab === 'pending' && (
              <span className="ml-2 rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                {users.length}
              </span>
            )}
          </button>
        ))}
      </div>

      <div className="mb-6 space-y-3">
        <AlertBanner variant="success" message={feedback} />
        <AlertBanner message={error} />
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20 text-slate-400">
          <span className="mr-3 h-6 w-6 rounded-full border-2 border-slate-300 border-t-primary animate-spin" />
          Loading…
        </div>
      ) : users.length === 0 ? (
        <div className="app-panel py-16 text-center text-slate-400">
          <span className="material-symbols-outlined mb-3 block text-4xl" aria-hidden="true">
            {tab === 'pending' ? 'how_to_reg' : 'group'}
          </span>
          No {tab} users right now.
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-white/70 bg-white shadow-signature">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-100 bg-slate-50">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">User</th>
                <th className="px-6 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">Status</th>
                <th className="px-6 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">Role</th>
                <th className="px-6 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">Interview Access</th>
                <th className="px-6 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">Joined</th>
                <th className="px-6 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {users.map((user) => (
                <tr key={user.id} className="transition-colors hover:bg-slate-50">
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-3">
                      <div className="gradient-cta flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full text-xs font-bold text-white">
                        {user.name.split(' ').map((name) => name[0]).join('').slice(0, 2).toUpperCase()}
                      </div>
                      <div>
                        <p className="font-semibold text-slate-900">{user.name}</p>
                        <p className="text-xs text-slate-500">{user.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <Badge status={user.status} />
                  </td>
                  <td className="px-6 py-4">
                    {tab === 'pending' ? (
                      <select
                        value={approveRole[user.id] || 'recruiter'}
                        onChange={(event) => setApproveRole((current) => ({ ...current, [user.id]: event.target.value }))}
                        className="app-select max-w-[11rem] py-2 text-xs"
                      >
                        {availableRoles.map((role) => (
                          <option key={role} value={role}>{ROLE_LABELS[role]}</option>
                        ))}
                      </select>
                    ) : (
                      canEditRoles && user.id !== me.id ? (
                        <select
                          value={user.role}
                          onChange={(event) => handleRoleChange(user.id, event.target.value)}
                          className="app-select max-w-[11rem] py-2 text-xs"
                        >
                          {availableRoles.map((role) => (
                            <option key={role} value={role}>{ROLE_LABELS[role]}</option>
                          ))}
                        </select>
                      ) : (
                        <span className="font-medium text-slate-700">{ROLE_LABELS[user.role] || user.role}</span>
                      )
                    )}
                  </td>
                  <td className="px-6 py-4">
                    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${(
                      tab === 'pending'
                        ? defaultsToInterviewAccess(approveRole[user.id] || 'recruiter')
                        : user.can_interview
                    ) ? 'bg-blue-50 text-blue-700' : 'bg-slate-100 text-slate-500'}`}>
                      {(
                        tab === 'pending'
                          ? defaultsToInterviewAccess(approveRole[user.id] || 'recruiter')
                          : user.can_interview
                      ) ? 'Enabled' : 'Disabled'}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-xs text-slate-500">
                    {new Date(user.created_at).toLocaleDateString()}
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex items-center justify-end gap-2">
                      {tab === 'pending' && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleApprove(user.id)}
                            className="app-button px-3 py-1.5 text-xs"
                            disabled={submitting}
                          >
                            <span className="material-symbols-outlined text-sm" aria-hidden="true">check</span>
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => requestDelete(user)}
                            className="app-button-secondary px-3 py-1.5 text-xs text-red-600 hover:bg-red-50 hover:text-red-700"
                            disabled={submitting}
                          >
                            <span className="material-symbols-outlined text-sm" aria-hidden="true">close</span>
                            Reject
                          </button>
                        </>
                      )}

                      {tab === 'active' && user.id !== me?.id && (
                        <>
                          {canSuspend && (
                            <button type="button" onClick={() => requestSuspend(user)} className="text-xs font-semibold text-amber-600 transition-colors hover:text-amber-700 hover:underline">
                              Suspend
                            </button>
                          )}
                          {canDelete && (
                            <button type="button" onClick={() => requestDelete(user)} className="text-xs font-semibold text-red-500 transition-colors hover:text-red-600 hover:underline">
                              Remove
                            </button>
                          )}
                        </>
                      )}

                      {tab === 'suspended' && canDelete && (
                        <button type="button" onClick={() => requestDelete(user)} className="text-xs font-semibold text-red-500 transition-colors hover:text-red-600 hover:underline">
                          Remove
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={confirmAction?.title}
        description={confirmAction?.description}
        confirmLabel={confirmAction?.confirmLabel}
        onCancel={() => setConfirmAction(null)}
        onConfirm={handleConfirmedAction}
        busy={submitting}
      />
    </div>
  )
}
