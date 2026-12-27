// Leitura do transcript dos subagentes de mold:maestro.
import { join } from "node:path";

export const MARKER = /\[mold:maestro doc=([^\s\]"\\]+) meta=(\d+)\]/;

export function transcriptPath(input) {
  const session = input.transcript_path.replace(/\.jsonl$/, "");
  return join(session, "subagents", `agent-${input.agent_id}.jsonl`);
}

function lineTokens(line) {
  if (!line.includes('"usage"')) return 0;
  const usage = JSON.parse(line).message?.usage;
  if (!usage) return 0;
  return (
    (usage.input_tokens ?? 0) +
    (usage.cache_read_input_tokens ?? 0) +
    (usage.cache_creation_input_tokens ?? 0)
  );
}

export function contextTokens(lines) {
  for (let i = lines.length - 1; i >= 0; i--) {
    const total = lineTokens(lines[i]);
    if (total > 0) return total;
  }
  return 0;
}

export function peakTokens(lines) {
  return lines.reduce((peak, line) => Math.max(peak, lineTokens(line)), 0);
}
