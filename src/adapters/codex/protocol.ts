import { createNodeBase } from "../../domain/defaults";
import type { CodingAgentResponse, ConstraintSet, DesignNode, Diagnostic, Layout, Operation, OperationType, ResponsiveRule, SemanticStyle } from "../../domain/types";

const MAX_OPERATIONS = 500;
const MAX_SUMMARY_CHARS = 4_000;
const MAX_RESPONSE_BYTES = 1_000_000;

export class AgentProtocolError extends Error {
  constructor(readonly code: string, message: string) { super(message); this.name = "AgentProtocolError"; }
}

type Schema = Record<string, unknown>;
export type SchemaMode = "strict" | "relaxed";
export type ResponseSchemaOptions = { mode?: SchemaMode; /** Offered `bank:<id>` asset ids. When non-empty, `image` nodes are creatable and constrained to exactly these ids. */ imageAssetIds?: readonly string[] };

const str: Schema = { type: "string" };
const nonEmpty: Schema = { type: "string", minLength: 1 };
const num: Schema = { type: "number" };
const integer: Schema = { type: "integer", minimum: 0 };
const bool: Schema = { type: "boolean" };
const nullable = (schema: Schema): Schema => ({ anyOf: [schema, { type: "null" }] });
const arr = (items: Schema): Schema => ({ type: "array", items });
const enumeration = (...values: string[]): Schema => ({ type: "string", enum: values });

/** Object member that strict mode requires (nullable for `opt`, plain for `dflt`) and relaxed mode lets the provider omit. */
class Optional { constructor(readonly schema: Schema, readonly nullableInStrict: boolean) {} }
const opt = (schema: Schema): Optional => new Optional(schema, true);
const dflt = (schema: Schema): Optional => new Optional(schema, false);

function buildOperationSchemas(mode: SchemaMode, imageAssetIds: readonly string[] = []): Record<OperationType, Schema> {
  const obj = (properties: Record<string, Schema | Optional>): Schema => {
    const members: Record<string, Schema> = {}; const required: string[] = [];
    for (const [key, member] of Object.entries(properties)) {
      if (!(member instanceof Optional)) { members[key] = member; required.push(key); }
      else if (mode === "strict") { members[key] = member.nullableInStrict ? nullable(member.schema) : member.schema; required.push(key); }
      else members[key] = member.schema;
    }
    return { type: "object", properties: members, ...(required.length > 0 ? { required } : {}), additionalProperties: false };
  };
  const literalMeasure = obj({ kind: enumeration("literal"), value: num, unit: enumeration("px") });
  const tokenReference = obj({ kind: enumeration("token"), tokenId: nonEmpty });
  // A bare number is a pixel literal. Padding additionally accepts one measure for all four sides.
  const measureForms = [num, literalMeasure, tokenReference];
  const measure: Schema = { anyOf: measureForms };
  const sizing: Schema = { anyOf: [obj({ kind: enumeration("fixed"), value: measure }), obj({ kind: enumeration("hug"), min: opt(measure), max: opt(measure) }), obj({ kind: enumeration("fill"), min: opt(measure), max: opt(measure) })] };
  const position = obj({ x: num, y: num });
  const padding: Schema = { anyOf: [...measureForms, obj({ top: measure, right: measure, bottom: measure, left: measure })] };
  const layout: Schema = obj({
    mode: enumeration("horizontal", "vertical", "free"), position: opt(position), width: sizing, height: sizing,
    align: enumeration("start", "center", "end", "stretch"), justify: enumeration("start", "center", "end", "space-between"), gap: measure, padding,
  });
  const color: Schema = { anyOf: [obj({ kind: enumeration("literal"), value: { type: "string", pattern: "^#[0-9A-Fa-f]{6}$" } }), tokenReference] };
  const style: Schema = obj({ fill: opt(color), textColor: opt(color), radius: opt(measure), opacity: opt({ type: "number", minimum: 0, maximum: 1 }), shadowTokenId: opt(nonEmpty) });
  const textStyle: Schema = obj({ typographyTokenId: opt(nonEmpty), fontSize: opt(measure), weight: opt(num), lineHeight: opt(num), align: opt(enumeration("start", "center", "end")) });
  const constraints: Schema = obj({ left: opt(measure), right: opt(measure), top: opt(measure), bottom: opt(measure), centerX: opt(bool), centerY: opt(bool) });
  const partialPadding: Schema = { anyOf: [...measureForms, obj({ top: opt(measure), right: opt(measure), bottom: opt(measure), left: opt(measure) })] };
  const partialLayout: Schema = obj({ mode: opt(enumeration("horizontal", "vertical", "free")), position: opt(position), width: opt(sizing), height: opt(sizing), align: opt(enumeration("start", "center", "end", "stretch")), justify: opt(enumeration("start", "center", "end", "space-between")), gap: opt(measure), padding: opt(partialPadding) });
  // Flat form: the breakpoint name plus the overridden members directly. The verbose canonical form is still parsed but not advertised.
  // `at` names a breakpoint token: the base layout is already the mobile one, so there is no mobile entry.
  const responsive: Schema = arr(obj({ at: enumeration("tablet", "desktop"), layout: opt(partialLayout), visible: opt(bool) }));
  const propertyValue: Schema = { anyOf: [str, num, bool, tokenReference] };
  const propertyEntries: Schema = arr(obj({ key: nonEmpty, value: propertyValue }));
  const overrideEntries: Schema = arr(obj({ key: nonEmpty, value: obj({ text: opt(str), visible: opt(bool), style: opt(style), textStyle: opt(textStyle) }) }));
  const slotEntries: Schema = arr(obj({ key: nonEmpty, value: arr(nonEmpty) }));
  const viewBox: Schema = obj({ x: num, y: num, width: num, height: num });

  const createBase = { id: nonEmpty, name: nonEmpty, pageId: nonEmpty, parentId: opt(nonEmpty), index: integer, layout: opt(layout), style: opt(style), visible: dflt(bool), constraints: dflt(constraints), responsive: dflt(responsive) };
  // Text content is required for a text node, so relaxed mode keeps it a plain required string.
  const textContent: Schema = mode === "strict" ? nullable(str) : str;
  const createWireSchema: Schema = { anyOf: [
    obj({ type: enumeration("node.create"), kind: enumeration("frame"), ...createBase }),
    obj({ type: enumeration("node.create"), kind: enumeration("group"), ...createBase }),
    obj({ type: enumeration("node.create"), kind: enumeration("text"), ...createBase, text: textContent, textStyle: opt(textStyle) }),
    obj({ type: enumeration("node.create"), kind: enumeration("vector"), ...createBase, pathData: { type: "string", minLength: 1, maxLength: 8192 }, viewBox }),
    obj({ type: enumeration("node.create"), kind: enumeration("component-instance"), ...createBase, componentId: nonEmpty, variantId: nonEmpty, propertyOverrides: dflt(propertyEntries), nodeOverrides: dflt(overrideEntries), slotChildren: dflt(slotEntries) }),
    ...(imageAssetIds.length > 0 ? [obj({ type: enumeration("node.create"), kind: enumeration("image"), ...createBase, assetId: enumeration(...imageAssetIds), fit: enumeration("cover", "contain", "fill") })] : []),
  ] };
  return {
    "node.create": createWireSchema,
    "node.delete": obj({ type: enumeration("node.delete"), nodeId: nonEmpty, mode: enumeration("subtree", "reject-if-children") }),
    "node.move": obj({ type: enumeration("node.move"), nodeId: nonEmpty, parentId: opt(nonEmpty), pageId: nonEmpty, index: integer }),
    "property.set": obj({ type: enumeration("property.set"), nodeId: nonEmpty, change: obj({ property: enumeration("name", "text", "visible", "variantId", "propertyOverrides"), value: { anyOf: [str, bool, propertyEntries] } }) }),
    "layout.set": obj({ type: enumeration("layout.set"), nodeId: nonEmpty, value: layout }),
    "style.set": obj({ type: enumeration("style.set"), nodeId: nonEmpty, value: style }),
  };
}
const operationSchemasByMode: Partial<Record<SchemaMode, Record<OperationType, Schema>>> = {};
function operationSchemas(mode: SchemaMode): Record<OperationType, Schema> { return (operationSchemasByMode[mode] ??= buildOperationSchemas(mode)); }


