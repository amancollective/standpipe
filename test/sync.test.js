import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeGoogle, fakeHubSpot } from './harness.js';

const base = { name: 'Pipeline', object: 'deals', properties: ['dealname', 'amount', 'dealstage', 'hubspot_owner_id', 'closedate', 'deal_type'], tab: 'Pipeline', schedule: 'daily', hour: 7 };

test('syncs are checked, with every problem listed', () => {
  const { ctx } = fakeGoogle(fakeHubSpot());
  const s = ctx.spCheckSync({ ...base, filters: [{ propertyName: 'dealstage', operator: 'NEQ', value: 'closedlost' }, { propertyName: 'amount', operator: 'HAS_PROPERTY', value: 'x' }] });
  assert.match(s.id, /^s[a-z0-9]+$/);
  assert.deepEqual(JSON.parse(JSON.stringify(s.filters)), [{ propertyName: 'dealstage', operator: 'NEQ', value: 'closedlost' }, { propertyName: 'amount', operator: 'HAS_PROPERTY' }]);
  assert.throws(() => ctx.spCheckSync({ object: 'leads', tab: 'Standpipe' }), (e) => ['Give the sync a name', 'Choose what to sync', 'at least one field', 'status table'].every((x) => e.message.includes(x)));
  assert.throws(() => ctx.spCheckSync(base, ['Pipeline']), /already fills the tab "Pipeline"/);
  assert.equal(ctx.spCheckSync({ ...base, schedule: 'weekly', hour: 99 }).schedule, 'daily');
  assert.equal(ctx.spCheckSync({ ...base, hour: 99 }).hour, 23);
});

test('scheduled syncs come due', () => {
  const { ctx } = fakeGoogle(fakeHubSpot());
  const at = (h, m = 0) => new Date(2026, 11, 19, h, m);
  assert.equal(ctx.spIsDue({ schedule: 'manual' }, at(9)), false);
  assert.equal(ctx.spIsDue({ schedule: 'hourly', lastRun: at(8).toISOString() }, at(8, 50)), false);
  assert.equal(ctx.spIsDue({ schedule: 'hourly', lastRun: at(8).toISOString() }, at(9)), true);
  assert.equal(ctx.spIsDue({ schedule: 'daily', hour: 7, lastRun: null }, at(6)), false, 'not before the chosen hour');
  assert.equal(ctx.spIsDue({ schedule: 'daily', hour: 7, lastRun: null }, at(7)), true);
  assert.equal(ctx.spIsDue({ schedule: 'daily', hour: 7, lastRun: at(7).toISOString() }, at(15)), false, 'once a day');
});

test('a sync builds a table with labels, names, numbers and links', () => {
  const hs = fakeHubSpot();
  const { ctx } = fakeGoogle(hs);
  const client = ctx.spHubSpot('pat-na1-123', ctx.spHttp, () => {});
  const t = ctx.spRunSync(ctx.spCheckSync(base), client);
  assert.deepEqual([...t.header], ['Record ID', 'Deal name', 'Amount', 'Deal stage', 'Deal owner', 'Close date', 'Deal type']);
  assert.equal(t.rows.length, 3);
  const [first, , third] = t.rows;
  assert.match(first[0], /^=HYPERLINK\("https:\/\/app\.hubspot\.com\/contacts\/4242\/record\/0-3\/1001","1001"\)$/);
  assert.equal(first[1], '\'=IMPORTXML("http://evil")', 'CRM text never runs as a formula');
  assert.equal(first[2], 1000);
  assert.equal(first[3], 'Appointment scheduled');
  assert.equal(third[3], 'Closed won');
  assert.equal(first[4], 'Maya Rao');
  assert.equal(first[5].toISOString(), '2026-12-31T00:00:00.000Z');
  assert.equal(first[6], 'New business, Existing business');
});

test('filters use search; fields that disappeared stop the sync with a reason', () => {
  const hs = fakeHubSpot({ deals: 5 });
  const { ctx } = fakeGoogle(hs);
  const client = ctx.spHubSpot('pat-na1-123', ctx.spHttp, () => {});
  const t = ctx.spRunSync(ctx.spCheckSync({ ...base, filters: [{ propertyName: 'dealstage', operator: 'NEQ', value: 'closedwon' }] }), client);
  assert.equal(t.rows.length, 4);
  assert.ok(hs.calls.some((c) => c.path === '/crm/v3/objects/deals/search'));
  assert.throws(() => ctx.spRunSync(ctx.spCheckSync({ ...base, properties: ['dealname', 'gone_field'] }), client), /no longer exist in HubSpot: gone_field/);
});

test('large lists are read page by page', () => {
  const hs = fakeHubSpot({ deals: 250 });
  const { ctx } = fakeGoogle(hs);
  const r = ctx.spHubSpot('pat-na1-1', ctx.spHttp, () => {}).records('deals', ['dealname'], []);
  assert.equal(r.records.length, 250);
  assert.equal(hs.calls.filter((c) => c.path === '/crm/v3/objects/deals').length, 3);
});

test('HubSpot errors say what to do', () => {
  const { ctx } = fakeGoogle(fakeHubSpot({ failWith: 403 }));
  const client = ctx.spHubSpot('pat-na1-1', ctx.spHttp, () => {});
  assert.throws(() => client.properties('deals'), /add crm\.objects\.deals\.read under its Scopes tab/);
  assert.match(ctx.spExplain(401, null), /didn't accept the token/);
  assert.throws(() => ctx.spHubSpot('', ctx.spHttp), /Add your HubSpot private app token/);
});

test('busy and failing answers are retried a few times', () => {
  const hs = fakeHubSpot();
  let n = 0;
  const route = hs.route;
  hs.route = (...a) => (++n < 3 ? [429, {}] : route(...a));
  const { ctx } = fakeGoogle(hs);
  const waits = [];
  assert.equal(ctx.spHubSpot('pat-na1-1', ctx.spHttp, (ms) => waits.push(ms)).account().portalId, 4242);
  assert.deepEqual(waits, [1000, 2000]);
});
