// Limite de contexto dos subagentes disparados por mold:maestro.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
  assert.equal(run(subagent(149_000), "PreToolUse"), "");
  const input = subagent(151_000);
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

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("executor recebe as instruções e o índice do projeto no SubagentStart", () => {
  mkdirSync(join(root, ".claude/skills"), { recursive: true });
  mkdirSync(join(root, "docs/em-andamento"), { recursive: true });
  writeFileSync(join(root, ".claude/skills/INDEX.md"), "indice-do-projeto");
  writeFileSync(join(root, "docs/em-andamento/outra.md"), "Status: em andamento");
  const [group] = JSON.parse(read("hooks/hooks.json")).hooks.SubagentStart;
  assert.equal(group.matcher, "mold:executor");
  const outputs = group.hooks.map(({ command }) => {
    const path = fileURLToPath(new URL("../hooks/session-index.mjs", import.meta.url));
    const result = spawnSync(process.execPath, [path, command.split(" ").at(-1)], {
      encoding: "utf8",
      input: JSON.stringify({ hook_event_name: "SubagentStart" }),
      env: { ...process.env, CLAUDE_PROJECT_DIR: root },
    });
    return JSON.parse(result.stdout).hookSpecificOutput;
  });
  assert.deepEqual(outputs.map((o) => o.hookEventName), ["SubagentStart", "SubagentStart"]);
  assert.match(outputs[0].additionalContext, /Padrão de trabalho/);
  assert.match(outputs[0].additionalContext, /Estilo de resposta/);
  assert.equal(outputs[1].additionalContext, "indice-do-projeto");
});

test("maestro usa o executor, meta 100 e PARCIAL com o ponto de retomada", () => {
  const skill = read("skills/maestro/SKILL.md");
  assert.match(skill, /mold:executor/);
  assert.match(skill, /meta=100/);
  assert.doesNotMatch(skill, /meta=160|general-purpose/);
  assert.match(read("agents/executor.md"), /^name: executor$/m);
  assert.match(run(subagent(101_000), "PostToolUse"), /arquivo:linha.*próximo passo/);
});

test("executor carrega só as ferramentas de implementação", () => {
  assert.match(read("agents/executor.md"), /^tools: Read, Edit, Write, Grep, Glob, Bash, Skill$/m);
});

test("maestro roda em haiku e o executor não herda esse modelo", () => {
  assert.match(read("skills/maestro/SKILL.md"), /^model: haiku$/m);
  assert.match(read("agents/executor.md"), /^model: sonnet$/m);
});
