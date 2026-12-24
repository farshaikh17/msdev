// Changes what's on screen in place. Whatever stays the same keeps its scroll, its focus and its movement,
// so switches slide and lamps fade instead of the page being swapped for a new one.
const keyOf = (n) => (n.nodeType === 1 ? n.dataset?.k || n.dataset?.key || n.id || null : null);
const alike = (a, b) => a.nodeType === b.nodeType && a.nodeName === b.nodeName && keyOf(a) === keyOf(b);

/** One listener for every handler, so a redrawn element can take over new handlers without adding listeners. */
export const hear = (ev) => ev.currentTarget._on?.[ev.type]?.(ev);

/** Make `parent` hold `kids`, reusing what's there. An element with data-asis is left as it was. */
export function patch(parent, kids) {
  const keyed = new Map();
  for (const c of parent.children) { const k = keyOf(c); if (k && !keyed.has(k)) keyed.set(k, c); }
  let at = parent.firstChild;
  for (const f of kids) {
    const k = keyOf(f);
    let m = k ? keyed.get(k) : at;
    if (!k) while (m && keyOf(m)) m = m.nextSibling;
    if (!m || !alike(m, f)) { parent.insertBefore(f, at); continue; }
    if (k) keyed.delete(k);
    if (m === at) at = at.nextSibling; else parent.insertBefore(m, at);
    renew(m, f);
  }
  while (at) { const next = at.nextSibling; at.remove(); at = next; }
}

function renew(m, f) {
  if (m.nodeType !== 1) { if (m.nodeValue !== f.nodeValue) m.nodeValue = f.nodeValue; return; }
  if (f.dataset?.asis != null) return;
  if (m.namespaceURI.endsWith("svg")) { if (!m.isEqualNode(f)) m.replaceWith(f); return; }
  for (const { name, value } of f.attributes) if (m.getAttribute(name) !== value) m.setAttribute(name, value);
  // A person opened a <details> themselves, so it stays open.
  for (const { name } of [...m.attributes]) if (!f.hasAttribute(name) && !(name === "open" && m.nodeName === "DETAILS")) m.removeAttribute(name);
  for (const type in f._on) if (!m._on?.[type]) m.addEventListener(type, hear);
  m._on = f._on;
  if (m.nodeName === "TEXTAREA") { if (m.value !== f.value) m.value = f.value; return; }
  patch(m, [...f.childNodes]);
  if (["INPUT", "SELECT"].includes(m.nodeName) && m.value !== f.value) m.value = f.value;
}
