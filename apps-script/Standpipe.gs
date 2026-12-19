/** @OnlyCurrentDoc */
// Standpipe 1.0.0: your HubSpot data, live in Google Sheets.
// https://github.com/amancollective/standpipe (MIT licence)
// Built from src/ by scripts/build.mjs. To change it, edit src/ and rebuild.
// The line above tells Google this script only touches the spreadsheet it lives in.

// Standpipe: turning HubSpot values into spreadsheet cells.
// Plain Apps Script JavaScript: no imports, every name starts with sp.

/** HubSpot object types Standpipe syncs, with the number HubSpot uses in record links. */
var SP_OBJECTS = {
  deals: { label: 'Deals', typeId: '0-3' },
  contacts: { label: 'Contacts', typeId: '0-1' },
  companies: { label: 'Companies', typeId: '0-2' },
  tickets: { label: 'Tickets', typeId: '0-5' },
};

/**
 * A text value made safe for a cell. A spreadsheet treats text starting with =, +, - or @
 * as a formula, so CRM text like "=HYPERLINK(...)" is stored as plain text instead.
 */
function spText(v) {
  var s = String(v);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

/** A date-only value ("2026-12-19") as a Date at midday, so time zones can't move it a day. */
function spDateOnly(s) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s));
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
}

/**
 * One cell from one HubSpot value.
 * @param {*} raw  the value HubSpot sent
 * @param {{ type: string, fieldType?: string, options?: Object }} prop  the property's definition
 * @param {{ owners?: Object, stages?: Object }} lookups  owner and pipeline stage IDs to names
 */
function spCell(raw, prop, lookups) {
  if (raw === null || raw === undefined || raw === '') return '';
  var type = prop && prop.type;
  var name = prop && prop.name;
  lookups = lookups || {};
  if (name === 'hubspot_owner_id' || name === 'hs_created_by_user_id' || (prop && prop.referencedObjectType === 'OWNER')) {
    return spText((lookups.owners && lookups.owners[String(raw)]) || raw);
  }
  if (name === 'dealstage' || name === 'hs_pipeline_stage') return spText((lookups.stages && lookups.stages[String(raw)]) || raw);
  if (name === 'pipeline' || name === 'hs_pipeline') return spText((lookups.pipelines && lookups.pipelines[String(raw)]) || raw);
  if (type === 'number') {
    var n = Number(raw);
    return isFinite(n) ? n : spText(raw);
  }
  if (type === 'bool') return String(raw) === 'true';
  if (type === 'date') {
    var d = spDateOnly(raw);
    if (d) return d;
  }
  if (type === 'datetime') {
    var t = /^\d+$/.test(String(raw)) ? new Date(Number(raw)) : new Date(String(raw));
    if (!isNaN(t.getTime())) return t;
    var only = spDateOnly(raw);
    if (only) return only;
  }
  if (type === 'enumeration' && prop.options) {
    var labels = String(raw).split(';').map(function (v) { return prop.options[v] !== undefined ? prop.options[v] : v; });
    return spText(labels.join(', '));
  }
  return spText(raw);
}

/** A link to the record in HubSpot, as a spreadsheet formula. */
function spRecordLink(portalId, objectType, id) {
  var o = SP_OBJECTS[objectType];
  if (!portalId || !o) return String(id);
  var url = 'https://app.hubspot.com/contacts/' + encodeURIComponent(portalId) + '/record/' + o.typeId + '/' + encodeURIComponent(id);
  return '=HYPERLINK("' + url + '","' + String(id).replace(/"/g, '') + '")';
}

// Standpipe: reading from HubSpot with a private app token.
// `http` is a function (method, url, headers, body) => { status, text } so the same
// code runs in Apps Script (UrlFetchApp) and in tests.

var SP_API = 'https://api.hubapi.com';

function SpHubSpotError(message, status) {
  this.name = 'SpHubSpotError';
  this.message = message;
  this.status = status;
}
SpHubSpotError.prototype = Object.create(Error.prototype);

