export type GeometryIssue = { code: 'text-overlap' | 'text-overflow' | 'horizontal-overflow'; width: number; nodeId?: string };

export type GeometryReviewResult = {
  /** The issue that drives the readable failure message; absent when every viewport passed. */
  issue?: GeometryIssue;
  startedAt: string;
  durationMs: number;
  /** All issues per viewport, bounded to 20 each. */
  viewports: { width: number; issues: GeometryIssue[] }[];
};