/** Reuse provider-supported $defs/$ref nodes to keep the strict schema compact. */
function compactSchema(root: Schema): Schema {
  const counts = new Map<string, number>();
  const nodes = new Map<string, Schema>();
  const visit = (value: unknown) => {
    if (Array.isArray(value)) { value.forEach(visit); return; }
    if (!record(value)) return;
    if (value.type !== undefined || value.anyOf !== undefined) {
      const key = JSON.stringify(value);
      counts.set(key, (counts.get(key) ?? 0) + 1);
      nodes.set(key, value);
    }
    Object.values(value).forEach(visit);
  };
  visit(root);
  const names = new Map<string, string>();
  for (const [key, count] of counts) if (count > 1 && key.length > 120) names.set(key, `schema_${names.size + 1}`);
  const rewrite = (value: unknown, definitionRoot = false): unknown => {
    if (Array.isArray(value)) return value.map((item) => rewrite(item));
    if (!record(value)) return value;
    const name = names.get(JSON.stringify(value));
    if (name && !definitionRoot) return { $ref: `#/$defs/${name}` };
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, rewrite(item)]));
  };
  const definitions: Record<string, unknown> = {};
  for (const [key, name] of names) definitions[name] = rewrite(nodes.get(key), true);
  return { ...(rewrite(root, true) as Schema), $defs: definitions };
}

/**
 * Structured Outputs schema: operation values are objects, never JSON-in-strings.
 * `strict` (Codex) requires every property; `relaxed` (Claude Code, MiniMax) lets nullable optional members be omitted.
 */
export function buildResponseSchema(capabilities: readonly OperationType[], options: ResponseSchemaOptions = {}): Record<string, unknown> {
  const mode = options.mode ?? "strict";
  const supported = [...new Set(capabilities)];
  if (supported.length === 0) throw new AgentProtocolError("protocol.capability", "At least one operation capability must be negotiated.");
  const imageAssetIds = [...new Set(options.imageAssetIds ?? [])];
  const schemas = imageAssetIds.length > 0 ? buildOperationSchemas(mode, imageAssetIds) : operationSchemas(mode);
  const variants = supported.map((capability) => schemas[capability]).filter((schema): schema is Schema => schema !== undefined);
  if (variants.length !== supported.length) throw new AgentProtocolError("protocol.capability", "Cannot build a response schema for an unsupported operation capability.");
  const root: Schema = { type: "object", properties: { operations: arr({ anyOf: variants }), summary: { type: "string", maxLength: MAX_SUMMARY_CHARS } }, required: ["operations", "summary"], additionalProperties: false };
  return compactSchema(root);
}

