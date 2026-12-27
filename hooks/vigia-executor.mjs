// Vigia do mold:maestro, rodado em segundo plano: o coordenador só acorda com aviso,
// então este script termina quando um executor para de escrever no transcript.
// Uso: node vigia-executor.mjs <sessão> <minutos parado> <agente>... [--uma-vez]
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const POLL_MS = 60_000;
const COMMAND_TIMEOUT_MS = 120_000;
const GRACE_MS = 120_000;

function findTranscript(session, agent) {
  const projects = join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "projects");
  return readdirSync(projects)
    .map((project) => join(projects, project, session, "subagents", `agent-${agent}.jsonl`))
    .find(existsSync);
}

// A última linha pode estar pela metade: o transcript é lido enquanto é escrito.
function parseLine(line) {
  try {
    return JSON.parse(line);
  } catch {
    return {};
  }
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

function inspect(agent, file, limitMs) {
  const { calls, pending, finished } = summarize(file);
  const idle = Date.now() - statSync(file).mtimeMs;
  if (finished) return { finished };
  if (idle <= allowedIdle(limitMs, pending)) return {};
  const state = pending.length ? `ferramenta sem resposta: ${describe(pending.at(-1))}` : "sem ferramenta pendente";
  const recent = calls.slice(-3).map(describe).join("\n  ");
  return { report: `PARADO agente=${agent} há=${Math.round(idle / 60_000)}min, ${state}\nÚltimas ações:\n  ${recent}` };
}

function check(session, limitMs, agents) {
  const states = agents.map((agent) => {
    const file = findTranscript(session, agent);
    return file ? inspect(agent, file, limitMs) : { report: `SEM TRANSCRIPT agente=${agent} sessão=${session}` };
  });
  const reports = states.map((state) => state.report).filter(Boolean);
  if (reports.length) return reports.join("\n");
  return states.every((state) => state.finished) ? "ENCERRADOS: nenhum executor em andamento." : "";
}

const once = process.argv.includes("--uma-vez");
const [session, minutes, ...agents] = process.argv.slice(2).filter((arg) => arg !== "--uma-vez");
if (!session || !(Number(minutes) > 0) || !agents.length) {
  console.error(`Argumentos inválidos: "${process.argv.slice(2).join(" ")}". Esperado: <sessão> <minutos> <agente>...`);
  process.exit(1);
}

let message = check(session, Number(minutes) * 60_000, agents);
while (!message && !once) {
  await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  message = check(session, Number(minutes) * 60_000, agents);
}
process.stdout.write(message);