/** A HubSpot client. `sleep` waits a number of milliseconds (Utilities.sleep in Apps Script). */
function spHubSpot(token, http, sleep) {
  if (!token) throw new SpHubSpotError('Add your HubSpot private app token first: Standpipe menu, then Set up.', 0);

  function request(method, path, body) {
    for (var attempt = 0; ; attempt++) {
      var res = http(method, SP_API + path, { Authorization: 'Bearer ' + token, Accept: 'application/json' }, body ? JSON.stringify(body) : null);
      if ((res.status === 429 || res.status >= 500) && attempt < 4) {
        sleep(1000 * Math.pow(2, attempt));
        continue;
      }
      var data = null;
      try { data = res.text ? JSON.parse(res.text) : null; } catch (e) { data = null; }
      if (res.status >= 200 && res.status < 300) return data;
      throw new SpHubSpotError(spExplain(res.status, data), res.status);
    }
  }

  return {
    request: request,

    account: function () { return request('GET', '/account-info/v3/details'); },

    /** Every property of an object type, with picklist options as value-to-label maps. */
    properties: function (objectType) {
      var r = request('GET', '/crm/v3/properties/' + objectType);
      return (r && r.results || []).filter(function (p) { return !p.hidden || p.name === 'hs_object_id'; }).map(function (p) {
        var options = null;
        if (p.options && p.options.length) {
          options = {};
          p.options.forEach(function (o) { options[o.value] = o.label; });
        }
        return { name: p.name, label: p.label, type: p.type, fieldType: p.fieldType, group: p.groupName, options: options, referencedObjectType: p.referencedObjectType || null };
      }).sort(function (a, b) { return a.label.localeCompare(b.label); });
    },

    /** Owner IDs to names. */
    owners: function () {
      var map = {};
      var after = null;
      do {
        var r = request('GET', '/crm/v3/owners?limit=100' + (after ? '&after=' + encodeURIComponent(after) : ''));
        (r && r.results || []).forEach(function (o) {
          var name = [o.firstName, o.lastName].filter(Boolean).join(' ') || o.email || String(o.id);
          map[String(o.id)] = name;
          if (o.userId) map[String(o.userId)] = name;
        });
        after = r && r.paging && r.paging.next ? r.paging.next.after : null;
      } while (after);
      return map;
    },

    /** Pipeline and stage IDs to labels, for deals and tickets. */
    pipelines: function (objectType) {
      var stages = {}, pipelines = {};
      if (objectType !== 'deals' && objectType !== 'tickets') return { stages: stages, pipelines: pipelines };
      var r = request('GET', '/crm/v3/pipelines/' + objectType);
      (r && r.results || []).forEach(function (p) {
        pipelines[p.id] = p.label;
        (p.stages || []).forEach(function (s) { stages[s.id] = s.label; });
      });
      return { stages: stages, pipelines: pipelines };
    },

    /**
     * Every record, with the properties asked for. With filters it uses HubSpot's
     * search, which stops at 10,000 records; without, it lists them all.
     * @returns {{ records: Array, total: number, capped: boolean }}
     */
    records: function (objectType, properties, filters, limit) {
      var out = [];
      var after = null;
      var max = limit || 100000;
      var total = null;
      if (filters && filters.length) {
        do {
          var body = { filterGroups: [{ filters: filters }], properties: properties, limit: 100, sorts: [{ propertyName: 'hs_object_id', direction: 'ASCENDING' }] };
          if (after) body.after = after;
          var r = request('POST', '/crm/v3/objects/' + objectType + '/search', body);
          if (total === null) total = r && r.total || 0;
          out = out.concat(r && r.results || []);
          after = r && r.paging && r.paging.next ? r.paging.next.after : null;
        } while (after && out.length < Math.min(max, 10000));
        return { records: out.slice(0, max), total: total, capped: total > 10000 };
      }
      do {
        var q = 'limit=100&archived=false&properties=' + encodeURIComponent(properties.join(','));
        var page = request('GET', '/crm/v3/objects/' + objectType + '?' + q + (after ? '&after=' + encodeURIComponent(after) : ''));
        out = out.concat(page && page.results || []);
        after = page && page.paging && page.paging.next ? page.paging.next.after : null;
      } while (after && out.length < max);
      return { records: out.slice(0, max), total: out.length, capped: false };
    },
  };
}

/** HubSpot's error, in words that say what to do. */
function spExplain(status, data) {
  if (status === 401) return "HubSpot didn't accept the token. Copy the access token from your private app again: Standpipe menu, then Set up.";
  if (status === 403 || (data && data.category === 'MISSING_SCOPES')) {
    var scopes = [];
    (data && data.errors || []).forEach(function (e) { ((e.context && (e.context.requiredGranularScopes || e.context.requiredScopes)) || []).forEach(function (s) { if (scopes.indexOf(s) < 0) scopes.push(s); }); });
    return 'The private app is missing a permission' + (scopes.length ? ': add ' + scopes.join(', ') + ' under its Scopes tab.' : '. Check its Scopes tab against the list in the README.');
  }
  if (status === 429) return 'HubSpot is asking Standpipe to slow down. It will try again at the next scheduled run.';
  return 'HubSpot answered ' + status + (data && data.message ? ': ' + data.message : '.');
}

// Standpipe: one sync is one tab filled from one HubSpot object type.
//   { id, name, object, properties: [names], filters: [{ propertyName, operator, value }],
//     tab, schedule: 'hourly' | 'daily' | 'manual', hour: 0-23, lastRun, lastResult }

