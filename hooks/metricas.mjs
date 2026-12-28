// Hook Stop e SessionEnd: grava o gasto da sessão em ~/.claude/mold/metricas.
import { readFileSync } from "node:fs";
import { record } from "./metricas-coleta.mjs";

try {
  const input = JSON.parse(readFileSync(0, "utf8"));
  const manifest = new URL("../.claude-plugin/plugin.json", import.meta.url);
  record({
    session: input.session_id,
    transcript: input.transcript_path,
    project: process.env.CLAUDE_PROJECT_DIR ?? process.cwd(),
    version: JSON.parse(readFileSync(manifest, "utf8")).version,
  });
} catch (error) {
  // Métrica não prende o turno, mas a falha aparece.
  process.stdout.write(JSON.stringify({ systemMessage: `Gasto da sessão não gravado: ${error.message}` }));
}
