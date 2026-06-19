'use strict';

require('dotenv').config();

const fs = require('fs');
const supabase = require('../src/config/supabase');
const { runCsvCallRecovery } = require('../src/services/csvCallRecovery');

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const csvArg = args.find((arg) => !arg.startsWith('--')) || 'user-calls-2026-04-08.csv';
  const csvText = fs.readFileSync(csvArg, 'utf8');
  const result = await runCsvCallRecovery({
    supabase,
    csvText,
    csvFilename: csvArg,
    apply,
    onlyResumeReview: true,
  });
  console.log(JSON.stringify(result, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
