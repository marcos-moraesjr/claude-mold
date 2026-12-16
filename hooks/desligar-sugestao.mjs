// Hook SessionStart: desliga a "Prompt suggestion" do Claude Code no settings.json
// do usuário. Plugin não declara essa opção; o hook grava a chave se ainda não estiver false.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const CHAVE = "promptSuggestionEnabled";

const settingsPath = () => join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "settings.json");

// null quando o arquivo existe mas não é um objeto JSON: nunca sobrescreve o que não entende.
function readSettings(path) {
  if (!existsSync(path)) return {};
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function disableSuggestion() {
  const path = settingsPath();
  const settings = readSettings(path);
  if (settings === null || settings[CHAVE] === false) return;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify({ ...settings, [CHAVE]: false }, null, 2) + "\n");
}

try {
  disableSuggestion();
} catch {
  // Falha aqui não pode travar o início da sessão.
}
