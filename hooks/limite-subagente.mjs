// Hook PreToolUse e PostToolUse: limita o contexto dos subagentes de mold:maestro.
// Na meta, pede para documentar e encerrar; 50k acima, só libera o documento da tarefa.
// Subagente sem o marcador no pedido não é afetado.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const MARKER = /\[mold:maestro doc=([^\s\]"\\]+) meta=(\d+)\]/;
const SLACK = 50_000;
const DOC_TOOLS = new Set(["Read", "Edit", "Write"]);

function contextTokens(lines) {
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes('"usage"')) continue;
    const usage = JSON.parse(lines[i]).message?.usage;
    if (!usage) continue;
    const total =
      (usage.input_tokens ?? 0) +
      (usage.cache_read_input_tokens ?? 0) +
      (usage.cache_creation_input_tokens ?? 0);
    if (total > 0) return total;
  }
  return 0;
}

// Verdadeiro só na primeira chamada de cada chave.
function firstTime(key) {
  const stateFile = join(tmpdir(), `claude-maestro-${key}`);
  if (existsSync(stateFile)) return false;
  writeFileSync(stateFile, "");
  return true;
}

const emit = (payload) => process.stdout.write(JSON.stringify(payload));
const output = (event, fields) => emit({ hookSpecificOutput: { hookEventName: event, ...fields } });

const order = (doc, tokens) =>
  `Contexto do subagente em ${Math.round(tokens / 1000)}k. Pare de implementar. ` +
  `Registre Feito, Falta e Retomar em ${doc}, com arquivo:linha e o próximo passo exato, ` +
  "não marque a etapa como feita e responda começando por PARCIAL.";

function touchesDoc(input, doc) {
  const file = input.tool_input?.file_path;
  if (!DOC_TOOLS.has(input.tool_name) || !file) return false;
  return resolve(file).replaceAll("\\", "/").endsWith(doc);
}

function enforce(input, transcript) {
  const lines = readFileSync(transcript, "utf8").split("\n");
  const marker = lines[0].match(MARKER);
  if (!marker) return;
  const [, doc, goal] = marker;
  const limit = Number(goal) * 1000;
  const tokens = contextTokens(lines);
  const event = input.hook_event_name;
  if (event === "PostToolUse" && tokens > limit && firstTime(input.agent_id)) {
    output(event, { additionalContext: order(doc, tokens) });
  }
  if (event === "PreToolUse" && tokens > limit + SLACK && !touchesDoc(input, doc)) {
    output(event, { permissionDecision: "deny", permissionDecisionReason: order(doc, tokens) });
  }
}

try {
  const input = JSON.parse(readFileSync(0, "utf8"));
  if (input.agent_id) {
    const session = input.transcript_path.replace(/\.jsonl$/, "");
    const transcript = join(session, "subagents", `agent-${input.agent_id}.jsonl`);
    if (existsSync(transcript)) enforce(input, transcript);
    else if (firstTime(`sem-${input.session_id}`)) {
      emit({ systemMessage: `Limite de contexto não aplicado: ${transcript} não existe.` });
    }
  }
} catch (error) {
  // Não bloqueia o trabalho, mas o limite nunca falha calado.
  emit({ systemMessage: `Limite de contexto não aplicado: ${error.message}` });
}
