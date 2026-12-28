// Soma o gasto de tokens dos transcripts de uma sessão e grava um arquivo por sessão,
// fora do repositório. O arquivo é regravado por inteiro: repetir a coleta não conta em dobro.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const STORE = join(homedir(), ".claude/mold/metricas");
export const FIELDS = ["requisicoes", "entrada", "cacheLeitura", "cacheEscrita5m", "cacheEscrita1h", "saida"];

function transcripts(main) {
  const folder = join(main.replace(/\.jsonl$/, ""), "subagents");
  if (!existsSync(folder)) return [main];
  const agents = readdirSync(folder).filter((name) => name.endsWith(".jsonl"));
  return [main, ...agents.map((name) => join(folder, name))];
}

// Linha cortada por escrita em andamento é ignorada; a próxima coleta a recupera.
function parse(line) {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

// Uma requisição ocupa várias linhas com o mesmo message.id e o mesmo usage.
function requests(files) {
  const byId = new Map();
  let cwd = null;
  for (const line of files.flatMap((file) => readFileSync(file, "utf8").split("\n"))) {
    if (!line.includes('"usage"')) continue;
    const entry = parse(line);
    if (!entry?.message?.usage) continue;
    cwd ??= entry.cwd ?? null;
    byId.set(entry.message.id, entry);
  }
  return { cwd, entries: [...byId.values()] };
}

function spent(usage) {
  const write1h = usage.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  return {
    requisicoes: 1,
    entrada: usage.input_tokens ?? 0,
    cacheLeitura: usage.cache_read_input_tokens ?? 0,
    cacheEscrita5m: (usage.cache_creation_input_tokens ?? 0) - write1h,
    cacheEscrita1h: write1h,
    saida: usage.output_tokens ?? 0,
  };
}

function lines(entries) {
  const groups = new Map();
  for (const entry of entries) {
    const origin = {
      skill: entry.attributionSkill ?? null,
      plugin: entry.attributionPlugin ?? null,
      agente: entry.attributionAgent ?? null,
      modelo: entry.message.model ?? null,
    };
    const key = JSON.stringify(origin);
    const group = groups.get(key) ?? { ...origin, ...Object.fromEntries(FIELDS.map((field) => [field, 0])) };
    const cost = spent(entry.message.usage);
    for (const field of FIELDS) group[field] += cost[field];
    groups.set(key, group);
  }
  return [...groups.values()];
}

export function record({ session, transcript, project, version }) {
  if (!existsSync(transcript)) return;
  const { cwd, entries } = requests(transcripts(transcript));
  if (entries.length === 0) return;
  mkdirSync(STORE, { recursive: true });
  const stored = {
    sessao: session,
    projeto: project ?? cwd,
    versao: version,
    atualizado: new Date().toISOString(),
    linhas: lines(entries),
  };
  writeFileSync(join(STORE, `${session}.json`), JSON.stringify(stored));
}
