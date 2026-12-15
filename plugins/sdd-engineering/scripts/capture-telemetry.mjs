#!/usr/bin/env node
/**
 * SDD Engineering — per-step harness telemetry capture.
 *
 * Fires on the `SubagentStop` and `Stop` hook events and appends ONE JSON line
 * per event to a durable, project-local ledger. SDD steps are often run
 * separately (spec now, planning later, implementation in another session), so
 * in-context telemetry from earlier steps is gone by the time you run `retro`.
 * This ledger keeps the record so `retro` can aggregate harness performance
 * across the whole workflow regardless of when each step ran.
 *
 * WHERE THE NUMBERS COME FROM
 * The hook payload carries NO usage block — it has session_id, agent_id,
 * agent_type, and (crucially) `agent_transcript_path` / `transcript_path`.
 * Usage lives in the TRANSCRIPT: every assistant entry has a `message.usage`
 * with input_tokens / output_tokens / cache_read_input_tokens /
 * cache_creation_input_tokens. So we aggregate the transcript, not the payload.
 *
 * INCREMENTAL BY WATERMARK
 * A transcript ACCUMULATES: the main session transcript grows across every turn,
 * and a RESUMED subagent re-appends to its existing transcript. Aggregating the
 * whole file on each event would re-count everything that came before, so we
 * remember the last entry we already billed (per transcript, in a sidecar state
 * file) and only aggregate what is new. Each ledger row is therefore the cost of
 * THAT step alone, and rows sum to the true total.
 *
 * The one exception is a COLD START — no watermark yet, so the row bills the
 * transcript from its first entry. Such rows carry `coldStart: true`; on a `Stop`
 * row that means it covers the whole session so far and does not belong in a sum.
 *
 * ONE MODEL CALL, SEVERAL ENTRIES
 * The transcript writes one entry per content block of an answer (each text
 * block, each tool call), and every such entry repeats the answer's message id
 * and its WHOLE usage. Summing entry by entry bills one call two or three times
 * over — before 1.2.0 every token key was 1.9–3.0x the real spend. So usage is
 * counted once per message id (the largest copy of each field, as a copy can be
 * written before the answer finished), and tool calls once per tool_use id
 * within that message. An entry with no message id can only count as itself.
 * A message whose entries straddle the watermark was billed whole by the row
 * before, so the watermark also keeps the last billed message id, and the next
 * row counts that message's tool calls but not its usage again.
 *
 * A ROW AFTER A WATERMARK IS TIMED FROM ITS PROMPT
 * `durationMs` is the time from the first to the last entry the row covers. On a
 * row that follows a watermark (a resumed agent, a later main-thread turn) the
 * slice can open with an entry of the step BEFORE: the harness may write an
 * agent's closing answer after this hook has already read the transcript, so that
 * entry lands behind the watermark and carries the previous stop's time. Timing
 * from it adds the whole idle gap (1,437 s logged for about 245 s of work). Such a
 * row is therefore timed from the first prompt in its slice: the message that
 * resumed the agent, or the user's next message. With no prompt in the slice the
 * first entry is used, as before. The late entry's usage is still billed.
 *
 * REQUEST RECORDS ARE NOT ANSWERS
 * Newer transcripts also hold `api-request…` records, which repeat what was sent
 * to the model, earlier assistant turns and their tool calls included, with no
 * message id. They are not model output: counting them doubled `toolUses`. Every
 * entry whose `type` starts with `api-request` is skipped.
 *
 * ONE STOP, TWO EVENTS
 * The harness can fire `SubagentStop` twice for one stop of an agent, seconds
 * apart. The second event finds either nothing new behind the watermark, or only
 * what the harness wrote after the first read (the closing answer, see above).
 * With nothing new, no row is written: nothing ran, and a row would be an agent
 * that `retro` counts and that never launched. With entries but no prompt among
 * them, the row is written, since its usage is real, and carries `tail: true`:
 * it is the end of the step before, not a launch of its own.
 *
 * KEYS OF ONE ROW
 *   ts · event · session · agent · agentId · model · status · stopReason ·
 *   coldStart · tokens · inputTokens · outputTokens · cacheReadTokens ·
 *   cacheCreationTokens · toolUses · durationMs · modelCalls · peakContextTokens
 *   · tail (only when true)
 *
 * `modelCalls` is the number of distinct model calls (message ids) the row
 * covers. `peakContextTokens` is the largest, over those calls, of input +
 * cache-read + cache-creation tokens: the context that call read. Both are
 * `null` when the row covers no such call (above all, an unreadable transcript):
 * unknown, not zero. Their presence also marks a row written by 1.2.0 or later,
 * whose token sums are per call; a row without them is the inflated kind.
 *
 * NOT EVERY SubagentStop IS AN AGENT
 * The harness also fires `SubagentStop` for its own internal agents. One fires
 * whenever a new user prompt is processed — so it lands ~2s after the preceding
 * main `Stop` — carrying `agent_type: ""` and an `agent_transcript_path` that is
 * never written to disk. Nothing ran and nothing can be billed, so we record no
 * row for it: `retro` counts `SubagentStop` rows as agents launched, and a
 * phantom row is an agent that never existed.
 *
 * Ledger path — OPT-IN (first match wins), resolved by the project config
 * reader (./engineering-config.mjs, SPEC-04 AC-31 / AC-37):
 *   1. $SDD_TELEMETRY_LEDGER, wherever it points
 *   2. `sdd.telemetryLedger` in .claude/engineering.json
 *   3. <retroDir>/ledger.jsonl, but only if <retroDir> already exists.
 *      <retroDir> is $SDD_RETRO_DIR, else `sdd.retroDir`, else `retros`.
 *   4. otherwise nothing is written
 * Relative paths resolve against the project root: the repository root when it
 * holds .claude/engineering.json, else $CLAUDE_PROJECT_DIR, else the working
 * directory. The plugin can be installed at user scope, where this hook fires in
 * every project; writing a retro folder into each of them uninvited is not ours
 * to do. Creating the folder (or setting the variable or key) is the opt-in.
 *
 * This script is intentionally dependency-free and never throws into the
 * session: any failure is swallowed and it always exits 0.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { createHash } from 'node:crypto';

function readStdin() {
  try {
    return readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

function pick(...vals) {
  for (const v of vals) {
    if (v === undefined || v === null) continue;
    if (typeof v === 'string' && v.trim() === '') continue; // "" is not a label
    return v;
  }
  return null;
}

/** Parse a JSONL transcript, tolerating partial/corrupt trailing lines. */
function readTranscript(path) {
  if (!path) return [];
  let raw;
  try {
    raw = readFileSync(path, 'utf8');
  } catch {
    return [];
  }
  const entries = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      entries.push(JSON.parse(line));
    } catch {
      // A transcript can be mid-write; skip the torn line rather than bail.
    }
  }
  return entries;
}

