// Builds the files you paste into Apps Script from src/.
//   node scripts/build.mjs          write apps-script/
//   node scripts/build.mjs --check  fail if apps-script/ is out of date (used by CI)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SOURCES = ['values.js', 'hubspot.js', 'sync.js', 'sheets.js'];
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;

const gs = [
  '/** @OnlyCurrentDoc */',
  `// Standpipe ${version}: your HubSpot data, live in Google Sheets.`,
  '// https://github.com/amancollective/standpipe (MIT licence)',
  '// Built from src/ by scripts/build.mjs. To change it, edit src/ and rebuild.',
  '// The line above tells Google this script only touches the spreadsheet it lives in.',
  '',
  ...SOURCES.map((f) => fs.readFileSync(path.join(root, 'src', f), 'utf8').trimEnd() + '\n'),
].join('\n');

const manifest = JSON.stringify({
  timeZone: 'Etc/UTC',
  dependencies: {},
  exceptionLogging: 'STACKDRIVER',
  runtimeVersion: 'V8',
  oauthScopes: [
    'https://www.googleapis.com/auth/spreadsheets.currentonly',
    'https://www.googleapis.com/auth/script.container.ui',
    'https://www.googleapis.com/auth/script.external_request',
    'https://www.googleapis.com/auth/script.scriptapp',
  ],
  urlFetchWhitelist: ['https://api.hubapi.com/'],
}, null, 2) + '\n';

const files = {
  'Standpipe.gs': gs,
  'Sidebar.html': fs.readFileSync(path.join(root, 'src', 'Sidebar.html'), 'utf8'),
  'appsscript.json': manifest,
};

const out = path.join(root, 'apps-script');
if (process.argv.includes('--check')) {
  const stale = Object.entries(files).filter(([name, text]) => !fs.existsSync(path.join(out, name)) || fs.readFileSync(path.join(out, name), 'utf8') !== text);
  if (stale.length) {
    console.error(`apps-script/ is out of date (${stale.map(([n]) => n).join(', ')}). Run: node scripts/build.mjs`);
    process.exit(1);
  }
  console.log('apps-script/ is up to date.');
} else {
  fs.mkdirSync(out, { recursive: true });
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(out, name), text);
  console.log(`Built ${Object.keys(files).join(', ')} into apps-script/.`);
}
