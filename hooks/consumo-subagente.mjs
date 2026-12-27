// Hook SubagentStop (só mold:executor): registra quanto contexto cada etapa gastou, para a
// skill tarefa-longa calibrar o tamanho das próximas, e encadeia a etapa seguinte.
// O registro fica fora do repositório.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { nextStep, order } from "./proxima-etapa.mjs";
import { contextTokens, MARKER, peakTokens, requestPrompt, transcriptPath } from "./transcript-subagente.mjs";

const DIR = join(homedir(), ".claude/mold");
const STEP = /etapa (\d+[a-z]?(?:\.\d+[a-z]?)*)/;
const RESULT = /^\W*(FEITO|PARCIAL|BLOQUEADO)/;

// Etapa em curso e contexto em que ela começou.
function current(stateFile, prompt) {
  if (existsSync(stateFile)) return JSON.parse(readFileSync(stateFile, "utf8"));
  return { etapa: prompt.match(STEP)?.[1] ?? null, inicio: 0 };
}

function append(entry) {
  mkdirSync(DIR, { recursive: true });
  appendFileSync(join(DIR, "consumo.jsonl"), `${JSON.stringify(entry)}\n`);
}

function finish(input) {
  const transcript = transcriptPath(input);
  if (!existsSync(transcript)) return;
  const lines = readFileSync(transcript, "utf8").split("\n");
  const prompt = requestPrompt(lines);
  const marker = prompt.match(MARKER);
  if (!marker) return;
  const project = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
  const stateFile = join(tmpdir(), `claude-maestro-etapa-${input.agent_id}`);
  const { etapa, inicio } = current(stateFile, prompt);
  const resultado = input.last_assistant_message?.match(RESULT)?.[1] ?? null;
  const tokens = contextTokens(lines);
  append({
    data: new Date().toISOString(),
    projeto: project,
    doc: marker[1],
    etapa,
    inicio,
    pico: peakTokens(lines),
    resultado,
  });
  const step = nextStep({ doc: resolve(project, marker[1]), done: etapa, result: resultado, tokens });
  if (!step) return;
  writeFileSync(stateFile, JSON.stringify({ etapa: step.id, inicio: tokens }));
  process.stdout.write(JSON.stringify({ decision: "block", reason: order(step, tokens) }));
}

try {
  finish(JSON.parse(readFileSync(0, "utf8")));
} catch (error) {
  // Não prende o executor, mas a falha aparece.
  process.stdout.write(JSON.stringify({ systemMessage: `Fim da etapa não tratado: ${error.message}` }));
}
