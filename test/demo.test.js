import test from 'node:test';
import A from 'node:assert/strict';
import { demoBook } from '../web/demo.js';
import { monthReport } from '../core/insight.js';
import { recurring } from '../core/recurring.js';
import { monthOf, tw } from '../core/time.js';
test('示範在任何一天打開都正常：月初、月底、閏年、跨年', () => {
  for (const d of ['2026-12-24T20:00', '2027-01-01T00:10', '2027-03-01T09:00', '2027-03-31T23:50', '2028-02-29T12:00', '2027-01-02T08:00']) {
    const now = Date.parse(d + '+08:00'), s = demoBook(now), m = monthReport(s.rows, monthOf(now), now);
    A.equal(s.rows.filter((r) => r.status === 'pending').length, 3, d); A.ok(s.rows.every((r) => r.at <= now), d); A.ok(m.says.length || m.why, d);
    const t = tw(now); if (t.d > 6) A.ok(recurring(s.rows, now).list.some((x) => x.rise), d);
  }
});
