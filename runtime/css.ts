export interface SimpleSelector {
  tag?: string;
  id?: string;
  classes: string[];
}

export interface ParsedStyleRule {
  parts: SimpleSelector[];
  pseudo?: "hover" | "active";
  specificity: number;
  order: number;
  declarations: Record<string, string>;
}

interface CompiledRule extends ParsedStyleRule {
  rank: number;
  props: Record<string, any>;
  clears: string[] | null;
}

export interface Stylesheet {
  vars: Record<string, string>;
  rules: ParsedStyleRule[];
}

interface CompiledStylesheet {
  vars: Record<string, string>;
  resolvedVars: Record<string, string>;
  resolvedNumbers: Record<string, number>;
  rules: CompiledRule[];
  byId: Map<string, CompiledRule[]>;
  byClass: Map<string, CompiledRule[]>;
  byTag: Map<string, CompiledRule[]>;
  universal: CompiledRule[];
}

export interface CssElementInfo {
  tag: string;
  tags?: string[];
  id?: string;
  classes: string[];
}

const EMPTY_OBJECT: Record<string, any> = Object.freeze({});
const EMPTY_STRINGS: string[] = [];

const EMPTY_SHEET: CompiledStylesheet = {
  vars: {},
  resolvedVars: {},
  resolvedNumbers: {},
  rules: [],
  byId: new Map(),
  byClass: new Map(),
  byTag: new Map(),
  universal: [],
};

const WEIGHT_MAP: Record<string, string> = {
  "100": "ultralight",
  "200": "thin",
  "300": "light",
  "400": "regular",
  "500": "medium",
  "600": "semibold",
  "700": "bold",
  "800": "heavy",
  "900": "heavy",
  normal: "regular",
  bold: "bold",
  semibold: "semibold",
  medium: "medium",
  light: "light",
  thin: "thin",
  ultralight: "ultralight",
  heavy: "heavy",
};

const ALIGN_MAP: Record<string, string> = {
  "flex-start": "start",
  start: "start",
  "flex-end": "end",
  end: "end",
  center: "center",
  stretch: "stretch",
  "space-between": "between",
  between: "between",
  "space-around": "around",
  around: "around",
};

const SURFACE_CSS_KEYS = new Set([
  "anchor",
  "screen",
  "x",
  "y",
  "width",
  "height",
  "marginX",
  "marginY",
  "level",
  "fullscreen",
  "showInFullscreen",
  "clickThrough",
  "suppressMenuBar",
  "replacesDock",
  "reserveSpace",
  "draggable",
  "rememberPosition",
  "background",
  "borderColor",
  "borderWidth",
  "blur",
  "appearance",
  "shadow",
  "radius",
  "spring",
  "enter",
  "exit",
]);

const PATCH_KEYS = new Set(["opacity", "scale", "rotation", "offsetX", "offsetY", "background", "borderColor", "radius"]);

export function parseStylesheet(css: string): Stylesheet {
  const cleaned = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const vars: Record<string, string> = {};
  const rules: ParsedStyleRule[] = [];
  let order = 0;

  const blockPattern = /([^{}]+)\{([^{}]*)\}/g;
  let match: RegExpExecArray | null;
  while ((match = blockPattern.exec(cleaned)) !== null) {
    const rawSelectors = match[1]!.trim();
    const rawBody = match[2]!.trim();
    if (!rawSelectors || !rawBody) continue;

    const declarations: Record<string, string> = {};
    let hasDecl = false;
    for (const part of rawBody.split(";")) {
      const colon = part.indexOf(":");
      if (colon <= 0) continue;
      const prop = part.slice(0, colon).trim();
      const val = part.slice(colon + 1).trim();
      if (!prop || !val) continue;
      if (prop.startsWith("--")) {
        vars[prop] = val;
      } else {
        declarations[prop.toLowerCase()] = val;
        hasDecl = true;
      }
    }

    if (!hasDecl) continue;

    for (const sel of rawSelectors.split(",")) {
      const trimmed = sel.trim();
      if (!trimmed || trimmed === ":root") continue;
      const parsed = parseSelectorChain(trimmed, order++, declarations);
      if (parsed) rules.push(parsed);
    }
  }

  return { vars, rules };
}

