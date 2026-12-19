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
