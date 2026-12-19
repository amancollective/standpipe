import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeGoogle, fakeHubSpot } from './harness.js';

const { ctx } = fakeGoogle(fakeHubSpot());

test('text that looks like a formula stays text', () => {
  assert.equal(ctx.spText('=IMPORTXML("x")'), '\'=IMPORTXML("x")');
  assert.equal(ctx.spText('+44 20'), "'+44 20");
  assert.equal(ctx.spText('@maya'), "'@maya");
  assert.equal(ctx.spText('Plain'), 'Plain');
});

test('cells get the right type', () => {
  assert.equal(ctx.spCell('1250.5', { type: 'number' }), 1250.5);
  assert.equal(ctx.spCell('n/a', { type: 'number' }), 'n/a');
  assert.equal(ctx.spCell('true', { type: 'bool' }), true);
  const d = ctx.spCell('2026-12-31', { type: 'date' });
  assert.deepEqual([d.getFullYear(), d.getMonth(), d.getDate()], [2026, 11, 31], 'date-only values keep their day');
  assert.equal(ctx.spCell('2026-12-31T15:30:00Z', { type: 'datetime' }).toISOString(), '2026-12-31T15:30:00.000Z');
  assert.equal(ctx.spCell('1767225600000', { type: 'datetime' }).toISOString(), '2026-01-01T00:00:00.000Z');
  assert.equal(ctx.spCell(null, { type: 'string' }), '');
});

test('IDs become names', () => {
  const lookups = { owners: { 77: 'Maya Rao' }, stages: { closedwon: 'Closed won' }, pipelines: { default: 'Sales pipeline' } };
  assert.equal(ctx.spCell('77', { name: 'hubspot_owner_id', type: 'enumeration' }, lookups), 'Maya Rao');
  assert.equal(ctx.spCell('78', { name: 'hubspot_owner_id', type: 'enumeration' }, lookups), '78');
  assert.equal(ctx.spCell('closedwon', { name: 'dealstage', type: 'enumeration' }, lookups), 'Closed won');
  assert.equal(ctx.spCell('default', { name: 'pipeline', type: 'enumeration' }, lookups), 'Sales pipeline');
  assert.equal(ctx.spCell('a;b;c', { name: 'x', type: 'enumeration', options: { a: 'Apple', b: 'Banana' } }), 'Apple, Banana, c');
});

test('record links', () => {
  assert.equal(ctx.spRecordLink(4242, 'deals', '1001'), '=HYPERLINK("https://app.hubspot.com/contacts/4242/record/0-3/1001","1001")');
  assert.equal(ctx.spRecordLink(null, 'deals', '1001'), '1001');
});
