// Shared by all providers (Codex CLI, Claude Code, MiniMax); not Codex-specific.
import type { CodingAgentRequest, OperationType } from '../../domain/types';
import { inferDesignIntent } from '../../application/design-brief';
import { bankAssetId } from '../../domain/image-bank';
import type { SchemaMode } from './protocol';

/** Relaxed examples omit every null member and every default (visible true, empty constraints/responsive). */
function relaxExample(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(relaxExample);
  if (value === null || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (item === null) continue;
    const next = relaxExample(item);
    if ((key === 'constraints' && Object.keys(next as object).length === 0) || (key === 'responsive' && Array.isArray(next) && next.length === 0) || (key === 'visible' && next === true)) continue;
    out[key] = next;
  }
  return out;
}

/** Examples teach the wire contract; the transaction validator remains authoritative. `strict` examples keep every required member. */
export function operationReference(request: CodingAgentRequest, mode: SchemaMode): string {
  const relaxed = mode === 'relaxed';
  const pageId = request.documentFragment.page?.id ?? 'REQUIRED_PAGE_ID';
  const page = inferDesignIntent(request) === 'page';
  const fillWidth = { kind: 'fill', min: null, max: null };
  const contentParent = page ? 'NEW_CONTENT_LANE_ID' : 'NEW_UNIQUE_FRAME_ID';
  const noConstraints = { left: null, right: null, top: null, bottom: null, centerX: null, centerY: null };
  const exampleLayout = { mode: 'vertical', position: null, width: { kind: 'fixed', value: 400 }, height: { kind: 'hug', min: null, max: null }, align: 'stretch', justify: 'start', gap: 0, padding: 0 };
  const exampleStyle = { fill: { kind: 'token', tokenId: 'color.surface' }, textColor: null, radius: null, opacity: null, shadowTokenId: null };
  const contentLayout = {
    ...exampleLayout, width: { ...fillWidth, max: 1120 }, gap: 16,
    padding: { top: 32, right: 24, bottom: 32, left: 24 },
  };
  const tabletRule = { at: 'tablet', layout: { mode: 'horizontal', position: null, width: null, height: null, align: null, justify: null, gap: 32, padding: null }, visible: null };
  const vectorLayout = { ...exampleLayout, width: { kind: 'fixed', value: 100 }, height: { kind: 'fixed', value: 100 } };
  const firstOffer = request.imageBank?.offered[0];
  const imageLayout = { ...exampleLayout, width: fillWidth, height: { kind: 'fixed', value: 240 } };
  const examples: Array<Record<string, unknown> & { type: OperationType }> = [
    { type: 'node.create', id: 'NEW_UNIQUE_FRAME_ID', name: page ? 'Page flow' : 'Card', kind: 'frame', pageId, parentId: null, index: request.documentFragment.page?.rootNodeIds.length ?? 0, layout: page ? { ...exampleLayout, width: fillWidth, align: 'center' } : exampleLayout, style: exampleStyle, visible: true, constraints: noConstraints, responsive: page ? [] : [tabletRule] },
    ...(page ? [{
      type: 'node.create' as const, id: contentParent, name: 'Reading lane', kind: 'frame',
      pageId, parentId: 'NEW_UNIQUE_FRAME_ID', index: 0, layout: contentLayout,
      style: null, visible: true, constraints: noConstraints, responsive: [tabletRule],
    }] : []),
    { type: 'node.create', id: 'NEW_UNIQUE_TEXT_ID', name: 'Title', kind: 'text', pageId, parentId: contentParent, index: 0, layout: null, style: null, visible: true, constraints: noConstraints, responsive: [], text: 'Welcome', textStyle: { typographyTokenId: page ? 'typography.title' : 'typography.body', fontSize: null, weight: null, lineHeight: null, align: null } },
    { type: 'node.create', id: 'NEW_UNIQUE_VECTOR_ID', name: 'Accent star', kind: 'vector', pageId, parentId: contentParent, index: 1, layout: vectorLayout, style: { fill: { kind: 'token', tokenId: 'color.primary' }, textColor: null, radius: null, opacity: null, shadowTokenId: null }, visible: true, constraints: noConstraints, responsive: [], pathData: 'M 50 4 L 61 38 L 96 38 L 68 58 L 79 92 L 50 72 L 21 92 L 32 58 L 4 38 L 39 38 Z', viewBox: { x: 0, y: 0, width: 100, height: 100 } },
    ...(firstOffer ? [{ type: 'node.create' as const, id: 'NEW_UNIQUE_IMAGE_ID', name: firstOffer.alt, kind: 'image', pageId, parentId: contentParent, index: 2, layout: imageLayout, style: null, visible: true, constraints: noConstraints, responsive: [], assetId: bankAssetId(firstOffer.id), fit: 'cover' }] : []),
    { type: 'property.set', nodeId: 'NEW_UNIQUE_TEXT_ID', change: { property: 'text', value: 'Updated title' } },
    { type: 'layout.set', nodeId: contentParent, value: page ? contentLayout : exampleLayout },
    { type: 'style.set', nodeId: 'NEW_UNIQUE_FRAME_ID', value: exampleStyle },
    { type: 'node.move', nodeId: 'NEW_UNIQUE_TEXT_ID', pageId, parentId: contentParent, index: 0 },
    { type: 'node.delete', nodeId: 'NEW_UNIQUE_TEXT_ID', mode: 'subtree' },
  ];
  const shown = examples.filter(operation => request.operationCapabilities.includes(operation.type));
  const maybe = relaxed ? 'optional' : 'nullable';
  const optionalRule = relaxed
    ? 'Optional members may simply be omitted: parentId (omit for the page root), layout, style, visible (defaults to true), constraints, responsive, position, min/max, and every member of style, textStyle and constraints. Never write "member":null. Omitting a member means exactly what null means in a strict schema.'
    : 'Every property is required in this schema; write null for each nullable member you do not set.';
  return [
    'Operation contract examples are typed JSON objects, not JSON strings. Use only negotiated types; examples are not a requested design:',
    JSON.stringify(relaxed ? relaxExample(shown) : shown),
    'For creation, choose new unique opaque node IDs; use existing IDs only for edits. Create parents before children. Each new node has empty childIds; child insertion is performed by subsequent node.create operations.',
    `node.create is a compact typed proposal. Supply its existing opaque id, name, kind, pageId, zero-based index, and the ${maybe} parentId, layout, style, visible, constraints and responsive. pageId is always explicit even for children; the transaction rejects a parent on another page. Supported creation kinds are frame, group, text, vector, component-instance${firstOffer ? ' and image' : ''}. Text additionally requires text and may set textStyle. A vector requires pathData containing only bounded SVG path commands and viewBox {x,y,width,height} with positive finite dimensions; use style.fill for its color. SVG markup, URLs and other embedded payloads are not supported. ${firstOffer ? 'An image additionally requires assetId, exactly one of the offered bank:<id> ids, and fit (cover, contain or fill); size it with the same compact layout as any node, using a fixed or fill width and a fixed height, and describe it in Spanish in name. ' : ''}An instance additionally requires componentId and variantId, and takes propertyOverrides, nodeOverrides and slotChildren as arrays of {key,value} entries; use definitions/variants/properties supplied in context. Duplicate and dangerous dictionary keys reject.`,
    optionalRule,
    `Deterministic create defaults: an unset layout uses the domain DEFAULT_LAYOUT; an unset style uses {}; an unset textStyle uses {}. Compilation sets childIds=[]. Unset optional members mean the optional semantic property is omitted; they never repair an invalid value or insert content.`,
    `Layouts are closed objects with mode, width, height, align, justify, gap and padding, plus ${maybe} position. Width/height use fixed with value, or hug/fill with ${maybe} min/max. position belongs inside layout and is valid only for free placement. A measure is a bare number meaning pixels (preferred, e.g. "gap":24) or {kind:"token",tokenId:string}; {kind:"literal",value:number,unit:"px"} is also accepted. padding is one measure applied to all four sides, or {top,right,bottom,left}.`,
    `Style is a closed object with ${maybe} fill/textColor/radius/opacity/shadowTokenId. Colors are token references or literal #RRGGBB. TextStyle keys are ${maybe} typographyTokenId/fontSize/weight/lineHeight/align. set operations retain existing operation payload shapes as objects; dictionary values use entry arrays.`,
    `responsive entries are flat objects {at, layout, visible}: at is "tablet" (768 px) or "desktop" (1024 px); the base layout is the mobile layout, so there is no mobile entry; layout holds only the members that change (same shape as layout, every member ${maybe}); visible is ${maybe}. A rule applies at that breakpoint's min-width and above. Use at most one entry per breakpoint, in ascending order. Never write id, priority, breakpointTokenId or overrides; they are derived.`,
    'Placement requires pageId and zero-based index. No parentId (or null in the strict schema) inserts at the page root; a parent ID inserts under that frame/group. The atomic domain validator checks that the page, parent and index are compatible. Selected scope allows editing selected descendants and inserting inside selected containers, not unrelated roots.',
  ].join('\n');
}
