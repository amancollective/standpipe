// Runs the built Apps Script file in Node, with a pretend Google and HubSpot.
import fs from 'node:fs';
import vm from 'node:vm';

export function fakeHubSpot({ deals = 3, failWith = null } = {}) {
  const calls = [];
  const properties = {
    deals: [
      { name: 'dealname', label: 'Deal name', type: 'string', fieldType: 'text', groupName: 'dealinformation' },
      { name: 'amount', label: 'Amount', type: 'number', fieldType: 'number', groupName: 'dealinformation' },
      { name: 'closedate', label: 'Close date', type: 'datetime', fieldType: 'date', groupName: 'dealinformation' },
      { name: 'dealstage', label: 'Deal stage', type: 'enumeration', fieldType: 'select', groupName: 'dealinformation', options: [{ value: 'appointmentscheduled', label: 'Appointment scheduled' }] },
      { name: 'pipeline', label: 'Pipeline', type: 'enumeration', fieldType: 'select', groupName: 'dealinformation' },
      { name: 'hubspot_owner_id', label: 'Deal owner', type: 'enumeration', fieldType: 'select', groupName: 'dealinformation', referencedObjectType: 'OWNER' },
      { name: 'deal_type', label: 'Deal type', type: 'enumeration', fieldType: 'checkbox', groupName: 'dealinformation', options: [{ value: 'newbusiness', label: 'New business' }, { value: 'existingbusiness', label: 'Existing business' }] },
      { name: 'is_secret', label: 'Hidden one', type: 'string', hidden: true },
    ],
  };
  const records = Array.from({ length: deals }, (_, i) => ({ id: String(1001 + i), properties: {
    dealname: i === 0 ? '=IMPORTXML("http://evil")' : `Deal ${i + 1}`, amount: String(1000 * (i + 1)), closedate: '2026-12-31T00:00:00Z',
    dealstage: i === 2 ? 'closedwon' : 'appointmentscheduled', pipeline: 'default', hubspot_owner_id: '77', deal_type: 'newbusiness;existingbusiness',
  } }));
  const route = (method, url, body) => {
    const u = new URL(url);
    calls.push({ method, path: u.pathname, query: u.search, body });
    if (failWith) return [failWith, { message: 'nope', category: failWith === 403 ? 'MISSING_SCOPES' : '', errors: [{ context: { requiredGranularScopes: ['crm.objects.deals.read'] } }] }];
    if (u.pathname === '/account-info/v3/details') return [200, { portalId: 4242 }];
    if (u.pathname === '/crm/v3/properties/deals') return [200, { results: properties.deals }];
    if (u.pathname === '/crm/v3/owners') return [200, { results: [{ id: '77', firstName: 'Maya', lastName: 'Rao', email: 'maya@example.com' }] }];
    if (u.pathname === '/crm/v3/pipelines/deals') return [200, { results: [{ id: 'default', label: 'Sales pipeline', stages: [{ id: 'appointmentscheduled', label: 'Appointment scheduled' }, { id: 'closedwon', label: 'Closed won' }] }] }];
    if (u.pathname === '/crm/v3/objects/deals' && method === 'GET') {
      const after = Number(u.searchParams.get('after') || 0);
      const page = records.slice(after, after + 100);
      return [200, { results: page, ...(after + 100 < records.length ? { paging: { next: { after: String(after + 100) } } } : {}) }];
    }
    if (u.pathname === '/crm/v3/objects/deals/search') {
      const b = JSON.parse(body);
      const hit = records.filter((r) => b.filterGroups[0].filters.every((f) => (f.operator === 'EQ' ? r.properties[f.propertyName] === f.value : r.properties[f.propertyName] !== f.value)));
      const after = Number(b.after || 0);
      return [200, { total: hit.length, results: hit.slice(after, after + 100), ...(after + 100 < hit.length ? { paging: { next: { after: String(after + 100) } } } : {}) }];
    }
    return [404, { message: 'not found' }];
  };
  return { calls, route };
}

export function fakeGoogle(hs) {
  const props = new Map();
  const triggers = [];
  const sheets = new Map();
  const toasts = [];
  function sheet(name) {
    const cells = new Map();
    const s = {
      name, cells, frozen: 0, bold: [],
      getRange: (r, c, nr = 1, nc = 1) => ({
        setValues: (vals) => {
          if (vals.length !== nr || vals.some((row) => row.length !== nc)) throw new Error('The number of rows or columns in the data does not match the range.');
          vals.forEach((row, i) => row.forEach((v, j) => cells.set(`${r + i},${c + j}`, v)));
        },
        clearContent: () => { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) cells.delete(`${r + i},${c + j}`); },
        setFontWeight: (w) => s.bold.push([r, c, nr, nc, w]),
      }),
      setFrozenRows: (n) => { s.frozen = n; },
      clearContents: () => cells.clear(),
      value: (r, c) => cells.get(`${r},${c}`),
      height: () => Math.max(0, ...[...cells.keys()].map((k) => Number(k.split(',')[0]))),
    };
    return s;
  }
  const ss = {
    getSheetByName: (n) => sheets.get(n) ?? null,
    insertSheet: (n) => { const s = sheet(n); sheets.set(n, s); return s; },
    toast: (msg) => toasts.push(msg),
  };
  const ctx = {
    console,
    SpreadsheetApp: { getActiveSpreadsheet: () => ss, getUi: () => ({ createMenu: () => ({ addItem() { return this; }, addToUi() {} }), showSidebar() {} }) },
    PropertiesService: { getDocumentProperties: () => ({ getProperty: (k) => props.get(k) ?? null, setProperty: (k, v) => props.set(k, String(v)), deleteProperty: (k) => props.delete(k) }) },
    UrlFetchApp: { fetch: (url, o) => { const [status, data] = hs.route(String(o.method || 'get').toUpperCase(), url, o.payload ?? null); return { getResponseCode: () => status, getContentText: () => JSON.stringify(data) }; } },
    ScriptApp: { getProjectTriggers: () => triggers, newTrigger: (fn) => ({ timeBased: () => ({ everyHours: (h) => ({ create: () => triggers.push({ getHandlerFunction: () => fn, hours: h }) }) }) }) },
    LockService: { getDocumentLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    Utilities: { sleep() {} },
    HtmlService: { createHtmlOutputFromFile: () => ({ setTitle() { return this; } }) },
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL('../apps-script/Standpipe.gs', import.meta.url), 'utf8'), ctx);
  return { ctx, ss, sheets, props, triggers, toasts };
}
