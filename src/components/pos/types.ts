export type SubmitOutcome =
  | { queued: false; data: Record<string, unknown> }
  | { queued: true };

export type SubmitEntry = (input: {
  endpoint: string;
  body: Record<string, unknown>;
  label: string;
}) => Promise<SubmitOutcome>;