function parseSimplePart(part: string): { selector: SimpleSelector; specificity: number } | null {
  if (part === "*") {
    return { selector: { classes: [] }, specificity: 0 };
  }
  if (/[:>~+]/.test(part.replace(/#[^.#\s]+/g, ""))) {
    return null;
  }

  let tag: string | undefined;
  let id: string | undefined;
  const classes: string[] = [];
  let specificity = 0;

  const tokenPattern = /(#[\w:-]+|\.[a-zA-Z0-9_-]+|[a-zA-Z][a-zA-Z0-9_-]*)/g;
  let consumed = 0;
  let match: RegExpExecArray | null;
  while ((match = tokenPattern.exec(part)) !== null) {
    if (match.index !== consumed) return null;
    consumed += match[0].length;
    const token = match[0];
    if (token.startsWith("#")) {
      id = token.slice(1);
      specificity += 100;
    } else if (token.startsWith(".")) {
      classes.push(token.slice(1));
      specificity += 10;
    } else {
      tag = token.toLowerCase();
      specificity += 1;
    }
  }
  if (consumed !== part.length || (!tag && !id && classes.length === 0)) return null;
  return { selector: { tag, id, classes }, specificity };
}

function parseSelectorChain(
  selector: string,
  order: number,
  declarations: Record<string, string>,
): ParsedStyleRule | null {
  const segments = selector.split(/\s+/).filter(Boolean);
  if (segments.length === 0) return null;

  let pseudo: "hover" | "active" | undefined;
  const last = segments[segments.length - 1]!;
  if (last.endsWith(":hover")) {
    pseudo = "hover";
    segments[segments.length - 1] = last.slice(0, -6);
  } else if (last.endsWith(":active")) {
    pseudo = "active";
    segments[segments.length - 1] = last.slice(0, -7);
  }

  const parts: SimpleSelector[] = [];
  let specificity = pseudo ? 10 : 0;
  for (const seg of segments) {
    const parsed = parseSimplePart(seg);
    if (!parsed) return null;
    parts.push(parsed.selector);
    specificity += parsed.specificity;
  }
  return { parts, pseudo, specificity, order, declarations };
}

function resolveVars(value: string, vars: Record<string, string>, depth = 0): string {
  if (depth > 8 || !value.includes("var(")) return value;
  let out = "";
  let i = 0;
  while (i < value.length) {
    const start = value.indexOf("var(", i);
    if (start === -1) {
      out += value.slice(i);
      break;
    }
    out += value.slice(i, start);
    let cursor = start + 4;
    let parenDepth = 1;
    while (cursor < value.length && parenDepth > 0) {
      if (value[cursor] === "(") parenDepth++;
      else if (value[cursor] === ")") parenDepth--;
      cursor++;
    }
    if (parenDepth !== 0) {
      out += value.slice(start);
      break;
    }
    const inner = value.slice(start + 4, cursor - 1);
    const comma = findTopLevelComma(inner);
    const varName = (comma === -1 ? inner : inner.slice(0, comma)).trim();
    const fallback = comma === -1 ? "" : inner.slice(comma + 1).trim();
    const found = vars[varName];
    out += found !== undefined ? resolveVars(found, vars, depth + 1) : resolveVars(fallback, vars, depth + 1);
    i = cursor;
  }
  return out;
}

function findTopLevelComma(input: string): number {
  let depth = 0;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (ch === "," && depth === 0) return i;
  }
  return -1;
}

function splitTopLevelWhitespace(input: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let buf = "";
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    if (/\s/.test(ch) && depth === 0) {
      if (buf) {
        parts.push(buf);
        buf = "";
      }
    } else {
      buf += ch;
    }
  }
  if (buf) parts.push(buf);
  return parts;
}

function splitTopLevelComma(input: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (ch === "," && depth === 0) {
      parts.push(input.slice(start, i).trim());
      start = i + 1;
    }
  }
  const tail = input.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

function parseNum(value: string): number | undefined {
  const cleaned = value.trim().replace(/(px|pt|deg)$/i, "");
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : undefined;
}

function parseCoord(value: string): number | `${number}%` | undefined {
  const trimmed = value.trim();
  if (/^-?\d+(\.\d+)?%$/.test(trimmed)) return trimmed as `${number}%`;
  return parseNum(trimmed);
}

function clearKeys(out: Record<string, any>, clears: Set<string>, keys: string[]) {
  for (const key of keys) {
    delete out[key];
    clears.add(key);
  }
}

function applyDeclaration(prop: string, rawVal: string, out: Record<string, any>, clears: Set<string>) {
  const val = rawVal.trim();
  switch (prop) {
    case "padding": {
      const nums = val.split(/\s+/).map(parseNum).filter((n): n is number => n !== undefined);
      if (nums.length === 1) {
        clearKeys(out, clears, ["paddingX", "paddingY", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft"]);
        out.padding = nums[0];
      } else if (nums.length === 2) {
        clearKeys(out, clears, ["padding", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft"]);
        out.paddingY = nums[0];
        out.paddingX = nums[1];
      } else if (nums.length === 4) {
        clearKeys(out, clears, ["padding", "paddingX", "paddingY"]);
        out.paddingTop = nums[0];
        out.paddingRight = nums[1];
        out.paddingBottom = nums[2];
        out.paddingLeft = nums[3];
      }
      break;
    }
    case "padding-x": {
      const n = parseNum(val);
      if (n !== undefined) {
        clearKeys(out, clears, ["paddingLeft", "paddingRight"]);
        out.paddingX = n;
      }
      break;
    }
    case "padding-y": {
      const n = parseNum(val);
      if (n !== undefined) {
        clearKeys(out, clears, ["paddingTop", "paddingBottom"]);
        out.paddingY = n;
      }
      break;
    }
    case "padding-top": {
      const n = parseNum(val);
      if (n !== undefined) out.paddingTop = n;
      break;
    }
    case "padding-right": {
      const n = parseNum(val);
      if (n !== undefined) out.paddingRight = n;
      break;
    }
    case "padding-bottom": {
      const n = parseNum(val);
      if (n !== undefined) out.paddingBottom = n;
      break;
    }
    case "padding-left": {
      const n = parseNum(val);
      if (n !== undefined) out.paddingLeft = n;
      break;
    }
    case "gap": {
      const n = parseNum(val);
      if (n !== undefined) out.gap = n;
      break;
    }
    case "width": {
      const n = parseNum(val);
      if (n !== undefined) out.width = n;
      break;
    }
    case "height": {
      const n = parseNum(val);
      if (n !== undefined) out.height = n;
      break;
    }
    case "min-width": {
      const n = parseNum(val);
      if (n !== undefined) out.minWidth = n;
      break;
    }
    case "max-width": {
      const n = parseNum(val);
      if (n !== undefined) out.maxWidth = n;
      break;
    }
    case "min-height": {
      const n = parseNum(val);
      if (n !== undefined) out.minHeight = n;
      break;
    }
    case "max-height": {
      const n = parseNum(val);
      if (n !== undefined) out.maxHeight = n;
      break;
    }
    case "flex": {
      const n = parseNum(val);
      if (n !== undefined) out.flex = n;
      break;
    }
    case "align-items":
    case "align":
      if (ALIGN_MAP[val]) out.align = ALIGN_MAP[val];
      break;
    case "justify-content":
    case "justify":
      if (ALIGN_MAP[val]) out.justify = ALIGN_MAP[val];
      break;
    case "position":
      out.position = val;
      break;
    case "top": {
      const n = parseNum(val);
      if (n !== undefined) out.top = n;
      break;
    }
    case "left": {
      const n = parseNum(val);
      if (n !== undefined) out.left = n;
      break;
    }
    case "right": {
      const n = parseNum(val);
      if (n !== undefined) out.right = n;
      break;
    }
    case "bottom": {
      const n = parseNum(val);
      if (n !== undefined) out.bottom = n;
      break;
    }
    case "x": {
      const c = parseCoord(val);
      if (c !== undefined) out.x = c;
      break;
    }
    case "y": {
      const c = parseCoord(val);
      if (c !== undefined) out.y = c;
      break;
    }
    case "anchor":
      out.anchor = val;
      break;
    case "screen":
      out.screen = val;
      break;
    case "margin-x": {
      const n = parseNum(val);
      if (n !== undefined) out.marginX = n;
      break;
    }
    case "margin-y": {
      const n = parseNum(val);
      if (n !== undefined) out.marginY = n;
      break;
    }
    case "level":
      out.level = val;
      break;
    case "fullscreen":
      out.fullscreen = val !== "false";
      break;
    case "show-in-fullscreen":
      out.showInFullscreen = val !== "false";
      break;
    case "click-through":
      out.clickThrough = val !== "false";
      break;
    case "remember-position":
      out.rememberPosition = val !== "false";
      break;
    case "background":
    case "background-color": {
      const gradMatch = val.match(/^linear-gradient\((.+)\)$/i);
      if (gradMatch) {
        const parts = splitTopLevelComma(gradMatch[1]!);
        let dir: string | undefined;
        let stops = parts;
        if (parts[0] && /^(to\s+|\d+deg)/i.test(parts[0])) {
          const head = parts[0].toLowerCase();
          if (head.includes("right") || head.includes("left") || head === "90deg") {
            dir = "horizontal";
          } else if (head.includes("45deg") || head.includes("135deg") || (head.includes("bottom") && head.includes("right"))) {
            dir = "diagonal";
          } else {
            dir = "vertical";
          }
          stops = parts.slice(1);
        }
        if (stops.length >= 2) {
          clearKeys(out, clears, ["background"]);
          out.gradient = stops;
          if (dir) out.gradientDirection = dir;
        }
      } else {
        clearKeys(out, clears, ["gradient", "gradientDirection"]);
        out.background = val;
      }
      break;
    }
    case "color":
      out.color = val;
      break;
    case "border": {
      if (val === "none") {
        out.borderWidth = 0;
        break;
      }
      const tokens = splitTopLevelWhitespace(val);
      const w = parseNum(tokens[0] ?? "");
      if (w !== undefined) out.borderWidth = w;
      const colorToken = tokens.find((t, idx) => idx > 0 && t !== "solid" && t !== "dashed");
      if (colorToken) out.borderColor = colorToken;
      break;
    }
    case "border-color":
      out.borderColor = val;
      break;
    case "border-width": {
      const n = parseNum(val);
      if (n !== undefined) out.borderWidth = n;
      break;
    }
    case "border-radius":
    case "radius": {
      const n = parseNum(val);
      if (n !== undefined) out.radius = n;
      break;
    }
    case "opacity": {
      const n = parseNum(val);
      if (n !== undefined) out.opacity = n;
      break;
    }
    case "overflow":
      out.clip = val === "hidden" || val === "clip";
      break;
    case "font-size": {
      const n = parseNum(val);
      if (n !== undefined) out.size = n;
      break;
    }
    case "font-weight":
      if (WEIGHT_MAP[val.toLowerCase()]) out.weight = WEIGHT_MAP[val.toLowerCase()];
      break;
    case "font-family":
      out.font = val.replace(/^["']|["']$/g, "");
      break;
    case "letter-spacing": {
      const n = parseNum(val);
      if (n !== undefined) out.letterSpacing = n;
      break;
    }
    case "text-align":
      out.textAlign = val;
      break;
    case "blur":
    case "backdrop-filter": {
      if (val === "none") {
        out.blur = "";
      } else if (val.startsWith("blur(")) {
        out.blur = "hud";
      } else {
        out.blur = val;
      }
      break;
    }
    case "appearance":
      if (val === "dark" || val === "light") out.appearance = val;
      break;
    case "box-shadow":
    case "shadow":
      if (val === "none" || val === "false") {
        out.shadow = false;
      } else {
        out.shadow = true;
      }
      break;
    case "transform": {
      const scaleMatch = val.match(/scale\(\s*(-?\d+(?:\.\d+)?)\s*\)/i);
      if (scaleMatch) out.scale = Number(scaleMatch[1]);
      const rotMatch = val.match(/rotate\(\s*(-?\d+(?:\.\d+)?)(?:deg)?\s*\)/i);
      if (rotMatch) out.rotation = Number(rotMatch[1]);
      const txMatch = val.match(/translateX\(\s*(-?\d+(?:\.\d+)?)(?:px)?\s*\)/i);
      if (txMatch) out.offsetX = Number(txMatch[1]);
      const tyMatch = val.match(/translateY\(\s*(-?\d+(?:\.\d+)?)(?:px)?\s*\)/i);
      if (tyMatch) out.offsetY = Number(tyMatch[1]);
      const trMatch = val.match(/translate\(\s*(-?\d+(?:\.\d+)?)(?:px)?\s*,\s*(-?\d+(?:\.\d+)?)(?:px)?\s*\)/i);
      if (trMatch) {
        out.offsetX = Number(trMatch[1]);
        out.offsetY = Number(trMatch[2]);
      }
      break;
    }
    case "spring":
      out.spring = val;
      break;
    case "enter":
      out.enter = val;
      break;
    case "exit":
      out.exit = val;
      break;
    case "delay": {
      const n = parseTimeSeconds(val);
      if (n !== undefined) out.delay = n;
      break;
    }
    case "animate":
      out.animate = val;
      break;
    case "animate-duration": {
      const n = parseTimeSeconds(val);
      if (n !== undefined) out.animateDuration = n;
      break;
    }
    case "fill":
      out.fill = val;
      break;
    case "stroke":
      out.stroke = val;
      break;
    case "stroke-width": {
      const n = parseNum(val);
      if (n !== undefined) out.strokeWidth = n;
      break;
    }
    case "draggable":
      out.draggable = val !== "false";
      break;
  }
}

function parseTimeSeconds(value: string): number | undefined {
  const trimmed = value.trim().toLowerCase();
  if (trimmed.endsWith("ms")) {
    const n = Number(trimmed.slice(0, -2));
    return Number.isFinite(n) ? n / 1000 : undefined;
  }
  const n = Number(trimmed.replace(/s$/, ""));
  return Number.isFinite(n) ? n : undefined;
}

function compileStylesheet(sheet: Stylesheet): CompiledStylesheet {
  const resolvedVars: Record<string, string> = {};
  const resolvedNumbers: Record<string, number> = {};
  for (const key in sheet.vars) {
    const resolved = resolveVars(sheet.vars[key]!, sheet.vars);
    resolvedVars[key] = resolved;
    const num = parseNum(resolved);
    if (num !== undefined) resolvedNumbers[key] = num;
  }

  const sorted = [...sheet.rules].sort((a, b) => a.specificity - b.specificity || a.order - b.order);
  const byId = new Map<string, CompiledRule[]>();
  const byClass = new Map<string, CompiledRule[]>();
  const byTag = new Map<string, CompiledRule[]>();
  const universal: CompiledRule[] = [];
  const rules: CompiledRule[] = [];

  for (let rank = 0; rank < sorted.length; rank++) {
    const rule = sorted[rank]!;
    const rawOut: Record<string, any> = {};
    const clears = new Set<string>();
    for (const prop in rule.declarations) {
      const resolved = resolveVars(rule.declarations[prop]!, resolvedVars);
      applyDeclaration(prop, resolved, rawOut, clears);
    }

    let props: Record<string, any>;
    let clearList: string[] | null = null;
    if (!rule.pseudo) {
      props = rawOut;
      if (clears.size > 0) {
        for (const k in props) clears.delete(k);
        if (clears.size > 0) clearList = Array.from(clears);
      }
    } else {
      const patch: Record<string, any> = {};
      for (const k in rawOut) {
        if (PATCH_KEYS.has(k) && rawOut[k] !== undefined) patch[k] = rawOut[k];
      }
      props = patch;
    }

    const compiled: CompiledRule = { ...rule, rank, props, clears: clearList };
    rules.push(compiled);

    const last = compiled.parts[compiled.parts.length - 1]!;
    if (last.id) {
      let bucket = byId.get(last.id);
      if (!bucket) {
        bucket = [];
        byId.set(last.id, bucket);
      }
      bucket.push(compiled);
    } else if (last.classes.length > 0) {
      const cls = last.classes[0]!;
      let bucket = byClass.get(cls);
      if (!bucket) {
        bucket = [];
        byClass.set(cls, bucket);
      }
      bucket.push(compiled);
    } else if (last.tag) {
      let bucket = byTag.get(last.tag);
      if (!bucket) {
        bucket = [];
        byTag.set(last.tag, bucket);
      }
      bucket.push(compiled);
    } else {
      universal.push(compiled);
    }
  }

  return { vars: sheet.vars, resolvedVars, resolvedNumbers, rules, byId, byClass, byTag, universal };
}

export function splitClassList(raw?: string): string[] {
  if (!raw) return EMPTY_STRINGS;
  const trimmed = raw.trim();
  if (!trimmed) return EMPTY_STRINGS;
  if (!/\s/.test(trimmed)) return [trimmed];
  return trimmed.split(/\s+/);
}

function elementHasTag(el: CssElementInfo, tag: string): boolean {
  if (el.tag === tag) return true;
  const tags = el.tags;
  if (!tags) return false;
  for (let i = 0; i < tags.length; i++) {
    if (tags[i] === tag) return true;
  }
  return false;
}

function matchesSimple(selector: SimpleSelector, el: CssElementInfo): boolean {
  if (selector.tag && !elementHasTag(el, selector.tag)) return false;
  if (selector.id && selector.id !== el.id) return false;
  const selClasses = selector.classes;
  if (selClasses.length === 0) return true;
  const elClasses = el.classes;
  if (elClasses.length === 0) return false;
  for (let i = 0; i < selClasses.length; i++) {
    if (!elClasses.includes(selClasses[i]!)) return false;
  }
  return true;
}

function matchesChain(parts: SimpleSelector[], target: CssElementInfo, ancestors: CssElementInfo[]): boolean {
  if (!matchesSimple(parts[parts.length - 1]!, target)) return false;
  if (parts.length === 1) return true;

  let partIndex = parts.length - 2;
  for (let i = ancestors.length - 1; i >= 0 && partIndex >= 0; i--) {
    if (matchesSimple(parts[partIndex]!, ancestors[i]!)) {
      partIndex--;
    }
  }
  return partIndex < 0;
}

let baseCss = "";
let userCss = "";
let themeCss = "";
let activeSheet: CompiledStylesheet = EMPTY_SHEET;
let cssVersion = 0;

/**
 * Adapted for quickzsh-svelte: stylesheets registered by source (path/name) via
 * `registerStyles` — the ONE global sheet (`runtime/styles/global.css`) plus one
 * sibling `<Name>.css` per component. Registration order is cascade order;
 * re-registering a source replaces its text in place (hot reload). `scope` is
 * accepted for call-site symmetry with per-component files and is recorded but
 * not used for matching: there is no scoping machinery in v1.
 */
const extraSheets = new Map<string, { css: string; scope?: string }>();

function recompileSheet() {
  cssVersion++;
  const extras = [...extraSheets.values()].map((s) => s.css);
  const combined = [baseCss, ...extras, userCss, themeCss].filter((part) => part.trim().length > 0).join("\n");
  activeSheet = combined ? compileStylesheet(parseStylesheet(combined)) : EMPTY_SHEET;
}

/** Register (or replace) the stylesheet identified by `source`. See `extraSheets`. */
export function registerStyles(source: string, cssText: string, scope?: string): void {
  const prev = extraSheets.get(source);
  if (prev && prev.css === cssText && prev.scope === scope) return;
  extraSheets.set(source, { css: cssText, scope });
  recompileSheet();
}

/** Drop a registered stylesheet by source; bumps the version like any recompile. */
export function unregisterStyles(source: string): void {
  if (!extraSheets.delete(source)) return;
  recompileSheet();
}

/** Sources of registered stylesheets, in registration (cascade) order. */
export function registeredStyleSources(): string[] {
  return [...extraSheets.keys()];
}

/**
 * Compile an inline `style="…"` text into protocol props with the same
 * declaration mapping `applyDeclaration` uses for stylesheet rules.
 * `var(--x)` resolves against the active sheet. Clears are not honoured
 * (an inline style has no cascade below it to clear into).
 */
export function compileInlineStyle(styleText: string): Record<string, any> {
  const out: Record<string, any> = {};
  if (!styleText || !styleText.trim()) return out;
  const clears = new Set<string>();
  for (const part of styleText.split(";")) {
    const colon = part.indexOf(":");
    if (colon <= 0) continue;
    const prop = part.slice(0, colon).trim().toLowerCase();
    const val = part.slice(colon + 1).trim();
    if (!prop || !val || prop.startsWith("--")) continue;
    applyDeclaration(prop, resolveVars(val, activeSheet.resolvedVars), out, clears);
  }
  return out;
}

export function hasCssRules(): boolean {
  return activeSheet.rules.length > 0;
}

export function getCssVersion(): number {
  return cssVersion;
}

export function setBaseCss(css: string) {
  if (css === baseCss) return;
  baseCss = css;
  recompileSheet();
}

export function setStylesheet(css: string) {
  userCss = css;
  recompileSheet();
}

export function setThemeCss(css: string) {
  if (css === themeCss) return;
  themeCss = css;
  recompileSheet();
}

export function getThemeVar(name: string, fallback: string): string {
  const key = name.startsWith("--") ? name : `--${name}`;
  const found = activeSheet.resolvedVars[key];
  return found !== undefined ? found : fallback;
}

export function getThemeNumber(name: string, fallback: number): number {
  const key = name.startsWith("--") ? name : `--${name}`;
  const found = activeSheet.resolvedNumbers[key];
  return found !== undefined ? found : fallback;
}

function collectBucket(
  bucket: CompiledRule[] | undefined,
  target: CssElementInfo,
  ancestors: CssElementInfo[],
  matched: CompiledRule[],
) {
  if (!bucket) return;
  for (let i = 0; i < bucket.length; i++) {
    const rule = bucket[i]!;
    if (matchesChain(rule.parts, target, ancestors)) {
      matched.push(rule);
    }
  }
}

export function resolveCssForNode(
  tag: string | string[],
  id?: string,
  classList?: string,
  ancestors: CssElementInfo[] = [],
  preParsedClasses?: string[],
): Record<string, any> {
  if (activeSheet.rules.length === 0) return EMPTY_OBJECT;

  const classes = preParsedClasses ?? splitClassList(classList);
  const target: CssElementInfo = Array.isArray(tag)
    ? { tag: tag[0]!.toLowerCase(), tags: tag.map((t) => t.toLowerCase()), id, classes }
    : { tag: tag.toLowerCase(), id, classes };

  const matched: CompiledRule[] = [];
  if (id) collectBucket(activeSheet.byId.get(id), target, ancestors, matched);
  for (let i = 0; i < classes.length; i++) {
    collectBucket(activeSheet.byClass.get(classes[i]!), target, ancestors, matched);
  }
  if (target.tags) {
    for (let i = 0; i < target.tags.length; i++) {
      collectBucket(activeSheet.byTag.get(target.tags[i]!), target, ancestors, matched);
    }
  } else {
    collectBucket(activeSheet.byTag.get(target.tag), target, ancestors, matched);
  }
  if (activeSheet.universal.length > 0) {
    collectBucket(activeSheet.universal, target, ancestors, matched);
  }

  const len = matched.length;
  if (len === 0) return EMPTY_OBJECT;
  if (len === 1) {
    const only = matched[0]!;
    if (!only.pseudo) return only.props;
    return { [only.pseudo === "hover" ? "hover" : "press"]: { ...only.props } };
  }

  matched.sort((a, b) => a.rank - b.rank);

  const out: Record<string, any> = {};
  for (let i = 0; i < len; i++) {
    const rule = matched[i]!;
    if (!rule.pseudo) {
      if (rule.clears) {
        for (let c = 0; c < rule.clears.length; c++) delete out[rule.clears[c]!];
      }
      const p = rule.props;
      for (const k in p) out[k] = p[k];
    } else {
      const patchKey = rule.pseudo === "hover" ? "hover" : "press";
      const patch = (out[patchKey] ??= {});
      const p = rule.props;
      for (const k in p) patch[k] = p[k];
    }
  }
  return out;
}

export function isSurfaceCssKey(key: string): boolean {
  return SURFACE_CSS_KEYS.has(key);
}
