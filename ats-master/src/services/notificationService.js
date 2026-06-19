'use strict';

const supabase = require('../config/supabase');
const {
  getAuthorizedGoogleConnection,
  sendApplicationEmail,
} = require('./googleWorkspace');

function buildStageEmailContent({ candidateName, stage, jobTitle, meetUrl, scheduledAt }) {
  const safeName = candidateName || 'there';
  if (stage === 'interview_scheduled') {
    return {
      subject: `Interview scheduled for ${jobTitle || 'your application'}`,
      text: `Hi ${safeName},\n\nYour interview has been scheduled for ${scheduledAt}.\nGoogle Meet link: ${meetUrl}\n\nBest,\nAxestrack Hiring Team`,
      html: `<p>Hi ${safeName},</p><p>Your interview has been scheduled for <strong>${scheduledAt}</strong>.</p><p>Google Meet link: <a href="${meetUrl}">${meetUrl}</a></p><p>Best,<br/>Axestrack Hiring Team</p>`,
    };
  }
  if (stage === 'selected') {
    return {
      subject: `Update on your ${jobTitle || 'application'}`,
      text: `Hi ${safeName},\n\nGreat news - you have been selected for the next steps at Axestrack.\n\nBest,\nAxestrack Hiring Team`,
      html: `<p>Hi ${safeName},</p><p>Great news - you have been selected for the next steps at Axestrack.</p><p>Best,<br/>Axestrack Hiring Team</p>`,
    };
  }
  if (stage === 'rejected') {
    return {
      subject: `Update on your ${jobTitle || 'application'}`,
      text: `Hi ${safeName},\n\nThank you for your time. We will not be moving ahead with your application at this stage.\n\nBest,\nAxestrack Hiring Team`,
      html: `<p>Hi ${safeName},</p><p>Thank you for your time. We will not be moving ahead with your application at this stage.</p><p>Best,<br/>Axestrack Hiring Team</p>`,
    };
  }
  return {
    subject: `Update on your ${jobTitle || 'application'}`,
    text: `Hi ${safeName},\n\nYour application status is currently on hold. We will share the next update soon.\n\nBest,\nAxestrack Hiring Team`,
    html: `<p>Hi ${safeName},</p><p>Your application status is currently on hold. We will share the next update soon.</p><p>Best,<br/>Axestrack Hiring Team</p>`,
  };
}

