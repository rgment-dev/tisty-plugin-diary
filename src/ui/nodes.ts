// What a template holds is out of reach of a search, and nobody sees it.
const NEVER = "script, iframe, object, embed, template";
const ADDRESSES = new Set(["href", "src", "action", "formaction", "from", "to", "by", "values"]);

// The browser skips the blanks in an address, and an animation gives several in one attribute.
const isCode = (address: string): boolean =>
  /(?:^|;)javascript:/i.test(address.replace(/[\0-\x20]+/g, ""));

const runs = ({ name, localName, value }: Attr): boolean =>
  name.startsWith("on") || (ADDRESSES.has(localName) && isCode(value));

/**
 * What Tisty drew, as nodes with nothing in them that could run. They belong to a page that is never shown, so they bring
 * no photo and no sound until they are imported into this one.
 */
export function nodesOf(html: string): DocumentFragment {
  // Without the doctype a table would stay inside the paragraph before it, and what comes before the body would be lost.
  const page = new DOMParser().parseFromString(`<!doctype html><body>${html}`, "text/html");
  for (const one of page.querySelectorAll(NEVER)) one.remove();
  for (const one of page.body.querySelectorAll("*"))
    for (const said of [...one.attributes]) if (runs(said)) one.removeAttributeNode(said);
  const nodes = page.createDocumentFragment();
  nodes.append(...page.body.childNodes);
  return nodes;
}
