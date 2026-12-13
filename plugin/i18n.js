// The build embeds all seven catalogs before this script. Startup stays offline.
window.clipI18n = (() => {
  const catalogs = window.clipLocales || {};
  let locale = "en";
  let labels;

  function t(english, values) {
    const catalog = catalogs[locale] || {};
    const phrase = Object.hasOwn(catalog, english) ? catalog[english] : english;
    if (!values || typeof phrase !== "string") return phrase;
    return phrase.replace(/\{([a-zA-Z]+)\}/g, (token, key) =>
      Object.hasOwn(values, key) ? String(values[key]) : token);
  }

  // Cache the initial text nodes once. Never rescan a preview, device name,
  // history entry or file label that a user or an MCP client supplied.
  function staticLabels() {
    const items = [];
    function visit(element) {
      if (["SCRIPT", "STYLE", "PRE", "TEXTAREA"].includes(element.tagName)) return;
      for (const attr of ["placeholder", "aria-label", "title", "alt"]) {
        const source = element.getAttribute?.(attr);
        if (source) items.push(() => element.setAttribute(attr, t(source)));
      }
      for (const child of element.childNodes || []) {
        if (child.nodeType === 1) visit(child);
        if (child.nodeType !== 3) continue;
        const original = child.nodeValue;
        const key = original.trim();
        if (key && Object.hasOwn(catalogs.en || {}, key)) {
          items.push(() => { child.nodeValue = original.replace(key, () => t(key)); });
        }
      }
    }
    visit(document.body);
    return items;
  }

  function init(requested) {
    const host = window.Asc?.plugin;
    const preferred = requested || host?.info?.lang || host?.lang || window.navigator?.language || "en";
    const base = String(preferred).toLowerCase().split(/[-_]/)[0];
    locale = Object.hasOwn(catalogs, base) ? base : "en";
    if (document.documentElement) document.documentElement.lang = locale === "zh" ? "zh-Hans" : locale;
    if (document.body) {
      labels ??= staticLabels();
      for (const translate of labels) translate();
    }
    return locale;
  }

  return { init, t, get locale() { return locale; } };
})();