const USAGE_FIELDS = [
  'input_tokens',
  'output_tokens',
  'cache_read_input_tokens',
  'cache_creation_input_tokens',
];

/**
 * Roll up the usage of every assistant entry into one record, counting each
 * model call once (see ONE MODEL CALL, SEVERAL ENTRIES above).
 * `entries` is already narrowed to the slice this event is responsible for;
 * `billedMsgId` is a message the previous row already billed. `resumed` says the
 * slice follows a watermark, so its duration starts at its first prompt.
 */
function aggregate(entries, billedMsgId = null, resumed = false) {
  const acc = {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheCreationTokens: 0,
    toolUses: 0,
    modelCalls: null,
    peakContextTokens: null,
    model: null,
    stopReason: null,
    apiError: false,
  };

  let firstTs = null;
  let lastTs = null;
  // One usage per model call: keyed by message id, or by entry when it has none.
  const calls = new Map();
  const toolUseKeys = new Set();

  let promptTs = null;

  for (const e of entries) {
    // A record of the request, not an answer (see REQUEST RECORDS ARE NOT ANSWERS).
    if (typeof e.type === 'string' && e.type.startsWith('api-request')) continue;

    const ts = Date.parse(e.timestamp ?? '');
    if (!Number.isNaN(ts)) {
      if (promptTs === null && isPrompt(e)) promptTs = ts;
      if (firstTs === null || ts < firstTs) firstTs = ts;
      if (lastTs === null || ts > lastTs) lastTs = ts;
    }

    if (e.isApiErrorMessage) acc.apiError = true;

    const msg = e.message;
    if (!msg || msg.role !== 'assistant') continue;

    const u = msg.usage;
    if (u && !(billedMsgId && msg.id === billedMsgId)) {
      const key = msg.id ?? Symbol('call');
      const seen = calls.get(key) ?? {};
      for (const f of USAGE_FIELDS) seen[f] = Math.max(seen[f] ?? 0, u[f] ?? 0);
      calls.set(key, seen);
    }
    if (msg.model) acc.model = msg.model;
    if (msg.stop_reason) acc.stopReason = msg.stop_reason;

    if (Array.isArray(msg.content)) {
      for (const block of msg.content) {
        if (!block || block.type !== 'tool_use') continue;
        // A block re-written under the same message is still one tool call.
        if (msg.id && block.id) toolUseKeys.add(`${msg.id}:${block.id}`);
        else toolUseKeys.add(Symbol('tool_use'));
      }
    }
  }

  for (const u of calls.values()) {
    acc.inputTokens += u.input_tokens;
    acc.outputTokens += u.output_tokens;
    acc.cacheReadTokens += u.cache_read_input_tokens;
    acc.cacheCreationTokens += u.cache_creation_input_tokens;
    const context = u.input_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens;
    if (acc.peakContextTokens === null || context > acc.peakContextTokens) {
      acc.peakContextTokens = context;
    }
  }
  acc.modelCalls = calls.size > 0 ? calls.size : null;
  acc.toolUses = toolUseKeys.size;
  const startTs = resumed && promptTs !== null ? promptTs : firstTs;
  acc.durationMs = startTs !== null && lastTs !== null ? Math.max(0, lastTs - startTs) : null;
  return acc;
}

