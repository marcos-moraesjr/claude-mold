// Conferência final de mold:maestro: só o auditor apaga o documento da tarefa.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../hooks/guardar-doc-tarefa.mjs", import.meta.url));
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

function run(command, agentType) {
  const input = { tool_name: "Bash", agent_type: agentType, tool_input: { command } };
  const result = spawnSync(process.execPath, [script], { encoding: "utf8", input: JSON.stringify(input) });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

test("executor não apaga nem move o documento da tarefa", () => {
  for (const command of [
    "rm docs/em-andamento/x.md",
    "rtk git rm -f docs/em-andamento/x.md",
    "cd docs/em-andamento && rm x.md",
    "mv docs\\em-andamento\\x.md /tmp/x.md",
    "rm -rf docs/em-andamento",
  ]) {
    assert.match(run(command, "mold:executor"), /"deny".*mold:auditor/, command);
  }
});

test("auditor apaga; sessão principal e outros comandos passam", () => {
  assert.equal(run("rm docs/em-andamento/x.md", "mold:auditor"), "");
  assert.equal(run("rm docs/em-andamento/x.md", undefined), "");
  assert.equal(run("rm build/x.js", "mold:executor"), "");
  assert.equal(run("rtk grep -n format docs/em-andamento/x.md", "mold:executor"), "");
});

test("auditor é agente próprio e recebe as instruções do projeto", () => {
  assert.match(read("agents/auditor.md"), /^name: auditor$/m);
  assert.match(read("agents/auditor.md"), /^model: sonnet$/m);
  const { hooks } = JSON.parse(read("hooks/hooks.json"));
  assert.match("mold:auditor", new RegExp(hooks.SubagentStart[0].matcher));
});

test("auditor e executor testam só o que a tarefa editou", () => {
  for (const agente of ["agents/auditor.md", "agents/executor.md"]) {
    assert.match(read(agente), /só os testes dos arquivos editados nesta tarefa/, agente);
    assert.match(read(agente), /Nunca rode a\s+suíte inteira/, agente);
  }
  assert.doesNotMatch(read("agents/auditor.md"), /Rode a checagem completa/);
});

test("maestro chama o auditor e executor e tarefa-longa não apagam", () => {
  assert.match(read("skills/maestro/SKILL.md"), /mold:auditor/);
  assert.match(read("agents/executor.md"), /Nunca apague/);
  assert.match(read("skills/tarefa-longa/SKILL.md"), /só o `mold:auditor` apaga/);
});
