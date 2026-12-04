import type { ItemDto } from "@acme/core/contracts/item";
import type { ItemRow } from "./repository.js";

export function toItemDto(row: ItemRow): ItemDto {
  return { id: row.id, title: row.title, issueNumber: row.issueNumber };
}
