import { describe, it, expect } from "vitest";
import {
  PREAMBLE,
  ZOD3_PATTERNS,
  ZOD_MIGRATION_FILE,
  GROUPS,
  checkZod3,
  buildCatalog,
  checkSkillRefs,
  checkPreamble,
  checkCrossPluginIds,
  ZOD_DIRS,
  parseOnly,
  lintTree,
  formatHit,
} from "./lint-skills.mjs";

// Inline fixtures only — these tests never read the live plugins/ tree.
const ZOD = "plugins/zod-pack/skills/zod";
const RULE_FILE = `${ZOD}/references/schema-string-validations.md`;
const START = "<!-- zod3-migration:start -->";
const END = "<!-- zod3-migration:end -->";
const lines = (...l) => l.join("\n");

describe("checkZod3 (AC-12)", () => {
  it("passes Zod 4 content", () => {
    const text = lines("# Strings", "", "```ts", "const Email = z.email();", "z.strictObject({ a: z.string() });", "```");
    expect(checkZod3(RULE_FILE, text)).toEqual([]);
  });

  it("flags every pattern AC-12 lists, with file:line", () => {
    const samples = [
      "z.string().email()",
      "z.string().cuid2()",
      "z.string().base64url()",
      "{ required_error: 'x' }",
      "{ invalid_type_error: 'x' }",
      "{ errorMap: () => ({}) }",
      "err.flatten()",
      "err.format()",
      "A.merge(B)",
      "A.deepPartial()",
      "A.nonstrict()",
      "A.strict()",
      "A.passthrough()",
      "ctx.path",
    ];
    const hits = checkZod3(RULE_FILE, lines("# T", ...samples));
    expect(hits.map((h) => h.line)).toEqual(samples.map((_, i) => i + 2));
    expect(hits.every((h) => h.rule === "zod3-pattern" && h.file === RULE_FILE)).toBe(true);
    // Every spec pattern is exercised by at least one sample.
    for (const p of ZOD3_PATTERNS) expect(samples.some((s) => p.test(s))).toBe(true);
  });

  it("does not flag the Zod 4 look-alikes", () => {
    const text = lines("z.flattenError(err)", "z.string().min(1)", "z.strictObject({})", "A.strict({ x: 1 })", "issue.path");
    expect(checkZod3(RULE_FILE, text)).toEqual([]);
  });

  it("ignores files outside skills/zod/", () => {
    expect(checkZod3("plugins/engineering-paved-path/skills/security/SKILL.md", "z.string().email()")).toEqual([]);
  });

  it("normalises Windows separators and CRLF in the report", () => {
    const hits = checkZod3(RULE_FILE.replace(/\//g, "\\"), "# T\r\n\r\nA.merge(B)\r\n");
    expect(hits).toHaveLength(1);
    expect(formatHit(hits[0])).toMatch(new RegExp(`^${RULE_FILE}:3  zod3-pattern  `));
  });

  it("no longer checks the removed engineering-paved-path copy (SPEC-05 release 2)", () => {
    const oldRule = "plugins/engineering-paved-path/skills/zod/references/schema-string-validations.md";
    expect(checkZod3(oldRule, lines("# T", "z.string().email()"))).toEqual([]);
  });

  it("checks the zod-pack skill, with its own migration file (SPEC-05)", () => {
    expect(ZOD_DIRS).toEqual(["plugins/zod-pack/skills/zod/"]);
    const packRule = "plugins/zod-pack/skills/zod/references/schema-string-validations.md";
    const packMigration = "plugins/zod-pack/skills/zod/references/migrating-from-zod-3.md";
    expect(checkZod3(packRule, lines("# T", "z.string().email()")).map((h) => h.rule)).toEqual(["zod3-pattern"]);
    expect(checkZod3(packMigration, lines("# Coming from Zod 3", START, "| `.merge(` | `.extend(` |", END))).toEqual([]);
    const elsewhere = checkZod3(packRule, lines("# T", START, "A.merge(B)", END));
    expect(elsewhere.map((h) => h.rule)).toEqual(["zod3-fence", "zod3-pattern"]);
    expect(elsewhere[0].message).toContain(packMigration);
  });

  describe("fence handling (P-1)", () => {
    it("exempts the one fenced region in the migration file, and nothing outside it", () => {
      const text = lines("# Coming from Zod 3", START, "| `z.string().email()` | `z.email()` |", END, "A.merge(B)");
      const hits = checkZod3(ZOD_MIGRATION_FILE, text);
      expect(hits).toHaveLength(1);
      expect(hits[0]).toMatchObject({ line: 5, rule: "zod3-pattern" });
    });

    it("flags a fence in any other zod file and still reports what it wraps", () => {
      const hits = checkZod3(RULE_FILE, lines(START, "A.merge(B)", END));
      expect(hits.map((h) => [h.line, h.rule])).toEqual([
        [1, "zod3-fence"],
        [2, "zod3-pattern"],
      ]);
    });

    it("flags a second region and does not exempt it", () => {
      const text = lines(START, "A.merge(B)", END, "", START, "err.flatten()", END);
      const hits = checkZod3(ZOD_MIGRATION_FILE, text);
      expect(hits.map((h) => [h.line, h.rule])).toEqual([
        [5, "zod3-fence"],
        [6, "zod3-pattern"],
      ]);
    });

    it("flags an unclosed fence and exempts nothing after it", () => {
      const hits = checkZod3(ZOD_MIGRATION_FILE, lines("# T", START, "A.merge(B)"));
      expect(hits.map((h) => [h.line, h.rule])).toEqual([
        [2, "zod3-fence"],
        [3, "zod3-pattern"],
      ]);
      expect(hits[0].message).toMatch(/never closed/);
    });

    it("flags a stray end marker and a nested start", () => {
      expect(checkZod3(ZOD_MIGRATION_FILE, lines("text", END)).map((h) => [h.line, h.rule])).toEqual([[2, "zod3-fence"]]);
      const nested = checkZod3(ZOD_MIGRATION_FILE, lines(START, START, "A.merge(B)", END));
      expect(nested.map((h) => [h.line, h.rule])).toEqual([[2, "zod3-fence"]]);
    });
  });
});

describe("checkSkillRefs (AC-15)", () => {
  const catalog = buildCatalog([
    "plugins/engineering-paved-path/skills/zod/SKILL.md",
    "plugins/engineering-paved-path/skills/zod/references/a.md",
    "plugins/engineering-paved-path/skills/security/SKILL.md",
    "plugins/sdd-engineering/skills/run-plan/SKILL.md",
    "plugins/sdd-engineering/agents/implementer.md",
    "plugins/architecture-review/commands/version-check.md",
    "plugins/sdd-engineering/README.md",
  ]);
  const DOC = "plugins/sdd-engineering/README.md";
  const ZOD_SKILL = `${ZOD}/SKILL.md`;

  it("builds the catalog from paths alone", () => {
    expect([...catalog.plugins].sort()).toEqual(["architecture-review", "engineering-paved-path", "sdd-engineering"]);
    expect(catalog.skills.has("engineering-paved-path:zod")).toBe(true);
    expect(catalog.skills.has("engineering-paved-path:references")).toBe(false);
    expect(catalog.skillNames.has("run-plan")).toBe(true);
  });

  it("passes references to existing skills, agents and commands", () => {
    const text = lines(
      "Load `engineering-paved-path:zod` and engineering-paved-path:security.",
      "Run /sdd-engineering:run-plan, launch @sdd-engineering:implementer,",
      "then /architecture-review:version-check.",
    );
    expect(checkSkillRefs(DOC, text, catalog)).toEqual([]);
  });

  it("skips the paved-path migration document, which names removed ids on purpose (SPEC-05 AC-22)", () => {
    const text = "| `engineering-paved-path:react-hook-form` | `zod-pack:zod` |";
    expect(checkSkillRefs("plugins/engineering-paved-path/MIGRATION-3.0.md", text, catalog)).toEqual([]);
    expect(checkSkillRefs("plugins/engineering-paved-path/README.md", text, catalog)).toHaveLength(1);
  });

  it("flags a reference to a skill that does not exist, with file:line", () => {
    const text = lines("# T", "", "See `engineering-paved-path:react-hook-form` and sdd-engineering:nope.");
    const hits = checkSkillRefs(DOC, text, catalog);
    expect(hits).toHaveLength(2);
    expect(hits[0]).toMatchObject({ file: DOC, line: 3, rule: "skill-ref" });
    expect(hits[0].message).toContain("engineering-paved-path:react-hook-form");
    expect(formatHit(hits[1])).toMatch(/^plugins\/sdd-engineering\/README\.md:3  skill-ref  "sdd-engineering:nope"/);
  });

  it("ignores colon tokens whose left side is not a plugin directory", () => {
    const text = lines(
      "https://zod.dev/v4/changelog at 10:30, `node:fs`, key: value, @scope/pkg:tag,",
      "name: zod, other-plugin:skill, my-sdd-engineering:thing, engineering-paved-path: prose,",
      "engineering-paved-path:<skill>, sdd-engineering--v1.3.0",
    );
    expect(checkSkillRefs(DOC, text, catalog)).toEqual([]);
  });

  it("only looks at Markdown under plugins/", () => {
    expect(checkSkillRefs("plugins/sdd-engineering/evals/case.yaml", "sdd-engineering:nope", catalog)).toEqual([]);
    expect(checkSkillRefs("docs/x.md", "sdd-engineering:nope", catalog)).toEqual([]);
  });

  it('checks "use X skill" phrasing in zod/SKILL.md', () => {
    const bad = lines(
      "description: does NOT cover forms (use react-hook-form skill) or clients (use orval skill).",
      "",
      "- For forms, see `react-hook-form` skill",
    );
    const hits = checkSkillRefs(ZOD_SKILL, bad, catalog);
    expect(hits.map((h) => h.line)).toEqual([1, 1, 3]);
    expect(hits.every((h) => h.rule === "skill-ref")).toBe(true);

    const good = lines("Use this skill when parsing.", "For auth, see the `security` skill.", "Load the skill first.");
    expect(checkSkillRefs(ZOD_SKILL, good, catalog)).toEqual([]);
  });

  it("does not apply the phrase check outside zod/SKILL.md", () => {
    expect(checkSkillRefs(DOC, "use the deep-research skill", catalog)).toEqual([]);
  });
});

describe("checkPreamble (AC-24 / AC-25)", () => {
  const SKILL = "plugins/engineering-paved-path/skills/demo/SKILL.md";
  const FM = ["---", "name: demo", "description: Use this skill when testing.", "---", ""];

  it("passes with the line right after the H1 (blank line allowed)", () => {
    expect(checkPreamble(SKILL, lines(...FM, "# Demo", "", PREAMBLE, "", "Body."))).toEqual([]);
    expect(checkPreamble(SKILL, lines(...FM, "# Demo", PREAMBLE, "Body."))).toEqual([]);
  });

  it("passes on CRLF files", () => {
    expect(checkPreamble(SKILL, [...FM, "# Demo", "", PREAMBLE, "", "Body."].join("\r\n"))).toEqual([]);
  });

  it("fails naming the file and the H1 line when the line is missing", () => {
    const hits = checkPreamble(SKILL, lines(...FM, "# Demo", "", "Body."));
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ file: SKILL, line: 6, rule: "preamble" });
    expect(formatHit(hits[0])).toMatch(/^plugins\/engineering-paved-path\/skills\/demo\/SKILL\.md:6  preamble  missing/);
  });

  it("fails when something sits between the H1 and the line", () => {
    const hits = checkPreamble(SKILL, lines(...FM, "# Demo", "", "Intro.", "", PREAMBLE));
    expect(hits).toHaveLength(1);
    expect(hits[0].message).toMatch(/is at line 10, not right after the H1/);
  });

  it("fails on a reworded line", () => {
    const hits = checkPreamble(SKILL, lines(...FM, "# Demo", "", PREAMBLE.replace("win on conflict", "take precedence")));
    expect(hits).toHaveLength(1);
  });

  it("does not take a `# comment` inside a code block or the frontmatter for the H1", () => {
    const text = lines("---", "# yaml comment", "name: demo", "---", "```sh", "# not a heading", "```", "", "# Demo", "", PREAMBLE);
    expect(checkPreamble(SKILL, text)).toEqual([]);
  });

  it("without an H1, requires the line as the first body line", () => {
    expect(checkPreamble(SKILL, lines(...FM, PREAMBLE, "", "## When to use"))).toEqual([]);
    const hits = checkPreamble(SKILL, lines(...FM, "## When to use", "", PREAMBLE));
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ line: 6, rule: "preamble" });
    expect(hits[0].message).toMatch(/no H1/);
  });

  it("applies to engineering-core and to every pack (SPEC-05)", () => {
    for (const file of [
      "plugins/engineering-core/skills/roles/SKILL.md",
      "plugins/zod-pack/skills/conventions/SKILL.md",
      "plugins/node-backend-pack/skills/security-examples/SKILL.md",
    ]) {
      expect(checkPreamble(file, lines(...FM, "# Demo", "", "Body.")).map((h) => h.rule)).toEqual(["preamble"]);
      expect(checkPreamble(file, lines(...FM, "# Demo", "", PREAMBLE))).toEqual([]);
    }
  });

  it("does not apply to other plugins or to files that are not a skill's SKILL.md", () => {
    expect(checkPreamble("plugins/sdd-engineering/skills/retro/SKILL.md", "# Retro")).toEqual([]);
    expect(checkPreamble("plugins/engineering-paved-path/skills/demo/README.md", "# Demo")).toEqual([]);
    expect(checkPreamble("plugins/engineering-paved-path/skills/demo/references/SKILL.md", "# Demo")).toEqual([]);
  });
});