function fail(code: string, message: string): never { throw new AgentProtocolError(code, message); }
function record(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype; }
function exact(value: Record<string, unknown>, keys: readonly string[], at: string): void {
  const allowed = new Set(keys);
  for (const key of Object.keys(value)) if (!allowed.has(key)) fail("protocol.unknown_field", `${at} contains unsupported field ${key}.`);
  for (const key of keys) if (!Object.hasOwn(value, key)) fail("protocol.missing_field", `${at}.${key} is required.`);
}
function strField(value: unknown, at: string, nonblank = false): string {
  if (typeof value !== "string" || (nonblank && !value.trim())) fail("protocol.shape", `${at} must be ${nonblank ? "a non-empty" : "a"} string.`);
  return value;
}
function finite(value: unknown, at: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) fail("protocol.shape", `${at} must be finite.`);
  return value;
}
const PATH_TOKEN = /([MmLlHhVvCcSsQqTtAaZz])|([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/y;
const PATH_ARITY: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
function checkPathData(value: unknown, at: string): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 8192) fail("protocol.vector_path", `${at} must be non-empty SVG path data no longer than 8192 characters.`);
  let position = 0; let command: string | undefined; let argumentsInCommand = 0; let segmentCount = 0; let firstCommand = true;
  while (position < value.length) {
    const separatorStart = position;
    while (position < value.length && /[\s,]/.test(value[position]!)) position++;
    if (position === value.length) break;
    PATH_TOKEN.lastIndex = position;
    const match = PATH_TOKEN.exec(value);
    if (!match) fail("protocol.vector_path", `${at} contains unsupported SVG path syntax.`);
    position = PATH_TOKEN.lastIndex;
    if (match[1]) {
      if (command !== undefined && PATH_ARITY[command.toUpperCase()]! > 0 && (argumentsInCommand === 0 || argumentsInCommand % PATH_ARITY[command.toUpperCase()]! !== 0)) fail("protocol.vector_path", `${at} has an incomplete path command.`);
      command = match[1]; argumentsInCommand = 0;
      if (firstCommand && command.toUpperCase() !== "M") fail("protocol.vector_path", `${at} must begin with a move command.`);
      firstCommand = false;
      if (command.toUpperCase() === "Z") { segmentCount++; command = undefined; }
    } else {
      if (command === undefined) fail("protocol.vector_path", `${at} contains coordinates without a path command.`);
      const number = Number(match[2]);
      if (!Number.isFinite(number) || Math.abs(number) > 100_000) fail("protocol.vector_path", `${at} contains a non-finite or out-of-bounds coordinate.`);
      if (command.toUpperCase() === "A" && (argumentsInCommand % 7 === 3 || argumentsInCommand % 7 === 4) && number !== 0 && number !== 1) fail("protocol.vector_path", `${at} arc flags must be 0 or 1.`);
      argumentsInCommand++;
      const arity = PATH_ARITY[command.toUpperCase()]!;
      if (argumentsInCommand % arity === 0) segmentCount++;
    }
    if (segmentCount > 512) fail("protocol.vector_path", `${at} contains more than 512 path segments.`);
    // A comma is only a separator between numeric arguments, never before a command.
    if (position > separatorStart && value.slice(separatorStart, position).includes(",") && match[1]) fail("protocol.vector_path", `${at} has an invalid comma separator.`);
  }
  if (firstCommand || command !== undefined && PATH_ARITY[command.toUpperCase()]! > 0 && (argumentsInCommand === 0 || argumentsInCommand % PATH_ARITY[command.toUpperCase()]! !== 0)) fail("protocol.vector_path", `${at} has an incomplete path.`);
  return value;
}
function checkViewBox(value: unknown, at: string): [number, number, number, number] {
  if (!record(value)) fail("protocol.shape", `${at} must be an object with x, y, width and height.`);
  exact(value, ["x", "y", "width", "height"], at);
  const x = finite(value.x, `${at}.x`); const y = finite(value.y, `${at}.y`); const width = finite(value.width, `${at}.width`); const height = finite(value.height, `${at}.height`);
  if (Math.abs(x) > 100_000 || Math.abs(y) > 100_000 || width <= 0 || height <= 0 || width > 100_000 || height > 100_000) fail("protocol.shape", `${at} coordinates must be bounded and dimensions must be positive.`);
  return [x, y, width, height];
}
function checkMeasure(value: unknown, at: string): void {
  if (!record(value)) fail("protocol.shape", `${at} must be a measure object.`);
  if (value.kind === "literal") { exact(value, ["kind", "value", "unit"], at); finite(value.value, `${at}.value`); if (value.unit !== "px") fail("protocol.shape", `${at}.unit must be px.`); }
  else if (value.kind === "token") { exact(value, ["kind", "tokenId"], at); strField(value.tokenId, `${at}.tokenId`, true); }
  else fail("protocol.shape", `${at}.kind must be literal or token.`);
}
function checkLayout(value: unknown, at: string): asserts value is Layout {
  if (!record(value)) fail("protocol.shape", `${at} must be an object.`);
  exact(value, ["mode", "position", "width", "height", "align", "justify", "gap", "padding"], at);
  if (!(["horizontal", "vertical", "free"] as unknown[]).includes(value.mode)) fail("protocol.shape", `${at}.mode is invalid.`);
  if (value.position !== null) { if (!record(value.position)) fail("protocol.shape", `${at}.position must be an object or null.`); exact(value.position, ["x", "y"], `${at}.position`); finite(value.position.x, `${at}.position.x`); finite(value.position.y, `${at}.position.y`); }
  for (const key of ["width", "height"] as const) { const s = value[key]; if (!record(s)) fail("protocol.shape", `${at}.${key} must be a sizing object.`); if (s.kind === "fixed") { exact(s, ["kind", "value"], `${at}.${key}`); checkMeasure(s.value, `${at}.${key}.value`); } else if (s.kind === "hug" || s.kind === "fill") { exact(s, ["kind", "min", "max"], `${at}.${key}`); for (const field of ["min", "max"]) if (s[field] !== null) checkMeasure(s[field], `${at}.${key}.${field}`); } else fail("protocol.shape", `${at}.${key}.kind is invalid.`); }
  if (!(["start", "center", "end", "stretch"] as unknown[]).includes(value.align) || !(["start", "center", "end", "space-between"] as unknown[]).includes(value.justify)) fail("protocol.shape", `${at} alignment is invalid.`);
  checkMeasure(value.gap, `${at}.gap`);
  if (!record(value.padding)) fail("protocol.shape", `${at}.padding must be an object.`); exact(value.padding, ["top", "right", "bottom", "left"], `${at}.padding`); for (const k of ["top", "right", "bottom", "left"]) checkMeasure(value.padding[k], `${at}.padding.${k}`);
}
function checkStyle(value: unknown, at: string): asserts value is SemanticStyle {
  if (!record(value)) fail("protocol.shape", `${at} must be an object.`);
  exact(value, ["fill", "textColor", "radius", "opacity", "shadowTokenId"], at);
  for (const key of ["fill", "textColor"] as const) if (value[key] !== null) { const c = value[key]; if (!record(c)) fail("protocol.shape", `${at}.${key} must be a color object or null.`); if (c.kind === "token") { exact(c, ["kind", "tokenId"], `${at}.${key}`); strField(c.tokenId, `${at}.${key}.tokenId`, true); } else if (c.kind === "literal") { exact(c, ["kind", "value"], `${at}.${key}`); if (typeof c.value !== "string" || !/^#[0-9a-f]{6}$/i.test(c.value)) fail("protocol.shape", `${at}.${key}.value must be #RRGGBB.`); } else fail("protocol.shape", `${at}.${key}.kind is invalid.`); }
  if (value.radius !== null) checkMeasure(value.radius, `${at}.radius`);
  if (value.opacity !== null && (typeof value.opacity !== "number" || !Number.isFinite(value.opacity) || value.opacity < 0 || value.opacity > 1)) fail("protocol.shape", `${at}.opacity must be between 0 and 1 or null.`);
  if (value.shadowTokenId !== null) strField(value.shadowTokenId, `${at}.shadowTokenId`, true);
}
function entries(value: unknown, at: string, validate: (v: unknown, p: string) => void): Record<string, unknown> {
  if (!Array.isArray(value)) fail("protocol.shape", `${at} must be an array of key/value entries.`);
  const result: Record<string, unknown> = {};
  for (const [index, item] of value.entries()) {
    if (!record(item)) fail("protocol.shape", `${at}[${index}] must be an object.`);
    exact(item, ["key", "value"], `${at}[${index}]`); const key = strField(item.key, `${at}[${index}].key`, true);
    if (key === "__proto__" || key === "prototype" || key === "constructor") fail("protocol.unsafe_key", `${at} contains unsafe key ${key}.`);
    if (Object.hasOwn(result, key)) fail("protocol.duplicate_key", `${at} contains duplicate key ${key}.`);
    validate(item.value, `${at}[${index}].value`); result[key] = item.value;
  }
  return result;
}
function lowerLayout(value: Layout): Layout {
  const out = structuredClone(value) as Layout & { position?: Layout["position"] };
  if (out.position === null) delete out.position;
  out.width = lowerSizing(out.width);
  out.height = lowerSizing(out.height);
  return out;
}
function lowerSizing(value: Layout["width"]): Layout["width"] {
  if (value.kind === "fixed") return value;
  const out = structuredClone(value) as { kind: "hug" | "fill"; min?: Layout["gap"] | null; max?: Layout["gap"] | null };
  if (out.min === null) delete out.min;
  if (out.max === null) delete out.max;
  return out as Layout["width"];
}
function lowerStyle(value: SemanticStyle): SemanticStyle {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== null)) as SemanticStyle;
}
function lowerTextStyle(value: unknown, at: string): Record<string, unknown> {
  if (!record(value)) fail("protocol.shape", `${at} must be an object.`);
  exact(value, ["typographyTokenId", "fontSize", "weight", "lineHeight", "align"], at);
  if (value.typographyTokenId !== null) strField(value.typographyTokenId, `${at}.typographyTokenId`, true);
  if (value.fontSize !== null) checkMeasure(value.fontSize, `${at}.fontSize`);
  if (value.weight !== null) finite(value.weight, `${at}.weight`);
  if (value.lineHeight !== null) finite(value.lineHeight, `${at}.lineHeight`);
  if (value.align !== null && !( ["start", "center", "end"] as unknown[]).includes(value.align)) fail("protocol.shape", `${at}.align is invalid.`);
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== null));
}
function lowerConstraints(value: unknown, at: string): ConstraintSet {
  if (!record(value)) fail("protocol.shape", `${at} must be an object.`);
  exact(value, ["left", "right", "top", "bottom", "centerX", "centerY"], at);
  const out: Record<string, unknown> = {};
  for (const key of ["left", "right", "top", "bottom"]) if (value[key] !== null) { checkMeasure(value[key], `${at}.${key}`); out[key] = value[key]; }
  for (const key of ["centerX", "centerY"]) if (value[key] !== null) { if (typeof value[key] !== "boolean") fail("protocol.shape", `${at}.${key} must be boolean or null.`); out[key] = value[key]; }
  return out as ConstraintSet;
}
function lowerPartialLayout(value: unknown, at: string): Partial<Layout> {
  if (!record(value)) fail("protocol.shape", `${at} must be an object.`);
  exact(value, ["mode", "position", "width", "height", "align", "justify", "gap", "padding"], at);
  const out: Record<string, unknown> = {};
  if (value.mode !== null) { if (!( ["horizontal", "vertical", "free"] as unknown[]).includes(value.mode)) fail("protocol.shape", `${at}.mode is invalid.`); out.mode = value.mode; }
  if (value.position !== null) { if (!record(value.position)) fail("protocol.shape", `${at}.position must be an object or null.`); exact(value.position, ["x", "y"], `${at}.position`); finite(value.position.x, `${at}.position.x`); finite(value.position.y, `${at}.position.y`); out.position = value.position; }
  for (const key of ["width", "height"] as const) if (value[key] !== null) { const sizingValue = value[key]; if (!record(sizingValue)) fail("protocol.shape", `${at}.${key} must be a sizing object.`); if (sizingValue.kind === "fixed") { exact(sizingValue, ["kind", "value"], `${at}.${key}`); checkMeasure(sizingValue.value, `${at}.${key}.value`); } else if (sizingValue.kind === "hug" || sizingValue.kind === "fill") { exact(sizingValue, ["kind", "min", "max"], `${at}.${key}`); for (const bound of ["min", "max"]) if (sizingValue[bound] !== null) checkMeasure(sizingValue[bound], `${at}.${key}.${bound}`); } else fail("protocol.shape", `${at}.${key}.kind is invalid.`); out[key] = lowerSizing(sizingValue as Layout["width"]); }
  if (value.align !== null) { if (!( ["start", "center", "end", "stretch"] as unknown[]).includes(value.align)) fail("protocol.shape", `${at}.align is invalid.`); out.align = value.align; }
  if (value.justify !== null) { if (!( ["start", "center", "end", "space-between"] as unknown[]).includes(value.justify)) fail("protocol.shape", `${at}.justify is invalid.`); out.justify = value.justify; }
  if (value.gap !== null) { checkMeasure(value.gap, `${at}.gap`); out.gap = value.gap; }
  if (value.padding !== null) { if (!record(value.padding)) fail("protocol.shape", `${at}.padding must be an object or null.`); exact(value.padding, ["top", "right", "bottom", "left"], `${at}.padding`); const padding: Record<string, unknown> = {}; for (const key of ["top", "right", "bottom", "left"]) if (value.padding[key] !== null) { checkMeasure(value.padding[key], `${at}.padding.${key}`); padding[key] = value.padding[key]; } out.padding = padding; }
  return out as Partial<Layout>;
}
function lowerResponsive(value: unknown, at: string): ResponsiveRule[] {
  if (!Array.isArray(value)) fail("protocol.shape", `${at} must be an array.`);
  return value.map((entry, index) => {
    const path = `${at}[${index}]`;
    if (!record(entry)) fail("protocol.shape", `${path} must be an object.`);
    exact(entry, ["id", "breakpointTokenId", "priority", "overrides"], path);
    const id = strField(entry.id, `${path}.id`, true); const breakpointTokenId = strField(entry.breakpointTokenId, `${path}.breakpointTokenId`, true); const priority = finite(entry.priority, `${path}.priority`);
    if (!record(entry.overrides)) fail("protocol.shape", `${path}.overrides must be an object.`);
    exact(entry.overrides, ["layout", "visible"], `${path}.overrides`);
    const overrides: ResponsiveRule["overrides"] = {};
    if (entry.overrides.layout !== null) overrides.layout = lowerPartialLayout(entry.overrides.layout, `${path}.overrides.layout`);
    if (entry.overrides.visible !== null) { if (typeof entry.overrides.visible !== "boolean") fail("protocol.shape", `${path}.overrides.visible must be boolean or null.`); overrides.visible = entry.overrides.visible; }
    return { id, breakpointTokenId, priority, overrides };
  });
}
function compileCreate(value: Record<string, unknown>, at: string): Operation {
  const kind = strField(value.kind, `${at}.kind`, true);
  const common = ["type", "id", "name", "kind", "pageId", "parentId", "index", "layout", "style", "visible", "constraints", "responsive"];
  const kindFields: Record<string, string[]> = { frame: [], group: [], text: ["text", "textStyle"], vector: ["pathData", "viewBox"], image: ["assetId", "fit"], "component-instance": ["componentId", "variantId", "propertyOverrides", "nodeOverrides", "slotChildren"] };
  if (!Object.hasOwn(kindFields, kind)) fail("protocol.shape", `${at}.kind is unsupported.`);
  const allowed = [...common, ...kindFields[kind]!];
  exact(value, allowed, at);
  for (const key of kindFields[kind]!) if (!Object.hasOwn(value, key)) fail("protocol.missing_field", `${at}.${key} is required for ${kind}.`);
  const id = strField(value.id, `${at}.id`, true); const name = strField(value.name, `${at}.name`, true);
  const pageId = strField(value.pageId, `${at}.pageId`, true); const parentId = value.parentId === null ? undefined : strField(value.parentId, `${at}.parentId`, true);
  if (!Number.isSafeInteger(value.index) || (value.index as number) < 0) fail("protocol.shape", `${at}.index must be a non-negative safe integer.`);
  const node = { ...createNodeBase(id, name), kind } as unknown as Record<string, unknown>;
  if (typeof value.visible !== "boolean") fail("protocol.shape", `${at}.visible must be boolean.`);
  node.visible = value.visible;
  node.constraints = lowerConstraints(value.constraints, `${at}.constraints`);
  node.responsive = lowerResponsive(value.responsive, `${at}.responsive`);
  if (value.layout !== null) { checkLayout(value.layout, `${at}.layout`); node.layout = lowerLayout(value.layout); }
  if (value.style !== null) { checkStyle(value.style, `${at}.style`); node.style = lowerStyle(value.style); }
  if (kind === "text") { node.text = strField(value.text, `${at}.text`); node.textStyle = value.textStyle === null ? {} : lowerTextStyle(value.textStyle, `${at}.textStyle`); }
  if (kind === "vector") { node.pathData = checkPathData(value.pathData, `${at}.pathData`); node.viewBox = checkViewBox(value.viewBox, `${at}.viewBox`); }
  if (kind === "image") {
    const assetId = strField(value.assetId, `${at}.assetId`, true);
    if (!/^bank:[a-z0-9-]{1,40}$/.test(assetId)) fail("protocol.shape", `${at}.assetId must be a bank:<id> asset id.`);
    if (value.fit !== "cover" && value.fit !== "contain" && value.fit !== "fill") fail("protocol.shape", `${at}.fit must be cover, contain or fill.`);
    node.assetId = assetId; node.fit = value.fit;
  }
  if (kind === "component-instance") {
    node.componentId = strField(value.componentId, `${at}.componentId`, true); node.variantId = strField(value.variantId, `${at}.variantId`, true);
    node.propertyOverrides = entries(value.propertyOverrides, `${at}.propertyOverrides`, (v, p) => { if (typeof v === "string" || typeof v === "boolean" || typeof v === "number") return; if (!record(v)) fail("protocol.shape", `${p} is not a property value.`); exact(v, ["kind", "tokenId"], p); if (v.kind !== "token") fail("protocol.shape", `${p}.kind must be token.`); strField(v.tokenId, `${p}.tokenId`, true); });
    node.nodeOverrides = entries(value.nodeOverrides, `${at}.nodeOverrides`, (v, p) => { if (!record(v)) fail("protocol.shape", `${p} must be an override object.`); exact(v, ["text", "visible", "style", "textStyle"], p); if (v.text !== null && typeof v.text !== "string" || v.visible !== null && typeof v.visible !== "boolean") fail("protocol.shape", `${p} contains invalid text/visible values.`); if (v.style !== null) checkStyle(v.style, `${p}.style`); if (v.textStyle !== null) lowerTextStyle(v.textStyle, `${p}.textStyle`); });
    node.nodeOverrides = Object.fromEntries(Object.entries(node.nodeOverrides as Record<string, Record<string, unknown>>).map(([key, override]) => [key, Object.fromEntries(Object.entries(override).filter(([, field]) => field !== null).map(([field, data]) => [field, field === "style" ? lowerStyle(data as SemanticStyle) : field === "textStyle" ? lowerTextStyle(data, `${at}.nodeOverrides.${key}.textStyle`) : data]))]));
    node.slotChildren = entries(value.slotChildren, `${at}.slotChildren`, (v, p) => { if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) fail("protocol.shape", `${p} must be an ID array.`); });
  }
  return { type: "node.create", node: node as unknown as DesignNode, pageId, ...(parentId === undefined ? {} : { parentId }), index: value.index as number };
}

