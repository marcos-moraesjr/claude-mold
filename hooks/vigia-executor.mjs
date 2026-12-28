// Vigia do mold:maestro, rodado em segundo plano: o coordenador só acorda com aviso,
// então este script termina quando um executor para de escrever no transcript.
// Uso: node vigia-executor.mjs <sessão> <minutos parado> [--uma-vez]
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const POLL_MS = 60_000;
const COMMAND_TIMEOUT_MS = 120_000;
const GRACE_MS = 120_000;
const WATCHED_TYPES = ["mold:executor", "mold:auditor"];

// A última linha pode estar pela metade: o transcript é lido enquanto é escrito.
function parseLine(line) {
  try {
    return JSON.parse(line);
  } catch {
    return {};
  }
}

// Descobre a cada conferência: o coordenador dispara subagentes com o vigia já ligado.
function findAgents(session) {
  const projects = join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "projects");
  const folders = readdirSync(projects).map((project) => join(projects, project, session, "subagents"));
  return dropReplaced(folders.filter(existsSync).flatMap(listWatched));
}

// O maestro nunca põe dois na mesma tarefa: um disparo posterior substitui o anterior, mesmo morto sem aviso.
function dropReplaced(agents) {
  const tasks = agents.map((found) => ({ ...found, ...readTask(found.file) }));
  return tasks.filter(({ doc, start }) => !doc || !tasks.some((other) => other.doc === doc && other.start > start));
}

function readTask(file) {
  const first = parseLine(readFileSync(file, "utf8").split("\n")[0]);
  const doc = JSON.stringify(first.message?.content ?? "").match(/\[mold:maestro doc=(\S+)/)?.[1];
  return { doc, start: first.timestamp ?? "" };
}

function listWatched(folder) {
  return readdirSync(folder)
    .filter((name) => name.endsWith(".meta.json"))
    .filter((name) => WATCHED_TYPES.includes(parseLine(readFileSync(join(folder, name), "utf8")).agentType))
    .map((name) => name.slice("agent-".length, -".meta.json".length))
    .map((agent) => ({ agent, file: join(folder, `agent-${agent}.jsonl`) }))
    .filter(({ file }) => existsSync(file));
}

function summarize(file) {
  const messages = readFileSync(file, "utf8")
    .split("\n")
    .map(parseLine)
    .filter((row) => row.type === "user" || row.type === "assistant");
  const blocks = messages.flatMap(({ message }) => (Array.isArray(message?.content) ? message.content : []));
  const answered = new Set(blocks.filter((b) => b.type === "tool_result").map((b) => b.tool_use_id));
  const calls = blocks.filter((b) => b.type === "tool_use");
  const pending = calls.filter((b) => !answered.has(b.id));
  const last = messages.at(-1)?.message;
  const stopped = JSON.stringify(last?.content ?? "").includes("[Request interrupted by user");
  const delivered = !pending.length && calls.at(-1)?.name === "SubagentHandback";
  const finished = stopped || delivered || last?.stop_reason === "end_turn";
  return { calls, pending, finished };
}

const describe = ({ name, input }) => `${name} ${JSON.stringify(input).slice(0, 150)}`;

// Comando em andamento dentro do próprio timeout não é travamento.
function allowedIdle(limitMs, pending) {
  const timeouts = pending
    .filter((call) => call.name === "Bash")
    .map((call) => (call.input?.timeout ?? COMMAND_TIMEOUT_MS) + GRACE_MS);
  return Math.max(limitMs, ...timeouts);
}

function inspect({ agent, file }, limitMs) {
  const { calls, pending, finished } = summarize(file);
  const { mtimeMs } = statSync(file);
  const idle = Date.now() - mtimeMs;
  if (finished || wasReported(file, mtimeMs)) return { finished: true, idle };
  if (idle <= allowedIdle(limitMs, pending)) return { idle };
  const state = pending.length ? `ferramenta sem resposta: ${describe(pending.at(-1))}` : "sem ferramenta pendente";
  const recent = calls.slice(-3).map(describe).join("\n  ");
  writeFileSync(reportedMark(file), String(mtimeMs));
  return { report: `PARADO agente=${agent} há=${Math.round(idle / 60_000)}min, ${state}\nÚltimas ações:\n  ${recent}` };
}

// A marca vale para o vigia religado; transcript reescrito volta a ser vigiado.
const reportedMark = (file) => file.replace(/\.jsonl$/, ".reported");

function wasReported(file, mtimeMs) {
  const mark = reportedMark(file);
  return existsSync(mark) && readFileSync(mark, "utf8") === String(mtimeMs);
}

// ENCERRADOS só após a janela sem atividade: antes disso o coordenador ainda pode disparar outro.
function check(session, limitMs) {
  const states = findAgents(session).map((found) => inspect(found, limitMs));
  const reports = states.map((state) => state.report).filter(Boolean);
  if (reports.length) return reports.join("\n");
  const closed = states.length && states.every((state) => state.finished && state.idle > limitMs);
  return closed ? "ENCERRADOS: nenhum executor em andamento." : "";
}

// Sem subagente durante a janela inteira, a sessão informada está errada.
function missing(session, limitMs, waitedMs) {
  if (waitedMs < limitMs || findAgents(session).length) return "";
  return `SEM TRANSCRIPT sessão=${session}: nenhum subagente ${WATCHED_TYPES.join(" ou ")}`;
}

const once = process.argv.includes("--uma-vez");
const [session, minutes] = process.argv.slice(2).filter((arg) => arg !== "--uma-vez");
if (!session || !(Number(minutes) > 0)) {
  console.error(`Argumentos inválidos: "${process.argv.slice(2).join(" ")}". Esperado: <sessão> <minutos> [--uma-vez]`);
  process.exit(1);
}

const limitMs = Number(minutes) * 60_000;
const startedAt = Date.now();
// --uma-vez não espera: a janela conta como já decorrida.
const poll = () => check(session, limitMs) || missing(session, limitMs, once ? limitMs : Date.now() - startedAt);
let message = poll();
while (!message && !once) {
  await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  message = poll();
}
process.stdout.write(message);
