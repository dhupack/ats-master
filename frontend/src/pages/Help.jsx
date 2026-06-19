import { useState } from 'react'

function Icon({ name, className = '' }) {
  return <span className={`material-symbols-outlined ${className}`}>{name}</span>
}

const STAGES = [
  { key: 'resume_screening', label: 'Resume Review',  icon: 'description',   color: 'bg-slate-100 text-slate-600',   desc: 'Initial review of the candidate\'s resume. HR team screens for basic qualifications.' },
  { key: 'ai_call_1',        label: 'AI Call 1',      icon: 'smart_toy',     color: 'bg-blue-50 text-blue-600',      desc: 'First automated screening call via Bolna or Subverse. Gathers basic info and checks availability.' },
  { key: 'ai_call_2',        label: 'AI Call 2',      icon: 'smart_toy',     color: 'bg-blue-100 text-blue-700',     desc: 'Second AI call for deeper technical or role-specific screening.' },
  { key: 'callback_requested', label: 'Callback Requested', icon: 'event_repeat', color: 'bg-cyan-50 text-cyan-700', desc: 'The candidate asked to reconnect later after the AI call.' },
  { key: 'human_call',       label: 'Human Call',     icon: 'support_agent', color: 'bg-purple-50 text-purple-600',  desc: 'HR team personally calls the candidate to assess communication and interest.' },
  { key: 'r1',               label: 'Round 1',        icon: 'groups',        color: 'bg-orange-50 text-orange-600',  desc: 'First interview round — typically with a technical or functional panel.' },
  { key: 'r2',               label: 'Round 2',        icon: 'groups',        color: 'bg-orange-100 text-orange-700', desc: 'Final interview round — usually with senior leadership or cross-functional team.' },
  { key: 'selected',         label: 'Selected',       icon: 'check_circle',  color: 'bg-green-50 text-green-600',    desc: 'Candidate has been selected. Offer process begins.' },
  { key: 'rejected',         label: 'Rejected',       icon: 'cancel',        color: 'bg-red-50 text-red-500',        desc: 'Candidate did not pass the current round or was not a fit.' },
  { key: 'on_hold',          label: 'On Hold',        icon: 'pause_circle',  color: 'bg-yellow-50 text-yellow-600',  desc: 'Candidacy paused — role may be on hold or further evaluation is pending.' },
]

const AI_CALL_VENDORS = [
  {
    name: 'Bolna',
    icon: 'record_voice_over',
    color: 'bg-violet-50 border-violet-200',
    badge: 'bg-violet-100 text-violet-700',
    desc: 'Bolna is an AI voice agent platform. It conducts structured phone screenings using a configurable script.',
    features: [
      'Automated voice call placed to candidate\'s phone number',
      'Collects pre-defined fields (experience, notice period, CTC, location, etc.)',
      'Call outcomes: answered, no_answer, busy, failed',
      'Parsed fields stored in aggregated_ai_fields on the application',
      'Webhook callback updates call log and triggers next stage logic',
    ],
  },
  {
    name: 'Subverse',
    icon: 'record_voice_over',
    color: 'bg-teal-50 border-teal-200',
    badge: 'bg-teal-100 text-teal-700',
    desc: 'Subverse is an AI calling platform focused on conversational screening and sentiment analysis.',
    features: [
      'Natural conversational AI call with adaptive follow-up questions',
      'Provides call summary and structured response parsing',
      'Webhook delivers outcome + parsed fields back to ATS',
      'Supports retry logic via configurable retry delay',
    ],
  },
]

