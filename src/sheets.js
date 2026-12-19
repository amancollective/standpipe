// Standpipe: the Google Sheets side. The menu, the sidebar, writing tabs, the status
// tab and the hourly trigger. Everything else is in values.js, hubspot.js and sync.js.

var SP_KEYS = { syncs: 'standpipe.syncs', token: 'standpipe.token', areas: 'standpipe.areas' };
var SP_STATUS_TAB = 'Standpipe';

/** Adds the Standpipe menu when the spreadsheet opens. */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Standpipe')
    .addItem('Set up and syncs', 'spShowSidebar')
    .addItem('Sync everything now', 'spSyncAllFromMenu')
    .addToUi();
}

function spShowSidebar() {
  SpreadsheetApp.getUi().showSidebar(HtmlService.createHtmlOutputFromFile('Sidebar').setTitle('Standpipe'));
}

// ---------- stored settings ----------
function spProps() { return PropertiesService.getDocumentProperties(); }
function spLoadSyncs() {
  try { return JSON.parse(spProps().getProperty(SP_KEYS.syncs) || '[]'); } catch (e) { return []; }
}
function spSaveSyncs(list) { spProps().setProperty(SP_KEYS.syncs, JSON.stringify(list)); }
function spToken() { return spProps().getProperty(SP_KEYS.token) || ''; }

function spHttp(method, url, headers, body) {
  var options = { method: method.toLowerCase(), headers: headers, muteHttpExceptions: true };
  if (body) { options.payload = body; options.contentType = 'application/json'; }
  var r = UrlFetchApp.fetch(url, options);
  return { status: r.getResponseCode(), text: r.getContentText() };
}
function spClient() { return spHubSpot(spToken(), spHttp, function (ms) { Utilities.sleep(ms); }); }

// ---------- called from the sidebar ----------
function spSidebarState() {
  var portal = null, problem = null;
  if (spToken()) {
    try { portal = spClient().account().portalId; } catch (e) { problem = e.message; }
  }
  return { tokenSet: Boolean(spToken()), portal: portal, problem: problem, syncs: spLoadSyncs(), objects: SP_OBJECTS, operators: SP_OPERATORS, schedules: SP_SCHEDULES };
}

/** Checks a token with HubSpot before keeping it. */
function spSaveToken(token) {
  token = String(token || '').trim();
  if (!/^pat-[a-z0-9]+-[0-9a-f-]+$/i.test(token)) throw new Error("That doesn't look like a private app token. It starts with pat-, like pat-na1-…");
  var portal = spHubSpot(token, spHttp, function (ms) { Utilities.sleep(ms); }).account().portalId;
  spProps().setProperty(SP_KEYS.token, token);
  return { portal: portal };
}

function spRemoveToken() { spProps().deleteProperty(SP_KEYS.token); return true; }

function spListProperties(object) {
  if (!SP_OBJECTS[object]) throw new Error('Choose deals, contacts, companies or tickets.');
  return spClient().properties(object).map(function (p) { return { name: p.name, label: p.label, type: p.type, group: p.group }; });
}

function spSaveSync(input) {
  var list = spLoadSyncs();
  var others = list.filter(function (s) { return s.id !== input.id; });
  var old = list.filter(function (s) { return s.id === input.id; })[0] || {};
  var s = spCheckSync(Object.assign({}, old, input, { lastRun: old.lastRun || null, lastResult: old.lastResult || null }), others.map(function (x) { return x.tab; }));
  spSaveSyncs(others.concat([s]));
  if (s.schedule !== 'manual') spEnsureTrigger();
  spWriteStatus(SpreadsheetApp.getActiveSpreadsheet(), spLoadSyncs());
  return s;
}

function spDeleteSync(id) {
  spSaveSyncs(spLoadSyncs().filter(function (s) { return s.id !== id; }));
  spWriteStatus(SpreadsheetApp.getActiveSpreadsheet(), spLoadSyncs());
  return true;
}

function spSyncNow(id) {
  var s = spLoadSyncs().filter(function (x) { return x.id === id; })[0];
  if (!s) throw new Error('That sync no longer exists.');
  return spRunAndWrite([s])[0];
}