describe("checkCrossPluginIds (SPEC-05 AC-30)", () => {
  const CORE = "plugins/engineering-core/skills/pr-self-review/SKILL.md";
  const PACK = "plugins/node-backend-pack/skills/onion-architecture/SKILL.md";

  it("flags a pack id and a paved-path id in engineering-core, with file:line", () => {
    const hits = checkCrossPluginIds(CORE, lines("# T", "Load zod-pack:zod here.", "", "and engineering-paved-path:security."));
    expect(hits.map((h) => [h.line, h.rule])).toEqual([[2, "cross-plugin-id"], [4, "cross-plugin-id"]]);
    expect(hits[0].message).toContain('"zod-pack:zod"');
    expect(formatHit(hits[1]).startsWith(`${CORE}:4  cross-plugin-id  `)).toBe(true);
  });

  it("lets engineering-core name its own ids, roles and a placeholder pack", () => {
    const text = lines("engineering-core:security and engineering-core:roles", "the `language` role", '"acme-conventions:ui-structure"',
      "typescript-pack fills `language`", "zod-pack: the validation pack", "--pack zod-pack=<path>");
    expect(checkCrossPluginIds(CORE, text)).toEqual([]);
  });

  it("lets a pack name its own ids, and flags another pack's id and a paved-path id", () => {
    expect(checkCrossPluginIds(PACK, "use node-backend-pack:drizzle-orm-patterns and engineering-core:security")).toEqual([]);
    const hits = checkCrossPluginIds(PACK, lines("use zod-pack:zod", "use engineering-paved-path:zod", "use react-next-pack:frontend-ui-architecture"));
    expect(hits.map((h) => h.line)).toEqual([1, 2, 3]);
    expect(hits[0].message).toMatch(/pack node-backend-pack must not name it/);
  });

  it("reads every text file of core and the packs, not only Markdown", () => {
    expect(checkCrossPluginIds("plugins/node-backend-pack/skills/onion-architecture/evals/evals.json", '"prompt": "Use the engineering-paved-path:onion-architecture skill"')).toHaveLength(1);
    expect(checkCrossPluginIds("plugins/zod-pack/skills/conventions/conventions.json", '"skills": ["typescript-pack:typescript-expert"]')).toHaveLength(1);
  });

  it("skips CHANGELOG.md, binary files and every other plugin", () => {
    const bad = "engineering-paved-path:zod and zod-pack:zod";
    expect(checkCrossPluginIds("plugins/engineering-core/CHANGELOG.md", bad)).toEqual([]);
    expect(checkCrossPluginIds("plugins/zod-pack/CHANGELOG.md", bad)).toEqual([]);
    expect(checkCrossPluginIds("plugins/zod-pack/skills/zod/assets/logo.png", bad)).toEqual([]);
    expect(checkCrossPluginIds("plugins/sdd-engineering/agents/implementer.md", bad)).toEqual([]);
    expect(checkCrossPluginIds("plugins/engineering-paved-path/skills/zod/SKILL.md", bad)).toEqual([]);
  });
});

