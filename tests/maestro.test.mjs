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

function subagent(tokens, doc = "x", prompt = `[mold:maestro doc=docs/em-andamento/${doc}.md meta=120]`) {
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
  assert.equal(run(subagent(119_000), "PostToolUse"), "");
  assert.equal(run(subagent(200_000, "x", "explore o código"), "PreToolUse"), "");
  assert.equal(run({ ...subagent(200_000), agent_id: undefined }, "PreToolUse"), "");
});

test("passou da meta, permite terminar o que couber ou responder PARCIAL, uma única vez", () => {
  const input = subagent(121_000);
  assert.match(run(input, "PostToolUse"), /additionalContext.*cabe em.*30k.*termine.*docs\/em-andamento\/x\.md.*PARCIAL/);
  assert.equal(run(input, "PostToolUse"), "");
  assert.equal(run(input, "PreToolUse"), "");
});

test("passou do teto, só o documento da própria tarefa pode ser lido ou editado", () => {
  assert.equal(run(subagent(170_000), "PreToolUse"), "");
  const input = subagent(171_000);
  assert.match(run(input, "PreToolUse"), /"deny".*PARCIAL/);
  assert.match(run(input, "PreToolUse", "Edit", join(root, "src/a.ts")), /"deny"/);
  assert.match(run(input, "PreToolUse", "Edit", join(root, "docs/em-andamento/y.md")), /"deny"/);
  assert.equal(run(input, "PreToolUse", "Edit", join(root, "docs/em-andamento/x.md")), "");
});

test("subagentes em paralelo têm limite e documento próprios", () => {
  assert.match(run(subagent(121_000, "a"), "PostToolUse"), /andamento\/a\.md/);
  assert.match(run(subagent(121_000, "b"), "PostToolUse"), /andamento\/b\.md/);
});

test("sem transcript do subagente, avisa que o limite não vale", () => {
  const input = { ...subagent(1_000), agent_id: "sumido", session_id: `sumido-${Date.now()}` };
  assert.match(run(input, "PostToolUse"), /systemMessage.*não aplicado/);
});

