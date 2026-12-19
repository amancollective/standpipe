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
