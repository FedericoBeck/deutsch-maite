#!/usr/bin/env node
'use strict';

const path = require('path');
const { execFileSync } = require('child_process');

const SUITES = [
  'verify_all_topics.cjs',
  'verify_audio_and_all.cjs',
  'verify_culture_and_ui.cjs',
  'verify_activity_tracking.cjs',
  'verify_badges.cjs',
  'verify_analytics_csv.cjs'
];

for (const script of SUITES) {
  const fullPath = path.join(__dirname, script);
  console.log(`\n=== Running ${script} ===`);
  execFileSync(process.execPath, [fullPath], { stdio: 'inherit' });
}

console.log(`\nALL ${SUITES.length}/${SUITES.length} DEUTSCH-MAITE VERIFICATION SUITES PASSED!`);
