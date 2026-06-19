'use strict';

const { createClient } = require('@supabase/supabase-js');

let _client = null;

function getClient() {
  if (_client) return _client;

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;

  if (!url || !key) {
    throw new Error(
      'SUPABASE_URL and SUPABASE_SERVICE_KEY must be set in .env\n' +
      'Get the service_role key from: Supabase dashboard → Settings → API → service_role secret'
    );
  }

  _client = createClient(url, key, { auth: { persistSession: false } });
  return _client;
}

// Proxy: supabase.from(...)  etc. still work unchanged everywhere
const supabase = new Proxy({}, {
  get(_target, prop) {
    return getClient()[prop];
  },
});

module.exports = supabase;
