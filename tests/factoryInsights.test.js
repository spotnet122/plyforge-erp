import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SEED_FACTORY_DATA } from '../src/data/seedFactoryData.js';
import { analyzeFactory } from '../src/utils/factoryInsights.js';

test('rule-based advisor cites records and does not mutate factory data', () => {
  const data = structuredClone(SEED_FACTORY_DATA);
  const before = JSON.stringify(data);
  const result = analyzeFactory(data);
  assert.ok(result.findings.some((item) => item.ref === 'demo-job-received' || item.ref === 'JOB-DEMO-3'));
  assert.ok(result.findings.some((item) => item.area === 'Stock'));
  assert.ok(result.findings.some((item) => item.area === 'Purchase'));
  assert.ok(result.products.length > 0);
  assert.equal(JSON.stringify(data), before);
});

test('aged contractor and delivery records trigger actionable alerts', () => {
  const data = structuredClone(SEED_FACTORY_DATA);
  const oldDate = '2026-11-01';
  data.contractJobs.find((item) => item.status === 'ISSUED').date = oldDate;
  data.bills.find((item) => item.id === 'b-102').shipments[0].date = oldDate;
  const report = analyzeFactory(data, '2026-12-13');
  assert.ok(report.findings.some((item) => item.title.includes('awaiting receipt')));
  assert.ok(report.findings.some((item) => item.title.includes('no delivery confirmation')));
});
