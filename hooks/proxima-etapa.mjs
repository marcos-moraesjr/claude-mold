// Decide se o executor que acabou uma etapa segue para a próxima, sem carregar tudo de novo.
import { existsSync, readFileSync } from "node:fs";

const CEILING = 75_000;
const BLOCKED = /^Status:\s*bloqueada/im;
const OPEN_STEP = /^\s*- \[ \] (.+)$/m;
const STEP_ID = /^\W*(?:etapa\s+)?(\d+[a-z]?(?:\.\d+[a-z]?)*)/i;

function openStep(doc) {
  // Tarefa concluída apaga o documento.
  if (!existsSync(doc)) return null;
  const text = readFileSync(doc, "utf8");
  if (BLOCKED.test(text)) return null;
  const line = text.match(OPEN_STEP)?.[1].trim();
  if (!line) return null;
  return { id: line.match(STEP_ID)?.[1] ?? line, line };
}

// A mesma etapa ainda aberta significa que o FEITO não a marcou: não insistir.
export function nextStep({ doc, done, result, tokens }) {
  if (result !== "FEITO" || tokens >= CEILING) return null;
  const step = openStep(doc);
  return step && step.id !== done ? step : null;
}

export const order = (step, tokens) =>
  `Contexto em ${Math.round(tokens / 1000)}k, abaixo de 75k. Faça agora a próxima etapa do mesmo ` +
  `documento: "${step.line}". Valem as mesmas regras. Se ela exigir decisão do usuário, responda ` +
  "BLOQUEADO: <pergunta>. A resposta final começa por FEITO, PARCIAL ou BLOQUEADO e cobre todas as etapas feitas.";
