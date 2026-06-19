import { useState } from 'react'
import { api } from '../lib/api'
import AlertBanner from './AlertBanner'

export default function CreateTicketModal({ onClose, onCreated }) {
  const [form, setForm] = useState({
    title: '',
    description: '',
    priority: 'medium',
    category: 'general',
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setSaving(true)

    try {
      const ticket = await api.post('/support-tickets', form)
      onCreated?.(ticket)
      onClose()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="app-modal-shell" role="dialog" aria-modal="true" aria-labelledby="create-ticket-title">
      <div className="app-modal-card max-w-md">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 pb-4 pt-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10">
              <span className="material-symbols-outlined text-base text-primary" aria-hidden="true">confirmation_number</span>
            </div>
            <div>
              <h2 id="create-ticket-title" className="font-headline text-lg font-bold text-slate-900">New Support Ticket</h2>
              <p className="mt-0.5 text-sm text-slate-500">Share the issue clearly so the team can respond faster.</p>
            </div>
          </div>
          <button type="button" aria-label="Close support ticket form" onClick={onClose} className="app-icon-button">
            <span className="material-symbols-outlined" aria-hidden="true">close</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          <div>
            <label htmlFor="ticket-title" className="app-label">Title</label>
            <input
              id="ticket-title"
              required
              name="title"
              type="text"
              value={form.title}
              onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
              placeholder="Briefly describe the issue…"
              className="app-input"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="ticket-category" className="app-label">Category</label>
              <select
                id="ticket-category"
                name="category"
                value={form.category}
                onChange={(event) => setForm((current) => ({ ...current, category: event.target.value }))}
                className="app-select"
              >
                <option value="general">General</option>
                <option value="bug">Bug / Error</option>
                <option value="access">Access / Permissions</option>
                <option value="data">Data Issue</option>
                <option value="ai_call">AI Call Issue</option>
              </select>
            </div>
            <div>
              <label htmlFor="ticket-priority" className="app-label">Priority</label>
              <select
                id="ticket-priority"
                name="priority"
                value={form.priority}
                onChange={(event) => setForm((current) => ({ ...current, priority: event.target.value }))}
                className="app-select"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="ticket-description" className="app-label">Description</label>
            <textarea
              id="ticket-description"
              name="description"
              rows={4}
              value={form.description}
              onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
              placeholder="Include steps to reproduce, expected behavior, and any context that helps…"
              className="app-textarea resize-none"
            />
          </div>

          <AlertBanner message={error} />

          <div className="flex gap-3 pt-1">
            <button type="button" onClick={onClose} className="app-button-secondary flex-1">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="app-button flex-1">
              {saving && <span className="h-4 w-4 rounded-full border-2 border-white border-t-transparent animate-spin" />}
              {saving ? 'Submitting…' : 'Submit Ticket'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
