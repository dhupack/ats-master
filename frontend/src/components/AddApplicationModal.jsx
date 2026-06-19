import { useState, useEffect } from 'react'
import { api } from '../lib/api'

function Icon({ name, className = '' }) {
  return <span className={`material-symbols-outlined ${className}`}>{name}</span>
}

const SOURCES = ['manual', 'linkedin', 'naukri', 'referral', 'website', 'csv', 'other']
const BASE_CSV_HEADERS = ['full_name', 'phone']
const IMPLICIT_CSV_FIELD_KEYS = new Set(['candidate_name', 'candidate_phone', 'candidate_source'])
const NOTICE_PERIOD_OPTIONS = ['Immediate', '15 Days', '1 Month', '2 Months', '3 Months', 'N.A.']

function validatePhone(phone) {
  return /^\+91[6-9]\d{9}$/.test(phone.replace(/\s/g, ''))
}

function normalisePhone(phone) {
  let p = phone.replace(/\s/g, '')
  if (p.startsWith('091')) p = '+91' + p.slice(3)
  else if (p.startsWith('0') && p.length === 11) p = '+91' + p.slice(1)
  else if (/^[6-9]\d{9}$/.test(p)) p = '+91' + p
  else if (p.startsWith('91') && p.length === 12) p = '+' + p
  return p
}

function buildSampleCsv(extraHeaders = []) {
  const headers = [...new Set([...BASE_CSV_HEADERS, ...extraHeaders])]
  const rows = [
    { full_name: 'Amit Sharma', phone: '+919876543210', email: 'amit@example.com', source: 'Naukri_Jobs' },
    { full_name: 'Priya Verma', phone: '+918765432109', email: 'priya@example.com', source: 'LinkedIn' },
    { full_name: 'Rahul Singh', phone: '+917654321098', email: 'rahul@example.com', source: 'Referral' },
  ]
  return [headers, ...rows.map((row) => headers.map((header) => row[header] || ''))]
    .map((r) => r.map((v) => (v.includes(',') ? `"${v}"` : v)).join(','))
    .join('\n')
}

function requiresCsvColumn(field) {
  return ['candidate', 'upload'].includes(field.source) && field.is_required && !IMPLICIT_CSV_FIELD_KEYS.has(field.key)
}