// ---- Wire normalization: compact and relaxed provider forms become the strict verbose shape the checks below expect. ----
const SIDES = ["top", "right", "bottom", "left"] as const;
const LAYOUT_KEYS = ["mode", "position", "width", "height", "align", "justify", "gap", "padding"] as const;
const STYLE_KEYS = ["fill", "textColor", "radius", "opacity", "shadowTokenId"] as const;
const TEXT_STYLE_KEYS = ["typographyTokenId", "fontSize", "weight", "lineHeight", "align"] as const;
const CONSTRAINT_KEYS = ["left", "right", "top", "bottom", "centerX", "centerY"] as const;
/** Fills omitted nullable members with null so an omitted member and an explicit null normalize identically. */
function withNulls(value: unknown, keys: readonly string[]): unknown {
  if (!record(value)) return value;
  const out: Record<string, unknown> = { ...value };
  for (const key of keys) if (!Object.hasOwn(out, key)) out[key] = null;
  return out;
}
function mapKeys(value: unknown, keys: readonly string[], map: (item: unknown) => unknown): unknown {
  if (!record(value)) return value;
  const out: Record<string, unknown> = { ...value };
  for (const key of keys) if (Object.hasOwn(out, key)) out[key] = map(out[key]);
  return out;
}
/** A bare number is a pixel literal; objects, null and invalid values are left for the checks to judge. */
function wireMeasure(value: unknown): unknown { return typeof value === "number" ? { kind: "literal", value, unit: "px" } : value; }
function wirePadding(value: unknown, partial: boolean): unknown {
  if (typeof value === "number" || (record(value) && Object.hasOwn(value, "kind"))) return Object.fromEntries(SIDES.map((side) => [side, wireMeasure(structuredClone(value))]));
  return mapKeys(partial ? withNulls(value, SIDES) : value, SIDES, wireMeasure);
}
function wireSizing(value: unknown): unknown {
  if (!record(value)) return value;
  if (value.kind === "fixed") return mapKeys(value, ["value"], wireMeasure);
  if (value.kind === "hug" || value.kind === "fill") return mapKeys(withNulls(value, ["min", "max"]), ["min", "max"], wireMeasure);
  return value;
}
function wireLayout(value: unknown, partial = false): unknown {
  const filled = withNulls(value, partial ? LAYOUT_KEYS : ["position"]);
  return mapKeys(mapKeys(mapKeys(filled, ["width", "height"], wireSizing), ["gap"], wireMeasure), ["padding"], (padding) => wirePadding(padding, partial));
}
function wireStyle(value: unknown): unknown { return mapKeys(withNulls(value, STYLE_KEYS), ["radius"], wireMeasure); }
function wireTextStyle(value: unknown): unknown { return mapKeys(withNulls(value, TEXT_STYLE_KEYS), ["fontSize"], wireMeasure); }
function wireConstraints(value: unknown): unknown { return mapKeys(withNulls(value === undefined ? {} : value, CONSTRAINT_KEYS), ["left", "right", "top", "bottom"], wireMeasure); }
const BREAKPOINT_ALIASES: Record<string, string> = { tablet: "breakpoint.tablet", desktop: "breakpoint.desktop" };
/** Flat `{at, layout?, visible?}` entries become canonical rules (id `<nodeId>-<at>`, priority from array order); verbose entries pass through. */
function wireResponsive(value: unknown, nodeId: unknown): unknown {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return value;
  const seen = new Set<string>();
  return value.map((entry, index) => {
    if (!record(entry)) return entry;
    let rule: Record<string, unknown> = entry;
    if (Object.hasOwn(entry, "at")) {
      const keys = Object.keys(entry).filter((key) => !["at", "layout", "visible"].includes(key));
      if (keys.length) fail("protocol.shape", `responsive[${index}] has unsupported field ${keys[0]}; use at, layout and visible.`);
      const at = strField(entry.at, `responsive[${index}].at`, true);
      if (at === "mobile") fail("protocol.shape", `responsive[${index}].at is mobile; the base layout is the mobile layout, so put mobile values there and override at tablet or desktop.`);
      const breakpointTokenId = BREAKPOINT_ALIASES[at] ?? at;
      if (seen.has(breakpointTokenId)) fail("protocol.shape", `responsive[${index}].at repeats breakpoint ${breakpointTokenId}.`);
      seen.add(breakpointTokenId);
      const overrides: Record<string, unknown> = {};
      for (const key of ["layout", "visible"]) if (Object.hasOwn(entry, key)) overrides[key] = entry[key];
      rule = { id: `${String(nodeId)}-${at}`, breakpointTokenId, priority: index, overrides };
    }
    if (!record(rule.overrides)) return rule;
    return { ...rule, overrides: mapKeys(withNulls(rule.overrides, ["layout", "visible"]), ["layout"], (layout) => wireLayout(layout, true)) };
  });
}
function wireNodeOverrides(value: unknown): unknown {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return value;
  return value.map((entry) => mapKeys(entry, ["value"], (override) => mapKeys(mapKeys(withNulls(override, ["text", "visible", "style", "textStyle"]), ["style"], wireStyle), ["textStyle"], wireTextStyle)));
}
function wireCreate(raw: Record<string, unknown>): Record<string, unknown> {
  const out = withNulls(raw, ["parentId", "layout", "style"]) as Record<string, unknown>;
  if (!Object.hasOwn(out, "visible")) out.visible = true;
  out.constraints = wireConstraints(out.constraints);
  out.responsive = wireResponsive(out.responsive, out.id);
  out.layout = wireLayout(out.layout);
  out.style = wireStyle(out.style);
  if (out.kind === "text") out.textStyle = wireTextStyle(Object.hasOwn(out, "textStyle") ? out.textStyle : null);
  if (out.kind === "component-instance") {
    if (!Object.hasOwn(out, "propertyOverrides")) out.propertyOverrides = [];
    if (!Object.hasOwn(out, "slotChildren")) out.slotChildren = [];
    out.nodeOverrides = wireNodeOverrides(out.nodeOverrides);
  }
  return out;
}
function normalizeWire(type: OperationType, raw: Record<string, unknown>): Record<string, unknown> {
  if (type === "node.create") return wireCreate(raw);
  if (type === "node.move") return withNulls(raw, ["parentId"]) as Record<string, unknown>;
  if (type === "layout.set") return mapKeys(raw, ["value"], (value) => wireLayout(value)) as Record<string, unknown>;
  if (type === "style.set") return mapKeys(raw, ["value"], wireStyle) as Record<string, unknown>;
  return raw;
}

