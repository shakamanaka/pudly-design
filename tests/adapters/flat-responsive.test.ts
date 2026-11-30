import { describe, expect, it } from "vitest";
import { AgentProtocolError, buildResponseSchema, parseAgentResponse } from "../../src/adapters/codex/protocol";
import { applyBatch, createDocument } from "../../src/domain";
import type { ApplyResult, Operation, OperationType } from "../../src/domain/types";

const caps: OperationType[] = ["node.create", "node.delete", "node.move", "property.set", "layout.set", "style.set"];
const px = (value: unknown) => ({ kind: "literal", value, unit: "px" });

function commit(operations: Operation[]): ApplyResult {
  const document = createDocument("Wire", "doc_wire", "page_1");
  return applyBatch(document, { id: "batch_wire", documentId: document.id, expectedRevision: document.revision, source: "agent", capabilitySet: caps, operations }, []);
}

describe("flat responsive overrides", () => {
  const frame = (responsive: unknown) => ({ type: "node.create", id: "card", name: "Card", kind: "frame", pageId: "page_1", index: 0, responsive });
  const parse = (responsive: unknown) => parseAgentResponse({ operations: [frame(responsive)], summary: "s" }, caps).operations;
  const verbose = (id: string, token: string, priority: number, overrides: unknown) => ({ id, breakpointTokenId: token, priority, overrides });

  it("normalizes flat entries to the same canonical operations and committed document as the verbose form", () => {
    const flat = parse([{ at: "tablet", layout: { mode: "horizontal", gap: 32 } }, { at: "breakpoint.desktop", visible: false, layout: { padding: { top: 8 } } }]);
    const long = parse([
      verbose("card-tablet", "breakpoint.tablet", 0, { layout: { mode: "horizontal", gap: 32 } }),
      verbose("card-breakpoint.desktop", "breakpoint.desktop", 1, { layout: { padding: { top: 8 } }, visible: false }),
    ]);
    expect(flat).toEqual(long);
    expect(flat[0]).toMatchObject({ node: { responsive: [{ id: "card-tablet", breakpointTokenId: "breakpoint.tablet", priority: 0, overrides: { layout: { mode: "horizontal", gap: px(32) } } }, { priority: 1 }] } });
    const a = commit(flat); const b = commit(long);
    expect(a.status).toBe("committed");
    expect(b.status).toBe(a.status);
    if (a.status === "committed" && b.status === "committed") expect(b.document).toEqual(a.document);
  });

  it("accepts the strict null-filled flat form", () => {
    const strict = parse([{ at: "tablet", layout: { mode: "horizontal", position: null, width: null, height: null, align: null, justify: null, gap: px(32), padding: null }, visible: null }]);
    expect(strict).toEqual(parse([{ at: "tablet", layout: { mode: "horizontal", gap: 32 } }]));
  });

  it("maps mobile to its breakpoint token id and lets the domain reject a missing token", () => {
    expect(parse([{ at: "mobile", visible: true }])[0]).toMatchObject({ node: { responsive: [{ id: "card-mobile", breakpointTokenId: "breakpoint.mobile" }] } });
    expect(commit(parse([{ at: "mobile", visible: true }])).status).not.toBe("committed");
  });

  it("rejects invalid at, duplicates, mixed and unsupported members", () => {
    expect(() => parse([{ at: "", visible: true }])).toThrow(AgentProtocolError);
    expect(() => parse([{ at: 5, visible: true }])).toThrow(AgentProtocolError);
    expect(() => parse([{ visible: true }])).toThrow(AgentProtocolError);
    expect(() => parse([{ at: "tablet", visible: true }, { at: "breakpoint.tablet", visible: false }])).toThrow(/repeats breakpoint/);
    expect(() => parse([{ at: "tablet", style: {} }])).toThrow(/unsupported field style/);
    expect(() => parse([{ at: "tablet", id: "x", overrides: {} }])).toThrow(AgentProtocolError);
    expect(commit(parse([{ at: "breakpoint.nope", visible: true }])).status).not.toBe("committed");
  });

  it("advertises only the flat form in both schema modes", () => {
    for (const mode of ["strict", "relaxed"] as const) {
      const text = JSON.stringify(buildResponseSchema(caps, { mode }));
      expect(text).not.toContain("breakpointTokenId");
      expect(text).toContain('"at"');
    }
  });
});
