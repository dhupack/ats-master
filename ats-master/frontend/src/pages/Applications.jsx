import { useEffect, useMemo, useRef, useState, useCallback } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../lib/api'
import { getDisplayStageKey, isCouldNotReachStage } from '../lib/stageDisplay'
import { formatCallOutcome } from '../lib/callOutcome'
import { computeHrFinalStatus, HR_STATUS_META, HR_STATUS_OPTIONS } from '../lib/hrScreeningStatus'
import { useAuth } from '../contexts/AuthContext'
import AddApplicationModal from '../components/AddApplicationModal'
import Tooltip from '../components/Tooltip'

function Icon({ name, className = '' }) {
  return <span className={`material-symbols-outlined ${className}`}>{name}</span>
}

const SOURCE_OPTIONS = ['manual', 'linkedin', 'naukri', 'referral', 'website', 'csv', 'strapi', 'other']
const AI_FIELD_OPERATORS = new Set(['eq', 'contains', 'lt', 'gt'])
const SORT_OPTIONS = [
  { value: 'stage_updated_at:desc', label: 'Recently updated' },
  { value: 'last_called_at:desc', label: 'Last called newest' },
  { value: 'last_called_at:asc', label: 'Last called oldest' },
  { value: 'created_at:desc', label: 'Recently added' },
  { value: 'created_at:asc', label: 'Oldest added' },
]
const SORT_VALUES = new Set(SORT_OPTIONS.map((option) => option.value))

const SKIP_REASON_LABEL = {
  archived: 'Archived',
  candidate_missing: 'Candidate missing',
  do_not_call: 'Do not call',
  missing_phone: 'Missing phone',
  ai_attempt_limit_reached: 'AI attempt limit reached',
  call_in_progress: 'Call in progress',
  queue_unavailable: 'Queue unavailable',
}

function triggerFieldKey(field) {
  return field?.mappedKey || field?.mapped_key || field?.key || ''
}

function triggerFieldLabel(field) {
  return field?.label || triggerFieldKey(field).replace(/_/g, ' ') || 'Required field'
}


function StatCard({ label, value, detail, tone = 'text-slate-900', icon }) {
  return (
    <div className="bg-white p-4 rounded-2xl signature-glow">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-widest text-slate-400">{label}</p>
          <p className={`mt-2 text-[28px] font-headline font-extrabold leading-none ${tone}`}>{value}</p>
          {detail && <p className="mt-2 text-[12px] text-slate-500">{detail}</p>}
        </div>
        <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center shrink-0">
          <Icon name={icon} className="text-[20px]" />
        </div>
      </div>
    </div>
  )
}

function ActionButton({ icon, label, onClick, disabled = false, tone = 'secondary' }) {
  const className = tone === 'primary'
    ? 'px-4 py-2 gradient-cta text-white text-[13px] font-semibold rounded-xl flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed'
    : tone === 'accent'
      ? 'px-4 py-2 bg-blue-600 text-white text-[13px] font-semibold rounded-xl flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed'
      : 'px-4 py-2 bg-white border border-slate-200 text-slate-700 text-[13px] font-semibold rounded-xl flex items-center gap-1.5 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed'

  return (
    <button type="button" onClick={onClick} disabled={disabled} className={className}>
      <Icon name={icon} className="text-[18px]" />
      {label}
    </button>
  )
}