/** A message someone sent the agent: a user entry that is not only tool results. */
function isPrompt(e) {
  const msg = e.message;
  if (!msg || msg.role !== 'user') return false;
  if (typeof msg.content === 'string') return true;
  return Array.isArray(msg.content) && msg.content.some((b) => b && b.type !== 'tool_result');
}

/** Where this row goes, or null when the project has not opted in (see header). */
async function ledgerPath() {
  const projectDir = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  try {
    const reader = await import(new URL('./engineering-config.mjs', import.meta.url).href);
    const config = reader.resolveConfig({ projectDir });
    reader.writeDiagnostics(config, {
      prefix: 'sdd-telemetry',
      sections: ['sdd.telemetryLedger', 'sdd.retroDir'],
    });
    return config.values['sdd.telemetryLedger'];
  } catch {
    // The reader could not be loaded: the rule from before the config file.
    if (process.env.SDD_TELEMETRY_LEDGER) return process.env.SDD_TELEMETRY_LEDGER;
    const retros = join(projectDir, 'retros');
    return existsSync(retros) ? join(retros, 'ledger.jsonl') : null;
  }
}

/**
 * The watermark for one transcript lives in its OWN file, named by a hash of the
 * transcript path. A single shared state file would be read-modify-written by
 * every hook process, and `run-plan` fans out implementers that finish at the
 * same moment — concurrent writers would lose each other's updates, and dropping
 * the MAIN transcript's watermark silently re-bills the whole session on the
 * next `Stop`. Separate files per transcript means no shared mutable state.
 */
function markPathFor(stateDir, transcriptPath) {
  const key = createHash('sha1').update(transcriptPath).digest('hex').slice(0, 16);
  return join(stateDir, `${key}.json`);
}

