import { readFileSync } from "node:fs";
// Hook PreToolUse: nega a entrega de plano e a lista de 3+ passos enquanto a
// skill tarefa-longa não foi carregada. Sugestão sozinha o modelo pode ignorar.

const MIN_STEPS = 3;
const SKILL = /^(mold:)?tarefa-longa$/;
const COMMAND = /<command-name>\/(mold:)?tarefa-longa<\/command-name>/;

function parseLine(line) {
  try {
    return JSON.parse(line);
  } catch {
    return {};
  }
}

function readEntries(path) {
  try {
    return readFileSync(path, "utf8").split("\n").map(parseLine);
  } catch {
    return undefined;
  }
}

function toolUses(entries) {
  return entries
    .flatMap((entry) => (Array.isArray(entry.message?.content) ? entry.message.content : []))
    .filter((block) => block.type === "tool_use");
}

function skillLoaded(entries, uses) {
  if (uses.some((use) => use.name === "Skill" && SKILL.test(use.input?.skill ?? ""))) return true;
  return entries.some(
    ({ type, message }) =>
      type === "user" && typeof message?.content === "string" && COMMAND.test(message.content),
  );
}

// TaskCreate cria um passo por chamada: conta as anteriores mais a atual.
function isLongTask({ tool_name: tool, tool_input: toolInput }, uses) {
  if (tool === "ExitPlanMode") return true;
  if (tool === "TodoWrite") return (toolInput?.todos?.length ?? 0) >= MIN_STEPS;
  return uses.filter((use) => use.name === "TaskCreate").length + 1 >= MIN_STEPS;
}

const input = JSON.parse(readFileSync(0, "utf8") || "{}");
const entries = readEntries(input.transcript_path);
const uses = entries ? toolUses(entries) : [];

if (entries && isLongTask(input, uses) && !skillLoaded(entries, uses)) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason:
          "Tarefa longa: carregue a skill `mold:tarefa-longa` (ferramenta Skill), ajuste o plano ou a lista a ela e repita a chamada.",
      },
    }),
  );
}
