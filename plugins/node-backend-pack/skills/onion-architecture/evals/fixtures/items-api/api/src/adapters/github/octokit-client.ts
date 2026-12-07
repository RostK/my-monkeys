import { Octokit } from "@octokit/rest";
import type { GitHubClient } from "@acme/core/ports/github";

export class OctokitGitHubClient implements GitHubClient {
  readonly #octokit: Octokit;

  constructor(token: string) {
    this.#octokit = new Octokit({ auth: token });
  }

  async getIssue(repo: string, issueNumber: number) {
    const [owner, name] = repo.split("/");
    const { data } = await this.#octokit.issues.get({ owner, repo: name, issue_number: issueNumber });
    return { title: data.title, state: data.state as "open" | "closed" };
  }
}
