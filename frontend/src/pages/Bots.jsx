import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api'
import AlertBanner from '../components/AlertBanner'
import ConfirmDialog from '../components/ConfirmDialog'
import Tooltip from '../components/Tooltip'

function Icon({ name, className = '' }) {
  return <span className={`material-symbols-outlined ${className}`}>{name}</span>
}

const TIMEZONES = [
  'Asia/Kolkata',
  'Asia/Dubai',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Europe/London',
  'Europe/Berlin',
  'America/New_York',
  'America/Los_Angeles',
  'UTC',
]

const DEFAULT_FORM = {
  vendor: 'subverse',
  blueprint_id: '',
  agent_name: '',
  agent_id: '',
  job_opening_id: '',
  greeting_prefix: 'Hi {{name}}, this is a call from our recruitment team.',
  use_case: 'recruitment_screening',
  no_of_retries: 1,
  retry_delay_hrs: 0.5,
  start_hour: '09:00',
  end_hour: '20:00',
  timezone: 'Asia/Kolkata',
  call_priority: 3,
  is_default: false,
  mandatory_context_fields: [],
  shortlist_yes_fields: [],
  shortlist_yes_threshold: 0,
}

const DEFAULT_CUSTOM_FIELD = {
  label: '',
}

const DEFAULT_SHORTLIST_FIELD = {
  label: '',
}

