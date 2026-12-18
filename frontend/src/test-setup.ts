import "@testing-library/jest-dom/vitest";

// jsdom measures nothing and has no ResizeObserver, which Svelte's size bindings use: one that
// never reports leaves every measured size at 0.
globalThis.ResizeObserver ??= class {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
};

// jsdom lays nothing out, so it has nothing to scroll into view.
Element.prototype.scrollIntoView ??= function () {};