function stop(input, message, home) {
  const path = fileURLToPath(new URL("../hooks/consumo-subagente.mjs", import.meta.url));
  const payload = { ...input, hook_event_name: "SubagentStop", last_assistant_message: message };
  const env = { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_PROJECT_DIR: root };
  const result = spawnSync(process.execPath, [path], { encoding: "utf8", input: JSON.stringify(payload), env });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

test("ao fim do executor, registra tarefa, etapa, pico de contexto e resultado", () => {
  const home = join(root, "home");
  const prompt = "[mold:maestro doc=docs/em-andamento/x.md meta=120]\nFaça só a etapa 2.1, seguindo as regras.";
  assert.equal(stop(subagent(130_000, "x", prompt), "PARCIAL: falta testar", home), "");
  assert.equal(stop(subagent(80_000, "x", prompt), "**FEITO**. 3 testes", home), "");
  assert.equal(stop(subagent(80_000, "x", "explore o código"), "FEITO", home), "");
  const lines = readFileSync(join(home, ".claude/mold/consumo.jsonl"), "utf8").trim().split("\n");
  const records = lines.map((line) => JSON.parse(line));
  assert.deepEqual(
    records.map(({ projeto, doc, etapa, pico, resultado }) => [projeto, doc, etapa, pico, resultado]),
    [
      [root, "docs/em-andamento/x.md", "2.1", 130_000, "PARCIAL"],
      [root, "docs/em-andamento/x.md", "2.1", 80_000, "FEITO"],
    ],
  );
  const [group] = JSON.parse(read("hooks/hooks.json")).hooks.SubagentStop;
  assert.equal(group.matcher, "mold:executor");
  assert.match(read("skills/tarefa-longa/SKILL.md"), /consumo\.jsonl/);
});

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("abaixo de 75k e com FEITO, o mesmo executor recebe a próxima etapa", () => {
  const home = join(root, "home-cadeia");
  const doc = join(root, "docs/em-andamento/cadeia.md");
  mkdirSync(join(root, "docs/em-andamento"), { recursive: true });
  const write = (steps, status = "em andamento") => writeFileSync(doc, ["Status: " + status, ...steps].join("\n"));
  const prompt = "[mold:maestro doc=docs/em-andamento/cadeia.md meta=120]\nFaça só a etapa 1, seguindo as regras.";
  const agent = (tokens) => subagent(tokens, "cadeia", prompt);
  write(["- [x] 1. base", "- [ ] 2. tela"]);
  const input = agent(60_000);
  assert.match(stop(input, "FEITO", home), /"block".*60k.*2\. tela/);
  assert.equal(stop(input, "FEITO", home), "", "etapa não marcada não repete");
  assert.equal(stop(agent(75_000), "FEITO", home), "");
  assert.equal(stop(agent(60_000), "PARCIAL", home), "");
  assert.equal(stop(agent(60_000), "BLOQUEADO: qual?", home), "");
  write(["- [ ] 2. tela"], "bloqueada");
  assert.equal(stop(agent(60_000), "FEITO", home), "");
  write(["- [x] 2. tela"]);
  assert.equal(stop(agent(60_000), "FEITO", home), "");
  const lines = readFileSync(join(home, ".claude/mold/consumo.jsonl"), "utf8").trim().split("\n");
  const [first, second] = lines.map((line) => JSON.parse(line));
  assert.deepEqual([first.etapa, first.inicio, second.etapa, second.inicio], ["1", 0, "2", 60_000]);
});

test("maestro segue sozinho e só para para perguntar", () => {
  const skill = read("skills/maestro/SKILL.md");
  assert.doesNotMatch(skill, /\bauto\b|peça aprovação/);
  assert.match(skill, /AskUserQuestion/);
});

test("maestro liga o vigia uma vez e não responde a aviso sem ação", () => {
  const skill = read("skills/maestro/SKILL.md");
  assert.match(skill, /vigia-executor\.mjs" \$\{CLAUDE_SESSION_ID\} 10\n/);
  assert.doesNotMatch(skill, /<id>|ids ativos/);
  assert.match(skill, /ligue o vigia uma vez/i);
  assert.match(skill, /Aviso sem ação.*não responda/);
});

test("executor recebe as instruções e o índice do projeto no SubagentStart", () => {
  mkdirSync(join(root, ".claude/skills"), { recursive: true });
  mkdirSync(join(root, "docs/em-andamento"), { recursive: true });
  writeFileSync(join(root, ".claude/skills/INDEX.md"), "indice-do-projeto");
  writeFileSync(join(root, "docs/em-andamento/outra.md"), "Status: em andamento");
  const [group] = JSON.parse(read("hooks/hooks.json")).hooks.SubagentStart;
  assert.equal(group.matcher, "mold:executor|mold:auditor");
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

test("maestro usa o executor, meta 120 e PARCIAL com o ponto de retomada", () => {
  const skill = read("skills/maestro/SKILL.md");
  assert.match(skill, /mold:executor/);
  assert.match(skill, /meta=120/);
  assert.doesNotMatch(skill, /meta=160|general-purpose/);
  assert.match(read("agents/executor.md"), /^name: executor$/m);
  assert.match(run(subagent(121_000), "PostToolUse"), /arquivo:linha.*próximo passo/);
});

test("executor carrega só as ferramentas de implementação", () => {
  assert.match(read("agents/executor.md"), /^tools: Read, Edit, Write, Grep, Glob, Bash, Skill$/m);
});

test("maestro roda em haiku e o executor não herda esse modelo", () => {
  assert.match(read("skills/maestro/SKILL.md"), /^model: haiku$/m);
  assert.match(read("agents/executor.md"), /^model: sonnet$/m);
});

// Formato real: anexos com a fala do usuário vêm antes do pedido do maestro.
function prefixed(input) {
  const path = join(root, `sessao/subagents/agent-${input.agent_id}.jsonl`);
  const attachment = { type: "attachment", attachment: { type: "queued_command", prompt: "faça por completo" } };
  writeFileSync(path, `${JSON.stringify(attachment)}\n${readFileSync(path, "utf8")}`);
  return input;
}

test("anexo antes do pedido não desliga o limite nem o encadeamento", () => {
  assert.match(run(prefixed(subagent(121_000)), "PostToolUse"), /andamento\/x\.md/);
  const doc = join(root, "docs/em-andamento/anexo.md");
  mkdirSync(join(root, "docs/em-andamento"), { recursive: true });
  writeFileSync(doc, "- [x] 3c.6 base\n- [ ] 3c.7 tela");
  const prompt = "[mold:maestro doc=docs/em-andamento/anexo.md meta=120]\nFaça só a etapa 3c.6, seguindo.";
  const input = prefixed(subagent(60_000, "anexo", prompt));
  assert.match(stop(input, "FEITO", join(root, "home-anexo")), /"block".*3c\.7 tela/);
});
