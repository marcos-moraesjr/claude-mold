// Hook SubagentStop (só mold:executor): registra quanto contexto cada etapa gastou,
// para a skill tarefa-longa calibrar o tamanho das próximas. Fica fora do repositório.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { MARKER, peakTokens, transcriptPath } from "./transcript-subagente.mjs";

const DIR = join(homedir(), ".claude/mold");
const STEP = /etapa (\d+(?:\.\d+)*)/;
const RESULT = /^\W*(FEITO|PARCIAL|BLOQUEADO)/;

function record(input) {
  const transcript = transcriptPath(input);
  if (!existsSync(transcript)) return;
  const lines = readFileSync(transcript, "utf8").split("\n");
  const marker = lines[0].match(MARKER);
  if (!marker) return;
  const entry = {
    data: new Date().toISOString(),
    projeto: process.env.CLAUDE_PROJECT_DIR ?? process.cwd(),
    doc: marker[1],
    etapa: lines[0].match(STEP)?.[1] ?? null,
    pico: peakTokens(lines),
    resultado: input.last_assistant_message?.match(RESULT)?.[1] ?? null,
  };
  mkdirSync(DIR, { recursive: true });
  appendFileSync(join(DIR, "consumo.jsonl"), `${JSON.stringify(entry)}\n`);
}

try {
  record(JSON.parse(readFileSync(0, "utf8")));
} catch (error) {
  process.stdout.write(JSON.stringify({ systemMessage: `Consumo da etapa não registrado: ${error.message}` }));
}
