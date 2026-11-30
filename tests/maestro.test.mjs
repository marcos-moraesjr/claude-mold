// Limite de contexto dos subagentes disparados por mold:maestro.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const root = mkdtempSync(join(tmpdir(), "mold-maestro-"));
after(() => rmSync(root, { recursive: true, force: true }));
mkdirSync(join(root, "sessao/subagents"), { recursive: true });
const script = fileURLToPath(new URL("../hooks/limite-subagente.mjs", import.meta.url));
let count = 0;

function subagent(tokens, doc = "x", prompt = `[mold:maestro doc=docs/em-andamento/${doc}.md meta=100]`) {
  const agentId = `a${process.pid}-${Date.now()}-${count++}`;
  const lines = [
    { isSidechain: true, message: { role: "user", content: prompt } },
    { isSidechain: true, message: { usage: { input_tokens: 10, cache_read_input_tokens: tokens - 10 } } },
  ];
  const text = lines.map((line) => JSON.stringify(line)).join("\n");
  writeFileSync(join(root, `sessao/subagents/agent-${agentId}.jsonl`), text);
  return { agent_id: agentId, session_id: agentId, transcript_path: join(root, "sessao.jsonl") };
}

function run(input, event, tool = "Bash", file) {
  const payload = { ...input, hook_event_name: event, tool_name: tool, tool_input: { file_path: file } };
  const result = spawnSync(process.execPath, [script], { encoding: "utf8", input: JSON.stringify(payload) });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

test("abaixo da meta, fora de subagente ou sem marcador, não diz nada", () => {
  assert.equal(run(subagent(99_000), "PostToolUse"), "");
  assert.equal(run(subagent(200_000, "x", "explore o código"), "PreToolUse"), "");
  assert.equal(run({ ...subagent(200_000), agent_id: undefined }, "PreToolUse"), "");
});

test("passou da meta, manda documentar e responder PARCIAL uma única vez", () => {
  const input = subagent(101_000);
  assert.match(run(input, "PostToolUse"), /additionalContext.*docs\/em-andamento\/x\.md.*PARCIAL/);
  assert.equal(run(input, "PostToolUse"), "");
  assert.equal(run(input, "PreToolUse"), "");
});

test("passou do teto, só o documento da própria tarefa pode ser lido ou editado", () => {
  const input = subagent(131_000);
  assert.match(run(input, "PreToolUse"), /"deny".*PARCIAL/);
  assert.match(run(input, "PreToolUse", "Edit", join(root, "src/a.ts")), /"deny"/);
  assert.match(run(input, "PreToolUse", "Edit", join(root, "docs/em-andamento/y.md")), /"deny"/);
  assert.equal(run(input, "PreToolUse", "Edit", join(root, "docs/em-andamento/x.md")), "");
});

test("subagentes em paralelo têm limite e documento próprios", () => {
  assert.match(run(subagent(101_000, "a"), "PostToolUse"), /andamento\/a\.md/);
  assert.match(run(subagent(101_000, "b"), "PostToolUse"), /andamento\/b\.md/);
});

test("sem transcript do subagente, avisa que o limite não vale", () => {
  const input = { ...subagent(1_000), agent_id: "sumido", session_id: `sumido-${Date.now()}` };
  assert.match(run(input, "PostToolUse"), /systemMessage.*não aplicado/);
});
