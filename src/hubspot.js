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
