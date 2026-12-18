// Browser globals the site modules touch, for running them under Node.
// Import this before any module from site/js.

// htmlToText parses comment HTML with DOMParser; plain text is enough here.
globalThis.DOMParser = class {
  parseFromString(html) {
    return { querySelectorAll: () => [], body: { textContent: html.replace(/<[^>]*>/g, ' ') } };
  }
};

const memoryStorage = () => {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
    clear: () => data.clear(),
  };
};
globalThis.localStorage = memoryStorage();
globalThis.sessionStorage = memoryStorage();
