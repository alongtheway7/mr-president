import assert from 'node:assert/strict';
import test from 'node:test';
import { civicBeliefsFor } from '../src/civic-beliefs.mjs';
import { CIVIC_BELIEF_QUESTIONS } from '../src/civic-belief-questions.mjs';

const readMetric = (region, start, id) => civicBeliefsFor(region, start)?.metrics.find(metric => metric.id === id);

test('civic beliefs expose sourced survey shares and preserve their separate observation dates', () => {
  const result = civicBeliefsFor('United States of America', 2026);
  assert.deepEqual(result.metrics.map(metric => metric.id), CIVIC_BELIEF_QUESTIONS.map(question => question.id));
  assert.equal(readMetric('United States', 2026, 'social-trust').share, 37);
  assert.equal(readMetric('United States', 2026, 'social-trust').dateLabel, 'Survey wave ending 2022');
  assert.equal(readMetric('United States', 2026, 'science-trust').share, 87.4);
  assert.equal(readMetric('United States', 2026, 'science-trust').n, 1000);
  assert.equal(readMetric('Afghanistan', 2019, 'science-trust').share, 68);
  assert.equal(readMetric('United Kingdom', 2026, 'social-trust').scope, 'England, Scotland, and Wales');
});

test('no survey result is backdated, inferred from a regime, or moved across successor borders', () => {
  assert.equal(civicBeliefsFor('United States', 1800), null);
  assert.equal(readMetric('United States', 2022, 'social-trust').year, 2014);
  assert.equal(readMetric('United States', 2025, 'science-trust').year, 2020);
  assert.equal(civicBeliefsFor({ historicalName: 'Soviet Union', isoA3: 'RUS' }, 1991), null);
  assert.equal(civicBeliefsFor({ historicalName: 'East Germany', isoA3: 'DEU' }, 1990), null);
  assert.equal(civicBeliefsFor('Germany', 1992), null);
  assert.equal(civicBeliefsFor('North Korea', 2026), null);
  assert.ok(civicBeliefsFor('South Korea', 2026));
});