function compileOperation(raw: unknown, at: string, allowed: ReadonlySet<OperationType>): Operation {
  if (!record(raw)) fail("protocol.operation_shape", `${at} must be an object.`);
  const type = strField(raw.type, `${at}.type`, true) as OperationType;
  if (!allowed.has(type)) fail("protocol.capability", `${at} uses an operation outside the negotiated capabilities.`);
  const item = normalizeWire(type, raw);
  if (type === "node.create") return compileCreate(item, at);
  if (type === "node.delete") { exact(item, ["type", "nodeId", "mode"], at); strField(item.nodeId, `${at}.nodeId`, true); if (item.mode !== "subtree" && item.mode !== "reject-if-children") fail("protocol.shape", `${at}.mode is invalid.`); return item as unknown as Operation; }
  if (type === "node.move") { exact(item, ["type", "nodeId", "parentId", "pageId", "index"], at); strField(item.nodeId, `${at}.nodeId`, true); strField(item.pageId, `${at}.pageId`, true); if (item.parentId !== null) strField(item.parentId, `${at}.parentId`, true); if (!Number.isSafeInteger(item.index) || (item.index as number) < 0) fail("protocol.shape", `${at}.index must be a non-negative safe integer.`); const { parentId, ...rest } = item; return { ...rest, ...(parentId === null ? {} : { parentId }) } as unknown as Operation; }
  if (type === "property.set") {
    exact(item, ["type", "nodeId", "change"], at); strField(item.nodeId, `${at}.nodeId`, true);
    if (!record(item.change)) fail("protocol.shape", `${at}.change must be an object.`);
    exact(item.change, ["property", "value"], `${at}.change`);
    const property = strField(item.change.property, `${at}.change.property`, true);
    if (!["name", "text", "visible", "variantId", "propertyOverrides"].includes(property)) fail("protocol.shape", `${at}.change.property is unsupported.`);
    if (property === "visible" ? typeof item.change.value !== "boolean" : property === "propertyOverrides" ? !Array.isArray(item.change.value) : typeof item.change.value !== "string") fail("protocol.shape", `${at}.change.value has the wrong type.`);
    const change = property === "propertyOverrides" ? { property, value: entries(item.change.value, `${at}.change.value`, (v, p) => {
      if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return;
      if (!record(v)) fail("protocol.shape", `${p} must be a property value.`);
      exact(v, ["kind", "tokenId"], p);
      if (v.kind !== "token") fail("protocol.shape", `${p}.kind must be token.`);
      strField(v.tokenId, `${p}.tokenId`, true);
    }) } : item.change;
    return { type, nodeId: item.nodeId, change } as unknown as Operation;
  }
  if (type === "layout.set") { exact(item, ["type", "nodeId", "value"], at); strField(item.nodeId, `${at}.nodeId`, true); checkLayout(item.value, `${at}.value`); return { ...item, value: lowerLayout(item.value) } as unknown as Operation; }
  if (type === "style.set") { exact(item, ["type", "nodeId", "value"], at); strField(item.nodeId, `${at}.nodeId`, true); checkStyle(item.value, `${at}.value`); return { ...item, value: lowerStyle(item.value) } as unknown as Operation; }
  fail("protocol.capability", `${at} uses an unsupported operation capability.`);
}

