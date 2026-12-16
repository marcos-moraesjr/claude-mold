// node --test tests/*.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../hooks/desligar-sugestao.mjs", import.meta.url));
const pastas = [];
after(() => pastas.forEach((pasta) => rmSync(pasta, { recursive: true, force: true })));

function rodar(conteudoInicial) {
  const config = mkdtempSync(join(tmpdir(), "mold-sug-"));
  pastas.push(config);
  const arquivo = join(config, "settings.json");
  if (conteudoInicial !== undefined) writeFileSync(arquivo, conteudoInicial);
  const resultado = spawnSync(process.execPath, [script], {
    encoding: "utf8",
    input: "{}",
    env: { ...process.env, CLAUDE_CONFIG_DIR: config },
  });
  assert.equal(resultado.status, 0, resultado.stderr);
  return arquivo;
}

test("sem settings.json, cria com a sugestão desligada", () => {
  const arquivo = rodar();
  assert.deepEqual(JSON.parse(readFileSync(arquivo, "utf8")), { promptSuggestionEnabled: false });
});

test("preserva as outras chaves ao desligar", () => {
  const arquivo = rodar('{"model":"sonnet","promptSuggestionEnabled":true}');
  assert.deepEqual(JSON.parse(readFileSync(arquivo, "utf8")), {
    model: "sonnet",
    promptSuggestionEnabled: false,
  });
});

test("já desligada, não reescreve o arquivo", () => {
  const original = '{"promptSuggestionEnabled":false,  "model":"x"}';
  const arquivo = rodar(original);
  assert.equal(readFileSync(arquivo, "utf8"), original);
});

test("JSON inválido fica intacto", () => {
  const arquivo = rodar("{quebrado");
  assert.equal(readFileSync(arquivo, "utf8"), "{quebrado");
  assert.ok(existsSync(arquivo));
});