function normalizeContextKey(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

function contextItemKey(item) {
  return typeof item === 'string' ? item : normalizeContextKey(item?.key || item?.label)
}

function normalizeShortlistFields(value) {
  const rawValues = Array.isArray(value)
    ? value
    : String(value || '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
  const seen = new Set()
  const normalized = []

  for (const raw of rawValues) {
    const key = normalizeContextKey(raw)
    if (key && !seen.has(key)) {
      seen.add(key)
      normalized.push(key)
    }
  }

  return normalized
}

function shortlistRuleSummary(bot) {
  const fields = normalizeShortlistFields(bot?.shortlist_yes_fields)
  const threshold = Number(bot?.shortlist_yes_threshold || 0)
  if (!fields.length || threshold <= 0) return 'Payload status'
  return `${Math.min(threshold, fields.length)} yes of ${fields.length}`
}

function editableContextField(item, contextFields = []) {
  if (item && typeof item === 'object') {
    const key = contextItemKey(item)
    const mapped = contextFields.find((field) => field.key === item.mappedKey)
    return {
      key,
      label: item.label || key,
      source: item.source || mapped?.source || 'upload',
      mappedKey: item.mappedKey || '',
      manualValue: item.manualValue || '',
      uploadHeaders: item.uploadHeaders || [key],
    }
  }

  const key = contextItemKey(item)
  const known = contextFields.find((field) => field.key === key)
  return {
    key,
    label: known?.label || key,
    source: known?.source || 'upload',
    mappedKey: known?.key || '',
    manualValue: '',
    uploadHeaders: [key],
  }
}

export default function Bots() {
  const [bots, setBots] = useState([])
  const [jobs, setJobs] = useState([])
  const [contextFields, setContextFields] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(DEFAULT_FORM)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [deleteConfirm, setDeleteConfirm] = useState(null)
  const [selected, setSelected] = useState(null)
  const [customField, setCustomField] = useState(DEFAULT_CUSTOM_FIELD)
  const [shortlistField, setShortlistField] = useState(DEFAULT_SHORTLIST_FIELD)
  const [syncing, setSyncing] = useState(false)

  const fetchAll = useCallback(async () => {
    setLoading(true)
    setError('')

    try {
      const [botsData, jobsData, contextFieldData] = await Promise.all([
        api.get('/bots'),
        api.get('/job-openings'),
        api.get('/bots/context-fields'),
      ])
      setBots(Array.isArray(botsData) ? botsData : [])
      setJobs(Array.isArray(jobsData) ? jobsData : [])
      setContextFields(Array.isArray(contextFieldData) ? contextFieldData : [])
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchAll()
  }, [fetchAll])

  function openCreate() {
    setEditing(null)
    setForm(DEFAULT_FORM)
    setCustomField(DEFAULT_CUSTOM_FIELD)
    setShortlistField(DEFAULT_SHORTLIST_FIELD)
    setSaveError('')
    setFeedback('')
    setModalOpen(true)
  }

  function openEdit(bot) {
    setEditing(bot.id)
    setForm({
      vendor: bot.vendor || 'subverse',
      blueprint_id: bot.blueprint_id || '',
      agent_name: bot.agent_name || '',
      agent_id: bot.agent_id || '',
      job_opening_id: bot.job_opening_id || '',
      greeting_prefix: bot.greeting_prefix,
      use_case: bot.use_case,
      no_of_retries: bot.no_of_retries,
      retry_delay_hrs: bot.retry_delay_hrs,
      start_hour: bot.start_hour,
      end_hour: bot.end_hour,
      timezone: bot.timezone,
      call_priority: bot.call_priority,
      is_default: bot.is_default,
      mandatory_context_fields: Array.isArray(bot.mandatory_context_fields) ? bot.mandatory_context_fields : [],
      shortlist_yes_fields: normalizeShortlistFields(bot.shortlist_yes_fields),
      shortlist_yes_threshold: Number(bot.shortlist_yes_threshold || 0),
    })
    setCustomField(DEFAULT_CUSTOM_FIELD)
    setShortlistField(DEFAULT_SHORTLIST_FIELD)
    setSaveError('')
    setFeedback('')
    setModalOpen(true)
  }

  async function handleSave() {
    if (form.vendor === 'subverse' && !form.agent_name.trim()) {
      setSaveError('Add an agent name for the Subverse preset.')
      return
    }
    if (form.vendor === 'subverse' && !form.blueprint_id.trim()) {
      setSaveError('Add a Subverse workflow ID before saving.')
      return
    }
    if (form.vendor === 'bolna' && !form.agent_id.trim()) {
      setSaveError('Add a Bolna agent ID before saving.')
      return
    }
    const missingManual = (form.mandatory_context_fields || [])
      .map((item) => editableContextField(item, contextFields))
      .filter((field) => field.source === 'manual' && !String(field.manualValue || '').trim())
    if (missingManual.length > 0) {
      setSaveError(`Add manual values for: ${missingManual.map((field) => field.label).join(', ')}.`)
      return
    }

    setSaving(true)
    setSaveError('')
    setFeedback('')

    try {
      const shortlistYesFields = normalizeShortlistFields(form.shortlist_yes_fields)
      const shortlistYesThreshold = Math.min(
        Math.max(0, Number(form.shortlist_yes_threshold) || 0),
        shortlistYesFields.length
      )
      const payload = {
        ...form,
        job_opening_id: form.job_opening_id || null,
        no_of_retries: Number(form.no_of_retries),
        retry_delay_hrs: Number(form.retry_delay_hrs),
        call_priority: Number(form.call_priority),
        shortlist_yes_fields: shortlistYesFields,
        shortlist_yes_threshold: shortlistYesThreshold,
      }

      if (editing) {
        await api.patch(`/bots/${editing}`, payload)
      } else {
        await api.post('/bots', payload)
      }

      setModalOpen(false)
      setFeedback(editing ? 'Preset updated successfully.' : 'Preset created successfully.')
      fetchAll()
    } catch (err) {
      setSaveError(err.message)
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(id) {
    try {
      await api.del(`/bots/${id}`)
      setDeleteConfirm(null)
      if (selected?.id === id) setSelected(null)
      setFeedback('Preset deleted successfully.')
      fetchAll()
    } catch (err) {
      setError(err.message)
    }
  }

  async function toggleDefault(bot) {
    try {
      await api.patch(`/bots/${bot.id}`, { is_default: !bot.is_default })
      setFeedback(bot.is_default ? 'Default preset removed.' : 'Default preset updated.')
      fetchAll()
    } catch (err) {
      setError(err.message)
    }
  }

  async function syncVendorBots() {
    setSyncing(true)
    setError('')
    setFeedback('')
    try {
      const result = await api.post('/bots/sync-vendors', {})
      const parts = []
      if (result.subverse) parts.push(`Subverse: ${result.subverse.created} created, ${result.subverse.updated} updated`)
      if (result.bolna) parts.push(`Bolna: ${result.bolna.created} created, ${result.bolna.updated} updated`)
      const errors = [...(result.subverse?.errors || []), ...(result.bolna?.errors || [])]
      setFeedback(parts.join(' | ') || 'Bot sync completed.')
      if (errors.length > 0) setError(errors.join(' '))
      fetchAll()
    } catch (err) {
      setError(err.message)
    } finally {
      setSyncing(false)
    }
  }

  function toggleMandatoryField(key) {
    setForm((current) => {
      const existing = Array.isArray(current.mandatory_context_fields) ? current.mandatory_context_fields : []
      const exists = existing.some((item) => contextItemKey(item) === key)
      return {
        ...current,
        mandatory_context_fields: exists
          ? existing.filter((item) => contextItemKey(item) !== key)
          : [...existing, key],
      }
    })
  }

  function addCustomMandatoryField() {
    const label = customField.label.trim()
    const key = normalizeContextKey(label)
    if (!key) {
      setSaveError('Add a field name before adding it.')
      return
    }

    setForm((current) => {
      const existing = Array.isArray(current.mandatory_context_fields) ? current.mandatory_context_fields : []
      if (existing.some((item) => contextItemKey(item) === key)) {
        return current
      }
      const known = contextFields.find((field) => field.key === key || (field.aliases || []).includes(key))

      return {
        ...current,
        mandatory_context_fields: [
          ...existing,
          {
            key,
            label: known?.label || label,
            source: known?.source || 'upload',
            mappedKey: known?.key || null,
            uploadHeaders: [key],
          },
        ],
      }
    })
    setCustomField(DEFAULT_CUSTOM_FIELD)
    setSaveError('')
  }

  function addShortlistField() {
    const label = shortlistField.label.trim()
    const key = normalizeContextKey(label)
    if (!key) {
      setSaveError('Add a payload field before adding it.')
      return
    }

    setForm((current) => {
      const existing = normalizeShortlistFields(current.shortlist_yes_fields)
      if (existing.includes(key)) return current
      return {
        ...current,
        shortlist_yes_fields: [...existing, key],
        shortlist_yes_threshold: Math.max(Number(current.shortlist_yes_threshold || 0), 1),
      }
    })
    setShortlistField(DEFAULT_SHORTLIST_FIELD)
    setSaveError('')
  }

  function removeShortlistField(key) {
    setForm((current) => {
      const remaining = normalizeShortlistFields(current.shortlist_yes_fields).filter((item) => item !== key)
      return {
        ...current,
        shortlist_yes_fields: remaining,
        shortlist_yes_threshold: Math.min(Number(current.shortlist_yes_threshold || 0), remaining.length),
      }
    })
  }

  function updateShortlistThreshold(value) {
    setForm((current) => {
      const fields = normalizeShortlistFields(current.shortlist_yes_fields)
      const next = Math.min(Math.max(0, Number(value) || 0), fields.length)
      return { ...current, shortlist_yes_threshold: next }
    })
  }

  function updateContextMapping(key, updates) {
    setForm((current) => ({
      ...current,
      mandatory_context_fields: (current.mandatory_context_fields || []).map((item) => {
        const field = editableContextField(item, contextFields)
        if (field.key !== key) return item
        return {
          ...field,
          ...updates,
          uploadHeaders: field.uploadHeaders?.length ? field.uploadHeaders : [field.key],
        }
      }),
    }))
  }

  function handleMappingSourceChange(key, value) {
    if (value === 'upload') {
      updateContextMapping(key, { source: 'upload', mappedKey: '', manualValue: '' })
      return
    }
    if (value === 'manual') {
      updateContextMapping(key, { source: 'manual', mappedKey: '', manualValue: '' })
      return
    }
    const [source, mappedKey] = value.split(':')
    updateContextMapping(key, { source, mappedKey, manualValue: '' })
  }

  async function downloadBotCsv(bot, kind) {
    try {
      setError('')
      const response = await fetch(`/v1/bots/${bot.id}/${kind}.csv`, {
        headers: {
          Authorization: `Bearer ${localStorage.getItem('atats_token') || ''}`,
        },
      })
      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        throw new Error(data.error || 'Could not generate CSV.')
      }
      const blob = await response.blob()
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = kind === 'application-upload-template' ? 'application_upload_template.csv' : 'bot_context_mapping.csv'
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
    } catch (err) {
      setError(err.message)
    }
  }

  const jobLabel = (id) => {
    const job = jobs.find((item) => item.id === id)
    return job ? `${job.profile_code ? `${job.profile_code} – ` : ''}${job.title}` : '—'
  }

  const selectedFormJob = jobs.find((job) => job.id === form.job_opening_id)
  const selectedFormJobFields = selectedFormJob?.context_fields && typeof selectedFormJob.context_fields === 'object'
    ? Object.entries(selectedFormJob.context_fields)
    : []

  // Compute status of mandatory job-sourced fields against the linked job's values
  const JOB_FIELD_LIVE = selectedFormJob ? {
    job_location:     selectedFormJob.location     || null,
    job_title:        selectedFormJob.title        || null,
    job_profile_code: selectedFormJob.profile_code || null,
    job_department:   selectedFormJob.department   || null,
  } : {}

  const editableMandatoryFields = (form.mandatory_context_fields || []).map((item) => editableContextField(item, contextFields))
  const editableShortlistFields = normalizeShortlistFields(form.shortlist_yes_fields)
  const mappingOptions = contextFields.map((field) => ({
    value: `${field.source}:${field.key}`,
    label: field.label,
    source: field.source,
  }))
  const mandatoryJobFieldStatus = editableMandatoryFields
    .map((field) => {
      if (field.source !== 'job') return null
      const mappedKey = field.mappedKey || field.key
      const def = contextFields.find((f) => f.key === mappedKey)
      const current = JOB_FIELD_LIVE[mappedKey] ?? selectedFormJob?.context_fields?.[mappedKey] ?? null
      return { key: field.key, label: `${field.label} -> ${def?.label || mappedKey}`, current_value: current, is_filled: Boolean(current) }
    })
    .filter(Boolean)

  const contextFieldLabel = (item) => {
    const key = contextItemKey(item)
    if (item && typeof item === 'object' && item.label) return item.label
    return contextFields.find((field) => field.key === key)?.label || key
  }

  return (
    <div className="app-page flex min-h-full gap-6">
      <div className="flex-1 space-y-4">
        <div className="app-page-header mb-0">
          <div>
            <h1 className="app-page-title text-2xl">AI Call Presets</h1>
            <p className="app-page-subtitle">Save calling presets so HR can trigger the right workflow quickly.</p>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={syncVendorBots} disabled={syncing} className="app-button-secondary">
              {syncing ? (
                <span className="h-4 w-4 rounded-full border-2 border-primary/30 border-t-primary animate-spin" />
              ) : (
                <Icon name="sync" className="text-sm" />
              )}
              {syncing ? 'Syncing...' : 'Sync Vendors'}
            </button>
            <button type="button" onClick={openCreate} className="app-button">
              <Icon name="add" className="text-sm" />
              Add Preset
            </button>
          </div>
        </div>

        <div className="space-y-3">
          <AlertBanner variant="success" message={feedback} />
          <AlertBanner message={error} />
        </div>

        <div className="overflow-hidden rounded-2xl border border-white/70 bg-surface-container-lowest shadow-signature">
          <div className="grid grid-cols-12 gap-4 bg-surface-container px-6 py-4 text-xs font-bold uppercase tracking-wider text-outline">
            <div className="col-span-3">Preset Name</div>
            <div className="col-span-3">Blueprint / Workflow ID</div>
            <div className="col-span-3">Linked Job</div>
            <div className="col-span-2">Schedule</div>
            <div className="col-span-1" />
          </div>

          {loading ? (
            Array.from({ length: 3 }).map((_, index) => (
              <div key={index} className="grid grid-cols-12 gap-4 border-b border-outline-variant/5 px-6 py-4 items-center animate-pulse">
                <div className="col-span-3"><div className="h-3 w-28 rounded bg-surface-container" /></div>
                <div className="col-span-3"><div className="h-3 w-36 rounded bg-surface-container" /></div>
                <div className="col-span-3"><div className="h-3 w-32 rounded bg-surface-container" /></div>
                <div className="col-span-2"><div className="h-3 w-16 rounded bg-surface-container" /></div>
                <div className="col-span-1" />
              </div>
            ))
          ) : bots.length === 0 ? (
            <div className="py-16 text-center">
              <Icon name="smart_toy" className="mx-auto mb-3 block text-5xl text-slate-200" />
              <p className="mb-1 text-sm text-outline">No presets configured yet.</p>
              <p className="text-xs text-outline/60">Add a preset to enable AI calling from the HR screens.</p>
            </div>
          ) : (
            bots.map((bot) => (
              <div
                key={bot.id}
                onClick={() => setSelected(selected?.id === bot.id ? null : bot)}
                className={`grid cursor-pointer grid-cols-12 items-center gap-4 border-b border-outline-variant/5 px-6 py-4 transition-colors last:border-0 ${
                  selected?.id === bot.id ? 'bg-primary-fixed/20' : 'hover:bg-surface-container-low'
                }`}
              >
                <div className="col-span-3 flex min-w-0 items-center gap-2">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary-fixed/60">
                    <Icon name="smart_toy" className="text-sm text-primary" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="truncate text-sm font-semibold text-on-surface">{bot.agent_name || bot.agent_id}</p>
                      <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase ${bot.vendor === 'bolna' ? 'bg-violet-100 text-violet-700' : 'bg-primary-fixed/60 text-primary'}`}>
                        {bot.vendor || 'subverse'}
                      </span>
                    </div>
                    {bot.is_default && (
                      <span className="rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-600">
                        Default
                      </span>
                    )}
                  </div>
                </div>

                <div className="col-span-3 truncate font-mono text-xs text-outline">
                  {bot.vendor === 'bolna' ? bot.agent_id : bot.blueprint_id}
                </div>

                <div className="col-span-3 truncate text-sm">
                  {bot.job_opening_id ? (
                    <span className="font-medium text-primary">{jobLabel(bot.job_opening_id)}</span>
                  ) : (
                    <span className="text-xs text-outline">All jobs (fallback)</span>
                  )}
                </div>

                <div className="col-span-2 text-xs text-outline">
                  {bot.start_hour} – {bot.end_hour}
                </div>

                <div className="col-span-1 flex justify-end gap-1" onClick={(event) => event.stopPropagation()}>
                  <Tooltip label="Edit preset">
                    <button type="button" aria-label={`Edit ${bot.agent_name || bot.agent_id}`} onClick={() => openEdit(bot)} className="app-icon-button hover:bg-primary-fixed/30 hover:text-primary">
                      <Icon name="edit" className="text-sm" />
                    </button>
                  </Tooltip>
                  <Tooltip label="Delete preset">
                    <button type="button" aria-label={`Delete ${bot.agent_name || bot.agent_id}`} onClick={() => setDeleteConfirm(bot.id)} className="app-icon-button hover:bg-red-50 hover:text-red-600">
                      <Icon name="delete" className="text-sm" />
                    </button>
                  </Tooltip>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {selected && (
        <aside className="w-80 shrink-0 space-y-4">
          <div className="app-panel space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-base font-bold text-on-surface">{selected.agent_name}</h2>
                <p className="mt-0.5 text-xs text-outline">Preset details</p>
              </div>
              <button type="button" aria-label="Close preset details" onClick={() => setSelected(null)} className="app-icon-button h-8 w-8">
                <Icon name="close" className="text-base" />
              </button>
            </div>

            {selected.is_default && (
              <div className="app-alert app-alert-warning">
                <Icon name="star" className="mt-0.5 text-sm" />
                <p>Default preset used when HR does not choose a specific workflow.</p>
              </div>
            )}

            <div className="space-y-3 text-sm">
              <Row label="Workflow ID" value={selected.blueprint_id || selected.agent_id} mono />
              <Row label="Linked Job" value={selected.job_opening_id ? jobLabel(selected.job_opening_id) : 'All jobs'} />
              <Row label="Use Case" value={selected.use_case} />
              <Row label="Retries" value={`${selected.no_of_retries}x, ${selected.retry_delay_hrs}h apart`} />
              <Row label="Calling Hours" value={`${selected.start_hour} – ${selected.end_hour} (${selected.timezone})`} />
              <Row label="Priority" value={selected.call_priority} />
              <Row label="Shortlist Rule" value={shortlistRuleSummary(selected)} />
              <Row
                label="Required Context"
                value={(selected.mandatory_context_fields || []).length
                  ? selected.mandatory_context_fields.map(contextFieldLabel).join(', ')
                  : 'None'}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => downloadBotCsv(selected, 'application-upload-template')} className="app-button-secondary px-3 py-2 text-xs">
                <Icon name="download" className="text-sm" /> Template
              </button>
              <button type="button" onClick={() => downloadBotCsv(selected, 'context-mapping')} className="app-button-secondary px-3 py-2 text-xs">
                <Icon name="schema" className="text-sm" /> Mapping
              </button>
            </div>

            <div>
              <p className="mb-1 text-xs font-semibold text-slate-500">Greeting Prefix</p>
              <p className="rounded-xl bg-surface-container px-3 py-2 text-xs leading-relaxed text-on-surface font-mono">
                {selected.greeting_prefix}
              </p>
            </div>

            <div className="flex gap-2 pt-2">
              <button type="button" onClick={() => openEdit(selected)} className="app-button flex-1 px-3 py-2 text-xs">
                <Icon name="edit" className="text-sm" /> Edit
              </button>
              <button
                type="button"
                onClick={() => toggleDefault(selected)}
                className={`flex items-center gap-1.5 rounded-xl border-2 px-3 py-2 text-xs font-semibold transition-colors ${
                  selected.is_default
                    ? 'border-amber-300 bg-amber-50 text-amber-700'
                    : 'border-slate-200 text-slate-500 hover:border-amber-300 hover:text-amber-600'
                }`}
              >
                <Icon name="star" className="text-sm" />
                {selected.is_default ? 'Unset' : 'Default'}
              </button>
            </div>
          </div>
        </aside>
      )}

      {modalOpen && (
        <div className="app-modal-shell" role="dialog" aria-modal="true" aria-labelledby="bot-modal-title">
          <div className="app-modal-card max-h-[90vh] max-w-lg overflow-y-auto">
            <div className="border-b border-slate-100 p-6">
              <h2 id="bot-modal-title" className="font-headline text-lg font-bold">{editing ? 'Edit Preset' : 'New AI Call Preset'}</h2>
            </div>

            <div className="space-y-5 p-6">
              <div>
                <label className="app-label">Vendor</label>
                <div className="flex gap-1 rounded-xl bg-slate-100 p-1">
                  {[['subverse', 'Subverse'], ['bolna', 'Bolna']].map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setForm((current) => ({ ...current, vendor: value }))}
                      className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition-[background-color,color,box-shadow] duration-150 ${
                        form.vendor === value ? 'bg-white text-primary shadow-sm' : 'text-slate-500 hover:text-slate-700'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {form.vendor === 'subverse' && (
                <>
                  <Field label="Agent Name" value={form.agent_name} onChange={(value) => setForm((current) => ({ ...current, agent_name: value }))} placeholder="e.g. hr_agent_test…" />
                  <Field label="Blueprint / Workflow ID" value={form.blueprint_id} onChange={(value) => setForm((current) => ({ ...current, blueprint_id: value }))} placeholder="Paste the Subverse workflow ID…" mono />
                </>
              )}

              {form.vendor === 'bolna' && (
                <>
                  <Field label="Agent ID (UUID)" value={form.agent_id} onChange={(value) => setForm((current) => ({ ...current, agent_id: value }))} placeholder="e.g. aa5e1aed-4a91-a36e-d…" mono />
                  <Field label="Display Name" value={form.agent_name} onChange={(value) => setForm((current) => ({ ...current, agent_name: value }))} placeholder="e.g. HR Screening – Bolna…" />
                </>
              )}

              <div>
                <label className="app-label">
                  Link to Job Opening <span className="font-normal text-slate-400">(optional)</span>
                </label>
                <select
                  value={form.job_opening_id}
                  onChange={(event) => setForm((current) => ({ ...current, job_opening_id: event.target.value }))}
                  className="app-select"
                >
                  <option value="">All jobs (use as fallback)</option>
                  {jobs.map((job) => (
                    <option key={job.id} value={job.id}>
                      {job.profile_code ? `${job.profile_code} – ` : ''}{job.title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="app-label">Bot Variable Mapping</label>
                <div className="space-y-2">
                  {editableMandatoryFields.length === 0 ? (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-xs text-slate-500">
                      Sync vendors to import bot variables, or add one manually below.
                    </div>
                  ) : (
                    editableMandatoryFields.map((field) => (
                      <div key={field.key} className="rounded-xl border border-slate-200 bg-white p-3">
                        <div className="mb-2 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-slate-800">{field.label}</p>
                            <p className="truncate font-mono text-[11px] text-slate-400">{field.key}</p>
                          </div>
                          <button type="button" aria-label={`Remove ${field.label}`} onClick={() => toggleMandatoryField(field.key)} className="app-icon-button h-7 w-7 hover:bg-red-50 hover:text-red-500">
                            <Icon name="close" className="text-sm" />
                          </button>
                        </div>
                        <select
                          value={field.source === 'manual' ? 'manual' : field.source === 'upload' ? 'upload' : `${field.source}:${field.mappedKey || field.key}`}
                          onChange={(event) => handleMappingSourceChange(field.key, event.target.value)}
                          className="app-select py-2 text-xs"
                        >
                          <option value="upload">Ask during upload / manual application</option>
                          <option value="manual">Fixed manual value</option>
                          <optgroup label="Candidate fields">
                            {mappingOptions.filter((option) => option.source === 'candidate').map((option) => (
                              <option key={option.value} value={option.value}>{option.label}</option>
                            ))}
                          </optgroup>
                          <optgroup label="Job fields">
                            {mappingOptions.filter((option) => option.source === 'job').map((option) => (
                              <option key={option.value} value={option.value}>{option.label}</option>
                            ))}
                          </optgroup>
                        </select>
                        {field.source === 'manual' && (
                          <input
                            value={field.manualValue || ''}
                            onChange={(event) => updateContextMapping(field.key, { manualValue: event.target.value })}
                            placeholder="Value sent to the bot"
                            className="app-input mt-2"
                          />
                        )}
                      </div>
                    ))
                  )}
                </div>

                <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="grid grid-cols-[1fr_auto] gap-2">
                    <input
                      value={customField.label}
                      onChange={(event) => setCustomField((current) => ({ ...current, label: event.target.value }))}
                      placeholder="Add bot variable, e.g. role_location"
                      className="app-input bg-white"
                    />
                    <button type="button" onClick={addCustomMandatoryField} className="app-button-secondary shrink-0 px-3 py-2 text-xs">
                      <Icon name="add" className="text-sm" /> Add
                    </button>
                  </div>
                </div>
              </div>

              <div>
                <label className="app-label">Shortlist Rule</label>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="grid grid-cols-[1fr_auto] gap-2">
                    <input
                      value={shortlistField.label}
                      onChange={(event) => setShortlistField((current) => ({ ...current, label: event.target.value }))}
                      placeholder="Payload field, e.g. salary_fit"
                      className="app-input bg-white font-mono"
                    />
                    <button type="button" onClick={addShortlistField} className="app-button-secondary shrink-0 px-3 py-2 text-xs">
                      <Icon name="add" className="text-sm" /> Add
                    </button>
                  </div>

                  {editableShortlistFields.length > 0 ? (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {editableShortlistFields.map((field) => (
                        <span key={field} className="inline-flex min-w-0 items-center gap-1 rounded-full bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 ring-1 ring-slate-200">
                          <span className="max-w-[180px] truncate font-mono">{field}</span>
                          <button type="button" aria-label={`Remove ${field}`} onClick={() => removeShortlistField(field)} className="text-slate-400 hover:text-red-500">
                            <Icon name="close" className="text-sm" />
                          </button>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-3 text-xs text-slate-500">
                      No yes-count rule. Shortlisting follows the payload status.
                    </p>
                  )}

                  <div className="mt-3 grid grid-cols-[1fr_120px] items-end gap-3">
                    <div>
                      <label className="app-label">Yes Count To Shortlist</label>
                      <input
                        type="number"
                        min={0}
                        max={editableShortlistFields.length}
                        value={form.shortlist_yes_threshold}
                        onChange={(event) => updateShortlistThreshold(event.target.value)}
                        className="app-input bg-white"
                      />
                    </div>
                    <div className="rounded-lg bg-white px-3 py-2 text-center text-xs font-semibold text-slate-500 ring-1 ring-slate-200">
                      {form.shortlist_yes_threshold || 0} / {editableShortlistFields.length}
                    </div>
                  </div>
                </div>
              </div>

              {selectedFormJob && mandatoryJobFieldStatus.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-outline">
                    Job field status — {selectedFormJob.title}
                  </p>
                  <div className="space-y-1.5">
                    {mandatoryJobFieldStatus.map((f) => (
                      <div key={f.key} className="flex items-center gap-2 text-xs">
                        <Icon
                          name={f.is_filled ? 'check_circle' : 'warning'}
                          className={`shrink-0 text-sm ${f.is_filled ? 'text-emerald-500' : 'text-amber-500'}`}
                        />
                        <span className="font-medium text-slate-700">{f.label}</span>
                        <span className={`ml-auto shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          f.is_filled ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                        }`}>
                          {f.current_value || 'Not set'}
                        </span>
                      </div>
                    ))}
                  </div>
                  {mandatoryJobFieldStatus.some((f) => !f.is_filled) && (
                    <p className="mt-2.5 text-[11px] text-amber-600 leading-relaxed">
                      Some required fields are missing on this job. Edit the job opening to set them before uploading candidates.
                    </p>
                  )}
                </div>
              )}

              <div>
                <label className="app-label">
                  Greeting Prefix <span className="font-normal text-slate-400">Use {'{{name}}'} for the candidate name.</span>
                </label>
                <textarea
                  value={form.greeting_prefix}
                  onChange={(event) => setForm((current) => ({ ...current, greeting_prefix: event.target.value }))}
                  rows={2}
                  className="app-textarea resize-none font-mono"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <Field label="Call From" type="time" value={form.start_hour} onChange={(value) => setForm((current) => ({ ...current, start_hour: value }))} />
                <Field label="Call Until" type="time" value={form.end_hour} onChange={(value) => setForm((current) => ({ ...current, end_hour: value }))} />
              </div>

              <div>
                <label className="app-label">Timezone</label>
                <select
                  value={form.timezone}
                  onChange={(event) => setForm((current) => ({ ...current, timezone: event.target.value }))}
                  className="app-select"
                >
                  {TIMEZONES.map((timezone) => (
                    <option key={timezone} value={timezone}>{timezone}</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-4">
                <Field label="Retries" type="number" min={0} max={5} value={form.no_of_retries} onChange={(value) => setForm((current) => ({ ...current, no_of_retries: value }))} />
                <Field label="Retry Delay (hrs)" type="number" min={0.25} step={0.25} value={form.retry_delay_hrs} onChange={(value) => setForm((current) => ({ ...current, retry_delay_hrs: value }))} />
                <Field label="Priority (1–5)" type="number" min={1} max={5} value={form.call_priority} onChange={(value) => setForm((current) => ({ ...current, call_priority: value }))} />
              </div>

              <Field label="Use Case" value={form.use_case} onChange={(value) => setForm((current) => ({ ...current, use_case: value }))} placeholder="recruitment_screening…" />

              <label className="flex cursor-pointer items-center gap-3 select-none">
                <div
                  onClick={() => setForm((current) => ({ ...current, is_default: !current.is_default }))}
                  className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${form.is_default ? 'bg-amber-400' : 'bg-slate-200'}`}
                >
                  <span className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow transition-transform ${form.is_default ? 'translate-x-5' : 'translate-x-1'}`} />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-700">Set as Default</p>
                  <p className="text-xs text-slate-400">Used automatically when no specific preset is selected.</p>
                </div>
              </label>
            </div>

            <div className="mx-6 mb-4">
              <AlertBanner message={saveError} />
            </div>

            <div className="flex justify-end gap-3 border-t border-slate-100 p-6">
              <button type="button" onClick={() => setModalOpen(false)} className="app-button-secondary">
                Cancel
              </button>
              <button type="button" onClick={handleSave} disabled={saving} className="app-button">
                {saving && <span className="h-4 w-4 rounded-full border-2 border-white border-t-transparent animate-spin" />}
                {saving ? 'Saving…' : editing ? 'Save Changes' : 'Add Preset'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteConfirm)}
        title="Delete this preset?"
        description="This permanently removes the preset and cannot be undone."
        confirmLabel="Delete Preset"
        onCancel={() => setDeleteConfirm(null)}
        onConfirm={() => handleDelete(deleteConfirm)}
      />
    </div>
  )
}

function Row({ label, value, mono }) {
  return (
    <div className="flex justify-between gap-2">
      <span className="shrink-0 text-xs text-slate-500">{label}</span>
      <span className={`truncate text-right text-xs text-on-surface ${mono ? 'font-mono' : 'font-medium'}`}>{value}</span>
    </div>
  )
}

function Field({ label, value, onChange, placeholder, type = 'text', min, max, step, mono }) {
  return (
    <div>
      <label className="app-label">{label}</label>
      <input
        type={type}
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className={`app-input ${mono ? 'font-mono' : ''}`}
      />
    </div>
  )
}
