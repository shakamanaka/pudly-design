import { describe, expect, it } from "vitest";
import { AgentProtocolError, buildResponseSchema, normalizeWireOperation, parseAgentResponse } from "../../src/adapters/codex/protocol";
import { applyBatch, createDocument } from "../../src/domain";
import type { ApplyResult, Operation, OperationType } from "../../src/domain/types";

const caps: OperationType[] = ["node.create", "node.delete", "node.move", "property.set", "layout.set", "style.set"];
const px = (value: unknown) => ({ kind: "literal", value, unit: "px" });
const nullConstraints = { left: null, right: null, top: null, bottom: null, centerX: null, centerY: null };

// The same design twice: verbose strict wire form (what Codex returns) and compact relaxed wire form (what Claude returns).
function verboseOperations(gap: unknown = 24, pad: unknown = 32): unknown[] {
  return [
    { type: "node.create", id: "root", name: "Page", kind: "frame", pageId: "page_1", parentId: null, index: 0, visible: true, constraints: nullConstraints, responsive: [],
      layout: { mode: "vertical", position: null, width: { kind: "fill", min: null, max: px(1120) }, height: { kind: "hug", min: null, max: null }, align: "center", justify: "start", gap: px(gap), padding: { top: px(pad), right: px(pad), bottom: px(pad), left: px(pad) } },
      style: { fill: { kind: "token", tokenId: "color.surface" }, textColor: null, radius: px(8), opacity: null, shadowTokenId: null } },
    { type: "node.create", id: "title", name: "Title", kind: "text", pageId: "page_1", parentId: "root", index: 0, visible: true, constraints: nullConstraints, responsive: [{ id: "narrow", breakpointTokenId: "breakpoint.tablet", priority: 1, overrides: { layout: { mode: null, position: null, width: null, height: null, align: null, justify: null, gap: px(8), padding: { top: px(4), right: null, bottom: null, left: null } }, visible: null } }],
      layout: null, style: null, text: "Hello", textStyle: { typographyTokenId: null, fontSize: px(20), weight: null, lineHeight: null, align: null } },
    { type: "node.create", id: "star", name: "Star", kind: "vector", pageId: "page_1", parentId: "root", index: 1, visible: true, constraints: nullConstraints, responsive: [], pathData: "M 0 0 L 10 0 L 5 10 Z", viewBox: { x: 0, y: 0, width: 10, height: 10 },
      layout: { mode: "vertical", position: null, width: { kind: "fixed", value: px(48) }, height: { kind: "fixed", value: px(48) }, align: "stretch", justify: "start", gap: px(0), padding: { top: px(0), right: px(0), bottom: px(0), left: px(0) } }, style: null },
    { type: "layout.set", nodeId: "root", value: { mode: "horizontal", position: null, width: { kind: "fixed", value: px(900) }, height: { kind: "hug", min: px(100), max: null }, align: "start", justify: "space-between", gap: px(12), padding: { top: px(1), right: px(2), bottom: px(3), left: px(4) } } },
    { type: "style.set", nodeId: "root", value: { fill: null, textColor: null, radius: px(4), opacity: 0.5, shadowTokenId: null } },
    { type: "node.move", nodeId: "star", parentId: null, pageId: "page_1", index: 1 },
  ];
}
function compactOperations(gap: unknown = 24, pad: unknown = 32): unknown[] {
  return [
    { type: "node.create", id: "root", name: "Page", kind: "frame", pageId: "page_1", index: 0,
      layout: { mode: "vertical", width: { kind: "fill", max: 1120 }, height: { kind: "hug" }, align: "center", justify: "start", gap, padding: pad },
      style: { fill: { kind: "token", tokenId: "color.surface" }, radius: 8 } },
    { type: "node.create", id: "title", name: "Title", kind: "text", pageId: "page_1", parentId: "root", index: 0,
      responsive: [{ id: "narrow", breakpointTokenId: "breakpoint.tablet", priority: 1, overrides: { layout: { gap: 8, padding: { top: 4 } } } }],
      text: "Hello", textStyle: { fontSize: 20 } },
    { type: "node.create", id: "star", name: "Star", kind: "vector", pageId: "page_1", parentId: "root", index: 1, pathData: "M 0 0 L 10 0 L 5 10 Z", viewBox: { x: 0, y: 0, width: 10, height: 10 },
      layout: { mode: "vertical", width: { kind: "fixed", value: 48 }, height: { kind: "fixed", value: 48 }, align: "stretch", justify: "start", gap: 0, padding: 0 } },
    { type: "layout.set", nodeId: "root", value: { mode: "horizontal", width: { kind: "fixed", value: 900 }, height: { kind: "hug", min: 100 }, align: "start", justify: "space-between", gap: 12, padding: { top: 1, right: 2, bottom: 3, left: 4 } } },
    { type: "style.set", nodeId: "root", value: { radius: 4, opacity: 0.5 } },
    { type: "node.move", nodeId: "star", pageId: "page_1", index: 1 },
  ];
}
function commit(operations: Operation[]): ApplyResult {
  const document = createDocument("Wire", "doc_wire", "page_1");
  return applyBatch(document, { id: "batch_wire", documentId: document.id, expectedRevision: document.revision, source: "agent", capabilitySet: caps, operations }, []);
}
const diagnosticsOf = (result: ApplyResult) => result.diagnostics.map(({ code, message, path }) => ({ code, message, path }));

