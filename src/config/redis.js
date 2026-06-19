'use strict';

const { Redis } = require('ioredis');

const redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
  maxRetriesPerRequest: null,
  lazyConnect: true,
  enableOfflineQueue: false,
  retryStrategy: (times) => (times > 2 ? null : Math.min(times * 500, 1000)),
});

let _warnedOnce = false;
redis.on('error', () => {
  if (!_warnedOnce) {
    console.warn('[redis] Not available — background jobs (AI call scheduling, exports) will be disabled');
    _warnedOnce = true;
  }
});

module.exports = redis;
