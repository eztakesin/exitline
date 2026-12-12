import test from 'node:test';
import assert from 'node:assert/strict';
import { assessPosition, clips, daysToExit, grade, impact, maxSizeForCap } from '../src/model.mjs';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} is not near ${b}`);

test('impact follows the constant-product formula', () => {
  near(impact(1000, 9000), 0.1);
  assert.equal(impact(0, 9000), 0);
  assert.equal(impact(1000, 0), null);
  assert.equal(impact(1000, null), null);
});

test('maxSizeForCap inverts impact', () => {
  const depth = 250_000;
  for (const cap of [0.01, 0.02, 0.05]) near(impact(maxSizeForCap(cap, depth), depth), cap);
  assert.equal(maxSizeForCap(0.01, 0), null);
  assert.equal(maxSizeForCap(1, 1000), null);
});

test('daysToExit and clips', () => {
  near(daysToExit(1000, 5000, 0.1), 2);
  assert.equal(daysToExit(1000, 0, 0.1), null);
  assert.equal(daysToExit(0, 0, 0.1), 0);
  assert.equal(clips(1000, 300), 4);
  assert.equal(clips(1000, null), null);
});

test('grades', () => {
  assert.equal(grade(null), 'no-pool');
  assert.equal(grade(0.001), 'liquid');
  assert.equal(grade(0.03), 'tight');
  assert.equal(grade(0.1), 'thin');
  assert.equal(grade(0.5), 'trapped');
});

test('assessPosition ties the pieces together', () => {
  const a = assessPosition({ valueUsd: 1000, depthUsd: 9000, vol24Usd: 5000 });
  near(a.impact, 0.1);
  near(a.exitValueUsd, 900);
  near(a.haircutUsd, 100);
  near(a.daysToExit, 2);
  assert.equal(a.grade, 'thin');
  assert.equal(a.sizing.length, 3);
  const none = assessPosition({ valueUsd: 1000, depthUsd: 0, vol24Usd: null });
  assert.equal(none.exitValueUsd, null);
  assert.equal(none.grade, 'no-pool');
});