function formatInterviewTime(value) {
  if (!value) return 'the scheduled slot';
  return new Date(value).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildInterviewerOverviewRows(application) {
  const candidate = application?.candidates || {};
  const rows = [
    ['Candidate', candidate.full_name],
    ['Role', application?.job_openings?.title],
    ['Email', candidate.email],
    ['Phone', candidate.phone],
    ['Location', candidate.location],
    ['Notice period', candidate.notice_period],
    ['Source', candidate.source],
    ['Screening', application?.screening_result],
    ['Current stage', application?.current_stage],
  ];

  return rows.filter(([, value]) => value);
}

function buildInterviewerAssignmentEmailContent({
  application,
  interview,
  interviewerName,
  hrName,
}) {
  const candidate = application?.candidates || {};
  const jobTitle = application?.job_openings?.title || 'open role';
  const scheduledLabel = formatInterviewTime(interview?.scheduled_at);
  const roundLabel = String(interview?.round || 'interview').toUpperCase();
  const overviewRows = buildInterviewerOverviewRows(application);
  const resumeUrl = candidate.resume_url || null;
  const recruiterLine = hrName ? `Recruiter / HR owner: ${hrName}` : '';
  const feedbackLine = application?.overall_feedback
    ? `Hiring notes: ${application.overall_feedback}`
    : '';

  const textRows = overviewRows.map(([label, value]) => `- ${label}: ${value}`).join('\n');
  const htmlRows = overviewRows
    .map(([label, value]) => `<tr><td style="padding:8px 12px;color:#64748b;font-size:12px;font-weight:600;">${escapeHtml(label)}</td><td style="padding:8px 12px;color:#0f172a;font-size:13px;">${escapeHtml(value)}</td></tr>`)
    .join('');

  return {
    subject: `${roundLabel} interview assignment: ${candidate.full_name || 'Candidate'} · ${jobTitle}`,
    text: [
      `Hi ${interviewerName || 'there'},`,
      '',
      `You have been assigned to ${roundLabel} for ${candidate.full_name || 'a candidate'} for the ${jobTitle} role.`,
      `Schedule: ${scheduledLabel}`,
      interview?.google_meet_url ? `Google Meet: ${interview.google_meet_url}` : null,
      recruiterLine || null,
      '',
      'Candidate overview:',
      textRows || '- Candidate details will be added soon.',
      resumeUrl ? `- CV: ${resumeUrl}` : '- CV: Not attached yet',
      feedbackLine ? `- ${feedbackLine}` : null,
      '',
      'Please review the profile before the discussion and coordinate with HR if you need anything else.',
      '',
      'Best,',
      'Axestrack Hiring Team',
    ].filter(Boolean).join('\n'),
    html: `
      <div style="font-family:Arial,sans-serif;background:#f8fafc;padding:24px;color:#0f172a;">
        <div style="max-width:680px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:20px;overflow:hidden;">
          <div style="padding:24px 28px;background:linear-gradient(135deg,#0f172a,#1d4ed8);color:#ffffff;">
            <div style="font-size:11px;letter-spacing:.14em;text-transform:uppercase;opacity:.72;">Interviewer Brief</div>
            <h2 style="margin:10px 0 6px;font-size:24px;line-height:1.2;">${escapeHtml(roundLabel)} assigned for ${escapeHtml(candidate.full_name || 'candidate')}</h2>
            <p style="margin:0;font-size:14px;opacity:.9;">${escapeHtml(jobTitle)} · ${escapeHtml(scheduledLabel)}</p>
          </div>
          <div style="padding:24px 28px;">
            <p style="margin:0 0 18px;font-size:14px;">Hi ${escapeHtml(interviewerName || 'there')},</p>
            <p style="margin:0 0 18px;font-size:14px;line-height:1.7;">
              You have been assigned to interview <strong>${escapeHtml(candidate.full_name || 'this candidate')}</strong>.
              Please use the details below to prepare for the discussion.
            </p>
            <div style="display:flex;flex-wrap:wrap;gap:10px;margin-bottom:18px;">
              <span style="display:inline-block;padding:8px 12px;border-radius:999px;background:#dbeafe;color:#1d4ed8;font-size:12px;font-weight:700;">${escapeHtml(roundLabel)}</span>
              ${interview?.google_meet_url ? `<a href="${escapeHtml(interview.google_meet_url)}" style="display:inline-block;padding:8px 12px;border-radius:999px;background:#eff6ff;color:#1d4ed8;font-size:12px;font-weight:700;text-decoration:none;">Open Google Meet</a>` : ''}
              ${resumeUrl ? `<a href="${escapeHtml(resumeUrl)}" style="display:inline-block;padding:8px 12px;border-radius:999px;background:#ecfeff;color:#0f766e;font-size:12px;font-weight:700;text-decoration:none;">Open CV</a>` : ''}
            </div>
            <div style="border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;margin-bottom:18px;">
              <div style="padding:12px 16px;background:#f8fafc;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#64748b;">Candidate Overview</div>
              <table style="width:100%;border-collapse:collapse;">${htmlRows}</table>
            </div>
            ${(recruiterLine || feedbackLine) ? `
              <div style="border-radius:16px;background:#f8fafc;padding:16px 18px;margin-bottom:18px;">
                ${recruiterLine ? `<p style="margin:0 0 8px;font-size:13px;"><strong>${escapeHtml(recruiterLine)}</strong></p>` : ''}
                ${feedbackLine ? `<p style="margin:0;font-size:13px;line-height:1.6;color:#334155;">${escapeHtml(feedbackLine)}</p>` : ''}
              </div>
            ` : ''}
            <p style="margin:0;font-size:13px;line-height:1.7;color:#475569;">
              Please review the candidate profile before the conversation and sync with HR if you need any additional context.
            </p>
          </div>
        </div>
      </div>
    `,
  };
}

async function createNotificationEvent({
  applicationId,
  interviewId = null,
  notificationType,
  triggerType,
  recipientEmail,
  senderUserId = null,
  senderEmail = null,
  status = 'pending',
  lastError = null,
  metadata = {},
}) {
  const { data, error } = await supabase
    .from('notification_events')
    .insert({
      application_id: applicationId,
      interview_id: interviewId,
      notification_type: notificationType,
      trigger_type: triggerType,
      recipient_email: recipientEmail || null,
      sender_user_id: senderUserId,
      sender_email: senderEmail,
      status,
      last_error: lastError,
      metadata,
      updated_at: new Date().toISOString(),
    })
    .select('*')
    .single();

  if (error) throw error;
  return data;
}

async function markNotificationEvent(eventId, updates) {
  const { error } = await supabase
    .from('notification_events')
    .update({
      ...updates,
      updated_at: new Date().toISOString(),
    })
    .eq('id', eventId);
  if (error) throw error;
}

async function sendCandidateMilestoneEmail({
  application,
  notificationType,
  triggerType,
  interview = null,
}) {
  const candidateEmail = application?.candidates?.email;
  if (!candidateEmail) {
    return createNotificationEvent({
      applicationId: application.id,
      interviewId: interview?.id || null,
      notificationType,
      triggerType,
      status: 'failed',
      lastError: 'Candidate email is missing',
      metadata: { reason: 'candidate_email_missing' },
    });
  }

  const assignedRecruiterId = application.assigned_to;
  if (!assignedRecruiterId) {
    return createNotificationEvent({
      applicationId: application.id,
      interviewId: interview?.id || null,
      notificationType,
      triggerType,
      recipientEmail: candidateEmail,
      status: 'failed',
      lastError: 'Assigned recruiter is missing',
      metadata: { reason: 'missing_recruiter' },
    });
  }

  const { data: senderUser, error: senderError } = await supabase
    .from('users')
    .select('id, name, email')
    .eq('id', assignedRecruiterId)
    .maybeSingle();

  if (senderError || !senderUser) {
    return createNotificationEvent({
      applicationId: application.id,
      interviewId: interview?.id || null,
      notificationType,
      triggerType,
      recipientEmail: candidateEmail,
      senderUserId: assignedRecruiterId,
      status: 'failed',
      lastError: 'Assigned recruiter not found',
      metadata: { reason: 'recruiter_not_found' },
    });
  }

  const event = await createNotificationEvent({
    applicationId: application.id,
    interviewId: interview?.id || null,
    notificationType,
    triggerType,
    recipientEmail: candidateEmail,
    senderUserId: senderUser.id,
    senderEmail: senderUser.email,
    metadata: {
      stage: application.current_stage,
      interview_id: interview?.id || null,
    },
  });

  try {
    const connection = await getAuthorizedGoogleConnection(senderUser.id);
    const content = buildStageEmailContent({
      candidateName: application.candidates?.full_name,
      stage: notificationType,
      jobTitle: application.job_openings?.title,
      meetUrl: interview?.google_meet_url,
      scheduledAt: interview?.scheduled_at
        ? new Date(interview.scheduled_at).toLocaleString('en-IN')
        : null,
    });

    await sendApplicationEmail({
      application,
      senderUser,
      connection,
      to: [candidateEmail],
      subject: content.subject,
      text: content.text,
      html: content.html,
    });

    await markNotificationEvent(event.id, {
      status: 'sent',
      sent_at: new Date().toISOString(),
      last_error: null,
    });
  } catch (error) {
    await markNotificationEvent(event.id, {
      status: 'failed',
      last_error: error.message,
    });
  }

  return event;
}

async function sendInterviewerAssignmentEmail({
  application,
  interview,
  interviewerUser,
  senderUser,
}) {
  const interviewerEmail = interviewerUser?.email;
  if (!interviewerEmail) {
    return createNotificationEvent({
      applicationId: application.id,
      interviewId: interview?.id || null,
      notificationType: 'interviewer_assignment',
      triggerType: 'interviewer_assignment',
      status: 'failed',
      lastError: 'Interviewer email is missing',
      metadata: { reason: 'interviewer_email_missing' },
    });
  }

  const hrOwner = application?.assigned_recruiter || senderUser || null;
  const event = await createNotificationEvent({
    applicationId: application.id,
    interviewId: interview?.id || null,
    notificationType: 'interviewer_assignment',
    triggerType: 'interviewer_assignment',
    recipientEmail: interviewerEmail,
    senderUserId: senderUser?.id || null,
    senderEmail: senderUser?.email || null,
    metadata: {
      interview_id: interview?.id || null,
      round: interview?.round || null,
      hr_email: hrOwner?.email || null,
    },
  });

  try {
    const connection = await getAuthorizedGoogleConnection(senderUser.id);
    const content = buildInterviewerAssignmentEmailContent({
      application,
      interview,
      interviewerName: interviewerUser.name,
      hrName: hrOwner?.name || senderUser?.name,
    });

    const cc = hrOwner?.email && hrOwner.email !== interviewerEmail
      ? [hrOwner.email]
      : [];

    await sendApplicationEmail({
      application,
      senderUser,
      connection,
      to: [interviewerEmail],
      cc,
      subject: content.subject,
      text: content.text,
      html: content.html,
    });

    await markNotificationEvent(event.id, {
      status: 'sent',
      sent_at: new Date().toISOString(),
      last_error: null,
    });
  } catch (error) {
    await markNotificationEvent(event.id, {
      status: 'failed',
      last_error: error.message,
    });
  }

  return event;
}

async function handleStageMilestoneNotification(application) {
  const stage = String(application?.current_stage || '').toLowerCase();
  if (!['selected', 'rejected', 'on_hold'].includes(stage)) return null;
  const notificationType = stage === 'on_hold' ? 'on_hold' : stage;
  return sendCandidateMilestoneEmail({
    application,
    notificationType,
    triggerType: 'stage_change',
  });
}

module.exports = {
  handleStageMilestoneNotification,
  sendCandidateMilestoneEmail,
  sendInterviewerAssignmentEmail,
};
