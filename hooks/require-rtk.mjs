// Hook PreToolUse (Bash): nega comando de shell sem `rtk` em nenhum trecho e
// avisa, sem negar, a leitura de arquivo por `rtk bypass cat`.
// Regra: instrucoes/rtk.md.
// Desligado por padrão: só age com a opção `rtk` do plugin ligada.
import { rtkActive } from "./rtk-available.mjs";

if (!rtkActive()) process.exit(0);

const EXEMPT = /^(cd|rtk|export|set|exit|true|false|:)(\s|$)/;
const HEREDOC = /<<-?\s*['"]?(\w+)['"]?[\s\S]*?\n\s*\1\b/g;
const QUOTED = /"(?:[^"\\]|\\.)*"|'[^']*'/g;
// Palavra reservada não aceita prefixo: `rtk for` não existe.
const KEYWORD = /^(for|while|until|if|then|elif|else|fi|do|done|case|esac|\{|\})(\s|$)/;
const ASSIGNMENTS = /^\s*(\w+=\S*\s+)*/;

function readStdin() {
  return new Promise((resolve) => {
    let raw = "";
    process.stdin.on("data", (chunk) => {
      raw += chunk;
    });
    process.stdin.on("end", () => resolve(raw));
  });
}

// `cat` que só lê despeja o arquivo sem condensar; escrever ou encadear passa.
const DISCARDED = /\d?>\s*\/dev\/null|2>&1/g;
const BYPASS_READ = /^rtk\s+bypass\s+cat\b[^<>|]*$/;

function respond(fields) {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", ...fields } }));
}

const deny = (reason) => respond({ permissionDecision: "deny", permissionDecisionReason: reason });
// Negar a leitura derrubava o comando composto inteiro e custava uma chamada a mais.
const warn = (context) => respond({ additionalContext: context });

// Apaga heredocs e textos entre aspas para não confundir `;`/`&&` internos. Mantém o
// comprimento: as posições no texto mascarado valem no comando original.
function mask(command) {
  const blank = (match) => "_".repeat(match.length);
  return command.replace(HEREDOC, blank).replace(QUOTED, blank).replace(DISCARDED, (match) => " ".repeat(match.length));
}

// [{ text, at }] de cada trecho; `at` é onde o comando dele começa, após atribuições.
function segments(command) {
  const flat = mask(command);
  const separators = [...flat.matchAll(/&&|\|\||;|\n/g)];
  const starts = [0, ...separators.map((match) => match.index + match[0].length)];
  return starts.map((start, index) => {
    const raw = flat.slice(start, separators[index]?.index ?? flat.length);
    const skipped = raw.match(ASSIGNMENTS)[0].length;
    return { text: raw.slice(skipped).trim(), at: start + skipped };
  });
}

// De trás para a frente, para a inserção não deslocar as posições seguintes.
const prefixed = (command, offenders) =>
  offenders.reduceRight((fixed, { at }) => `${fixed.slice(0, at)}rtk ${fixed.slice(at)}`, command);

const input = JSON.parse((await readStdin()) || "{}");
const command = String(input?.tool_input?.command ?? "");
const parts = segments(command).filter(({ text }) => text);
const offenders = parts.filter(({ text }) => !EXEMPT.test(text) && !KEYWORD.test(text));

// Um trecho com rtk basta: negar o composto inteiro custava mais do que a saída poupada.
if (parts.some(({ text }) => BYPASS_READ.test(text))) {
  warn("Opção RTK do plugin mold: rtk bypass cat despeja o arquivo inteiro. Nas próximas leituras, use a ferramenta Read, com offset e limit no trecho necessário.");
} else if (offenders.length && !parts.some(({ text }) => /^rtk\s/.test(text))) {
  deny(`Opção RTK do plugin mold: comando de shell leva o prefixo rtk. Refaça como:\n${prefixed(command, offenders)}\nSe a saída ficou inutilizável, use "rtk bypass <cmd>".`);
}
process.exit(0);
