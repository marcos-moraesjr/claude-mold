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
after(() => rmSync(config, { recursive: true, force: true }));

const assistant = (content, stop_reason = "tool_use") => ({ type: "assistant", message: { role: "assistant", content, stop_reason } });
const call = (id, name, input) => assistant([{ type: "tool_use", id, name, input }]);
const result = (id) => ({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id }] } });

let sessions = 0;

// Cada teste tem sua sessão: o vigia descobre todos os subagentes dela.
function newSession() {
  const id = `s${++sessions}`;
  mkdirSync(join(config, "projects/p", id, "subagents"), { recursive: true });
  return id;
}

function agent(session, id, minutes, rows, agentType = "mold:executor") {
  const base = join(config, "projects/p", session, "subagents", `agent-${id}`);
  writeFileSync(`${base}.meta.json`, JSON.stringify({ agentType }));
  writeFileSync(`${base}.jsonl`, rows.map((row) => JSON.stringify(row)).join("\n"));
  const then = new Date(Date.now() - minutes * 60_000);
  utimesSync(`${base}.jsonl`, then, then);
}

// --uma-vez: uma única conferência, sem esperar.
function watch(session) {
  const env = { ...process.env, CLAUDE_CONFIG_DIR: config };
  const run = spawnSync(process.execPath, [script, session, "10", "--uma-vez"], { encoding: "utf8", env });
  assert.equal(run.status, 0, run.stderr);
  return run.stdout;
}

function watchOne(minutes, rows, agentType) {
  const session = newSession();
  agent(session, "x", minutes, rows, agentType);
  return watch(session);
}

const delivered = [call("1", "SubagentHandback", {}), result("1")];
const ended = [assistant([{ type: "text", text: "FEITO" }], "end_turn")];
const idle = [call("1", "Read", { file_path: "a.py" }), result("1")];

test("parado além do limite, sem ferramenta pendente, é relatado", () => {
  assert.match(watchOne(11, idle), /PARADO agente=x há=11min.*sem ferramenta pendente.*Read.*a\.py/s);
});

test("abaixo do limite não relata", () => {
  assert.equal(watchOne(9, idle), "");
});

test("comando pendente espera o timeout declarado mais 2 minutos", () => {
  const long = [call("1", "Bash", { command: "pytest", timeout: 600_000 })];
  assert.equal(watchOne(11, long), "");
  assert.match(watchOne(13, long), /ferramenta sem resposta: Bash.*pytest/);
});

test("encerra quando todos terminaram há mais que a janela", () => {
  const session = newSession();
  agent(session, "e", 60, delivered);
  agent(session, "f", 11, ended, "mold:auditor");
  assert.match(watch(session), /^ENCERRADOS/);
});

test("término recente ainda espera um subagente novo", () => {
  const session = newSession();
  agent(session, "e", 60, delivered);
  agent(session, "f", 9, ended);
  assert.equal(watch(session), "");
});

test("descobre só subagentes mold:executor e mold:auditor", () => {
  const session = newSession();
  agent(session, "w", 60, idle, "web-fetch");
  agent(session, "a", 11, idle, "mold:auditor");
  const report = watch(session);
  assert.match(report, /PARADO agente=a/);
  assert.doesNotMatch(report, /agente=w/);
});

test("executor interrompido não é relatado", () => {
  const stopped = { type: "user", message: { role: "user", content: [{ type: "text", text: "[Request interrupted by user for tool use]" }] } };
  assert.match(watchOne(60, [call("1", "Bash", {}), result("1"), stopped]), /^ENCERRADOS/);
});

test("parado já relatado não volta a ser relatado nem impede ENCERRADOS", () => {
  const session = newSession();
  agent(session, "x", 11, idle);
  assert.match(watch(session), /PARADO agente=x/);
  assert.match(watch(session), /^ENCERRADOS/);
});

test("relatado que voltou a escrever e parou é relatado de novo", () => {
  const session = newSession();
  agent(session, "x", 30, idle);
  watch(session);
  agent(session, "x", 11, idle);
  assert.match(watch(session), /PARADO agente=x/);
});

const order = (doc, timestamp) => ({ type: "user", timestamp, message: { role: "user", content: `[mold:maestro doc=${doc} meta=120]\nFaça a etapa 1.` } });

test("substituído na mesma tarefa não é relatado; outra tarefa continua vigiada", () => {
  const session = newSession();
  agent(session, "morto", 60, [order("docs/a.md", "2026-01-01T10:00:00Z"), ...idle]);
  agent(session, "novo", 11, [order("docs/a.md", "2026-01-01T11:00:00Z"), ...ended]);
  assert.match(watch(session), /^ENCERRADOS/);
  agent(session, "outro", 11, [order("docs/b.md", "2026-01-01T09:00:00Z"), ...idle]);
  const report = watch(session);
  assert.match(report, /PARADO agente=outro/);
  assert.doesNotMatch(report, /agente=morto/);
});

test("sessão sem subagente vigiado é avisada, não ignorada", () => {
  assert.match(watch("sumida"), /SEM TRANSCRIPT.*sumida/);
});

test("maestro liga o vigia com 10 minutos e o executor não espera com sleep", () => {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  assert.match(read("skills/maestro/SKILL.md"), /vigia-executor\.mjs.*\$\{CLAUDE_SESSION_ID\}/);
  assert.match(read("skills/maestro/SKILL.md"), /parado=10/);
  assert.match(read("agents/executor.md"), /nunca.*`sleep`/i);
});
