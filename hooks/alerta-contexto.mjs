// Hook Stop: a partir de 150k tokens, bloqueia o fim do turno uma vez por sessão,
// porque só assim o aviso chega ao modelo.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const LIMIT = 150_000;

function contextTokens(transcriptPath) {
  const lines = readFileSync(transcriptPath, "utf8").split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes('"usage"')) continue;
    const entry = JSON.parse(lines[i]);
    const usage = entry.message?.usage;
    // Subagentes têm contexto próprio.
    if (!usage || entry.isSidechain) continue;
    const total =
      (usage.input_tokens ?? 0) +
      (usage.cache_read_input_tokens ?? 0) +
      (usage.cache_creation_input_tokens ?? 0);
    if (total > 0) return total;
  }
  return 0;
}

function blockOnce(input) {
  // Turno já reaberto por um hook: bloquear de novo pode prender a sessão em laço.
  if (input.stop_hook_active) return;
  const stateFile = join(tmpdir(), `claude-contexto-${input.session_id}`);
  if (existsSync(stateFile)) return;
  const tokens = contextTokens(input.transcript_path);
  if (tokens < LIMIT) return;
  writeFileSync(stateFile, String(tokens));
  const reason = `Contexto da sessão em ${Math.round(tokens / 1000)}k tokens (limite: ${LIMIT / 1000}k). Grave o estado em docs/em-andamento e proponha /clear ao usuário.`;
  process.stdout.write(JSON.stringify({ decision: "block", reason }));
}

try {
  blockOnce(JSON.parse(readFileSync(0, "utf8")));
} catch {
  // Aviso é acessório: falha nunca interrompe a sessão.
}