function timeAgo(iso) {
  const h = Math.floor((Date.now() - new Date(iso)) / 3600000)
  if (h < 1) return '< 1h ago'
  if (h < 24) return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

function toStartIso(date) {
  return `${date}T00:00:00.000Z`
}

function toEndIso(date) {
  return `${date}T23:59:59.999Z`
}

function parsePage(value) {
  const page = Number.parseInt(value || '1', 10)
  return Number.isFinite(page) && page > 0 ? page : 1
}

function readApplicationListState(searchParams) {
  const aiFieldOperator = searchParams.get('ai_op') || 'eq'
  const sortValue = `${searchParams.get('sort_by') || 'stage_updated_at'}:${searchParams.get('sort_order') || 'desc'}`
  const [sortBy, sortOrder] = (SORT_VALUES.has(sortValue) ? sortValue : 'stage_updated_at:desc').split(':')

  return {
    page: parsePage(searchParams.get('page')),
    filterHrStatus: searchParams.get('hr_status') || '',
    filterResult: searchParams.get('result') || '',
    filterJobId: searchParams.get('job') || '',
    filterSource: searchParams.get('source') || '',
    callFrom: searchParams.get('call_from') || '',
    callTo: searchParams.get('call_to') || '',
    aiFieldKey: searchParams.get('ai_key') || '',
    aiFieldValue: searchParams.get('ai_value') || '',
    aiFieldOperator: AI_FIELD_OPERATORS.has(aiFieldOperator) ? aiFieldOperator : 'eq',
    showArchived: searchParams.get('archived') === '1',
    search: searchParams.get('q') || '',
    sortBy,
    sortOrder,
  }
}

function buildApplicationListSearchParams(state) {
  const params = new URLSearchParams()

  if (state.page > 1) params.set('page', String(state.page))
  if (state.filterJobId) params.set('job', state.filterJobId)
  if (state.filterHrStatus) params.set('hr_status', state.filterHrStatus)
  if (state.filterResult) params.set('result', state.filterResult)
  if (state.filterSource) params.set('source', state.filterSource)
  if (state.search) params.set('q', state.search)
  if (state.callFrom) params.set('call_from', state.callFrom)
  if (state.callTo) params.set('call_to', state.callTo)
  if (state.aiFieldKey) params.set('ai_key', state.aiFieldKey)
  if (state.aiFieldValue) params.set('ai_value', state.aiFieldValue)
  if (state.aiFieldOperator !== 'eq') params.set('ai_op', state.aiFieldOperator)
  if (state.showArchived) params.set('archived', '1')
  if (`${state.sortBy}:${state.sortOrder}` !== 'stage_updated_at:desc') {
    params.set('sort_by', state.sortBy)
    params.set('sort_order', state.sortOrder)
  }

  return params
}

function summarizeBulkResult(result) {
  if (!result) return ''
  return `Targeted ${result.targeted}, eligible ${result.eligible}, queued ${result.queued}.`
}

function summarizeRepairResult(result) {
  if (!result) return ''
  return `Targeted ${result.targeted}, repairable ${result.repairable}, repaired ${result.repaired}.`
}

export default function Applications() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { user } = useAuth()
  const canManageApplications = ['admin', 'recruiter_lead'].includes(user?.role)
  const canBulkCall = ['admin', 'recruiter_lead', 'recruiter'].includes(user?.role)
  const canRepairCalls = ['admin', 'recruiter_lead'].includes(user?.role)
  const [initialListState] = useState(() => readApplicationListState(searchParams))

  const [apps, setApps] = useState([])
  const [jobs, setJobs] = useState([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(initialListState.page)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [summaryMessage, setSummaryMessage] = useState('')

  const [filterHrStatus, setFilterHrStatus] = useState(initialListState.filterHrStatus)
  const [filterResult, setFilterResult] = useState(initialListState.filterResult)
  const [filterJobId, setFilterJobId] = useState(initialListState.filterJobId)
  const [filterSource, setFilterSource] = useState(initialListState.filterSource)
  const [callFrom, setCallFrom] = useState(initialListState.callFrom)
  const [callTo, setCallTo] = useState(initialListState.callTo)
  const [aiFieldKey, setAiFieldKey] = useState(initialListState.aiFieldKey)
  const [aiFieldValue, setAiFieldValue] = useState(initialListState.aiFieldValue)
  const [aiFieldOperator, setAiFieldOperator] = useState(initialListState.aiFieldOperator)
  const [showArchived, setShowArchived] = useState(initialListState.showArchived)
  const [search, setSearch] = useState(initialListState.search)
  const [sortBy, setSortBy] = useState(initialListState.sortBy)
  const [sortOrder, setSortOrder] = useState(initialListState.sortOrder)

  const [selectedIds, setSelectedIds] = useState(new Set())
  const [selectAllFiltered, setSelectAllFiltered] = useState(false)
  const [excludedIds, setExcludedIds] = useState(new Set())
  const [bulkModalOpen, setBulkModalOpen] = useState(false)
  const [bulkPreview, setBulkPreview] = useState(null)
  const [bulkError, setBulkError] = useState('')
  const [bulkLoading, setBulkLoading] = useState(false)
  const [bulkCallMissingFields, setBulkCallMissingFields] = useState([])
  const [bulkCallContextUpdates, setBulkCallContextUpdates] = useState({})
  const [limitModalOpen, setLimitModalOpen] = useState(false)
  const [limitIncrementBy, setLimitIncrementBy] = useState(1)
  const [limitPreview, setLimitPreview] = useState(null)
  const [limitError, setLimitError] = useState('')
  const [limitLoading, setLimitLoading] = useState(false)
  const [repairingStale, setRepairingStale] = useState(false)
  const [csvRepairModalOpen, setCsvRepairModalOpen] = useState(false)
  const [csvRepairFile, setCsvRepairFile] = useState(null)
  const [csvRepairDryRun, setCsvRepairDryRun] = useState(true)
  const [csvRepairOnlyResumeReview, setCsvRepairOnlyResumeReview] = useState(true)
  const [csvRepairLoading, setCsvRepairLoading] = useState(false)
  const [csvRepairError, setCsvRepairError] = useState('')
  const [csvRepairResult, setCsvRepairResult] = useState(null)
  const [bulkRepairModalOpen, setBulkRepairModalOpen] = useState(false)
  const [bulkRepairPreview, setBulkRepairPreview] = useState(null)
  const [bulkRepairError, setBulkRepairError] = useState('')
  const [bulkRepairLoading, setBulkRepairLoading] = useState(false)

  const [bulkContextOpen, setBulkContextOpen] = useState(false)
  const [bulkContextRequirements, setBulkContextRequirements] = useState(null)
  const [bulkContextUpdates, setBulkContextUpdates] = useState({})
  const [bulkContextLoading, setBulkContextLoading] = useState(false)
  const [bulkContextError, setBulkContextError] = useState('')
  const [bulkContextResult, setBulkContextResult] = useState(null)

  const [triggerModal, setTriggerModal] = useState(null)
  const [selectedBotId, setSelectedBotId] = useState('')
  const [bots, setBots] = useState([])
  const [botsLoading, setBotsLoading] = useState(false)
  const [triggerError, setTriggerError] = useState('')
  const [triggerMissingFields, setTriggerMissingFields] = useState([])
  const [triggerContextUpdates, setTriggerContextUpdates] = useState({})
  const [triggering, setTriggering] = useState(false)

  const [showAddModal, setShowAddModal] = useState(false)
  const [openMenuId, setOpenMenuId] = useState(null)
  const [menuPos, setMenuPos] = useState({ top: 0, right: 0 })
  const [confirmDelete, setConfirmDelete] = useState(null)
  const [confirmDeleteCandidate, setConfirmDeleteCandidate] = useState(null) // { appId, candidateId, name }
  const menuRef = useRef(null)
  const selectPageRef = useRef(null)
  const lastSyncedQueryRef = useRef(searchParams.toString())
  const skipNextUrlWriteRef = useRef(false)

  const currentFilters = useMemo(() => {
    return {
      job_opening_id: filterJobId || undefined,
      hr_status: filterHrStatus || undefined,
      screening_result: filterResult || undefined,
      source: filterSource || undefined,
      call_from: callFrom ? toStartIso(callFrom) : undefined,
      call_to: callTo ? toEndIso(callTo) : undefined,
      ai_field_key: aiFieldKey || undefined,
      ai_field_value: aiFieldValue || undefined,
      ai_field_operator: aiFieldOperator || undefined,
      search: search || undefined,
    }
  }, [
    filterJobId,
    filterHrStatus,
    filterResult,
    filterSource,
    callFrom,
    callTo,
    aiFieldKey,
    aiFieldValue,
    aiFieldOperator,
    search,
  ])

  const clearSelection = useCallback(() => {
    setSelectedIds(new Set())
    setExcludedIds(new Set())
    setSelectAllFiltered(false)
  }, [])

  useEffect(() => {
    const queryString = searchParams.toString()
    if (lastSyncedQueryRef.current === queryString) return

    lastSyncedQueryRef.current = queryString
    skipNextUrlWriteRef.current = true

    const nextState = readApplicationListState(searchParams)
    setPage(nextState.page)
    setFilterHrStatus(nextState.filterHrStatus)
    setFilterResult(nextState.filterResult)
    setFilterJobId(nextState.filterJobId)
    setFilterSource(nextState.filterSource)
    setCallFrom(nextState.callFrom)
    setCallTo(nextState.callTo)
    setAiFieldKey(nextState.aiFieldKey)
    setAiFieldValue(nextState.aiFieldValue)
    setAiFieldOperator(nextState.aiFieldOperator)
    setShowArchived(nextState.showArchived)
    setSearch(nextState.search)
    setSortBy(nextState.sortBy)
    setSortOrder(nextState.sortOrder)
    clearSelection()
  }, [clearSelection, searchParams])

  useEffect(() => {
    if (skipNextUrlWriteRef.current) {
      skipNextUrlWriteRef.current = false
      return
    }

    const nextParams = buildApplicationListSearchParams({
      page,
      filterHrStatus,
      filterResult,
      filterJobId,
      filterSource,
      callFrom,
      callTo,
      aiFieldKey,
      aiFieldValue,
      aiFieldOperator,
      showArchived,
      search,
      sortBy,
      sortOrder,
    })
    const nextQueryString = nextParams.toString()

    if (nextQueryString !== searchParams.toString()) {
      lastSyncedQueryRef.current = nextQueryString
      setSearchParams(nextParams, { replace: true })
    }
  }, [
    aiFieldKey,
    aiFieldOperator,
    aiFieldValue,
    filterJobId,
    filterResult,
    filterSource,
    filterHrStatus,
    page,
    search,
    searchParams,
    setSearchParams,
    showArchived,
    sortBy,
    sortOrder,
    callFrom,
    callTo,
  ])

  const pollingRef = useRef(null)

  const fetchApps = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams({ page, limit: 20, sort_by: sortBy, sort_order: sortOrder })
      if (currentFilters.hr_status) params.set('hr_status', currentFilters.hr_status)
      if (currentFilters.screening_result) params.set('screening_result', currentFilters.screening_result)
      if (currentFilters.job_opening_id) params.set('job_opening_id', currentFilters.job_opening_id)
      if (currentFilters.source) params.set('source', currentFilters.source)
      if (currentFilters.search) params.set('search', currentFilters.search)
      if (currentFilters.call_from) params.set('call_from', currentFilters.call_from)
      if (currentFilters.call_to) params.set('call_to', currentFilters.call_to)
      if (currentFilters.ai_field_key && currentFilters.ai_field_value) {
        params.set('ai_field_key', currentFilters.ai_field_key)
        params.set('ai_field_value', currentFilters.ai_field_value)
        params.set('ai_field_operator', currentFilters.ai_field_operator || 'eq')
      }
      if (showArchived) params.set('show_archived', 'true')

      const res = await api.get(`/applications?${params}`)
      setApps(res.data || [])
      setTotal(res.total || 0)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [page, currentFilters, showArchived, sortBy, sortOrder])

  useEffect(() => {
    fetchApps()
  }, [fetchApps])

  // Auto-refresh every 30 s when any visible application has a call still in flight
  const STALE_LIST_MS = 5 * 60 * 1000
  const { freshInProgressCount, staleCount } = useMemo(() => {
    const now = Date.now()
    let fresh = 0, stale = 0
    apps.forEach((app) => {
      const outcome = String(
        app._latest_call_log?.outcome || app.aggregated_ai_fields?.latest_attempt_outcome || ''
      ).toLowerCase()
      if (!['triggered', 'placed', 'queued', 'ringing'].includes(outcome)) return
      // Prefer actual call timestamp; fall back to stage_updated_at
      const calledAt = app._latest_call_log?.called_at || app.stage_updated_at || app.created_at
      const age = calledAt ? now - new Date(calledAt).getTime() : 0
      if (age > STALE_LIST_MS) stale++
      else fresh++
    })
    return { freshInProgressCount: fresh, staleCount: stale }
  }, [apps])
  const inProgressCount = freshInProgressCount + staleCount

  useEffect(() => {
    if (pollingRef.current) {
      clearInterval(pollingRef.current)
      pollingRef.current = null
    }
    // Only poll for fresh in-progress calls — stale ones have a broken webhook
    if (freshInProgressCount > 0) {
      pollingRef.current = setInterval(fetchApps, 30_000)
    }
    return () => {
      if (pollingRef.current) clearInterval(pollingRef.current)
    }
  }, [freshInProgressCount, fetchApps])

  useEffect(() => {
    api.get('/job-openings')
      .then((data) => setJobs(Array.isArray(data) ? data : []))
      .catch(() => setJobs([]))
  }, [])

  useEffect(() => {
    function handleClick(e) {
      if (menuRef.current && !menuRef.current.contains(e.target)) setOpenMenuId(null)
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [])

  const pageSelectableIds = useMemo(
    () => apps.filter((app) => !app.is_archived).map((app) => app.id),
    [apps]
  )

  function isAppSelected(appId) {
    return selectAllFiltered ? !excludedIds.has(appId) : selectedIds.has(appId)
  }

  const pageSelectedCount = useMemo(
    () => pageSelectableIds.filter((id) => isAppSelected(id)).length,
    [pageSelectableIds, selectedIds, excludedIds, selectAllFiltered]
  )

  const pageAllSelected = pageSelectableIds.length > 0 && pageSelectedCount === pageSelectableIds.length
  const pagePartiallySelected = pageSelectedCount > 0 && !pageAllSelected
  const selectedCount = selectAllFiltered ? Math.max(total - excludedIds.size, 0) : selectedIds.size

  useEffect(() => {
    if (selectPageRef.current) {
      selectPageRef.current.indeterminate = pagePartiallySelected
    }
  }, [pagePartiallySelected])

  function handlePageSelection(checked) {
    const ids = pageSelectableIds
    if (selectAllFiltered) {
      setExcludedIds((prev) => {
        const next = new Set(prev)
        if (checked) ids.forEach((id) => next.delete(id))
        else ids.forEach((id) => next.add(id))
        return next
      })
      return
    }

    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (checked) ids.forEach((id) => next.add(id))
      else ids.forEach((id) => next.delete(id))
      return next
    })
  }

  function toggleAppSelection(appId) {
    if (selectAllFiltered) {
      setExcludedIds((prev) => {
        const next = new Set(prev)
        if (next.has(appId)) next.delete(appId)
        else next.add(appId)
        return next
      })
      return
    }

    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(appId)) next.delete(appId)
      else next.add(appId)
      return next
    })
  }

  function resetAllFilters() {
    setFilterHrStatus('')
    setFilterResult('')
    setFilterJobId('')
    setFilterSource('')
    setCallFrom('')
    setCallTo('')
    setAiFieldKey('')
    setAiFieldValue('')
    setAiFieldOperator('eq')
    setSearch('')
    setShowArchived(false)
    setSortBy('stage_updated_at')
    setSortOrder('desc')
    setPage(1)
    clearSelection()
  }

  function preferredBotId(list, jobDefaultBotId) {
    if (jobDefaultBotId && list.some((bot) => bot.id === jobDefaultBotId)) return jobDefaultBotId
    const def = list.find((bot) => bot.is_default) || list[0]
    return def?.id || ''
  }

  function botOptionLabel(bot) {
    const labels = []
    if (bot.id === triggerModal?.jobDefaultBotId || bot.id === jobs.find((job) => job.id === filterJobId)?.default_bot_config_id) {
      labels.push('job default')
    }
    if (bot.is_default) labels.push('global default')
    return `${bot.agent_name}${labels.length ? ` (${labels.join(', ')})` : ''}`
  }

  async function ensureBotsLoaded(jobDefaultBotId) {
    if (bots.length) {
      setSelectedBotId(preferredBotId(bots, jobDefaultBotId))
      return
    }
    setBotsLoading(true)
    try {
      const data = await api.get('/bots')
      const list = Array.isArray(data) ? data : []
      setBots(list)
      setSelectedBotId(preferredBotId(list, jobDefaultBotId))
    } catch {
      setBots([])
      setSelectedBotId('')
    } finally {
      setBotsLoading(false)
    }
  }

  async function openTriggerModal(appId, appName, jobDefaultBotId) {
    setSummaryMessage('')
    setTriggerError('')
    setTriggerMissingFields([])
    setTriggerContextUpdates({})
    setTriggerModal({ appId, appName, jobDefaultBotId })
    await ensureBotsLoaded(jobDefaultBotId)
  }

  async function triggerCall() {
    setTriggerError('')
    setTriggering(true)
    try {
      if (triggerMissingFields.length > 0) {
        const uploadContext = {}
        const stillMissing = []
        for (const field of triggerMissingFields) {
          const key = triggerFieldKey(field)
          const value = String(triggerContextUpdates[key] || '').trim()
          if (!value) {
            stillMissing.push(triggerFieldLabel(field))
          } else {
            uploadContext[key] = value
          }
        }

        if (stillMissing.length > 0) {
          setTriggerError(`Fill required call fields: ${stillMissing.join(', ')}.`)
          return
        }

        await api.patch(`/applications/${triggerModal.appId}`, { upload_context: uploadContext })
      }

      await api.post(`/applications/${triggerModal.appId}/trigger-call`, {
        bot_config_id: selectedBotId || undefined,
        call_type: 'ai',
      })
      setSummaryMessage('AI call triggered successfully.')
      setTriggerModal(null)
      fetchApps()
    } catch (err) {
      setTriggerError(err.message)
      const missingFields = Array.isArray(err.data?.missing_fields) ? err.data.missing_fields : []
      if (missingFields.length > 0) {
        setTriggerMissingFields(missingFields)
        setTriggerContextUpdates((prev) => {
          const next = { ...prev }
          for (const field of missingFields) {
            const key = triggerFieldKey(field)
            if (key && !(key in next)) next[key] = ''
          }
          return next
        })
      }
    } finally {
      setTriggering(false)
    }
  }

  function buildBulkPayload(dryRun) {
    const payload = {
      bot_config_id: selectedBotId,
      target_mode: selectAllFiltered ? 'filtered' : 'explicit',
      dry_run: dryRun,
    }

    const context_updates = {}
    Object.entries(bulkCallContextUpdates).forEach(([key, value]) => {
      const trimmed = String(value || '').trim()
      if (trimmed) context_updates[key] = trimmed
    })
    if (Object.keys(context_updates).length > 0) payload.context_updates = context_updates

    if (selectAllFiltered) {
      payload.filters = currentFilters
      payload.excluded_application_ids = Array.from(excludedIds)
    } else {
      payload.application_ids = Array.from(selectedIds)
    }

    return payload
  }

  function buildLimitPayload(dryRun) {
    const payload = {
      target_mode: selectAllFiltered ? 'filtered' : 'explicit',
      increment_by: limitIncrementBy,
      dry_run: dryRun,
    }

    if (selectAllFiltered) {
      payload.filters = currentFilters
      payload.excluded_application_ids = Array.from(excludedIds)
    } else {
      payload.application_ids = Array.from(selectedIds)
    }

    return payload
  }

  function buildRepairPayload(dryRun) {
    const payload = {
      target_mode: selectAllFiltered ? 'filtered' : 'explicit',
      dry_run: dryRun,
    }

    if (selectAllFiltered) {
      payload.filters = currentFilters
      payload.excluded_application_ids = Array.from(excludedIds)
    } else {
      payload.application_ids = Array.from(selectedIds)
    }

    return payload
  }

  async function openBulkModal() {
    setBulkError('')
    setBulkPreview(null)
    setBulkCallMissingFields([])
    setBulkCallContextUpdates({})
    setSummaryMessage('')
    const jobDefaultBotId = jobs.find((job) => job.id === filterJobId)?.default_bot_config_id || ''
    await ensureBotsLoaded(jobDefaultBotId)
    setBulkModalOpen(true)
  }

  function openBulkRepairModal() {
    setBulkRepairError('')
    setBulkRepairPreview(null)
    setSummaryMessage('')
    setBulkRepairModalOpen(true)
  }

  function openLimitModal() {
    setLimitIncrementBy(1)
    setLimitPreview(null)
    setLimitError('')
    setSummaryMessage('')
    setLimitModalOpen(true)
  }

  async function previewBulkRun() {
    setBulkError('')
    setBulkLoading(true)
    try {
      const data = await api.post('/calling/bulk-trigger', buildBulkPayload(true))
      setBulkPreview(data)
      const missingFields = Array.isArray(data.missing_context?.fields) ? data.missing_context.fields : []
      setBulkCallMissingFields(missingFields)
      setBulkCallContextUpdates((prev) => {
        const next = { ...prev }
        for (const field of missingFields) {
          const key = triggerFieldKey(field)
          if (key && !(key in next)) next[key] = ''
        }
        return next
      })
    } catch (err) {
      setBulkError(err.message)
    } finally {
      setBulkLoading(false)
    }
  }

  async function triggerBulkRun() {
    setBulkError('')
    if (bulkCallMissingFields.length > 0) {
      const stillMissing = bulkCallMissingFields
        .filter((field) => !String(bulkCallContextUpdates[triggerFieldKey(field)] || '').trim())
      if (stillMissing.length > 0) {
        setBulkError(`Fill required call fields first: ${stillMissing.map(triggerFieldLabel).join(', ')}.`)
        return
      }
    }
    setBulkLoading(true)
    try {
      const data = await api.post('/calling/bulk-trigger', buildBulkPayload(false))
      const missingFields = Array.isArray(data.missing_context?.fields) ? data.missing_context.fields : []
      if ((data.missing_context?.applications || 0) > 0) {
        setBulkPreview(data)
        setBulkCallMissingFields(missingFields)
        setBulkCallContextUpdates((prev) => {
          const next = { ...prev }
          for (const field of missingFields) {
            const key = triggerFieldKey(field)
            if (key && !(key in next)) next[key] = ''
          }
          return next
        })
        setBulkError(`Missing call fields for ${data.missing_context.applications} eligible application${data.missing_context.applications === 1 ? '' : 's'}. Fill them below and run again.`)
        return
      }
      setSummaryMessage(`Bulk AI call queued. ${summarizeBulkResult(data)}`)
      setBulkPreview(data)
      clearSelection()
      setBulkModalOpen(false)
      fetchApps()
    } catch (err) {
      setBulkError(err.message)
    } finally {
      setBulkLoading(false)
    }
  }

  async function previewLimitIncrease() {
    setLimitError('')
    setLimitLoading(true)
    try {
      const data = await api.post('/applications/bulk-ai-limit', buildLimitPayload(true))
      setLimitPreview(data)
    } catch (err) {
      setLimitError(err.message)
    } finally {
      setLimitLoading(false)
    }
  }

  async function applyLimitIncrease() {
    setLimitError('')
    setLimitLoading(true)
    try {
      const data = await api.post('/applications/bulk-ai-limit', buildLimitPayload(false))
      setSummaryMessage(`AI call limit increased for ${data.updated} application${data.updated === 1 ? '' : 's'}.`)
      setLimitPreview(data)
      setLimitModalOpen(false)
      clearSelection()
      fetchApps()
    } catch (err) {
      setLimitError(err.message)
    } finally {
      setLimitLoading(false)
    }
  }

  async function previewBulkRepair() {
    setBulkRepairError('')
    setBulkRepairLoading(true)
    try {
      const data = await api.post('/calling/bulk-auto-repair', buildRepairPayload(true))
      setBulkRepairPreview(data)
    } catch (err) {
      setBulkRepairError(err.message)
    } finally {
      setBulkRepairLoading(false)
    }
  }

  async function applyBulkRepair() {
    setBulkRepairError('')
    setBulkRepairLoading(true)
    try {
      const data = await api.post('/calling/bulk-auto-repair', buildRepairPayload(false))
      setSummaryMessage(`Bulk auto-repair completed. ${summarizeRepairResult(data)}`)
      setBulkRepairPreview(data)
      setBulkRepairModalOpen(false)
      clearSelection()
      fetchApps()
    } catch (err) {
      setBulkRepairError(err.message)
    } finally {
      setBulkRepairLoading(false)
    }
  }

  async function repairAllStale() {
    setRepairingStale(true)
    try {
      // Use target_mode:'filtered' so the backend scans ALL pages matching the
      // current filters — not just the 20 applications visible on this page.
      const data = await api.post('/calling/bulk-auto-repair', {
        target_mode: 'filtered',
        filters: currentFilters,
        excluded_application_ids: [],
        dry_run: false,
      })
      setSummaryMessage(`Repair All completed. ${summarizeRepairResult(data)}`)
      fetchApps()
    } catch (err) {
      setError(err.message)
    } finally {
      setRepairingStale(false)
    }
  }

  function openCsvRepairModal() {
    setCsvRepairFile(null)
    setCsvRepairDryRun(true)
    setCsvRepairOnlyResumeReview(true)
    setCsvRepairError('')
    setCsvRepairResult(null)
    setCsvRepairModalOpen(true)
  }

  async function openBulkContextModal() {
    setBulkContextError('')
    setBulkContextResult(null)
    setBulkContextRequirements(null)
    setBulkContextUpdates({})
    setBulkContextOpen(true)
    setBulkContextLoading(true)
    try {
      const data = await api.get(`/job-openings/${filterJobId}/upload-requirements`)
      setBulkContextRequirements(data)
      const initial = {}
      ;(data.required_fields || [])
        .filter((f) => f.source === 'job')
        .forEach((f) => { initial[f.key] = f.current_value || '' })
      setBulkContextUpdates(initial)
    } catch (err) {
      setBulkContextError(err.message)
    } finally {
      setBulkContextLoading(false)
    }
  }

  async function applyBulkContext() {
    setBulkContextError('')
    const missingRequired = (bulkContextRequirements?.required_fields || [])
      .filter((field) => field.source === 'job' && field.is_required)
      .filter((field) => !String(bulkContextUpdates[field.key] ?? '').trim())
    if (missingRequired.length > 0) {
      setBulkContextError(`Fill required job fields first: ${missingRequired.map((field) => field.label).join(', ')}.`)
      return
    }
    setBulkContextLoading(true)
    try {
      const context_updates = {}
      Object.entries(bulkContextUpdates).forEach(([k, v]) => {
        if (v !== '') context_updates[k] = v
      })
      const data = await api.patch('/applications/bulk-context', {
        job_opening_id: filterJobId,
        context_updates,
      })
      setBulkContextResult(data)
      setSummaryMessage(`Call fields updated for ${data.updated} application${data.updated === 1 ? '' : 's'}.`)
      fetchApps()
    } catch (err) {
      setBulkContextError(err.message)
    } finally {
      setBulkContextLoading(false)
    }
  }

  async function runCsvRepair() {
    if (!csvRepairFile) {
      setCsvRepairError('Please choose a CSV file first.')
      return
    }

    setCsvRepairLoading(true)
    setCsvRepairError('')

    try {
      const formData = new FormData()
      formData.append('file', csvRepairFile)
      formData.append('dry_run', String(csvRepairDryRun))
      formData.append('only_resume_review', String(csvRepairOnlyResumeReview))

      const data = await api.upload('/calling/repair-from-csv', formData)
      setCsvRepairResult(data)

      if (!csvRepairDryRun) {
        setSummaryMessage(
          `CSV repair applied. Updated ${data.summary?.updated || 0} calls and moved ${data.summary?.stage_updates || 0} applications out of resume review.`
        )
        fetchApps()
      }
    } catch (err) {
      setCsvRepairError(err.message)
    } finally {
      setCsvRepairLoading(false)
    }
  }

  async function handleArchive(app) {
    setOpenMenuId(null)
    try {
      await api.patch(`/applications/${app.id}/archive`)
      clearSelection()
      fetchApps()
    } catch (err) {
      setError(err.message)
    }
  }

  async function handleDelete(appId) {
    setConfirmDelete(null)
    try {
      await api.del(`/applications/${appId}`)
      clearSelection()
      fetchApps()
    } catch (err) {
      setError(err.message)
    }
  }

  async function handleDeleteCandidate({ candidateId }) {
    setConfirmDeleteCandidate(null)
    try {
      await api.del(`/candidates/${candidateId}`)
      clearSelection()
      fetchApps()
    } catch (err) {
      setError(err.message)
    }
  }

  async function handleResetAttempts(appId) {
    setOpenMenuId(null)
    try {
      await api.patch(`/applications/${appId}/reset-ai-attempts`)
      fetchApps()
    } catch (err) {
      setError(err.message)
    }
  }

  const getApplicationDisplayStage = (app) => getDisplayStageKey({
    stage: app.current_stage,
    latestAiOutcome: app.aggregated_ai_fields?.latest_attempt_outcome,
    aiCallAttempts: app.ai_call_attempts,
    aiCallAttemptLimit: app.ai_call_attempt_limit,
    aiFields: app.aggregated_ai_fields,
  })
  const needsReviewCount = apps.filter((app) => (
    String(app.aggregated_ai_fields?.latest_attempt_outcome || '').toLowerCase() === 'answered' &&
    getApplicationDisplayStage(app) === 'ai_call'
  )).length
  const couldNotReachCount = apps.filter((app) => isCouldNotReachStage({
    stage: app.current_stage,
    latestAiOutcome: app.aggregated_ai_fields?.latest_attempt_outcome,
    aiCallAttempts: app.ai_call_attempts,
    aiCallAttemptLimit: app.ai_call_attempt_limit,
  })).length
  const selectedScopeLabel = selectedCount > 0
    ? `${selectedCount} selected${selectAllFiltered ? ' across matching filters' : ''}`
    : 'Select applications to unlock bulk actions'
  const stats = [
    { label: 'Matching Applications', value: total, detail: `${apps.length} on this page`, tone: 'text-slate-900', icon: 'description' },
    { label: 'Selected', value: selectedCount, detail: selectAllFiltered ? 'Includes filtered pages' : 'Current selection', tone: 'text-blue-600', icon: 'check_circle' },
    { label: 'Needs Review', value: needsReviewCount, detail: 'Completed calls awaiting decision', tone: 'text-violet-600', icon: 'rate_review' },
    { label: 'Could Not Reach', value: couldNotReachCount, detail: 'Visible on this page', tone: 'text-amber-600', icon: 'phone_disabled' },
  ]

  const hasAnyFilter =
    !!filterHrStatus ||
    !!filterResult ||
    !!filterJobId ||
    !!filterSource ||
    !!search ||
    !!callFrom ||
    !!callTo ||
    !!(aiFieldKey && aiFieldValue) ||
    !!showArchived

  const activeFilterCount = [
    filterHrStatus,
    filterResult,
    filterJobId,
    filterSource,
    search,
    callFrom,
    callTo,
    aiFieldKey && aiFieldValue ? `${aiFieldKey}:${aiFieldOperator}:${aiFieldValue}` : '',
    showArchived ? 'archived' : '',
  ].filter(Boolean).length
  const bulkContextMissingRequiredJobFields = (bulkContextRequirements?.required_fields || [])
    .filter((field) => field.source === 'job' && field.is_required)
    .filter((field) => !String(bulkContextUpdates[field.key] ?? '').trim())

  return (
    <div className="p-6 flex gap-6 min-h-full">
      <aside className="w-72 shrink-0 space-y-4">
        <div className="pt-1">
          <h2 className="font-headline font-bold text-[22px] text-slate-900 tracking-tight">Refine List</h2>
          <p className="text-slate-400 text-[13px] mt-0.5">{loading ? 'Loading filters...' : `${total} matching applications`}</p>
        </div>

        <div className="bg-white p-5 rounded-2xl signature-glow space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-widest text-slate-400">Filters</p>

          <div>
            <label className="block text-[12px] font-medium text-slate-500 mb-1.5">Sort By</label>
            <select
              value={`${sortBy}:${sortOrder}`}
              onChange={(e) => {
                const [nextSortBy, nextSortOrder] = e.target.value.split(':')
                setSortBy(nextSortBy)
                setSortOrder(nextSortOrder)
                setPage(1)
                clearSelection()
              }}
              className="w-full bg-slate-50 border border-slate-200/80 rounded-lg text-[13px] py-2 px-3 pr-8 outline-none"
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[12px] font-medium text-slate-500 mb-1.5">Job Opening</label>
            <select
              value={filterJobId}
              onChange={(e) => { setFilterJobId(e.target.value); setPage(1); clearSelection() }}
              className="w-full bg-slate-50 border border-slate-200/80 rounded-lg text-[13px] py-2 px-3 pr-8 outline-none"
            >
              <option value="">All Jobs</option>
              {jobs.map((job) => (
                <option key={job.id} value={job.id}>
                  {job.title}{job.department ? ` - ${job.department}` : ''}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[12px] font-medium text-slate-500 mb-1.5">AI Screening Status</label>
            <select
              value={filterHrStatus}
              onChange={(e) => { setFilterHrStatus(e.target.value); setPage(1); clearSelection() }}
              className="w-full bg-slate-50 border border-slate-200/80 rounded-lg text-[13px] py-2 px-3 pr-8 outline-none"
            >
              <option value="">All Statuses</option>
              {HR_STATUS_OPTIONS.map((s) => (
                <option key={s} value={s}>{HR_STATUS_META[s].label}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[12px] font-medium text-slate-500 mb-1.5">Screening Result</label>
            <select
              value={filterResult}
              onChange={(e) => { setFilterResult(e.target.value); setPage(1); clearSelection() }}
              className="w-full bg-slate-50 border border-slate-200/80 rounded-lg text-[13px] py-2 px-3 pr-8 outline-none"
            >
              <option value="">All Results</option>
              <option value="shortlisted">Shortlisted</option>
              <option value="rejected">Rejected</option>
              <option value="pending">Pending</option>
            </select>
          </div>

          <div>
            <label className="block text-[12px] font-medium text-slate-500 mb-1.5">Source</label>
            <select
              value={filterSource}
              onChange={(e) => { setFilterSource(e.target.value); setPage(1); clearSelection() }}
              className="w-full bg-slate-50 border border-slate-200/80 rounded-lg text-[13px] py-2 px-3 pr-8 outline-none"
            >
              <option value="">All Sources</option>
              {SOURCE_OPTIONS.map((source) => (
                <option key={source} value={source}>
                  {source}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[12px] font-medium text-slate-500 mb-1.5">Call Trigger From</label>
            <input
              type="date"
              value={callFrom}
              onChange={(e) => { setCallFrom(e.target.value); setPage(1); clearSelection() }}
              className="w-full bg-slate-50 border border-slate-200/80 rounded-lg text-[13px] py-2 px-3 outline-none"
            />
          </div>

          <div>
            <label className="block text-[12px] font-medium text-slate-500 mb-1.5">Call Trigger To</label>
            <input
              type="date"
              value={callTo}
              onChange={(e) => { setCallTo(e.target.value); setPage(1); clearSelection() }}
              className="w-full bg-slate-50 border border-slate-200/80 rounded-lg text-[13px] py-2 px-3 outline-none"
            />
          </div>

          <div>
            <label className="block text-[12px] font-medium text-slate-500 mb-1.5">AI Field Key</label>
            <input
              value={aiFieldKey}
              onChange={(e) => { setAiFieldKey(e.target.value); setPage(1); clearSelection() }}
              placeholder="notice_period"
              className="w-full bg-slate-50 border border-slate-200/80 rounded-lg text-[13px] py-2 px-3 outline-none"
            />
          </div>

          <div>
            <label className="block text-[12px] font-medium text-slate-500 mb-1.5">AI Field Operator</label>
            <select
              value={aiFieldOperator}
              onChange={(e) => { setAiFieldOperator(e.target.value); setPage(1); clearSelection() }}
              className="w-full bg-slate-50 border border-slate-200/80 rounded-lg text-[13px] py-2 px-3 pr-8 outline-none"
            >
              <option value="eq">Equals</option>
              <option value="contains">Contains</option>
              <option value="lt">Less than</option>
              <option value="gt">Greater than</option>
            </select>
          </div>

          <div>
            <label className="block text-[12px] font-medium text-slate-500 mb-1.5">AI Field Value</label>
            <input
              value={aiFieldValue}
              onChange={(e) => { setAiFieldValue(e.target.value); setPage(1); clearSelection() }}
              placeholder="1 Month"
              className="w-full bg-slate-50 border border-slate-200/80 rounded-lg text-[13px] py-2 px-3 outline-none"
            />
          </div>

          {canManageApplications && (
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => { setShowArchived(e.target.checked); setPage(1); clearSelection() }}
                className="rounded accent-blue-600 w-3.5 h-3.5"
              />
              <span className="text-[12.5px] text-slate-600">Show archived</span>
            </label>
          )}

          {hasAnyFilter && (
            <button
              onClick={resetAllFilters}
              className="text-[12px] font-medium text-blue-600 hover:text-blue-700 transition-colors"
            >
              Clear filters
            </button>
          )}
        </div>

      </aside>

      <div className="flex-1 space-y-4 min-w-0">
        <div className="pt-1 space-y-4">
          <div>
            <h2 className="font-headline font-bold text-[22px] text-slate-900 tracking-tight">Applications</h2>
            <p className="text-slate-500 text-[13px] mt-0.5">
              Filter the queue, select applications, and run bulk actions.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
            {stats.map((card) => (
              <StatCard
                key={card.label}
                label={card.label}
                value={card.value}
                detail={card.detail}
                tone={card.tone}
                icon={card.icon}
              />
            ))}
          </div>

          <div className="bg-white rounded-2xl signature-glow p-5 space-y-4">
            <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-widest text-slate-400">Actions</p>
                <h3 className="font-headline font-bold text-[18px] text-slate-900">{selectedScopeLabel}</h3>
              </div>

              <div className="flex flex-wrap gap-2 xl:justify-end">
                <ActionButton icon="add" label="Add Application" onClick={() => setShowAddModal(true)} tone="primary" />
                {canBulkCall && (
                  <ActionButton
                    icon="groups"
                    label="Bulk AI Call"
                    onClick={openBulkModal}
                    disabled={selectedCount === 0}
                    tone="accent"
                  />
                )}
                {canRepairCalls && (
                  <ActionButton
                    icon="build_circle"
                    label="Bulk Auto Repair"
                    onClick={openBulkRepairModal}
                    disabled={selectedCount === 0}
                  />
                )}
                {canManageApplications && (
                  <ActionButton
                    icon="add_circle"
                    label="Increase AI Limit"
                    onClick={openLimitModal}
                    disabled={selectedCount === 0}
                  />
                )}
                {canRepairCalls && (
                  <ActionButton icon="upload_file" label="Repair From CSV" onClick={openCsvRepairModal} />
                )}
                {canBulkCall && filterJobId && (
                  <ActionButton icon="tune" label="Set Call Fields" onClick={openBulkContextModal} />
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_auto] xl:items-center">
              <div className="relative flex-1">
                <Icon name="search" className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-[18px]" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setPage(1); clearSelection() }}
                  placeholder="Search name, email, phone..."
                  className="w-full pl-9 pr-4 py-2.5 bg-slate-50 border border-slate-200/80 rounded-xl text-[13px] signature-glow outline-none placeholder:text-slate-400"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[12px]">
                <span className="px-3 py-1.5 rounded-full bg-slate-100 text-slate-600 font-medium">
                  {total} matching filters
                </span>
                <span className="px-3 py-1.5 rounded-full bg-slate-100 text-slate-600 font-medium">
                  {activeFilterCount} active filter{activeFilterCount === 1 ? '' : 's'}
                </span>
                <span className="px-3 py-1.5 rounded-full bg-blue-50 text-blue-700 font-medium">
                  {selectedScopeLabel}
                </span>
              </div>
            </div>
          </div>
        </div>

        {selectedCount > 0 && (
          <div className="bg-blue-50 border border-blue-100 rounded-2xl px-4 py-3 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="text-[13px] text-blue-800">
              <strong>{selectedCount}</strong> selected {selectAllFiltered ? 'across filtered results' : 'on the current working set'}.
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {!selectAllFiltered && total > selectedIds.size && (
                <button
                  onClick={() => {
                    setSelectAllFiltered(true)
                    setSelectedIds(new Set())
                    setExcludedIds(new Set())
                  }}
                  className="text-[12px] font-semibold text-blue-700 hover:text-blue-800"
                >
                  Select all {total} matching filters
                </button>
              )}
              {canBulkCall && (
                <button onClick={openBulkModal} className="text-[12px] font-semibold text-blue-700 hover:text-blue-800">
                  Bulk AI Call
                </button>
              )}
              {canRepairCalls && (
                <button onClick={openBulkRepairModal} className="text-[12px] font-semibold text-blue-700 hover:text-blue-800">
                  Bulk Auto Repair
                </button>
              )}
              {canManageApplications && (
                <button onClick={openLimitModal} className="text-[12px] font-semibold text-blue-700 hover:text-blue-800">
                  Increase AI Limit
                </button>
              )}
              <button
                onClick={clearSelection}
                className="text-[12px] font-semibold text-blue-700 hover:text-blue-800"
              >
                Clear selection
              </button>
            </div>
          </div>
        )}

        {summaryMessage && (
          <div className="bg-emerald-50 text-emerald-700 text-[13px] px-4 py-3 rounded-xl border border-emerald-100">
            {summaryMessage}
          </div>
        )}

        {error && (
          <div className="bg-red-50 text-red-700 text-[13px] px-4 py-3 rounded-xl border border-red-100">{error}</div>
        )}

        {freshInProgressCount > 0 && (
          <div className="bg-blue-50 border border-blue-100 rounded-xl px-4 py-2.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-[13px] text-blue-800">
              <div className="w-3.5 h-3.5 border-2 border-blue-400 border-t-blue-700 rounded-full animate-spin shrink-0" />
              <span><strong>{freshInProgressCount}</strong> call{freshInProgressCount === 1 ? '' : 's'} in progress — auto-refreshing every 30 s</span>
            </div>
            <button onClick={fetchApps} className="text-[12px] font-semibold text-blue-700 hover:text-blue-900 flex items-center gap-1 shrink-0">
              <Icon name="refresh" className="text-sm" />Refresh now
            </button>
          </div>
        )}
        {staleCount > 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-[13px] text-amber-800">
              <Icon name="warning" className="text-base text-amber-600 shrink-0" />
              <span>
                <strong>{staleCount}</strong> stuck call{staleCount === 1 ? '' : 's'} on this page — webhook did not deliver results.
                {' '}<span className="opacity-70 text-[12px]">Repair All fixes all pages, not just this one.</span>
              </span>
            </div>
            <button
              onClick={repairAllStale}
              disabled={repairingStale}
              className="flex items-center gap-1.5 text-[12px] font-semibold bg-amber-600 hover:bg-amber-700 text-white px-3 py-1.5 rounded-lg disabled:opacity-50 transition-colors shrink-0"
            >
              <Icon name="build_circle" className="text-sm" />
              {repairingStale ? 'Repairing...' : 'Repair All'}
            </button>
          </div>
        )}

        <div className="bg-white rounded-2xl signature-glow overflow-hidden">
          <div className="grid grid-cols-12 gap-3 px-5 py-3 border-b border-slate-100">
            <div className="col-span-1 flex items-center">
              <input
                ref={selectPageRef}
                type="checkbox"
                checked={pageAllSelected}
                disabled={pageSelectableIds.length === 0}
                onChange={(e) => handlePageSelection(e.target.checked)}
                className="rounded accent-blue-600 w-4 h-4"
              />
            </div>
            <div className="col-span-3 text-[11px] font-semibold uppercase tracking-widest text-slate-400">Candidate</div>
            <div className="col-span-3 text-[11px] font-semibold uppercase tracking-widest text-slate-400">Role</div>
            <div className="col-span-2 text-[11px] font-semibold uppercase tracking-widest text-slate-400">Status</div>
            <div className="col-span-1 text-[11px] font-semibold uppercase tracking-widest text-slate-400">AI Calls</div>
            <div className="col-span-1 text-[11px] font-semibold uppercase tracking-widest text-slate-400">
              {sortBy === 'last_called_at' ? 'Last Call' : 'Updated'}
            </div>
            <div className="col-span-1" />
          </div>

          {loading ? (
            Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="grid grid-cols-12 gap-3 px-5 py-3.5 items-center animate-pulse border-b border-slate-50 last:border-0">
                <div className="col-span-1"><div className="w-4 h-4 rounded bg-slate-100" /></div>
                <div className="col-span-3 flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-slate-100 shrink-0" />
                  <div className="space-y-1.5 flex-1">
                    <div className="h-2.5 bg-slate-100 rounded w-24" />
                    <div className="h-2 bg-slate-100 rounded w-32" />
                  </div>
                </div>
                <div className="col-span-3 space-y-1.5">
                  <div className="h-2.5 bg-slate-100 rounded w-28" />
                  <div className="h-2 bg-slate-100 rounded w-16" />
                </div>
                <div className="col-span-2"><div className="h-5 bg-slate-100 rounded-full w-20" /></div>
                <div className="col-span-1"><div className="h-2.5 bg-slate-100 rounded w-6" /></div>
                <div className="col-span-1"><div className="h-2.5 bg-slate-100 rounded w-16" /></div>
                <div className="col-span-1" />
              </div>
            ))
          ) : apps.length === 0 ? (
            <div className="py-16 text-center text-slate-400 text-[13.5px]">No applications found.</div>
          ) : (
            apps.map((app, idx) => (
              <div
                key={app.id}
                onClick={() => navigate(`/applications/${app.id}`)}
                className={`grid grid-cols-12 gap-3 px-5 py-3.5 items-center cursor-pointer transition-colors hover:bg-slate-50/80 group ${app.is_archived ? 'opacity-40' : ''} ${idx < apps.length - 1 ? 'border-b border-slate-100' : ''}`}
              >
                <div className="col-span-1">
                  {!app.is_archived && (
                    <input
                      type="checkbox"
                      checked={isAppSelected(app.id)}
                      onChange={(e) => {
                        e.stopPropagation()
                        toggleAppSelection(app.id)
                      }}
                      onClick={(e) => e.stopPropagation()}
                      className="rounded accent-blue-600 w-4 h-4"
                    />
                  )}
                </div>

                <div className="col-span-3 flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-blue-50 flex items-center justify-center text-[11px] font-bold text-blue-600 shrink-0">
                    {app.candidates?.full_name?.split(' ').map((n) => n[0]).join('').slice(0, 2) || '?'}
                  </div>
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-slate-800 truncate">{app.candidates?.full_name}</p>
                    <p className="text-[12px] text-slate-400 truncate">{app.candidates?.email || app.candidates?.phone}</p>
                  </div>
                </div>

                <div className="col-span-3 min-w-0">
                  <p className="text-[13.5px] font-medium text-slate-700 truncate">{app.job_openings?.title}</p>
                  <p className="text-[12px] text-slate-400 truncate">{app.job_openings?.department}</p>
                </div>

                <div className="col-span-2 space-y-1">
                  {(() => {
                    // Use actual latest call log data (attached by backend) so the badge
                    // matches the filter and the candidate profile page exactly.
                    const latestCL = app._latest_call_log || null
                    const hrStatus = computeHrFinalStatus(
                      app.aggregated_ai_fields || {},
                      latestCL ? [latestCL] : []
                    )
                    const meta = hrStatus?.status ? HR_STATUS_META[hrStatus.status] : null
                    if (!meta) return <span className="text-[11px] text-slate-400">—</span>
                    return (
                      <span className={`inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-[3px] rounded-full ${meta.pill}`}>
                        <span className="material-symbols-outlined" style={{ fontSize: '11px' }}>{meta.icon}</span>
                        {meta.label}
                      </span>
                    )
                  })()}
                </div>
                <div className="col-span-1 min-w-0">
                  <p className="text-[13px] font-semibold text-slate-600 tabular-nums">
                    {app.ai_call_attempts || 0}/{app.ai_call_attempt_limit || 2}
                  </p>
                  {(() => {
                    const latestCL = app._latest_call_log
                    const aiF = app.aggregated_ai_fields || {}
                    // Use actual latest call log for outcome / completion — not aggregated
                    const outcome = String(latestCL?.outcome || aiF.latest_attempt_outcome || '').toLowerCase()
                    const pf = latestCL?.parsed_fields || {}
                    const rawCompleted = pf.Is_Completed ?? pf.is_completed ?? aiF.Is_Completed ?? aiF.is_completed ?? null
                    const isCompletedTrue = ['true', 'yes', 'y', '1'].includes(String(rawCompleted ?? '').toLowerCase())
                    const isCompletedFalse = ['false', 'no', 'n', '0'].includes(String(rawCompleted ?? '').toLowerCase())
                    const isAnswered = outcome === 'answered'
                    if (isAnswered && isCompletedTrue) return (
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-green-600 bg-green-50 px-1.5 py-0.5 rounded-full">
                        <span className="material-symbols-outlined" style={{ fontSize: '10px' }}>task_alt</span>
                        Call Completed
                      </span>
                    )
                    if (isAnswered && isCompletedFalse) return (
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-red-500 bg-red-50 px-1.5 py-0.5 rounded-full">
                        <span className="material-symbols-outlined" style={{ fontSize: '10px' }}>call_end</span>
                        Call Disconnected
                      </span>
                    )
                    return (
                      <p className={`text-[11px] truncate ${formatCallOutcome(outcome).color}`}>
                        {formatCallOutcome(outcome).label}
                      </p>
                    )
                  })()}
                </div>
                <div className="col-span-1 text-[12.5px] text-slate-400">
                  {sortBy === 'last_called_at'
                    ? app.last_called_at ? timeAgo(app.last_called_at) : 'Never'
                    : timeAgo(app.stage_updated_at)}
                </div>

                <div className="col-span-1 flex justify-end gap-0.5 opacity-100 md:opacity-60 md:group-hover:opacity-100 transition-opacity">
                  {!app.is_archived && (
                    <Tooltip label="Trigger AI call">
                      <button
                        onClick={(e) => { e.stopPropagation(); openTriggerModal(app.id, app.candidates?.full_name, app.job_openings?.default_bot_config_id) }}
                        aria-label="Trigger AI call"
                        className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                      >
                        <Icon name="call" className="text-[17px]" />
                      </button>
                    </Tooltip>
                  )}
                  {canManageApplications && (
                    <Tooltip label="More actions">
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          const rect = e.currentTarget.getBoundingClientRect()
                          setMenuPos({ top: rect.bottom + 4, right: window.innerWidth - rect.right })
                          setOpenMenuId(openMenuId === app.id ? null : app.id)
                        }}
                        aria-label="More actions"
                        className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
                      >
                        <Icon name="more_vert" className="text-[17px]" />
                      </button>
                    </Tooltip>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {total > 20 && (
          <div className="flex justify-between items-center">
            <span className="text-[12.5px] text-slate-400">Showing {(page - 1) * 20 + 1}-{Math.min(page * 20, total)} of {total}</span>
            <div className="flex gap-2">
              <button
                disabled={page === 1}
                onClick={() => setPage((p) => p - 1)}
                className="px-3.5 py-1.5 bg-white border border-slate-200 text-[12.5px] font-medium text-slate-600 rounded-lg disabled:opacity-40 hover:bg-slate-50 transition-colors"
              >
                Previous
              </button>
              <button
                disabled={page * 20 >= total}
                onClick={() => setPage((p) => p + 1)}
                className="px-3.5 py-1.5 bg-white border border-slate-200 text-[12.5px] font-medium text-slate-600 rounded-lg disabled:opacity-40 hover:bg-slate-50 transition-colors"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {limitModalOpen && (
        <div className="fixed inset-0 bg-black/20 flex items-center justify-center z-50 backdrop-blur-sm">
          <div className="bg-white rounded-2xl p-7 w-[480px]" style={{ boxShadow: '0 20px 60px rgba(0,0,0,0.12), 0 0 0 1px rgba(0,0,0,0.04)' }}>
            <h3 className="font-headline font-bold text-[18px] text-slate-900 mb-1">Increase AI Call Limit</h3>
            <p className="text-[13.5px] text-slate-500 mb-5">
              Increase the AI retry limit for {selectedCount} selected application{selectedCount === 1 ? '' : 's'}.
            </p>

            <div className="mb-5">
              <label className="block text-[12px] font-medium text-slate-500 mb-1.5">Increase limit by</label>
              <select
                value={limitIncrementBy}
                onChange={(e) => setLimitIncrementBy(Number(e.target.value))}
                className="w-full bg-slate-50 border border-slate-200/80 rounded-xl text-[13px] py-2 px-3 pr-8 outline-none"
              >
                <option value={1}>+1 attempt</option>
                <option value={2}>+2 attempts</option>
                <option value={3}>+3 attempts</option>
              </select>
            </div>

            {limitPreview && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 mb-4 text-[13px] text-slate-700 space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <div><strong>{limitPreview.targeted}</strong> targeted</div>
                  <div><strong>{limitPreview.updated}</strong> updated</div>
                </div>
                {Array.isArray(limitPreview.sample) && limitPreview.sample.length > 0 && (
                  <div>
                    <p className="text-[12px] font-semibold text-slate-500 mb-1">Preview</p>
                    <div className="space-y-1">
                      {limitPreview.sample.map((item) => (
                        <div key={item.id} className="text-[12px] text-slate-600">
                          {item.attempts_made} used, limit {item.from_limit} to {item.to_limit}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {limitError && (
              <div className="bg-red-50 text-red-600 text-[12.5px] font-medium px-3.5 py-2.5 rounded-xl mb-4 border border-red-100">{limitError}</div>
            )}

            <div className="flex gap-2.5 justify-end">
              <button
                onClick={() => setLimitModalOpen(false)}
                className="px-4 py-2 text-[13.5px] font-semibold text-slate-500 hover:bg-slate-100 rounded-xl transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={previewLimitIncrease}
                disabled={limitLoading}
                className="px-4 py-2 bg-slate-100 text-slate-700 text-[13.5px] font-semibold rounded-xl disabled:opacity-50"
              >
                Preview
              </button>
              <button
                onClick={applyLimitIncrease}
                disabled={limitLoading}
                className="px-4 py-2 gradient-cta text-white text-[13.5px] font-semibold rounded-xl disabled:opacity-50 flex items-center gap-2"
              >
                {limitLoading && <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />}
                Apply
              </button>
            </div>
          </div>
        </div>
      )}

      {bulkRepairModalOpen && (
        <div className="fixed inset-0 bg-black/20 flex items-center justify-center z-50 backdrop-blur-sm">
          <div className="bg-white rounded-2xl p-7 w-[520px]" style={{ boxShadow: '0 20px 60px rgba(0,0,0,0.12), 0 0 0 1px rgba(0,0,0,0.04)' }}>
            <h3 className="font-headline font-bold text-[18px] text-slate-900 mb-1">Bulk Auto Repair</h3>
            <p className="text-[13.5px] text-slate-500 mb-5">
              Rebuild AI call state from the latest supported call logs for {selectedCount} selected application{selectedCount === 1 ? '' : 's'}.
            </p>

            <div className="bg-violet-50 border border-violet-100 rounded-xl p-4 mb-4">
              <p className="text-[12px] font-semibold text-violet-700 uppercase tracking-wide">What this does</p>
              <p className="text-[13px] text-violet-800 mt-1">
                Uses the newest Subverse or Bolna AI call log per application to repair stuck stages and recover missing AI fields.
              </p>
            </div>

            {bulkRepairPreview && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 mb-4 text-[13px] text-slate-700 space-y-3">
                <div className="grid grid-cols-3 gap-2">
                  <div><strong>{bulkRepairPreview.targeted}</strong> targeted</div>
                  <div><strong>{bulkRepairPreview.repairable}</strong> repairable</div>
                  <div><strong>{bulkRepairPreview.repaired}</strong> repaired</div>
                </div>

                {bulkRepairPreview.skipped_by_reason && Object.keys(bulkRepairPreview.skipped_by_reason).length > 0 && (
                  <div>
                    <p className="text-[12px] font-semibold text-slate-500 mb-1">Skipped</p>
                    <div className="flex flex-wrap gap-1.5">
                      {Object.entries(bulkRepairPreview.skipped_by_reason).map(([reason, count]) => (
                        <span key={reason} className="text-[11px] px-2 py-1 rounded-full bg-amber-100 text-amber-800">
                          {reason.replace(/_/g, ' ')}: {count}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {Array.isArray(bulkRepairPreview.sample) && bulkRepairPreview.sample.length > 0 && (
                  <div>
                    <p className="text-[12px] font-semibold text-slate-500 mb-1">Sample</p>
                    <div className="space-y-1 max-h-36 overflow-y-auto">
                      {bulkRepairPreview.sample.map((item) => (
                        <div key={item.callLogId} className="text-[12px] text-slate-600">
                          {item.vendor} log for app {item.applicationId.slice(0, 8)}... from {timeAgo(item.calledAt)}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {bulkRepairError && (
              <div className="bg-red-50 text-red-600 text-[12.5px] font-medium px-3.5 py-2.5 rounded-xl mb-4 border border-red-100">
                {bulkRepairError}
              </div>
            )}

            <div className="flex gap-2.5 justify-end">
              <button
                onClick={() => setBulkRepairModalOpen(false)}
                className="px-4 py-2 text-[13.5px] font-semibold text-slate-500 hover:bg-slate-100 rounded-xl transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={previewBulkRepair}
                disabled={bulkRepairLoading}
                className="px-4 py-2 bg-slate-100 text-slate-700 text-[13.5px] font-semibold rounded-xl disabled:opacity-50"
              >
                Preview
              </button>
              <button
                onClick={applyBulkRepair}
                disabled={bulkRepairLoading}
                className="px-4 py-2 gradient-cta text-white text-[13.5px] font-semibold rounded-xl disabled:opacity-50 flex items-center gap-2"
              >
                {bulkRepairLoading && <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />}
                Apply Repair
              </button>
            </div>
          </div>
        </div>
      )}

      {csvRepairModalOpen && (
        <div className="fixed inset-0 bg-black/20 flex items-center justify-center z-50 backdrop-blur-sm">
          <div className="bg-white rounded-2xl p-7 w-[560px]" style={{ boxShadow: '0 20px 60px rgba(0,0,0,0.12), 0 0 0 1px rgba(0,0,0,0.04)' }}>
            <h3 className="font-headline font-bold text-[18px] text-slate-900 mb-1">Repair Call Data From CSV</h3>
            <p className="text-[13.5px] text-slate-500 mb-5">
              Upload a Subverse or Bolna export to backfill missed call logs. This defaults to candidates still in <strong>Resume Review</strong> so we only touch the stuck cases.
            </p>

            <div className="space-y-4">
              <div>
                <label className="block text-[12px] font-medium text-slate-500 mb-1.5">CSV File</label>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(e) => setCsvRepairFile(e.target.files?.[0] || null)}
                  className="block w-full text-[13px] text-slate-600 file:mr-3 file:px-3.5 file:py-2 file:rounded-xl file:border-0 file:bg-slate-100 file:text-slate-700 file:font-semibold"
                />
                {csvRepairFile && (
                  <p className="text-[12px] text-slate-400 mt-1.5">{csvRepairFile.name}</p>
                )}
              </div>

              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={csvRepairDryRun}
                  onChange={(e) => setCsvRepairDryRun(e.target.checked)}
                  className="rounded accent-blue-600 w-4 h-4"
                />
                <span className="text-[13px] text-slate-700">Run preview only</span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={csvRepairOnlyResumeReview}
                  onChange={(e) => setCsvRepairOnlyResumeReview(e.target.checked)}
                  className="rounded accent-blue-600 w-4 h-4"
                />
                <span className="text-[13px] text-slate-700">Limit matching to applications still in Resume Review</span>
              </label>
            </div>

            {csvRepairError && (
              <div className="bg-red-50 text-red-600 text-[12.5px] font-medium px-3.5 py-2.5 rounded-xl mt-4 border border-red-100">
                {csvRepairError}
              </div>
            )}

            {csvRepairResult && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 mt-4 text-[13px] text-slate-700 space-y-3">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <p className="font-semibold text-slate-800">{csvRepairResult.dry_run ? 'Preview complete' : 'Repair applied'}</p>
                  <span className="text-[11px] font-medium text-slate-500">{csvRepairResult.filename}</span>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <div><strong>{csvRepairResult.summary?.phones_in_csv || 0}</strong> phones</div>
                  <div><strong>{csvRepairResult.summary?.matched || 0}</strong> matched</div>
                  <div><strong>{csvRepairResult.summary?.updated || 0}</strong> updated</div>
                  <div><strong>{csvRepairResult.summary?.inserted_call_logs || 0}</strong> new logs</div>
                  <div><strong>{csvRepairResult.summary?.stage_updates || 0}</strong> stage fixes</div>
                </div>
                {csvRepairResult.summary?.skipped && Object.keys(csvRepairResult.summary.skipped).length > 0 && (
                  <div>
                    <p className="text-[12px] font-semibold text-slate-500 mb-1">Skipped</p>
                    <div className="flex flex-wrap gap-1.5">
                      {Object.entries(csvRepairResult.summary.skipped).map(([reason, count]) => (
                        <span key={reason} className="text-[11px] px-2 py-1 rounded-full bg-amber-100 text-amber-800">
                          {reason.replace(/_/g, ' ')}: {count}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {Array.isArray(csvRepairResult.details) && csvRepairResult.details.length > 0 && (
                  <div>
                    <p className="text-[12px] font-semibold text-slate-500 mb-1">Sample rows</p>
                    <div className="space-y-1 max-h-40 overflow-y-auto">
                      {csvRepairResult.details.slice(0, 8).map((row, index) => (
                        <div key={`${row.phone}-${index}`} className="text-[12px] text-slate-600">
                          {row.phone}: {row.status}{row.reason ? ` (${row.reason.replace(/_/g, ' ')})` : ''}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="flex gap-2.5 justify-end mt-6">
              <button
                onClick={() => setCsvRepairModalOpen(false)}
                className="px-4 py-2 text-[13.5px] font-semibold text-slate-500 hover:bg-slate-100 rounded-xl transition-colors"
              >
                Close
              </button>
              <button
                onClick={runCsvRepair}
                disabled={csvRepairLoading}
                className="px-4 py-2 gradient-cta text-white text-[13.5px] font-semibold rounded-xl disabled:opacity-50 flex items-center gap-2"
              >
                {csvRepairLoading && <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />}
                {csvRepairDryRun ? 'Preview CSV' : 'Apply Repair'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showAddModal && (
        <AddApplicationModal
          onClose={() => setShowAddModal(false)}
          onCreated={() => { clearSelection(); fetchApps(); setShowAddModal(false) }}
        />
      )}

      {openMenuId && (
        <div
          ref={menuRef}
          onClick={(e) => e.stopPropagation()}
          style={{ position: 'fixed', top: menuPos.top, right: menuPos.right, zIndex: 50, boxShadow: '0 4px 24px rgba(0,0,0,0.08), 0 0 0 1px rgba(0,0,0,0.05)' }}
          className="bg-white rounded-xl py-1 w-48"
        >
          {(() => {
            const app = apps.find((a) => a.id === openMenuId)
            if (!app) return null
            return (
              <>
                <button
                  onClick={() => handleResetAttempts(app.id)}
                  className="w-full text-left px-3.5 py-2 text-[13px] text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 transition-colors"
                >
                  <Icon name="refresh" className="text-[16px] text-slate-400" />Reset AI attempts
                </button>
                <button
                  onClick={() => { setOpenMenuId(null); handleArchive(app) }}
                  className="w-full text-left px-3.5 py-2 text-[13px] text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 transition-colors"
                >
                  <Icon name={app.is_archived ? 'unarchive' : 'archive'} className="text-[16px] text-slate-400" />
                  {app.is_archived ? 'Unarchive' : 'Archive'}
                </button>
                <div className="border-t border-slate-100 my-1" />
                <button
                  onClick={() => { setOpenMenuId(null); setConfirmDelete(app.id) }}
                  className="w-full text-left px-3.5 py-2 text-[13px] text-red-500 hover:bg-red-50 flex items-center gap-2.5 transition-colors"
                >
                  <Icon name="delete" className="text-[16px]" />Delete application
                </button>
                <button
                  onClick={() => { setOpenMenuId(null); setConfirmDeleteCandidate({ appId: app.id, candidateId: app.candidate_id, name: app.candidates?.full_name || 'this candidate' }) }}
                  className="w-full text-left px-3.5 py-2 text-[13px] text-red-600 hover:bg-red-50 flex items-center gap-2.5 transition-colors font-semibold"
                >
                  <Icon name="person_remove" className="text-[16px]" />Delete candidate profile
                </button>
              </>
            )
          })()}
        </div>
      )}

      {confirmDelete && (
        <div className="fixed inset-0 bg-black/20 flex items-center justify-center z-50 backdrop-blur-sm">
          <div className="bg-white rounded-2xl p-7 w-[360px]" style={{ boxShadow: '0 20px 60px rgba(0,0,0,0.12), 0 0 0 1px rgba(0,0,0,0.04)' }}>
            <h3 className="font-headline font-bold text-[17px] text-slate-900 mb-2">Delete Application?</h3>
            <p className="text-[13.5px] text-slate-500 mb-6 leading-relaxed">This will permanently delete the application and all associated call logs, stage history, and feedback. This cannot be undone.</p>
            <div className="flex gap-2.5 justify-end">
              <button
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 text-[13.5px] font-semibold text-slate-500 hover:bg-slate-100 rounded-xl transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => handleDelete(confirmDelete)}
                className="px-4 py-2 bg-red-500 hover:bg-red-600 text-white text-[13.5px] font-semibold rounded-xl transition-colors"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmDeleteCandidate && (
        <div className="fixed inset-0 bg-black/20 flex items-center justify-center z-50 backdrop-blur-sm">
          <div className="bg-white rounded-2xl p-7 w-[380px]" style={{ boxShadow: '0 20px 60px rgba(0,0,0,0.12), 0 0 0 1px rgba(0,0,0,0.04)' }}>
            <h3 className="font-headline font-bold text-[17px] text-slate-900 mb-2">Delete Candidate Profile?</h3>
            <p className="text-[13.5px] text-slate-500 mb-2 leading-relaxed">
              This will permanently delete <span className="font-semibold text-slate-700">{confirmDeleteCandidate.name}</span> and <span className="font-semibold text-red-600">all their applications, call logs, and history</span> across every job opening.
            </p>
            <p className="text-[12px] text-red-500 font-semibold mb-6">This cannot be undone.</p>
            <div className="flex gap-2.5 justify-end">
              <button
                onClick={() => setConfirmDeleteCandidate(null)}
                className="px-4 py-2 text-[13.5px] font-semibold text-slate-500 hover:bg-slate-100 rounded-xl transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => handleDeleteCandidate(confirmDeleteCandidate)}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-[13.5px] font-semibold rounded-xl transition-colors"
              >
                Delete Profile
              </button>
            </div>
          </div>
        </div>
      )}

      {triggerModal && (
        <div className="fixed inset-0 bg-black/20 flex items-center justify-center z-50 backdrop-blur-sm">
          <div className="bg-white rounded-2xl p-7 w-[440px]" style={{ boxShadow: '0 20px 60px rgba(0,0,0,0.12), 0 0 0 1px rgba(0,0,0,0.04)' }}>
            <h3 className="font-headline font-bold text-[17px] text-slate-900 mb-1">Trigger AI Call</h3>
            <p className="text-[13.5px] text-slate-500 mb-5">Calling <span className="font-semibold text-slate-700">{triggerModal.appName}</span></p>

            <div className="mb-5">
              <label className="block text-[12px] font-medium text-slate-500 mb-1.5">AI Call Preset</label>
              {botsLoading ? (
                <div className="flex items-center gap-2 text-[13px] text-slate-400 py-2">
                  <span className="w-4 h-4 border-2 border-slate-200 border-t-blue-500 rounded-full animate-spin" />
                  Loading presets...
                </div>
              ) : bots.length === 0 ? (
                <div className="bg-amber-50 text-amber-700 text-[12.5px] px-3 py-2.5 rounded-xl border border-amber-100">
                  No presets configured. Ask an admin to add one in <strong>Bot Manager</strong>.
                </div>
              ) : (
                <select
                  value={selectedBotId}
                  onChange={(e) => {
                    setSelectedBotId(e.target.value)
                    setBulkPreview(null)
                    setBulkCallMissingFields([])
                    setBulkCallContextUpdates({})
                    setBulkError('')
                  }}
                  className="w-full bg-slate-50 border border-slate-200/80 rounded-xl text-[13px] py-2 px-3 pr-8 outline-none"
                >
                  {bots.map((b) => (
                    <option key={b.id} value={b.id}>
                      {botOptionLabel(b)}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {triggerError && (
              <div className="bg-red-50 text-red-600 text-[12.5px] font-medium px-3.5 py-2.5 rounded-xl mb-4 border border-red-100">{triggerError}</div>
            )}

            {triggerMissingFields.length > 0 && (
              <div className="mb-5 space-y-3">
                <div className="text-[12px] font-semibold text-slate-600">Missing bot fields</div>
                {triggerMissingFields.map((field) => {
                  const key = triggerFieldKey(field)
                  return (
                    <div key={field.key || key} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                      <div className="flex items-center justify-between gap-3 mb-2">
                        <label className="text-[12px] font-semibold text-slate-700" htmlFor={`trigger-field-${key}`}>
                          {triggerFieldLabel(field)}
                        </label>
                        <span className="text-[10.5px] font-medium text-slate-400">{field.key}</span>
                      </div>
                      <input
                        id={`trigger-field-${key}`}
                        value={triggerContextUpdates[key] || ''}
                        onChange={(e) => setTriggerContextUpdates((prev) => ({ ...prev, [key]: e.target.value }))}
                        placeholder="Enter value for this application"
                        className="w-full bg-white border border-slate-200 rounded-lg text-[13px] px-3 py-2 outline-none focus:border-blue-300 focus:ring-2 focus:ring-blue-100"
                      />
                    </div>
                  )
                })}
              </div>
            )}

            <div className="flex gap-2.5 justify-end">
              <button
                onClick={() => setTriggerModal(null)}
                className="px-4 py-2 text-[13.5px] font-semibold text-slate-500 hover:bg-slate-100 rounded-xl transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={triggerCall}
                disabled={triggering || bots.length === 0}
                className="px-4 py-2 gradient-cta text-white text-[13.5px] font-semibold rounded-xl disabled:opacity-50 flex items-center gap-2 transition-[background-color,box-shadow,transform,opacity] duration-150"
              >
                {triggering && <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />}
                {triggering ? 'Calling...' : triggerMissingFields.length > 0 ? 'Save Fields & Call' : 'Trigger Call'}
              </button>
            </div>
          </div>
        </div>
      )}

      {bulkContextOpen && (
        <div className="fixed inset-0 bg-black/20 flex items-center justify-center z-50 backdrop-blur-sm">
          <div className="bg-white rounded-2xl p-7 w-[540px] max-h-[90vh] overflow-y-auto" style={{ boxShadow: '0 20px 60px rgba(0,0,0,0.12), 0 0 0 1px rgba(0,0,0,0.04)' }}>
            <h3 className="font-headline font-bold text-[18px] text-slate-900 mb-1">Set Call Fields</h3>
            <p className="text-[13.5px] text-slate-500 mb-5">
              Override bot context fields for all applications in this job opening. Values saved here will be passed to the AI caller on next run.
            </p>

            {bulkContextLoading && !bulkContextRequirements && (
              <div className="flex items-center gap-2 text-[13px] text-slate-400 py-6 justify-center">
                <span className="w-4 h-4 border-2 border-slate-200 border-t-blue-500 rounded-full animate-spin" />
                Loading field requirements...
              </div>
            )}

            {bulkContextRequirements && (
              <>
                {bulkContextRequirements.template_bot_name && (
                  <div className="bg-blue-50 border border-blue-100 rounded-xl px-4 py-3 mb-5 text-[13px] text-blue-700">
                    <strong>Bot:</strong> {bulkContextRequirements.template_bot_name}
                  </div>
                )}

                <div className="space-y-4 mb-5">
                  {(bulkContextRequirements.required_fields || [])
                    .filter((f) => f.source === 'job')
                    .map((f) => (
                      <div key={f.key}>
                        <label className="flex items-center gap-1.5 text-[12px] font-medium text-slate-600 mb-1.5">
                          {f.is_required && (
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                          )}
                          {f.label}
                          {f.is_required && (
                            <span className="text-[10px] font-semibold text-amber-600 uppercase tracking-wide ml-1">Required</span>
                          )}
                        </label>
                        <input
                          type="text"
                          value={bulkContextUpdates[f.key] ?? ''}
                          onChange={(e) => setBulkContextUpdates((prev) => ({ ...prev, [f.key]: e.target.value }))}
                          placeholder={f.current_value ? `Current: ${f.current_value}` : 'Enter value...'}
                          className="w-full bg-slate-50 border border-slate-200/80 rounded-xl text-[13px] py-2 px-3 outline-none focus:border-blue-300 focus:ring-2 focus:ring-blue-50 transition-all"
                        />
                        {f.current_value && (
                          <p className="text-[11.5px] text-slate-400 mt-1">
                            Job default: <span className="font-medium text-slate-500">{f.current_value}</span>
                          </p>
                        )}
                      </div>
                    ))}
                </div>

                {(bulkContextRequirements.required_fields || []).filter((f) => f.source === 'candidate').length > 0 && (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 mb-5">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 mb-2">Candidate fields</p>
                    <div className="flex flex-wrap gap-1.5">
                      {(bulkContextRequirements.required_fields || [])
                        .filter((f) => f.source === 'candidate')
                        .map((f) => (
                          <span key={f.key} className={`text-[11px] px-2.5 py-1 rounded-full font-medium ${f.is_required ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-500'}`}>
                            {f.label}
                          </span>
                        ))}
                    </div>
                    <p className="mt-2 text-[11.5px] text-slate-500">
                      Required candidate fields are enforced when adding a single application or uploading CSV rows.
                    </p>
                  </div>
                )}
              </>
            )}

            {bulkContextMissingRequiredJobFields.length > 0 && (
              <div className="bg-amber-50 text-amber-700 text-[12.5px] font-medium px-3.5 py-2.5 rounded-xl mb-4 border border-amber-100">
                Fill required job fields first: {bulkContextMissingRequiredJobFields.map((field) => field.label).join(', ')}.
              </div>
            )}

            {bulkContextResult && (
              <div className="bg-emerald-50 border border-emerald-100 rounded-xl px-4 py-3 mb-4 text-[13px] text-emerald-700">
                Updated <strong>{bulkContextResult.updated}</strong> application{bulkContextResult.updated === 1 ? '' : 's'} successfully.
              </div>
            )}

            {bulkContextError && (
              <div className="bg-red-50 text-red-600 text-[12.5px] font-medium px-3.5 py-2.5 rounded-xl mb-4 border border-red-100">{bulkContextError}</div>
            )}

            <div className="flex gap-2.5 justify-end">
              <button
                onClick={() => setBulkContextOpen(false)}
                className="px-4 py-2 text-[13.5px] font-semibold text-slate-500 hover:bg-slate-100 rounded-xl transition-colors"
              >
                {bulkContextResult ? 'Close' : 'Cancel'}
              </button>
              {!bulkContextResult && (
                <button
                  onClick={applyBulkContext}
                  disabled={bulkContextLoading || !bulkContextRequirements || bulkContextMissingRequiredJobFields.length > 0}
                  className="px-4 py-2 gradient-cta text-white text-[13.5px] font-semibold rounded-xl disabled:opacity-50 flex items-center gap-2"
                >
                  {bulkContextLoading && <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />}
                  Apply to All {total} Applications
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {bulkModalOpen && (
        <div className="fixed inset-0 bg-black/20 flex items-center justify-center z-50 backdrop-blur-sm">
          <div className="bg-white rounded-2xl p-7 w-[560px] max-h-[90vh] overflow-y-auto" style={{ boxShadow: '0 20px 60px rgba(0,0,0,0.12), 0 0 0 1px rgba(0,0,0,0.04)' }}>
            <h3 className="font-headline font-bold text-[18px] text-slate-900 mb-1">Bulk AI Call</h3>
            <p className="text-[13.5px] text-slate-500 mb-5">
              {selectedCount} application{selectedCount !== 1 ? 's' : ''} selected
              {selectAllFiltered ? ' across all filtered pages' : ''}
            </p>

            <div className="mb-5">
              <label className="block text-[12px] font-medium text-slate-500 mb-1.5">AI Call Preset</label>
              {botsLoading ? (
                <div className="flex items-center gap-2 text-[13px] text-slate-400 py-2">
                  <span className="w-4 h-4 border-2 border-slate-200 border-t-blue-500 rounded-full animate-spin" />
                  Loading presets...
                </div>
              ) : bots.length === 0 ? (
                <div className="bg-amber-50 text-amber-700 text-[12.5px] px-3 py-2.5 rounded-xl border border-amber-100">
                  No presets configured. Ask an admin to add one in <strong>Bot Manager</strong>.
                </div>
              ) : (
                <select
                  value={selectedBotId}
                  onChange={(e) => setSelectedBotId(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200/80 rounded-xl text-[13px] py-2 px-3 pr-8 outline-none"
                >
                  {bots.map((b) => (
                    <option key={b.id} value={b.id}>
                      {botOptionLabel(b)}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {bulkPreview && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 mb-4 text-[13px] text-slate-700 space-y-2">
                <div className="grid grid-cols-3 gap-2">
                  <div><strong>{bulkPreview.targeted}</strong> targeted</div>
                  <div><strong>{bulkPreview.eligible}</strong> eligible</div>
                  <div><strong>{bulkPreview.queued}</strong> queued</div>
                </div>
                {bulkPreview.skipped_by_reason && Object.keys(bulkPreview.skipped_by_reason).length > 0 && (
                  <div className="pt-1">
                    <p className="text-[12px] font-semibold text-slate-500 mb-1">Skipped</p>
                    <div className="flex flex-wrap gap-1.5">
                      {Object.entries(bulkPreview.skipped_by_reason).map(([reason, count]) => (
                        <span key={reason} className="text-[11px] px-2 py-1 rounded-full bg-amber-100 text-amber-800">
                          {SKIP_REASON_LABEL[reason] || reason}: {count}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {bulkCallMissingFields.length > 0 && (
              <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
                <div className="flex items-start justify-between gap-3 mb-3">
                  <div>
                    <p className="text-[12.5px] font-semibold text-amber-900">Required bot fields missing</p>
                    <p className="text-[12px] text-amber-700 mt-0.5">
                      Values entered here will be saved on the selected applications before calls are queued.
                    </p>
                  </div>
                  {bulkPreview?.missing_context?.applications > 0 && (
                    <span className="text-[11px] font-semibold text-amber-800 bg-white/70 rounded-full px-2 py-1">
                      {bulkPreview.missing_context.applications} app{bulkPreview.missing_context.applications === 1 ? '' : 's'}
                    </span>
                  )}
                </div>
                <div className="space-y-3">
                  {bulkCallMissingFields.map((field) => {
                    const key = triggerFieldKey(field)
                    return (
                      <div key={field.key || key}>
                        <div className="flex items-center justify-between gap-3 mb-1.5">
                          <label className="text-[12px] font-semibold text-slate-700" htmlFor={`bulk-call-field-${key}`}>
                            {triggerFieldLabel(field)}
                          </label>
                          <span className="text-[10.5px] font-medium text-slate-500">
                            missing in {field.count} app{field.count === 1 ? '' : 's'}
                          </span>
                        </div>
                        <input
                          id={`bulk-call-field-${key}`}
                          value={bulkCallContextUpdates[key] || ''}
                          onChange={(e) => setBulkCallContextUpdates((prev) => ({ ...prev, [key]: e.target.value }))}
                          placeholder="Apply this value to missing selected applications"
                          className="w-full bg-white border border-amber-200 rounded-lg text-[13px] px-3 py-2 outline-none focus:border-blue-300 focus:ring-2 focus:ring-blue-100"
                        />
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {bulkError && (
              <div className="bg-red-50 text-red-600 text-[12.5px] font-medium px-3.5 py-2.5 rounded-xl mb-4 border border-red-100">{bulkError}</div>
            )}

            <div className="flex gap-2.5 justify-end">
              <button
                onClick={() => setBulkModalOpen(false)}
                className="px-4 py-2 text-[13.5px] font-semibold text-slate-500 hover:bg-slate-100 rounded-xl transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={previewBulkRun}
                disabled={bulkLoading || bots.length === 0}
                className="px-4 py-2 bg-slate-100 text-slate-700 text-[13.5px] font-semibold rounded-xl disabled:opacity-50"
              >
                Preview
              </button>
              <button
                onClick={triggerBulkRun}
                disabled={bulkLoading || bots.length === 0}
                className="px-4 py-2 gradient-cta text-white text-[13.5px] font-semibold rounded-xl disabled:opacity-50 flex items-center gap-2"
              >
                {bulkLoading && <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />}
                {bulkCallMissingFields.length > 0 ? 'Save Fields & Trigger' : 'Trigger Calls'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
