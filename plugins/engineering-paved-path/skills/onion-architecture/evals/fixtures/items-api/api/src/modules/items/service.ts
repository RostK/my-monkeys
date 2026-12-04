import type { ItemDto } from "@acme/core/contracts/item";
import type { Container } from "../../platform/container.js";
import { toItemDto } from "./helpers.js";
import * as repository from "./repository.js";

export class ItemsService {
  constructor(private readonly container: Container) {}

  async listItems(workspaceId: string): Promise<ItemDto[]> {
    const rows = await repository.listItems(workspaceId);
    return rows.map(toItemDto);
  }
}
