import type { GitHubClient } from "@acme/core/ports/github";
import type { SecretsProvider } from "@acme/core/ports/secrets";
import { OctokitGitHubClient } from "../adapters/github/octokit-client.js";
import { EnvSecretsProvider } from "../adapters/secrets/env-secrets.js";

export type ContainerOverrides = { github?: GitHubClient; secrets?: SecretsProvider };

/** The composition root: the one place that constructs adapters and resolves secrets. */
export class Container {
  readonly secrets: SecretsProvider;
  #github?: GitHubClient;

  constructor(private readonly overrides: ContainerOverrides = {}) {
    this.secrets = overrides.secrets ?? new EnvSecretsProvider();
  }

  async github(): Promise<GitHubClient> {
    this.#github ??= this.overrides.github ?? new OctokitGitHubClient(await this.secrets.get("GITHUB_TOKEN"));
    return this.#github;
  }
}
