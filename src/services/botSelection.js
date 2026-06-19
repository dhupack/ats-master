'use strict';

function getApplicableBotsForJob(botConfigs = [], job = {}) {
  const jobId = typeof job === 'string' ? job : job?.id;
  const defaultBotId = typeof job === 'object' ? job?.default_bot_config_id : null;
  const byId = new Map();

  for (const bot of botConfigs || []) {
    if (!bot?.id) continue;
    if (bot.job_opening_id === jobId || (defaultBotId && bot.id === defaultBotId)) {
      byId.set(bot.id, bot);
    }
  }

  return Array.from(byId.values());
}

module.exports = {
  getApplicableBotsForJob,
};