function loadMark(markPath) {
  try {
    const parsed = JSON.parse(readFileSync(markPath, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function saveMark(stateDir, markPath, mark) {
  try {
    mkdirSync(stateDir, { recursive: true });
    writeFileSync(markPath, JSON.stringify(mark) + '\n');
  } catch {
    // A lost watermark costs accuracy, never the session.
  }
}

/**
 * Entries after the watermark. No watermark => the whole file.
 *
 * The uuid is the primary anchor, but a transcript can be rewritten (compaction
 * drops earlier entries), which would leave the anchor uuid nowhere to be found.
 * Falling back to "bill everything" there would re-count the entire transcript —
 * the exact inflation this watermark exists to prevent — so fall back to the
 * anchor's TIMESTAMP instead and take only what came after it.
 */
function sliceNew(entries, mark) {
  if (!mark) return entries;

  if (mark.uuid) {
    const idx = entries.findIndex((e) => e.uuid === mark.uuid);
    if (idx !== -1) return entries.slice(idx + 1);
  }

  const cutoff = Date.parse(mark.ts ?? '');
  if (!Number.isNaN(cutoff)) {
    return entries.filter((e) => {
      const ts = Date.parse(e.timestamp ?? '');
      return !Number.isNaN(ts) && ts > cutoff;
    });
  }

  return entries;
}

/**
 * The newest entry we can anchor to. A transcript ends with uuid-less metadata
 * records (`last-prompt`, `ai-title`); anchoring on one of those would save no
 * uuid at all and silently re-bill the whole transcript next time. Carry the
 * timestamp too, as the compaction fallback above depends on it, and the id of
 * the last assistant message billed, so a later entry of it is not billed again.
 */
function lastAnchor(entries) {
  let msgId = null;
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    if (e?.message?.role === 'assistant') msgId ??= e.message.id ?? null;
    if (e?.uuid) return { uuid: e.uuid, ts: e.timestamp ?? null, msgId };
  }
  return null;
}

function main(ledger) {
  const raw = readStdin();
  let evt = {};
  try {
    evt = raw ? JSON.parse(raw) : {};
  } catch {
    evt = { _unparsed: raw.slice(0, 2000) };
  }

  if (!ledger) return;
  const stateDir = join(dirname(ledger), '.ledger-state');

  const event = pick(evt.hook_event_name, evt.event) ?? 'unknown';
  const isSubagent = event === 'SubagentStop';

  // A subagent bills against its OWN transcript; the main thread against the
  // session transcript. There is deliberately NO fallback from
  // `agent_transcript_path` to `transcript_path`: billing the main transcript to
  // a subagent row would invent that agent's cost out of main-thread turns AND
  // advance the MAIN watermark, so the real `Stop` row behind it would then
  // report zero.
  const transcriptPath = isSubagent
    ? pick(evt.agent_transcript_path)
    : pick(evt.transcript_path);

  const markPath = transcriptPath ? markPathFor(stateDir, transcriptPath) : null;
  const mark = markPath ? loadMark(markPath) : null;
  const all = readTranscript(transcriptPath);

  // Defensive: on older harness versions subagent turns were inlined into the
  // main transcript as sidechain entries. Billing them to the main-thread row
  // would double-count them against their own SubagentStop row.
  const scoped = isSubagent ? all : all.filter((e) => e.isSidechain !== true);

  const fresh = sliceNew(scoped, mark);
  // A second SubagentStop for the same stop, with nothing written since the first.
  if (isSubagent && mark !== null && fresh.length === 0) return;
  // After a watermark, a slice with no prompt in it is the tail of the step before.
  const tail = isSubagent && mark !== null && !fresh.some(isPrompt);
  const usage = aggregate(fresh, mark?.msgId ?? null, mark !== null);

  // agent_type can be blank on a real launch, so fall back to the transcript's
  // own attribution before giving up on a label.
  const attribution = fresh.find((e) => e.attributionAgent)?.attributionAgent;
  const label = isSubagent
    ? pick(evt.agent_type, evt.subagent_type, attribution)
    : 'main';

  // PHANTOM AGENTS — the harness fires `SubagentStop` for its own internal
  // agents, not only for Task-tool ones. One fires whenever a new user prompt is
  // processed (its `last_assistant_message` is the user's own prompt text), so it
  // lands ~2s after the preceding main `Stop`. It carries `agent_type: ""` and an
  // `agent_transcript_path` that is never written — the session's whole
  // `subagents/` directory need not even exist. There is no agent behind it and
  // nothing to bill, so it used to land as an all-zero row labelled with a raw
  // agent id, and `retro` — which counts `SubagentStop` rows to report "N agents
  // launched" — counted it as an agent. An event with neither a label nor a
  // single transcript entry is not an agent.
  if (isSubagent && !label && scoped.length === 0) return;

  const agent = label ?? pick(evt.agent_id, 'unknown-agent');

  const status = usage.apiError
    ? 'error'
    : usage.stopReason
      ? usage.stopReason === 'end_turn' || usage.stopReason === 'tool_use'
        ? 'completed'
        : usage.stopReason
      : 'unknown';

  const record = {
    ts: new Date().toISOString(),
    event,
    session: pick(evt.session_id, evt.sessionId),
    agent,
    agentId: pick(evt.agent_id),
    model: usage.model,
    status,
    stopReason: usage.stopReason,
    // No watermark existed, so this row bills the transcript from its FIRST
    // entry rather than from the last step. For a subagent that is simply how it
    // works (its transcript is exactly one step). On a `Stop` row it is a
    // warning: the row covers the whole session up to that point, not just that
    // turn, so it must not be summed with the other `Stop` rows of the session.
    // Happens when the hook is installed or upgraded mid-session, or when
    // `.ledger-state/` (machine-local, gitignored) is wiped.
    coldStart: mark === null,
    // Total billed tokens: fresh input + output + both cache classes.
    tokens:
      usage.inputTokens +
      usage.outputTokens +
      usage.cacheReadTokens +
      usage.cacheCreationTokens,
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    cacheReadTokens: usage.cacheReadTokens,
    cacheCreationTokens: usage.cacheCreationTokens,
    toolUses: usage.toolUses,
    durationMs: usage.durationMs,
    // Distinct model calls in this row, and the largest context one of them read.
    modelCalls: usage.modelCalls,
    peakContextTokens: usage.peakContextTokens,
    ...(tail ? { tail: true } : {}),
  };

  try {
    mkdirSync(dirname(ledger), { recursive: true });
    appendFileSync(ledger, JSON.stringify(record) + '\n');

    // Only advance the watermark once the row is safely on disk, so a failed
    // append is retried rather than silently skipped.
    const anchor = lastAnchor(scoped);
    if (markPath && anchor) saveMark(stateDir, markPath, anchor);
  } catch {
    // Telemetry must never break a session.
  }
}

try {
  main(await ledgerPath());
} catch {
  // swallow
}
process.exit(0);
