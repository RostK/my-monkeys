import { drizzle } from "drizzle-orm/node-postgres";
import { config } from "../platform/config";

export const db = drizzle(config.databaseUrl);