describe("parseOnly / lintTree (--only)", () => {
  const tree = {
    "plugins/zod-pack/skills/zod/SKILL.md": lines("# Zod", "", "see `orval` skill"),
    "plugins/zod-pack/skills/zod/references/a.md": lines("# A", "A.merge(B)"),
    "plugins/engineering-paved-path/skills/security/SKILL.md": lines("# Security", "", PREAMBLE),
    "plugins/sdd-engineering/README.md": "Uses engineering-paved-path:gone.",
    "plugins/sdd-engineering/evals/case.yaml": "skill: engineering-paved-path:gone",
  };
  const paths = Object.keys(tree);
  const read = (p) => tree[p];

  it("parses group lists and rejects unknown groups", () => {
    expect(parseOnly(["zod"])).toEqual({ groups: ["zod"] });
    expect(parseOnly(["preamble,ZOD"])).toEqual({ groups: ["zod", "preamble"] });
    expect(parseOnly(["refs", "zod"])).toEqual({ groups: ["zod", "refs"] });
    expect(parseOnly(["security"]).error).toMatch(/unknown --only group "security"/);
    expect(parseOnly([""]).error).toMatch(/needs a group/);
  });

  it("runs every group by default, sorted by file then line", () => {
    const hits = lintTree(paths, read);
    expect(hits.map((h) => `${h.file.split("/").slice(-2).join("/")}:${h.line} ${h.rule}`)).toEqual([
      "sdd-engineering/README.md:1 skill-ref",
      "zod/SKILL.md:1 preamble",
      "zod/SKILL.md:3 skill-ref",
      "references/a.md:2 zod3-pattern",
    ]);
    expect(GROUPS).toEqual(["zod", "refs", "preamble", "ids"]);
  });

  it("--only zod runs just the AC-12 rules", () => {
    const hits = lintTree(paths, read, { groups: ["zod"] });
    expect(hits.map((h) => h.rule)).toEqual(["zod3-pattern"]);
  });

  it("only reads the files a selected rule applies to", () => {
    const seen = [];
    lintTree(paths, (p) => (seen.push(p), tree[p]), { groups: ["preamble"] });
    expect(seen.sort()).toEqual([
      "plugins/engineering-paved-path/skills/security/SKILL.md",
      "plugins/zod-pack/skills/zod/SKILL.md",
    ]);
  });

  it("--only ids runs just the SPEC-05 AC-30 rule, over core and pack files", () => {
    const t = {
      ...tree,
      "plugins/engineering-core/skills/roles/SKILL.md": lines("# Roles", "", PREAMBLE, "", "see typescript-pack:typescript-expert"),
      "plugins/zod-pack/README.md": "Pairs with engineering-paved-path:zod.",
    };
    const seen = [];
    const hits = lintTree(Object.keys(t), (p) => (seen.push(p), t[p]), { groups: ["ids"] });
    expect(hits.map((h) => `${h.file}:${h.line} ${h.rule}`)).toEqual([
      "plugins/engineering-core/skills/roles/SKILL.md:5 cross-plugin-id",
      "plugins/zod-pack/README.md:1 cross-plugin-id",
    ]);
    expect(seen.sort()).toEqual([
      "plugins/engineering-core/skills/roles/SKILL.md",
      "plugins/zod-pack/README.md",
      "plugins/zod-pack/skills/zod/SKILL.md",
      "plugins/zod-pack/skills/zod/references/a.md",
    ]);
  });

  it("is clean on a clean tree", () => {
    const clean = {
      "plugins/zod-pack/skills/zod/SKILL.md": lines("# Zod", "", PREAMBLE, "", "Load zod-pack:zod."),
      [ZOD_MIGRATION_FILE]: lines("# Coming from Zod 3", START, "| `.merge(` | `.extend(` |", END),
    };
    expect(lintTree(Object.keys(clean), (p) => clean[p])).toEqual([]);
  });
});
