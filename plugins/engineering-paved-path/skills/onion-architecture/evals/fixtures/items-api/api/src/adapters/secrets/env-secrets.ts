import type { SecretsProvider } from "@acme/core/ports/secrets";

/** Reads secrets from the process environment. The only file that does. */
export class EnvSecretsProvider implements SecretsProvider {
  async get(name: string): Promise<string> {
    const value = process.env[name];
    if (!value) throw new Error(`secret ${name} is not set`);
    return value;
  }
}