var SP_OPERATORS = {
  EQ: 'is', NEQ: 'is not', GT: 'is more than', GTE: 'is at least', LT: 'is less than', LTE: 'is at most',
  HAS_PROPERTY: 'has a value', NOT_HAS_PROPERTY: 'is empty', CONTAINS_TOKEN: 'contains the word',
};
var SP_SCHEDULES = { hourly: 'Every hour', daily: 'Every day', manual: 'Only when I press Sync now' };

/** Checks a sync from the sidebar, and returns it cleaned up. Throws with every problem listed. */
function spCheckSync(input, existingTabs) {
  var problems = [];
  var s = {
    id: input.id || ('s' + Math.random().toString(36).slice(2, 10)),
    name: String(input.name || '').trim().slice(0, 80),
    object: String(input.object || ''),
    properties: (input.properties || []).map(String).filter(Boolean).slice(0, 100),
    filters: (input.filters || []).filter(function (f) { return f && f.propertyName; }).slice(0, 3).map(function (f) {
      var op = SP_OPERATORS[f.operator] ? f.operator : 'EQ';
      var out = { propertyName: String(f.propertyName), operator: op };
      if (op !== 'HAS_PROPERTY' && op !== 'NOT_HAS_PROPERTY') out.value = String(f.value === undefined ? '' : f.value);
      return out;
    }),
    tab: String(input.tab || '').trim().slice(0, 90),
    schedule: SP_SCHEDULES[input.schedule] ? input.schedule : 'daily',
    hour: Math.max(0, Math.min(23, parseInt(input.hour, 10) || 7)),
    lastRun: input.lastRun || null,
    lastResult: input.lastResult || null,
  };
  if (!s.name) problems.push('Give the sync a name, like "Q4 forecast".');
  if (!SP_OBJECTS[s.object]) problems.push('Choose what to sync: deals, contacts, companies or tickets.');
  if (!s.properties.length) problems.push('Choose at least one field.');
  if (!s.tab) problems.push('Name the tab to fill.');
  if (/^Standpipe$/i.test(s.tab)) problems.push('The tab called Standpipe is for the status table. Choose another name.');
  if (existingTabs && existingTabs.indexOf(s.tab) >= 0) problems.push('Another sync already fills the tab "' + s.tab + '".');
  s.filters.forEach(function (f) {
    if (f.value !== undefined && f.value === '' && f.operator !== 'EQ' && f.operator !== 'NEQ') problems.push('Add a value for the filter on ' + f.propertyName + '.');
  });
  if (problems.length) throw new Error(problems.join(' '));
  return s;
}

/** True when a scheduled sync should run now. */
function spIsDue(sync, now) {
  if (sync.schedule === 'manual') return false;
  var last = sync.lastRun ? new Date(sync.lastRun).getTime() : 0;
  var minutes = (now.getTime() - last) / 60000;
  if (sync.schedule === 'hourly') return minutes >= 55;
  // Daily: once a day, at or after the chosen hour.
  return minutes >= 60 * 20 && now.getHours() >= sync.hour;
}

/**
 * The table for a sync: a header row, then one row per record.
 * The first column links to the record in HubSpot.
 */
function spBuildTable(sync, props, records, lookups, portalId) {
  var byName = {};
  props.forEach(function (p) { byName[p.name] = p; });
  var header = ['Record ID'].concat(sync.properties.map(function (n) { return byName[n] ? byName[n].label : n; }));
  var rows = records.map(function (r) {
    var values = r.properties || {};
    return [spRecordLink(portalId, sync.object, r.id)].concat(sync.properties.map(function (n) { return spCell(values[n], byName[n] || { name: n, type: 'string' }, lookups); }));
  });
  return { header: header, rows: rows };
}

/** Runs one sync against HubSpot and returns its table; the sheet side writes it. */
function spRunSync(sync, hs) {
  var props = hs.properties(sync.object);
  var known = {};
  props.forEach(function (p) { known[p.name] = true; });
  var missing = sync.properties.filter(function (n) { return !known[n]; });
  if (missing.length) throw new Error('These fields no longer exist in HubSpot: ' + missing.join(', ') + '. Edit the sync to remove them.');
  var needsOwners = sync.properties.some(function (n) { return n === 'hubspot_owner_id' || n === 'hs_created_by_user_id'; }) ||
    props.some(function (p) { return p.referencedObjectType === 'OWNER' && sync.properties.indexOf(p.name) >= 0; });
  var pipes = hs.pipelines(sync.object);
  var lookups = { owners: needsOwners ? hs.owners() : {}, stages: pipes.stages, pipelines: pipes.pipelines };
  var got = hs.records(sync.object, sync.properties, sync.filters);
  var portal = null;
  try { portal = hs.account().portalId; } catch (e) { portal = null; }
  var table = spBuildTable(sync, props, got.records, lookups, portal);
  table.capped = got.capped;
  table.total = got.total;
  return table;
}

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
