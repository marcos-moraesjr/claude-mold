// Hook PreToolUse: no maestro, o executor não remove o documento da tarefa. Quem
// apaga é o mold:auditor, depois de conferir; sem o documento não há o que conferir.
import { readFileSync } from "node:fs";

const REMOVAL = /(^|[\s;&|(])(rm|mv|del|unlink|rmdir)\s/;
const TASK_DOC = /em-andamento/;

const input = JSON.parse(readFileSync(0, "utf8") || "{}");
const command = String(input.tool_input?.command ?? "");

if (input.agent_type === "mold:executor" && REMOVAL.test(command) && TASK_DOC.test(command)) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason:
          "Só o `mold:auditor` apaga ou move o documento da tarefa. Marque a etapa, mantenha o arquivo e responda.",
      },
    }),
  );
}
