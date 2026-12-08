import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";

export const targetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("global") }),
  z.object({ kind: z.literal("workspace"), workspaceId: z.string().min(1) }),
]);
export type Target = z.infer<typeof targetSchema>;

export const operationSchema = z.array(z.union([z.number().int(), z.string()]));

const snapshotSchema = z.object({
  type: z.literal("snapshot"),
  /** Changes whenever the server forgets the operation history. */
  epoch: z.string(),
  revision: z.number().int(),
  text: z.string(),
  /** Operations already contained in `text`, to not apply a resent one twice. */
  recentOpIds: z.array(z.string()),
  path: z.string(),
});

const operationEventSchema = z.object({
  type: z.literal("operation"),
  revision: z.number().int(),
  opId: z.string(),
  op: operationSchema,
});

export const noteEventSchema = z.discriminatedUnion("type", [snapshotSchema, operationEventSchema]);
export type NoteEvent = z.infer<typeof noteEventSchema>;

export const watchNote = defineSubscription({
  name: "notes.watch",
  /** `attempt` only exists to force a resubscription. */
  input: z.object({ target: targetSchema, attempt: z.number().int() }),
  event: noteEventSchema,
});

export const submitInputSchema = z.object({
  target: targetSchema,
  epoch: z.string(),
  baseRevision: z.number().int().nonnegative(),
  /** Consecutive operations, the first one applying to `baseRevision`. */
  ops: z.array(z.object({ opId: z.string(), op: operationSchema })).min(1),
});
export type SubmitInput = z.infer<typeof submitInputSchema>;

export const submitNote = defineRpc({
  name: "notes.submit",
  input: submitInputSchema,
  /** `accepted: false` means the client has to take a new snapshot. */
  output: z.object({ accepted: z.boolean() }),
});