describe("compact operation wire", () => {
  it("normalizes compact relaxed operations to the same canonical batch and committed document as the verbose form", () => {
    const verbose = parseAgentResponse({ operations: verboseOperations(), summary: "s" }, caps).operations;
    const compact = parseAgentResponse({ operations: compactOperations(), summary: "s" }, caps).operations;
    expect(compact).toEqual(verbose);
    expect(compact[0]).toMatchObject({ node: { layout: { gap: px(24), padding: { top: px(32), right: px(32), bottom: px(32), left: px(32) } }, visible: true, constraints: {}, responsive: [] } });
    const a = commit(verbose); const b = commit(compact);
    expect(a.status).toBe("committed"); expect(b.status).toBe("committed");
    if (a.status === "committed" && b.status === "committed") expect(b.document).toEqual(a.document);
  });

  it("normalizes compact constraint measures like the verbose literals", () => {
    const frame = (constraints: unknown) => ({ type: "node.create", id: "f", name: "F", kind: "frame", pageId: "page_1", index: 0, constraints });
    const parse = (constraints: unknown) => parseAgentResponse({ operations: [frame(constraints)], summary: "s" }, caps);
    expect(parse({ left: 16, top: 4, centerX: true })).toEqual(parse({ ...nullConstraints, left: px(16), top: px(4), centerX: true }));
  });

  it("accepts a single measure as uniform padding, including a token measure", () => {
    const frame = (padding: unknown) => ({ type: "node.create", id: "f", name: "F", kind: "frame", pageId: "page_1", index: 0, layout: { mode: "vertical", width: { kind: "hug" }, height: { kind: "hug" }, align: "start", justify: "start", gap: 0, padding } });
    const layoutOf = (padding: unknown) => (parseAgentResponse({ operations: [frame(padding)], summary: "s" }, caps).operations[0] as { node: { layout: { padding: unknown } } }).node.layout.padding;
    expect(layoutOf(32)).toEqual({ top: px(32), right: px(32), bottom: px(32), left: px(32) });
    const token = { kind: "token", tokenId: "space.md" };
    expect(layoutOf(token)).toEqual({ top: token, right: token, bottom: token, left: token });
    expect(layoutOf(px(7))).toEqual(layoutOf(7));
  });

  it("treats an omitted optional member exactly like an explicit null", () => {
    const withNulls = { type: "node.create", id: "f", name: "F", kind: "frame", pageId: "page_1", parentId: null, index: 0, layout: null, style: null, visible: true, constraints: nullConstraints, responsive: [] };
    const omitted = { type: "node.create", id: "f", name: "F", kind: "frame", pageId: "page_1", index: 0 };
    expect(parseAgentResponse({ operations: [omitted], summary: "s" }, caps)).toEqual(parseAgentResponse({ operations: [withNulls], summary: "s" }, caps));
    const move = { type: "node.move", nodeId: "n", pageId: "page_1", index: 0 };
    expect(parseAgentResponse({ operations: [move], summary: "s" }, caps)).toEqual(parseAgentResponse({ operations: [{ ...move, parentId: null }], summary: "s" }, caps));
    expect(parseAgentResponse({ operations: [{ type: "style.set", nodeId: "n", value: {} }], summary: "s" }, caps).operations[0]).toEqual({ type: "style.set", nodeId: "n", value: {} });
    const text = { type: "node.create", id: "t", name: "T", kind: "text", pageId: "page_1", index: 0, text: "x" };
    expect(parseAgentResponse({ operations: [text], summary: "s" }, caps)).toMatchObject({ operations: [{ node: { textStyle: {}, text: "x" } }] });
  });

  it("does not make truly required members optional", () => {
    const noText = { type: "node.create", id: "t", name: "T", kind: "text", pageId: "page_1", index: 0 };
    expect(() => parseAgentResponse({ operations: [noText], summary: "s" }, caps)).toThrow(/text is required/);
    const noPageId = { type: "node.create", id: "t", name: "T", kind: "frame", index: 0 };
    expect(() => parseAgentResponse({ operations: [noPageId], summary: "s" }, caps)).toThrow(AgentProtocolError);
    expect(() => parseAgentResponse({ operations: [{ type: "node.create", id: "f", name: "F", kind: "frame", pageId: "p", index: 0, extra: 1 }], summary: "s" }, caps)).toThrow(/unsupported field extra/);
  });

  it.each([
    ["negative gap", -5], ["huge gap", 1e12], ["negative padding", -1], ["huge padding", 1e12],
  ])("gives %s the same domain verdict and diagnostics as the verbose form", (label, value) => {
    const field = label.includes("padding") ? "padding" : "gap";
    const verbose = verboseOperations(field === "gap" ? value : 24, field === "padding" ? value : 32);
    const compact = compactOperations(field === "gap" ? value : 24, field === "padding" ? value : 32);
    const a = commit(parseAgentResponse({ operations: verbose, summary: "s" }, caps).operations);
    const b = commit(parseAgentResponse({ operations: compact, summary: "s" }, caps).operations);
    // Range rules belong to the domain; the compact form must get exactly the verdict the verbose form gets.
    expect(b.status).toBe(a.status);
    expect(diagnosticsOf(b)).toEqual(diagnosticsOf(a));
    if (value < 0) { expect(b.status).toBe("rejected"); expect(b.revision).toBe(0); }
  });

  it.each([
    ["non-number string", "24px"], ["infinity", Number.POSITIVE_INFINITY], ["NaN", Number.NaN], ["boolean", true], ["array", [24]],
  ])("rejects a %s measure with the same protocol error as the verbose literal", (_label, value) => {
    const failure = (operations: unknown[]) => { try { parseAgentResponse({ operations, summary: "s" }, caps); return undefined; } catch (error) { return error as AgentProtocolError; } };
    const compact = failure(compactOperations(value));
    const verbose = failure(verboseOperations(value));
    expect(compact).toBeInstanceOf(AgentProtocolError);
    expect(verbose).toBeInstanceOf(AgentProtocolError);
    expect(compact!.code).toBe(verbose!.code);
  });

  it("exports a single-operation normalizer that returns canonical operations or diagnostics", () => {
    const ok = normalizeWireOperation(compactOperations()[0], caps, 3);
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.operation).toMatchObject({ type: "node.create", node: { id: "root", layout: { gap: px(24) } } });
    const bad = normalizeWireOperation({ type: "node.create", id: "x", name: "X", kind: "frame", pageId: "p", index: 0, layout: { mode: "vertical", width: { kind: "hug" }, height: { kind: "hug" }, align: "start", justify: "start", gap: "wide", padding: 0 } }, caps, 3);
    expect(bad).toMatchObject({ ok: false, diagnostics: [{ code: "protocol.shape", severity: "error", operationIndex: 3, path: "operations[3]" }] });
    expect(normalizeWireOperation({ type: "node.delete", nodeId: "n", mode: "subtree" }, ["node.create"], 0)).toMatchObject({ ok: false, diagnostics: [{ code: "protocol.capability" }] });
    expect(normalizeWireOperation("nope", caps)).toMatchObject({ ok: false, diagnostics: [{ code: "protocol.operation_shape" }] });
  });

  it("does not mutate the provider payload while normalizing", () => {
    const payload = { operations: compactOperations(), summary: "s" };
    const before = structuredClone(payload);
    parseAgentResponse(payload, caps);
    expect(payload).toEqual(before);
  });
});