export type WireOperationResult = { ok: true; operation: Operation } | { ok: false; diagnostics: [Diagnostic, ...Diagnostic[]] };
/**
 * Normalizes one wire operation (compact measures, omitted optional members) to a canonical Operation, or reports
 * a diagnostic instead of throwing. Used by whole-response parsing and by incremental (live) consumers.
 */
export function normalizeWireOperation(raw: unknown, capabilities: readonly OperationType[], index = 0): WireOperationResult {
  const at = `operations[${index}]`;
  try { return { ok: true, operation: compileOperation(raw, at, new Set(capabilities)) }; }
  catch (error) {
    if (!(error instanceof AgentProtocolError)) throw error;
    return { ok: false, diagnostics: [{ code: error.code, message: error.message, severity: "error", operationIndex: index, path: at }] };
  }
}

export function parseAgentResponse(value: unknown, capabilities: readonly OperationType[]): CodingAgentResponse {
  if (!record(value)) fail("protocol.response_shape", "Codex final response must be a plain JSON object.");
  exact(value, ["operations", "summary"], "response");
  if (!Array.isArray(value.operations) || value.operations.length > MAX_OPERATIONS) fail("protocol.operation_count", "Codex final response must contain at most 500 operations.");
  const summary = strField(value.summary, "response.summary"); if (summary.length > MAX_SUMMARY_CHARS) fail("protocol.summary_limit", "Codex summary exceeds 4000 characters.");
  let serialized: string; try { serialized = JSON.stringify(value); } catch { fail("protocol.response_shape", "Codex response is not serializable JSON."); }
  if (Buffer.byteLength(serialized!, "utf8") > MAX_RESPONSE_BYTES) fail("protocol.response_limit", "Codex response exceeds the 1 MB protocol limit.");
  const allowed = new Set<OperationType>(capabilities);
  return { operations: value.operations.map((item, index) => compileOperation(item, `operations[${index}]`, allowed)), summary };
}