function spSyncAllFromMenu() {
  var results = spRunAndWrite(spLoadSyncs());
  SpreadsheetApp.getActiveSpreadsheet().toast(results.length ? results.map(function (r) { return r.name + ': ' + r.lastResult; }).join('\n') : 'No syncs yet. Open Standpipe, then Set up and syncs.', 'Standpipe', 8);
}

// ---------- the hourly trigger ----------
function spEnsureTrigger() {
  var exists = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'spHourly'; });
  if (!exists) ScriptApp.newTrigger('spHourly').timeBased().everyHours(1).create();
}

/** Runs the syncs that are due. Apps Script calls this every hour. */
function spHourly() {
  var now = new Date();
  var due = spLoadSyncs().filter(function (s) { return spIsDue(s, now); });
  if (due.length) spRunAndWrite(due);
}

// ---------- running and writing ----------
function spRunAndWrite(syncs) {
  var lock = LockService.getDocumentLock();
  if (!lock.tryLock(20000)) throw new Error('Another sync is running. Try again in a minute.');
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var results = [];
  try {
    var hs = spClient();
    syncs.forEach(function (s) {
      var result;
      try {
        var table = spRunSync(s, hs);
        spWriteTable(ss, s, table);
        result = table.rows.length + (table.rows.length === 1 ? ' row' : ' rows') + (table.capped ? '. HubSpot search stops at 10,000 records; add a filter to narrow it.' : '');
      } catch (e) {
        result = 'Stopped: ' + e.message;
      }
      results.push({ id: s.id, name: s.name, lastRun: new Date().toISOString(), lastResult: result });
    });
    // Save results onto the latest copy of the list, in case the sidebar changed it meanwhile.
    var list = spLoadSyncs().map(function (s) {
      var r = results.filter(function (x) { return x.id === s.id; })[0];
      return r ? Object.assign({}, s, { lastRun: r.lastRun, lastResult: r.lastResult }) : s;
    });
    spSaveSyncs(list);
    spWriteStatus(ss, list);
  } finally {
    lock.releaseLock();
  }
  return results;
}

/**
 * Writes a sync's table to its tab. Only the block Standpipe wrote last time is cleared,
 * so formulas and notes in other columns of the same tab stay where they are.
 */
function spWriteTable(ss, sync, table) {
  var sheet = ss.getSheetByName(sync.tab) || ss.insertSheet(sync.tab);
  var areas = {};
  try { areas = JSON.parse(spProps().getProperty(SP_KEYS.areas) || '{}'); } catch (e) { areas = {}; }
  var before = areas[sync.id];
  if (before && before.tab === sync.tab && before.rows && before.cols) sheet.getRange(1, 1, before.rows, before.cols).clearContent();
  var values = [table.header].concat(table.rows);
  var cols = table.header.length;
  sheet.getRange(1, 1, values.length, cols).setValues(values);
  sheet.getRange(1, 1, 1, cols).setFontWeight('bold');
  sheet.setFrozenRows(1);
  areas[sync.id] = { tab: sync.tab, rows: values.length, cols: cols };
  spProps().setProperty(SP_KEYS.areas, JSON.stringify(areas));
}

/** The status tab: one row per sync, with when it last ran and how it went. */
function spWriteStatus(ss, syncs) {
  var sheet = ss.getSheetByName(SP_STATUS_TAB) || ss.insertSheet(SP_STATUS_TAB);
  sheet.clearContents();
  var rows = [['Sync', 'What', 'Tab', 'Schedule', 'Last run', 'Result']].concat(syncs.map(function (s) {
    var when = s.schedule === 'daily' ? SP_SCHEDULES.daily + ' after ' + s.hour + ':00' : SP_SCHEDULES[s.schedule];
    return [spText(s.name), SP_OBJECTS[s.object] ? SP_OBJECTS[s.object].label : s.object, spText(s.tab), when, s.lastRun ? new Date(s.lastRun) : 'Not yet', spText(s.lastResult || '')];
  }));
  sheet.getRange(1, 1, rows.length, 6).setValues(rows);
  sheet.getRange(1, 1, 1, 6).setFontWeight('bold');
  sheet.setFrozenRows(1);
}
