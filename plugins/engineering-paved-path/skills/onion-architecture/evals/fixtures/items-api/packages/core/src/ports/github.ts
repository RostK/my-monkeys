export interface GitHubClient {
  getIssue(repo: string, issueNumber: number): Promise<{ title: string; state: "open" | "closed" }>;
}
