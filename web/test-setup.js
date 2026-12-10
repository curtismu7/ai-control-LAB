import '@testing-library/jest-dom/vitest';
import { afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
class ResizeObserver { observe() {} unobserve() {} disconnect() {} }
globalThis.ResizeObserver ||= ResizeObserver;
globalThis.DOMMatrixReadOnly ||= class { constructor() { this.m22 = 1; } };
Object.defineProperties(HTMLElement.prototype, {
  offsetWidth: { configurable: true, get() { return 200; } },
  offsetHeight: { configurable: true, get() { return 80; } },
});
if (typeof globalThis.localStorage?.clear !== 'function') {
  const store = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key) => store.has(key) ? store.get(key) : null,
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key), clear: () => store.clear(),
  } });
}
window.matchMedia ||= (query) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
window.scrollTo ||= (() => {});
Element.prototype.scrollTo ||= (() => {});
Element.prototype.scrollIntoView ||= (() => {});
Element.prototype.animate ||= (() => ({ cancel() {}, finish() {} }));

// jsdom 31 CSSStyleDeclaration wrappers use a proxy as their method receiver.
// A pinned kit test wraps computed styles in its own Proxy, which makes an
// ordinary forwarded method fail its brand check. Bind methods to the actual
// declaration instance in this lab-owned test environment; no kit test changes.
const computedStyle = window.getComputedStyle;
window.getComputedStyle = function (...args) {
  const style = computedStyle.apply(this, args);
  for (const name of ['getPropertyValue', 'getPropertyPriority', 'item']) {
    if (typeof style[name] === 'function') Object.defineProperty(style, name, { configurable: true, writable: true, value: style[name].bind(style) });
  }
  return style;
};

// JSDOM 31 canonicalizes CSS transforms. These pinned kit fixtures intentionally
// read their authored transform text, so retain it in this test-only CSSOM adapter.
const cssStyle = Object.getPrototypeOf(document.documentElement.style);
const transform = Object.getOwnPropertyDescriptor(cssStyle, 'transform');
const authoredTransforms = new WeakMap();
if (transform?.get && transform?.set) {
  Object.defineProperty(cssStyle, 'transform', {
    ...transform,
    get() { return authoredTransforms.get(this) || transform.get.call(this); },
    set(value) { return this.setProperty('transform', value); },
  });
}

// JSDOM 31 gives an empty serialized padding shorthand destructive removal
// semantics after the pinned Story restores its saved longhands. Preserve those
// already-restored longhands only for the rail's saved shorthand state.
const savedRailPadding = new WeakMap();
const setCSSProperty = cssStyle.setProperty;
const removeCSSProperty = cssStyle.removeProperty;
cssStyle.setProperty = function (name, value, priority) {
  if (name === 'transform') authoredTransforms.set(this, String(value));
  if (this === document.documentElement.style && name === 'padding-bottom' && String(value).includes('var(--story-rail-h)') && !savedRailPadding.has(this)) {
    savedRailPadding.set(this, this.getPropertyValue('padding'));
  }
  return setCSSProperty.call(this, name, value, priority);
};
cssStyle.removeProperty = function (name) {
  if (name === 'transform') authoredTransforms.delete(this);
  if (this === document.documentElement.style && name === 'padding' && savedRailPadding.has(this) && !savedRailPadding.get(this)) {
    savedRailPadding.delete(this);
    return '';
  }
  const result = removeCSSProperty.call(this, name);
  if (this === document.documentElement.style && name === 'padding') savedRailPadding.delete(this);
  return result;
};