type Json = Record<string, unknown>;
/** Minimal validator for the constrained-output keyword subset the schemas use. */
function valid(schema: Json, value: unknown, root: Json): boolean {
  if (typeof schema.$ref === "string") return valid((root.$defs as Record<string, Json>)[schema.$ref.replace("#/$defs/", "")]!, value, root);
  if (Array.isArray(schema.anyOf)) return (schema.anyOf as Json[]).some((branch) => valid(branch, value, root));
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) return false;
  switch (schema.type) {
    case "null": return value === null;
    case "boolean": return typeof value === "boolean";
    case "number": return typeof value === "number" && Number.isFinite(value) && (schema.minimum === undefined || value >= (schema.minimum as number)) && (schema.maximum === undefined || value <= (schema.maximum as number));
    case "integer": return Number.isInteger(value) && (schema.minimum === undefined || (value as number) >= (schema.minimum as number));
    case "string": return typeof value === "string" && (schema.minLength === undefined || value.length >= (schema.minLength as number)) && (schema.maxLength === undefined || value.length <= (schema.maxLength as number)) && (schema.pattern === undefined || new RegExp(schema.pattern as string).test(value));
    case "array": return Array.isArray(value) && value.every((item) => valid(schema.items as Json, item, root));
    case "object": {
      if (!value || typeof value !== "object" || Array.isArray(value)) return false;
      const properties = schema.properties as Record<string, Json>; const object = value as Json;
      if (schema.additionalProperties === false && Object.keys(object).some((key) => !(key in properties))) return false;
      if (((schema.required as string[] | undefined) ?? []).some((key) => !(key in object))) return false;
      return Object.entries(object).every(([key, item]) => valid(properties[key]!, item, root));
    }
    default: return false;
  }
}
function everyObject(schema: unknown, visit: (object: Json) => void): void {
  if (Array.isArray(schema)) { schema.forEach((item) => everyObject(item, visit)); return; }
  if (!schema || typeof schema !== "object") return;
  const object = schema as Json;
  if (object.type === "object") visit(object);
  Object.values(object).forEach((item) => everyObject(item, visit));
}
const size = (schema: unknown) => Buffer.byteLength(JSON.stringify(schema));

