// Hook PreToolUse e PostToolUse: limita o contexto dos subagentes de mold:maestro.
// Na meta, permite só terminar o que couber; 50k acima, só libera o documento da tarefa.
// Subagente sem o marcador no pedido não é afetado.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { contextTokens, MARKER, requestPrompt, transcriptPath } from "./transcript-subagente.mjs";

const SLACK = 50_000;
const DOC_TOOLS = new Set(["Read", "Edit", "Write"]);

// Verdadeiro só na primeira chamada de cada chave.
function firstTime(key) {
  const stateFile = join(tmpdir(), `claude-maestro-${key}`);
  if (existsSync(stateFile)) return false;
  writeFileSync(stateFile, "");
  return true;
}

const emit = (payload) => process.stdout.write(JSON.stringify(payload));
const output = (event, fields) => emit({ hookSpecificOutput: { hookEventName: event, ...fields } });

const notice = (doc, tokens) =>
  `Contexto do subagente em ${Math.round(tokens / 1000)}k. Se o que falta da etapa cabe em mais ` +
  `uns 30k, termine. Senão pare, registre Feito, Falta e Retomar em ${doc}, com arquivo:linha e o ` +
  "próximo passo exato, não marque a etapa como feita, responda começando por PARCIAL e informe o consumo.";

const order = (doc, tokens) =>
  `Contexto do subagente em ${Math.round(tokens / 1000)}k. Pare de implementar. ` +
  `Registre Feito, Falta e Retomar em ${doc}, com arquivo:linha e o próximo passo exato, ` +
  "não marque a etapa como feita responda começando por PARCIAL e informe o consumo.";

function touchesDoc(input, doc) {
  const file = input.tool_input?.file_path;
  if (!DOC_TOOLS.has(input.tool_name) || !file) return false;
  return resolve(file).replaceAll("\\", "/").endsWith(doc);
}

function enforce(input, transcript) {
  const lines = readFileSync(transcript, "utf8").split("\n");
  const marker = requestPrompt(lines).match(MARKER);
  if (!marker) return;
  const [, doc, goal] = marker;
  const limit = Number(goal) * 1000;
  const tokens = contextTokens(lines);
  const event = input.hook_event_name;
  if (event === "PostToolUse" && tokens > limit && firstTime(input.agent_id)) {
    output(event, { additionalContext: notice(doc, tokens) });
  }
  if (event === "PreToolUse" && tokens > limit + SLACK && !touchesDoc(input, doc)) {
    output(event, { permissionDecision: "deny", permissionDecisionReason: order(doc, tokens) });
  }
}

try {
  const input = JSON.parse(readFileSync(0, "utf8"));
  if (input.agent_id) {
    const transcript = transcriptPath(input);
    if (existsSync(transcript)) enforce(input, transcript);
    else if (firstTime(`sem-${input.session_id}`)) {
      emit({ systemMessage: `Limite de contexto não aplicado: ${transcript} não existe.` });
    }
  }
} catch (error) {
  // Não bloqueia o trabalho, mas o limite nunca falha calado.
  emit({ systemMessage: `Limite de contexto não aplicado: ${error.message}` });
}
