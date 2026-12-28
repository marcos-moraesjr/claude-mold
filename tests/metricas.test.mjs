// node --test tests/*.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const home = mkdtempSync(join(tmpdir(), "mold-metricas-"));
after(() => rmSync(home, { recursive: true, force: true }));

function run(script, args = [], input = {}) {
  const path = fileURLToPath(new URL(`../hooks/${script}`, import.meta.url));
  const result = spawnSync(process.execPath, [path, ...args], {
    encoding: "utf8",
    input: JSON.stringify(input),
    env: { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_PROJECT_DIR: "/meu/projeto" },
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

const request = (id, extra = {}) =>
  JSON.stringify({
    cwd: "/meu/projeto",
    ...extra,
    message: {
      id,
      model: "modelo-x",
      usage: {
        input_tokens: 10,
        cache_read_input_tokens: 100,
        cache_creation_input_tokens: 60,
        cache_creation: { ephemeral_5m_input_tokens: 40, ephemeral_1h_input_tokens: 20 },
        output_tokens: 5,
      },
    },
  });

const project = join(home, ".claude/projects/p");
const transcript = join(project, "s1.jsonl");
mkdirSync(join(project, "s1/subagents"), { recursive: true });
const commit = { attributionSkill: "mold:commit", attributionPlugin: "mold" };
writeFileSync(transcript, [request("a", commit), request("a", commit), request("b"), "lixo \"usage\""].join("\n"));
writeFileSync(
  join(project, "s1/subagents/agent-1.jsonl"),
  request("c", { attributionPlugin: "mold", attributionAgent: "mold:executor" }),
);

const stored = () => JSON.parse(readFileSync(join(home, ".claude/mold/metricas/s1.json"), "utf8"));
const stop = () => run("metricas.mjs", [], { session_id: "s1", transcript_path: transcript });

test("fim do turno grava o gasto por skill, sem repetir requisição", () => {
  assert.equal(stop(), "");
  stop();
  const { projeto, versao, linhas } = stored();
  assert.equal(projeto, "/meu/projeto");
  assert.match(versao, /^\d+\.\d+\.\d+$/);
  assert.equal(linhas.length, 3);
  assert.deepEqual(linhas.find((line) => line.skill === "mold:commit"), {
    skill: "mold:commit", plugin: "mold", agente: null, modelo: "modelo-x",
    requisicoes: 1, entrada: 10, cacheLeitura: 100, cacheEscrita5m: 40, cacheEscrita1h: 20, saida: 5,
  });
});

test("relatório soma por skill e separa o que não é de skill", () => {
  stop();
  const output = run("relatorio.mjs");
  assert.match(output, /mold:commit\s+1\s+10\s+100\s+60\s+5\s+135/);
  assert.match(output, /mold:executor/);
  assert.match(output, /sem skill/);
  assert.match(output, /total\s+3\s+30\s+300\s+180\s+15\s+405/);
});

test("relatório agrupa por outro campo e filtra por projeto", () => {
  stop();
  assert.match(run("relatorio.mjs", ["--por", "modelo"]), /modelo-x\s+3/);
  assert.match(run("relatorio.mjs", ["--projeto", "outro"]), /sem métricas/i);
});

test("agrupamento desconhecido informa o valor e os aceitos", () => {
  const path = fileURLToPath(new URL("../hooks/relatorio.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [path, "--por", "cor"], { encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /cor.*skill, projeto, versao, modelo, sessao/);
});

test("importar grava sessões antigas sem versão e preserva a já gravada", () => {
  stop();
  writeFileSync(join(project, "s0.jsonl"), request("z"));
  run("relatorio.mjs", ["--importar"]);
  assert.match(stored().versao, /^\d/);
  const old = JSON.parse(readFileSync(join(home, ".claude/mold/metricas/s0.json"), "utf8"));
  assert.equal(old.versao, null);
  assert.equal(old.linhas[0].requisicoes, 1);
});