describe("provider schema modes", () => {
  it("keeps the Codex schema strict: every property required and additionalProperties false at every object level", () => {
    for (const schema of [buildResponseSchema(caps), buildResponseSchema(caps, { mode: "strict" })]) {
      let objects = 0;
      everyObject(schema, (object) => {
        objects++;
        expect(object.additionalProperties).toBe(false);
        expect(object.required).toEqual(Object.keys(object.properties as Json));
      });
      expect(objects).toBeGreaterThan(20);
    }
    expect(buildResponseSchema(caps)).toEqual(buildResponseSchema(caps, { mode: "strict" }));
  });

  it("relaxed schema keeps closed objects, enums and discriminators but drops null branches and optional requirements", () => {
    const relaxed = buildResponseSchema(caps, { mode: "relaxed" });
    expect(JSON.stringify(relaxed)).not.toContain('{"type":"null"}');
    let optionalMembers = 0;
    everyObject(relaxed, (object) => {
      expect(object.additionalProperties).toBe(false);
      const properties = Object.keys(object.properties as Json); const required = (object.required as string[] | undefined) ?? [];
      expect(required.every((key) => properties.includes(key))).toBe(true);
      optionalMembers += properties.length - required.length;
      for (const discriminator of ["type", "kind"]) if (discriminator in (object.properties as Json)) expect(required).toContain(discriminator);
    });
    expect(optionalMembers).toBeGreaterThan(30);
    expect(JSON.stringify(relaxed)).toContain('"enum":["horizontal","vertical","free"]');
    expect(relaxed).toMatchObject({ required: ["operations", "summary"], additionalProperties: false });
    expect(size(relaxed)).toBeLessThan(size(buildResponseSchema(caps)));
  });

  it("validates the same designs against the schema of their mode", () => {
    const strict = buildResponseSchema(caps, { mode: "strict" }); const relaxed = buildResponseSchema(caps, { mode: "relaxed" });
    const verbose = { operations: verboseOperations(), summary: "s" }; const compact = { operations: compactOperations(), summary: "s" };
    expect(valid(strict, verbose, strict)).toBe(true);
    expect(valid(relaxed, compact, relaxed)).toBe(true);
    expect(valid(relaxed, verbose, relaxed)).toBe(false); // explicit nulls are not part of the relaxed wire
    expect(valid(strict, compact, strict)).toBe(false); // omitted members violate the strict schema
    expect(valid(relaxed, { operations: [{ type: "node.create", id: "f", name: "F", kind: "frame", index: 0 }], summary: "s" }, relaxed)).toBe(false); // pageId stays required
    expect(valid(relaxed, { operations: [{ type: "node.create", id: "f", name: "F", kind: "frame", pageId: "p", index: 0, extra: 1 }], summary: "s" }, relaxed)).toBe(false);
  });

  it("reports schema sizes for both modes", () => {
    const sizes = { strict: size(buildResponseSchema(caps, { mode: "strict" })), relaxed: size(buildResponseSchema(caps, { mode: "relaxed" })) };
    expect(sizes.strict).toBeLessThan(16_000);
    expect(sizes.relaxed).toBeLessThan(sizes.strict);
  });
});