export default function Help() {
  const [tab, setTab] = useState('lifecycle')

  return (
    <div className="p-8">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-slate-900 font-headline">Help & Documentation</h1>
        <p className="text-sm text-slate-500 mt-1">Platform reference — lifecycle, AI calls, and agent configuration</p>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 bg-slate-100 p-1 rounded-xl w-fit mb-8">
        {[
          { id: 'lifecycle', label: 'Candidate Lifecycle', icon: 'account_tree' },
          { id: 'ai_calls',  label: 'AI Calls',            icon: 'smart_toy'    },
        ].map(t => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-[background-color,color,box-shadow] duration-150 ${
              tab === t.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
            }`}>
            <Icon name={t.icon} className="text-base" />{t.label}
          </button>
        ))}
      </div>

      {/* ── Candidate Lifecycle ── */}
      {tab === 'lifecycle' && (
        <div className="space-y-4">
          <div className="bg-blue-50 border border-blue-100 rounded-2xl px-6 py-4 text-sm text-blue-800 flex items-start gap-3">
            <Icon name="info" className="text-blue-500 mt-0.5 shrink-0" />
            <p>Candidates move through stages in sequence. Any stage can transition to <strong>Rejected</strong> or <strong>On Hold</strong> at any time. Stages are recorded in the stage history audit trail.</p>
          </div>

          {/* Flow diagram */}
          <div className="bg-white rounded-2xl shadow-sm p-6">
            <div className="flex flex-wrap items-center gap-2 mb-8">
              {['resume_screening','ai_call_1','ai_call_2','callback_requested','human_call','r1','r2','selected'].map((key, i, arr) => {
                const s = STAGES.find(s => s.key === key)
                return (
                  <div key={key} className="flex items-center gap-2">
                    <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold ${s.color}`}>
                      <Icon name={s.icon} className="text-sm" />{s.label}
                    </div>
                    {i < arr.length - 1 && <Icon name="arrow_forward" className="text-slate-300 text-sm" />}
                  </div>
                )
              })}
            </div>

            <div className="space-y-3">
              {STAGES.map(stage => (
                <div key={stage.key} className="flex items-start gap-4 p-4 rounded-xl hover:bg-slate-50 transition-colors">
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${stage.color}`}>
                    <Icon name={stage.icon} className="text-base" />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-slate-900">{stage.label}</p>
                    <p className="text-xs text-slate-500 mt-0.5">{stage.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── AI Calls ── */}
      {tab === 'ai_calls' && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl shadow-sm p-6 space-y-4">
            <h3 className="font-headline font-bold text-base text-slate-900">How AI Calls Work</h3>
            <div className="grid grid-cols-1 gap-3">
              {[
                { step: '1', icon: 'play_circle',   label: 'Trigger',     desc: 'HR triggers an AI call from the application detail page or the bulk trigger action.' },
                { step: '2', icon: 'call',          label: 'Call placed',  desc: 'The selected vendor (Bolna / Subverse) places a call to the candidate\'s phone number.' },
                { step: '3', icon: 'mic',           label: 'Screening',    desc: 'The AI agent conducts the screening conversation using the configured script/agent.' },
                { step: '4', icon: 'webhook',       label: 'Callback',     desc: 'The vendor sends a webhook with the outcome, transcript, and parsed fields.' },
                { step: '5', icon: 'auto_awesome',  label: 'Fields saved', desc: 'Parsed fields are stored in aggregated_ai_fields on the application for HR review.' },
              ].map(({ step, icon, label, desc }) => (
                <div key={step} className="flex items-start gap-4 p-4 bg-slate-50 rounded-xl">
                  <div className="w-8 h-8 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xs font-bold shrink-0">{step}</div>
                  <div>
                    <p className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                      <Icon name={icon} className="text-base text-primary" />{label}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">{desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {AI_CALL_VENDORS.map(vendor => (
            <div key={vendor.name} className={`rounded-2xl border p-6 ${vendor.color}`}>
              <div className="flex items-center gap-3 mb-4">
                <div className={`px-3 py-1 rounded-full text-xs font-bold ${vendor.badge}`}>{vendor.name}</div>
              </div>
              <p className="text-sm text-slate-700 mb-4">{vendor.desc}</p>
              <ul className="space-y-2">
                {vendor.features.map(f => (
                  <li key={f} className="flex items-start gap-2 text-xs text-slate-600">
                    <Icon name="check" className="text-green-500 text-sm shrink-0 mt-0.5" />{f}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