export default function AddApplicationModal({ onClose, onCreated }) {
  const [jobs, setJobs] = useState([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const [candidate, setCandidate] = useState({
    full_name: '',
    email: '',
    phone: '',
    source: 'manual',
    location: '',
    notice_period: '',
    resume_url: '',
  })
  const [phoneError, setPhoneError] = useState('')
  const [jobId, setJobId] = useState('')
  const [csvFile, setCsvFile] = useState(null)
  const [mode, setMode] = useState('single')
  const [csvResult, setCsvResult] = useState(null)
  const [singleUploadContext, setSingleUploadContext] = useState({})
  const [csvDefaults, setCsvDefaults] = useState({})

  // Call-field requirements for the selected job.
  const [requirements, setRequirements] = useState(null)
  const [requirementsLoading, setRequirementsLoading] = useState(false)

  useEffect(() => {
    api.get('/job-openings?status=open').then(data => setJobs(data || [])).catch(() => {})
  }, [])

  useEffect(() => {
    setSingleUploadContext({})
    setCsvDefaults({})
    if (!jobId) { setRequirements(null); return }
    setRequirementsLoading(true)
    api.get(`/job-openings/${jobId}/upload-requirements`)
      .then((data) => setRequirements(data))
      .catch(() => setRequirements(null))
      .finally(() => setRequirementsLoading(false))
  }, [jobId])

  function handlePhoneChange(val) {
    const normalised = normalisePhone(val)
    setCandidate(c => ({ ...c, phone: normalised }))
    setPhoneError(val && !validatePhone(normalised) ? 'Enter a valid +91 mobile number (10 digits)' : '')
  }

  async function handleSingle(e) {
    e.preventDefault()
    if (!jobId) { setError('Please select a job opening'); return }
    if (!candidate.phone) { setError('Phone number is required'); return }
    if (!validatePhone(candidate.phone)) { setError('Enter a valid +91 mobile number'); return }
    setSaving(true)
    setError('')
    try {
      let cand
      const candidatePayload = {
        ...candidate,
        email: candidate.email || null,
        location: candidate.location || null,
        notice_period: candidate.notice_period || null,
        resume_url: candidate.resume_url || null,
      }
      try {
        cand = await api.post('/candidates', candidatePayload)
      } catch (err) {
        if (err.message.includes('already exists')) {
          const search = candidate.email || candidate.phone
          const res = await api.get(`/candidates?search=${encodeURIComponent(search)}&limit=5`)
          cand = res.data?.find(c => c.phone === candidate.phone || (candidate.email && c.email === candidate.email))
          if (!cand) throw new Error('Candidate exists but could not be fetched')
          const candidateUpdates = {}
          ;['location', 'notice_period', 'resume_url'].forEach((key) => {
            if (!cand[key] && candidatePayload[key]) candidateUpdates[key] = candidatePayload[key]
          })
          if (Object.keys(candidateUpdates).length > 0) {
            cand = await api.patch(`/candidates/${cand.id}`, candidateUpdates)
          }
        } else {
          throw err
        }
      }
      await api.post('/applications', {
        candidate_id: cand.id,
        job_opening_id: jobId,
        upload_context: singleUploadContext,
      })
      onCreated()
      onClose()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  async function handleCsv(e) {
    e.preventDefault()
    if (!csvFile) { setError('Please select a CSV file'); return }
    if (!jobId) { setError('Please select a job opening'); return }
    setSaving(true)
    setError('')
    setCsvResult(null)
    try {
      const formData = new FormData()
      formData.append('file', csvFile)
      formData.append('job_opening_id', jobId)
      const filledDefaults = Object.fromEntries(
        Object.entries(csvDefaults).filter(([, value]) => String(value || '').trim())
      )
      if (Object.keys(filledDefaults).length > 0) {
        formData.append('csv_defaults', JSON.stringify(filledDefaults))
      }
      const token = localStorage.getItem('atats_token') || ''
      const res = await fetch('/v1/candidates/bulk', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Upload failed')
      setCsvResult(data)
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  function downloadSample() {
    const csvFields = (requirements?.required_fields || []).filter(requiresCsvColumn)
    const extraHeaders = csvFields.flatMap((f) => f.upload_headers?.slice(0, 1) || [])
    const csv = buildSampleCsv([...new Set(extraHeaders)])
    const blob = new Blob([csv], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'candidates_upload_template.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  async function downloadBotTemplate(botId) {
    try {
      const token = localStorage.getItem('atats_token') || ''
      const res = await fetch(`/v1/bots/${botId}/application-upload-template.csv`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!res.ok) { setError('Could not download template.'); return }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url; a.download = 'application_upload_template.csv'; a.click()
      URL.revokeObjectURL(url)
    } catch { setError('Could not download template.') }
  }

  const inputCls = 'w-full bg-slate-50 border border-slate-200/80 rounded-xl text-[13px] py-2 px-3 focus:ring-2 focus:ring-blue-100 focus:border-blue-300 outline-none transition-[background-color,border-color,box-shadow,color] duration-150 placeholder:text-slate-400 text-slate-800'
  const labelCls = 'block text-[12px] font-medium text-slate-500 mb-1.5'

  const requiredJobFields = (requirements?.required_fields || []).filter((f) => f.source === 'job' && f.is_required)
  const missingJobFields = requiredJobFields.filter((f) => !f.is_filled)
  const jobFields = missingJobFields
  const csvFields = (requirements?.required_fields || []).filter(requiresCsvColumn)
  const csvDefaultFields = csvFields.filter((field) => field.source === 'upload' || ['candidate_location', 'candidate_notice_period'].includes(field.key))
  const singleContextFields = (requirements?.required_fields || []).filter((f) => f.source === 'upload' && f.is_required)
  const needsBotMapping = Boolean(requirements?.needs_bot_mapping)
  const requiresCandidateLocation = csvFields.some((field) => field.key === 'candidate_location')
  const requiresNoticePeriod = csvFields.some((field) => field.key === 'candidate_notice_period')
  const requiresResumeUrl = csvFields.some((field) => field.key === 'resume_url')
  const missingSingleContextFields = singleContextFields.filter((field) => !String(singleUploadContext[field.key] || '').trim())
  const canCreateSingle = !saving && !phoneError && !requirementsLoading && missingJobFields.length === 0 && missingSingleContextFields.length === 0

  return (
    <div className="fixed inset-0 bg-black/20 backdrop-blur-sm flex items-center justify-center z-50 overflow-y-auto py-6">
      <div className="bg-white rounded-2xl w-full max-w-lg mx-4" style={{ boxShadow: '0 20px 60px rgba(0,0,0,0.12), 0 0 0 1px rgba(0,0,0,0.04)' }}>
        <div className="flex items-center justify-between p-6 border-b border-slate-100">
          <h3 className="font-headline font-bold text-[18px] text-slate-900 tracking-tight">Add Application</h3>
          <button onClick={onClose} className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors">
            <Icon name="close" className="text-[18px]" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div className="flex gap-1 bg-slate-100 rounded-xl p-1">
            {[['single', 'Single Candidate'], ['csv', 'CSV Bulk Upload']].map(([val, lbl]) => (
              <button key={val} type="button" onClick={() => { setMode(val); setError(''); setCsvResult(null) }}
                className={`flex-1 py-1.5 rounded-lg text-[12.5px] font-semibold transition-[background-color,color,box-shadow] duration-150 ${mode === val ? 'bg-white shadow-sm text-slate-800' : 'text-slate-500 hover:text-slate-700'}`}>
                {lbl}
              </button>
            ))}
          </div>

          {/* Job selector (shared) */}
          <div>
            <label className={labelCls}>Job Opening <span className="text-red-400">*</span></label>
            <select value={jobId} onChange={e => { setJobId(e.target.value); setCsvResult(null) }} className={inputCls + ' pr-8'}>
              <option value="">Select a job…</option>
              {jobs.map(j => (
                <option key={j.id} value={j.id}>
                  {j.profile_code ? `${j.profile_code} – ` : ''}{j.title}{j.location ? ` (${j.location})` : ''}
                </option>
              ))}
            </select>
          </div>

          {mode === 'single' ? (
            <form onSubmit={handleSingle} className="space-y-3.5">
              <div>
                <label className={labelCls}>Full Name <span className="text-red-400">*</span></label>
                <input required value={candidate.full_name}
                  onChange={e => setCandidate(c => ({ ...c, full_name: e.target.value }))}
                  placeholder="Priya Sharma" className={inputCls} />
              </div>
              <div>
                <label className={labelCls}>
                  Phone <span className="text-red-400">*</span> <span className="font-normal text-slate-400">(+91 format)</span>
                </label>
                <input required value={candidate.phone}
                  onChange={e => handlePhoneChange(e.target.value)}
                  placeholder="+91 98765 43210"
                  className={inputCls + (phoneError ? ' ring-2 ring-red-200 border-red-300 focus:ring-red-200 focus:border-red-300' : '')} />
                {phoneError && <p className="text-[11px] text-red-500 mt-1">{phoneError}</p>}
              </div>
              <div>
                <label className={labelCls}>Email <span className="font-normal text-slate-400">(optional)</span></label>
                <input type="email" value={candidate.email}
                  onChange={e => setCandidate(c => ({ ...c, email: e.target.value }))}
                  placeholder="priya@example.com" className={inputCls} />
              </div>
              {requiresCandidateLocation && (
                <div>
                  <label className={labelCls}>Candidate Location <span className="text-red-400">*</span></label>
                  <input required value={candidate.location}
                    onChange={e => setCandidate(c => ({ ...c, location: e.target.value }))}
                    placeholder="Gurugram" className={inputCls} />
                </div>
              )}
              {requiresNoticePeriod && (
                <div>
                  <label className={labelCls}>Notice Period <span className="text-red-400">*</span></label>
                  <select required value={candidate.notice_period}
                    onChange={e => setCandidate(c => ({ ...c, notice_period: e.target.value }))}
                    className={inputCls + ' pr-8'}>
                    <option value="">Select notice period...</option>
                    {NOTICE_PERIOD_OPTIONS.map((value) => (
                      <option key={value} value={value}>{value}</option>
                    ))}
                  </select>
                </div>
              )}
              {requiresResumeUrl && (
                <div>
                  <label className={labelCls}>Resume URL <span className="text-red-400">*</span></label>
                  <input required value={candidate.resume_url}
                    onChange={e => setCandidate(c => ({ ...c, resume_url: e.target.value }))}
                    placeholder="https://..." className={inputCls} />
                </div>
              )}
              {singleContextFields.map((field) => (
                <div key={field.key}>
                  <label className={labelCls}>{field.label} <span className="text-red-400">*</span></label>
                  <input required value={singleUploadContext[field.key] || ''}
                    onChange={e => setSingleUploadContext((current) => ({ ...current, [field.key]: e.target.value }))}
                    placeholder={field.upload_headers?.[0] || field.key} className={inputCls} />
                </div>
              ))}
              <div>
                <label className={labelCls}>Source</label>
                <select value={candidate.source} onChange={e => setCandidate(c => ({ ...c, source: e.target.value }))}
                  className={inputCls + ' pr-8'}>
                  {SOURCES.map(s => <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1)}</option>)}
                </select>
              </div>
              {requirementsLoading && (
                <p className="text-[12px] text-slate-400">Checking bot call-field requirements...</p>
              )}
              {missingJobFields.length > 0 && (
                <div className="rounded-xl border border-amber-100 bg-amber-50 px-3 py-2 text-[12.5px] text-amber-700">
                  Fill these job call fields before adding applications: {missingJobFields.map((field) => field.label).join(', ')}.
                </div>
              )}
              {error && <p className="text-[12.5px] text-red-600 bg-red-50 border border-red-100 px-3 py-2 rounded-lg">{error}</p>}
              <div className="flex gap-2.5 justify-end pt-1">
                <button type="button" onClick={onClose} className="px-4 py-2 text-[13.5px] font-semibold text-slate-500 hover:bg-slate-100 rounded-xl transition-colors">Cancel</button>
                <button type="submit" disabled={!canCreateSingle}
                  className="px-4 py-2 gradient-cta text-white text-[13.5px] font-semibold rounded-xl disabled:opacity-60 flex items-center gap-2">
                  {saving && <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />}
                  Add Application
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleCsv} className="space-y-3.5">

              {/* Requirements checklist — shown when job is selected */}
              {jobId && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 overflow-hidden">
                  <div className="flex items-center justify-between px-3 py-2 border-b border-slate-200 bg-white">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Call Context Requirements</p>
                    {requirements?.template_bot_id && !needsBotMapping && (
                      <button type="button" onClick={() => downloadBotTemplate(requirements.template_bot_id)}
                        className="flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-700">
                        <Icon name="download" className="text-[13px]" />Template CSV
                      </button>
                    )}
                  </div>
                  {requirementsLoading ? (
                    <div className="px-3 py-3 text-[12px] text-slate-400 animate-pulse">Loading requirements…</div>
                  ) : requirements ? (
                    <div className="divide-y divide-slate-100">
                      {needsBotMapping && (
                        <div className="flex items-start gap-2 px-3 py-2.5 bg-amber-50">
                          <Icon name="link" className="shrink-0 text-[15px] text-amber-500 mt-0.5" />
                          <p className="text-[11px] text-amber-700 leading-relaxed">
                            Add a default bot or map a bot to this job opening before uploading.
                          </p>
                        </div>
                      )}
                      {!needsBotMapping && jobFields.length === 0 && csvFields.length === 0 && (
                        <div className="px-3 py-3 text-[12px] text-slate-400">Required CSV columns: full_name, phone.</div>
                      )}
                      {/* Job-level fields */}
                      {jobFields.map((f) => (
                        <div key={f.key} className="flex items-center gap-2 px-3 py-2">
                          <Icon
                            name={f.is_filled ? 'check_circle' : (f.is_required ? 'warning' : 'radio_button_unchecked')}
                            className={`shrink-0 text-[16px] ${f.is_filled ? 'text-emerald-500' : f.is_required ? 'text-amber-500' : 'text-slate-300'}`}
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-[12px] font-medium text-slate-700">{f.label}</p>
                            <p className="text-[11px] text-slate-400">Set on job opening</p>
                          </div>
                          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            f.is_filled ? 'bg-emerald-50 text-emerald-700' : f.is_required ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-500'
                          }`}>
                            {f.current_value || (f.is_required ? 'Missing' : 'Optional')}
                          </span>
                        </div>
                      ))}
                      {/* CSV-sourced required fields */}
                      {csvFields.map((f) => (
                        <div key={f.key} className="flex items-center gap-2 px-3 py-2">
                          <Icon name="table_rows" className="shrink-0 text-[16px] text-blue-400" />
                          <div className="min-w-0 flex-1">
                            <p className="text-[12px] font-medium text-slate-700">{f.label}</p>
                            <p className="text-[11px] text-slate-400 font-mono truncate">
                              column: {f.upload_headers?.join(' / ')}
                            </p>
                          </div>
                          <span className="shrink-0 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-600">In CSV</span>
                        </div>
                      ))}
                      {/* Warning if job fields are missing */}
                      {missingJobFields.length > 0 && (
                        <div className="flex items-start gap-2 px-3 py-2.5 bg-amber-50">
                          <Icon name="info" className="shrink-0 text-[15px] text-amber-500 mt-0.5" />
                          <p className="text-[11px] text-amber-700 leading-relaxed">
                            <strong>Upload will be blocked</strong> — {missingJobFields.map((f) => f.label).join(', ')} must be set on the job opening first. Go to Job Openings and edit this job.
                          </p>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="px-3 py-3 text-[12px] text-slate-400">No bot requirements configured for this job.</div>
                  )}
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className={labelCls.replace('mb-1.5', '')}>CSV File <span className="text-red-400">*</span></label>
                  <button type="button" onClick={downloadSample}
                    className="text-[11px] text-blue-600 hover:text-blue-700 font-medium flex items-center gap-1">
                    <Icon name="download" className="text-[14px]" />Sample CSV
                  </button>
                </div>
                <p className="text-[11px] text-amber-600 mb-2">
                  If Excel turns phones into scientific notation like <code className="bg-amber-50 px-1 rounded font-mono">9.51E+09</code>, export that column as text first.
                </p>
                <input type="file" accept=".csv" onChange={e => { setCsvFile(e.target.files[0]); setCsvResult(null) }}
                  className="w-full text-[13px] text-slate-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-[12px] file:font-semibold file:bg-blue-50 file:text-blue-600 hover:file:bg-blue-100 cursor-pointer" />
              </div>

              {csvDefaultFields.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-white px-3 py-3">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">Bulk fill blanks</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {csvDefaultFields.map((field) => (
                      <div key={field.key}>
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">{field.label}</label>
                        <input
                          value={csvDefaults[field.key] || ''}
                          onChange={(event) => setCsvDefaults((current) => ({ ...current, [field.key]: event.target.value }))}
                          placeholder={field.upload_headers?.[0] || field.key}
                          className="w-full bg-slate-50 border border-slate-200/80 rounded-lg text-[12.5px] py-1.5 px-2.5 focus:ring-2 focus:ring-blue-100 focus:border-blue-300 outline-none placeholder:text-slate-400 text-slate-800"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {csvResult && (
                <div className="bg-emerald-50 border border-emerald-100 rounded-xl p-4 space-y-1 text-[13px]">
                  <p className="font-semibold text-emerald-700">Upload complete</p>
                  <p className="text-slate-600">New candidates: <strong>{csvResult.created}</strong></p>
                  <p className="text-slate-600">Applications created: <strong>{csvResult.applications_created ?? 0}</strong></p>
                  <p className="text-slate-400">Skipped (duplicates): {csvResult.skipped}</p>
                  {csvResult.errors?.length > 0 && (
                    <>
                      <p className="text-red-500 font-medium">{csvResult.errors.length} row(s) failed</p>
                      <div className="mt-2 space-y-1.5 max-h-36 overflow-y-auto text-[11.5px]">
                        {csvResult.errors.map((err) => (
                          <div key={`${err.row}-${err.reason}`} className="rounded-lg bg-red-50 border border-red-100 px-2.5 py-1.5">
                            <span className="font-semibold text-red-600">Row {err.row}: </span>
                            <span className="text-red-500">{err.reason}</span>
                            {err.missing_fields?.length > 0 && (
                              <p className="text-[10.5px] text-red-400 mt-0.5">
                                Missing: {err.missing_fields.map((f) => f.label || f.key).join(', ')}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}

              {error && <p className="text-[12.5px] text-red-600 bg-red-50 border border-red-100 px-3 py-2 rounded-lg">{error}</p>}

              <div className="flex gap-2.5 justify-end pt-1">
                <button type="button" onClick={onClose} className="px-4 py-2 text-[13.5px] font-semibold text-slate-500 hover:bg-slate-100 rounded-xl transition-colors">
                  {csvResult ? 'Close' : 'Cancel'}
                </button>
                {!csvResult && (
                  <button type="submit" disabled={saving || missingJobFields.length > 0 || needsBotMapping}
                    className="px-4 py-2 gradient-cta text-white text-[13.5px] font-semibold rounded-xl disabled:opacity-60 flex items-center gap-2">
                    {saving && <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />}
                    Upload CSV
                  </button>
                )}
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}
