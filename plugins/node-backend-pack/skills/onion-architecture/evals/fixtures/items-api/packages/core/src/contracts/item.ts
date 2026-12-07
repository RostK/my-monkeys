import { z } from "zod";

export const ItemDto = z.object({
  id: z.uuid(),
  title: z.string(),
  issueNumber: z.number().int().nullable(),
});
export type ItemDto = z.infer<typeof ItemDto>;

export const ItemWithIssueDto = ItemDto.extend({ issueTitle: z.string().nullable() });
export type ItemWithIssueDto = z.infer<typeof ItemWithIssueDto>;
