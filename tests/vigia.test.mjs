// Vigia do mold:maestro: acusa executor parado, sem confundir com comando longo.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../hooks/vigia-executor.mjs", import.meta.url));
const config = mkdtempSync(join(tmpdir(), "mold-vigia-"));
const folder = join(config, "projects/p/s1/subagents");
mkdirSync(folder, { recursive: true });
after(() => rmSync(config, { recursive: true, force: true }));

const assistant = (content, stop_reason = "tool_use") => ({ type: "assistant", message: { role: "assistant", content, stop_reason } });
const call = (id, name, input) => assistant([{ type: "tool_use", id, name, input }]);
const result = (id) => ({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id }] } });

function agent(id, minutes, rows) {
  const file = join(folder, `agent-${id}.jsonl`);
  writeFileSync(file, rows.map((row) => JSON.stringify(row)).join("\n"));
  const then = new Date(Date.now() - minutes * 60_000);
  utimesSync(file, then, then);
  return id;
}

// --uma-vez: uma única conferência, sem esperar.
function watch(...ids) {
  const env = { ...process.env, CLAUDE_CONFIG_DIR: config };
  const run = spawnSync(process.execPath, [script, "s1", "10", ...ids, "--uma-vez"], { encoding: "utf8", env });
  assert.equal(run.status, 0, run.stderr);
  return run.stdout;
}

test("parado além do limite, sem ferramenta pendente, é relatado", () => {
  const id = agent("a", 11, [call("1", "Read", { file_path: "a.py" }), result("1")]);
  assert.match(watch(id), /PARADO agente=a há=11min.*sem ferramenta pendente.*Read.*a\.py/s);
});

test("abaixo do limite não relata", () => {
  assert.equal(watch(agent("b", 9, [call("1", "Read", {}), result("1")])), "");
});

test("comando pendente espera o timeout declarado mais 2 minutos", () => {
  const long = [call("1", "Bash", { command: "pytest", timeout: 600_000 })];
  assert.equal(watch(agent("c", 11, long)), "");
  assert.match(watch(agent("d", 13, long)), /ferramenta sem resposta: Bash.*pytest/);
});

test("executor que já entregou não é relatado", () => {
  const delivered = [call("1", "SubagentHandback", {}), result("1")];
  const ended = [assistant([{ type: "text", text: "FEITO" }], "end_turn")];
  assert.match(watch(agent("e", 60, delivered), agent("f", 60, ended)), /^ENCERRADOS/);
});

test("executor interrompido não é relatado", () => {
  const stopped = { type: "user", message: { role: "user", content: [{ type: "text", text: "[Request interrupted by user for tool use]" }] } };
  assert.match(watch(agent("g", 60, [call("1", "Bash", {}), result("1"), stopped])), /^ENCERRADOS/);
});

test("transcript inexistente é avisado, não ignorado", () => {
  assert.match(watch("sumido"), /SEM TRANSCRIPT.*sumido/);
});

test("maestro liga o vigia com 10 minutos e o executor não espera com sleep", () => {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  assert.match(read("skills/maestro/SKILL.md"), /vigia-executor\.mjs.*\$\{CLAUDE_SESSION_ID\}/);
  assert.match(read("skills/maestro/SKILL.md"), /parado=10/);
  assert.match(read("agents/executor.md"), /nunca.*`sleep`/i);
});
