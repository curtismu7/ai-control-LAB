import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('lab-owned CSS has no forbidden priority override and retired mock styles are not checked app CSS', () => {
  assert.doesNotMatch(source('web/src/app.css'), /!important/);
  for (const name of ['ui-mock.css', 'shared-ui.css', 'ui-mock.js', 'index.html']) assert.equal(existsSync(new URL(`../docs/${name}`, import.meta.url)), false, `retired static reference ${name} must be removed`);
});

test('lab Vitest setup explicitly owns the jsdom 31 getComputedStyle receiver compatibility', () => {
  const setup = source('web/test-setup.js');
  assert.match(setup, /getComputedStyle/);
  assert.match(setup, /getPropertyValue/);
  assert.match(setup, /\.bind\(style\)/, 'bind style methods before testing-library reads them through a Proxy');
});
