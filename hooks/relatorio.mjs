// Relatório do gasto gravado: relatorio.mjs [--por <campo>] [--projeto <trecho>] [--importar]
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";
import { FIELDS, record, STORE } from "./metricas-coleta.mjs";

const GROUPS = {
  skill: (line) => line.skill ?? `${line.agente ?? (line.plugin === "mold" ? "mold" : "fora do mold")} (sem skill)`,
  projeto: (line) => line.projeto,
  versao: (line) => line.versao ?? "importada",
  modelo: (line) => line.modelo,
  sessao: (line) => line.sessao,
};
// Peso de cada tipo em relação ao token de entrada.
const WEIGHTS = { entrada: 1, cacheLeitura: 0.1, cacheEscrita5m: 1.25, cacheEscrita1h: 2, saida: 5 };

// Sessões anteriores ao plugin: a versão delas é desconhecida.
function importHistory() {
  const root = join(homedir(), ".claude/projects");
  if (!existsSync(root)) return;
  for (const folder of readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory())) {
    const files = readdirSync(join(root, folder.name)).filter((name) => name.endsWith(".jsonl"));
    for (const name of files) {
      const session = basename(name, ".jsonl");
      if (existsSync(join(STORE, `${session}.json`))) continue;
      record({ session, transcript: join(root, folder.name, name), project: null, version: null });
    }
  }
}

function storedLines(projectPart) {
  if (!existsSync(STORE)) return [];
  const sessions = readdirSync(STORE).map((name) => JSON.parse(readFileSync(join(STORE, name), "utf8")));
  const wanted = sessions.filter((session) => String(session.projeto).includes(projectPart));
  return wanted.flatMap(({ linhas, ...session }) => linhas.map((line) => ({ ...session, ...line })));
}

function add(total, line) {
  for (const field of FIELDS) total[field] = (total[field] ?? 0) + line[field];
  return total;
}

const equivalent = (total) =>
  Math.round(Object.entries(WEIGHTS).reduce((sum, [field, weight]) => sum + total[field] * weight, 0));

const columns = (total) => [
  total.requisicoes,
  total.entrada,
  total.cacheLeitura,
  total.cacheEscrita5m + total.cacheEscrita1h,
  total.saida,
  equivalent(total),
];

function table(lines, groupBy) {
  const totals = new Map();
  for (const line of lines) totals.set(groupBy(line), add(totals.get(groupBy(line)) ?? {}, line));
  const sorted = [...totals].sort(([, a], [, b]) => equivalent(b) - equivalent(a));
  const rows = [
    ["grupo", "req", "entrada", "cache lido", "cache escrito", "saida", "equiv."],
    ...sorted.map(([name, total]) => [name, ...columns(total)]),
    ["total", ...columns(lines.reduce(add, {}))],
  ];
  const widths = rows[0].map((_, i) => Math.max(...rows.map((row) => String(row[i]).length)));
  const format = (cell, i) => (i === 0 ? String(cell).padEnd(widths[i]) : String(cell).padStart(widths[i]));
  return rows.map((row) => row.map(format).join("  ")).join("\n");
}

const { values } = parseArgs({
  options: {
    por: { type: "string", default: "skill" },
    projeto: { type: "string", default: "" },
    importar: { type: "boolean", default: false },
  },
});

if (!Object.hasOwn(GROUPS, values.por)) {
  console.error(`Agrupamento desconhecido: ${values.por}. Use um de: ${Object.keys(GROUPS).join(", ")}.`);
  process.exit(1);
}
if (values.importar) importHistory();
const lines = storedLines(values.projeto);
console.log(lines.length ? table(lines, GROUPS[values.por]) : `Sem métricas gravadas em ${STORE}.`);
