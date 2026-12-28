// node --test tests/*.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const gate = fileURLToPath(new URL("../hooks/exigir-tarefa-longa.mjs", import.meta.url));
const suggest = fileURLToPath(new URL("../hooks/suggest-skill.mjs", import.meta.url));
const pasta = mkdtempSync(join(tmpdir(), "mold-tl-"));
after(() => rmSync(pasta, { recursive: true, force: true }));

const uso = (name, input) =>
  JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name, input }] } });
const skill = uso("Skill", { skill: "mold:tarefa-longa" });
const fala = (content) => JSON.stringify({ type: "user", message: { content } });

function rodar(script, input) {
  const resultado = spawnSync(process.execPath, [script], { encoding: "utf8", input: JSON.stringify(input) });
  assert.equal(resultado.status, 0, resultado.stderr);
  return resultado.stdout ? JSON.parse(resultado.stdout).hookSpecificOutput : undefined;
}

let serie = 0;
function chamar(toolName, linhas, toolInput = {}) {
  const transcript = join(pasta, `${serie++}.jsonl`);
  writeFileSync(transcript, linhas.join("\n"));
  return rodar(gate, { tool_name: toolName, tool_input: toolInput, transcript_path: transcript });
}

const todos = (total) => ({ todos: Array.from({ length: total }, (_, i) => ({ content: `${i}` })) });

test("plano sem a skill carregada é negado", () => {
  const saida = chamar("ExitPlanMode", []);
  assert.equal(saida.permissionDecision, "deny");
  assert.match(saida.permissionDecisionReason, /mold:tarefa-longa/);
});

test("plano com a skill carregada passa", () => {
  assert.equal(chamar("ExitPlanMode", [skill]), undefined);
});

test("skill aberta por comando de barra também conta", () => {
  assert.equal(chamar("ExitPlanMode", [fala("<command-name>/mold:tarefa-longa</command-name>")]), undefined);
});

test("citar a skill no texto não conta como carregada", () => {
  assert.equal(chamar("ExitPlanMode", [fala("use mold:tarefa-longa")]).permissionDecision, "deny");
});

test("lista com 3+ passos exige a skill; menor passa", () => {
  assert.equal(chamar("TodoWrite", [], todos(3)).permissionDecision, "deny");
  assert.equal(chamar("TodoWrite", [], todos(2)), undefined);
});

test("o terceiro TaskCreate exige a skill", () => {
  const criada = uso("TaskCreate", { subject: "a" });
  assert.equal(chamar("TaskCreate", [criada]), undefined);
  assert.equal(chamar("TaskCreate", [criada, criada]).permissionDecision, "deny");
});

test("sem transcript legível, não bloqueia", () => {
  const input = { tool_name: "ExitPlanMode", transcript_path: join(pasta, "nao-existe") };
  assert.equal(rodar(gate, input), undefined);
});

test("em plan mode, o pedido sugere a skill", () => {
  const saida = rodar(suggest, { prompt: "refaça o login", permission_mode: "plan" });
  assert.match(saida.additionalContext, /mold:tarefa-longa/);
});

test("skill proíbe etapa só de checagem completa", () => {
  const texto = readFileSync(new URL("../skills/tarefa-longa/SKILL.md", import.meta.url), "utf8");
  assert.match(texto, /Não crie etapa só de checagem completa/);
  assert.match(texto, /ela é decidida no commit/);
});

test("skill manda perguntar tudo antes de documentar as etapas", () => {
  const texto = readFileSync(new URL("../skills/tarefa-longa/SKILL.md", import.meta.url), "utf8");
  assert.match(texto, /antes de documentar as etapas/);
  assert.match(texto, /achado novo/);
});
