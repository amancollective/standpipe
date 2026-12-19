import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeGoogle, fakeHubSpot } from './harness.js';

const input = { name: 'Q4 forecast', object: 'deals', properties: ['dealname', 'amount', 'dealstage'], tab: 'Pipeline', schedule: 'hourly' };

test('the token is checked with HubSpot before it is kept', () => {
  const g = fakeGoogle(fakeHubSpot());
  assert.throws(() => g.ctx.spSaveToken('hello'), /starts with pat-/);
  assert.equal(g.ctx.spSaveToken(' pat-na1-11111111-2222-3333-4444-555555555555 ').portal, 4242);
  assert.equal(g.props.get('standpipe.token'), 'pat-na1-11111111-2222-3333-4444-555555555555');
  const state = g.ctx.spSidebarState();
  assert.equal(state.tokenSet, true);
  assert.equal(state.portal, 4242);
  g.ctx.spRemoveToken();
  assert.equal(g.ctx.spSidebarState().tokenSet, false);
  const bad = fakeGoogle(fakeHubSpot({ failWith: 401 }));
  assert.throws(() => bad.ctx.spSaveToken('pat-na1-11111111-2222-3333-4444-555555555555'), /didn't accept/);
  assert.equal(bad.props.get('standpipe.token'), undefined);
});

test('saving a scheduled sync adds one hourly trigger and the status tab', () => {
  const g = fakeGoogle(fakeHubSpot());
  g.ctx.spSaveToken('pat-na1-11111111-2222-3333-4444-555555555555');
  const s = g.ctx.spSaveSync(input);
  g.ctx.spSaveSync({ ...input, id: null, name: 'Other', tab: 'Other' });
  assert.equal(g.triggers.length, 1);
  assert.equal(g.triggers[0].getHandlerFunction(), 'spHourly');
  const status = g.sheets.get('Standpipe');
  assert.equal(status.value(1, 1), 'Sync');
  assert.equal(status.value(2, 1), 'Q4 forecast');
  assert.equal(status.value(2, 5), 'Not yet');
  assert.throws(() => g.ctx.spSaveSync({ ...input, id: null, name: 'Dupe' }), /already fills the tab "Pipeline"/);
  assert.ok(g.ctx.spLoadSyncs().some((x) => x.id === s.id));
});

test('syncing writes the table and only clears its own block next time', () => {
  const hs = fakeHubSpot({ deals: 3 });
  const g = fakeGoogle(hs);
  g.ctx.spSaveToken('pat-na1-11111111-2222-3333-4444-555555555555');
  const s = g.ctx.spSaveSync({ ...input, schedule: 'manual' });
  const r = g.ctx.spSyncNow(s.id);
  assert.equal(r.lastResult, '3 rows');
  const tab = g.sheets.get('Pipeline');
  assert.equal(tab.value(1, 2), 'Deal name');
  assert.equal(tab.value(4, 3), 3000);
  assert.equal(tab.frozen, 1);
  // Someone adds a formula to the right of the table, and a note below another column.
  tab.cells.set('2,10', '=C2*0.2');
  hs.route = ((orig) => (m, u, b) => { const [st, d] = orig(m, u, b); if (d?.results && /objects\/deals$/.test(new URL(u).pathname)) d.results = d.results.slice(0, 1); return [st, d]; })(hs.route);
  g.ctx.spSyncNow(s.id);
  assert.equal(tab.value(2, 10), '=C2*0.2', 'their formula stays');
  assert.equal(tab.value(3, 2), undefined, 'rows from the last sync are cleared');
  assert.equal(tab.value(2, 2), '\'=IMPORTXML("http://evil")');
  assert.equal(g.ctx.spLoadSyncs()[0].lastResult, '1 row');
  assert.equal(g.sheets.get('Standpipe').value(2, 6), '1 row');
});

test('a failed sync is reported, and the others still run', () => {
  const g = fakeGoogle(fakeHubSpot());
  g.ctx.spSaveToken('pat-na1-11111111-2222-3333-4444-555555555555');
  g.ctx.spSaveSync({ ...input, schedule: 'manual' });
  g.ctx.spSaveSync({ ...input, id: null, name: 'Broken', tab: 'Broken', properties: ['nope'], schedule: 'manual' });
  g.ctx.spSyncAllFromMenu();
  const syncs = g.ctx.spLoadSyncs();
  assert.equal(syncs.find((x) => x.name === 'Q4 forecast').lastResult, '3 rows');
  assert.match(syncs.find((x) => x.name === 'Broken').lastResult, /^Stopped: These fields no longer exist/);
  assert.match(g.toasts[0], /Q4 forecast: 3 rows/);
});

test('the hourly trigger runs only what is due', () => {
  const hs = fakeHubSpot();
  const g = fakeGoogle(hs);
  g.ctx.spSaveToken('pat-na1-11111111-2222-3333-4444-555555555555');
  g.ctx.spSaveSync({ ...input, schedule: 'hourly' });
  g.ctx.spSaveSync({ ...input, id: null, name: 'By hand', tab: 'Manual', schedule: 'manual' });
  g.ctx.spHourly();
  assert.ok(g.sheets.get('Pipeline'));
  assert.equal(g.sheets.get('Manual'), undefined);
  const before = hs.calls.length;
  g.ctx.spHourly();
  assert.equal(hs.calls.length, before, 'ran an hour ago, so not again yet');
});

test('the built file matches src/', async () => {
  const { execFileSync } = await import('node:child_process');
  execFileSync(process.execPath, [new URL('../scripts/build.mjs', import.meta.url).pathname, '--check']);
});
