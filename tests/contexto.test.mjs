// Economia de contexto: aviso de sessão grande e leitura por `rtk bypass cat`.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const root = mkdtempSync(join(tmpdir(), "mold-contexto-"));
after(() => rmSync(root, { recursive: true, force: true }));
writeFileSync(join(root, process.platform === "win32" ? "rtk.exe" : "rtk"), "");
const pathName = Object.keys(process.env).find((name) => name.toUpperCase() === "PATH");

function run(script, input) {
  const path = fileURLToPath(new URL(`../hooks/${script}`, import.meta.url));
  const env = {
    ...process.env,
    [pathName]: `${root}${delimiter}${process.env[pathName]}`,
    CLAUDE_PLUGIN_OPTION_RTK: "true",
  };
  const result = spawnSync(process.execPath, [path], { encoding: "utf8", input: JSON.stringify(input), env });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

let sessions = 0;
const newSession = () => `${process.pid}-${Date.now()}-${++sessions}`;

function alert(tokens, session = newSession(), extra = {}) {
  const transcript = join(root, `${tokens}.jsonl`);
  writeFileSync(transcript, JSON.stringify({ message: { usage: { input_tokens: tokens } } }));
  return run("alerta-contexto.mjs", { transcript_path: transcript, session_id: session, ...extra });
}

test("a partir de 150k, bloqueia o fim do turno e manda gravar o estado e propor /clear", () => {
  assert.equal(alert(149_000), "");
  const { decision, reason } = JSON.parse(alert(150_000));
  assert.equal(decision, "block");
  assert.match(reason, /150k.*docs\/em-andamento.*\/clear/);
});

test("bloqueia uma única vez por sessão", () => {
  const session = newSession();
  assert.match(alert(151_000, session), /"block"/);
  assert.equal(alert(210_000, session), "");
});

test("com stop_hook_active não bloqueia nem gasta o aviso da sessão", () => {
  const session = newSession();
  assert.equal(alert(160_000, session, { stop_hook_active: true }), "");
  assert.match(alert(160_000, session), /"block"/);
});

const decide = (command) => run("require-rtk.mjs", { tool_input: { command } });

test("rtk bypass cat para ler arquivo passa com aviso que aponta o Read", () => {
  for (const command of ["rtk bypass cat a.ts b.ts", "cd x && rtk bypass cat a.ts 2>/dev/null"]) {
    const output = JSON.parse(decide(command)).hookSpecificOutput;
    assert.equal(output.permissionDecision, undefined);
    assert.match(output.additionalContext, /Read/);
  }
});

test("rtk bypass cat com heredoc, redirecionamento ou pipe passa", () => {
  assert.equal(decide("rtk bypass cat > a.txt <<EOF\nx\nEOF"), "");
  assert.equal(decide("rtk bypass cat a b > c"), "");
  assert.equal(decide("rtk bypass cat a.json | rtk jq ."), "");
  assert.equal(decide("rtk cat a.ts"), "");
});

test("comando composto com rtk em algum trecho passa", () => {
  assert.equal(decide("cd x && rtk git log; ls src"), "");
  assert.equal(decide("rtk ls; rtk bypass node a.mjs\ncat b"), "");
});

test("sem rtk em nenhum trecho, a negação devolve o comando inteiro corrigido", () => {
  const reason = (command) => JSON.parse(decide(command)).hookSpecificOutput.permissionDecisionReason;
  assert.ok(reason("cd x && A=1 git status; ls src").includes("cd x && A=1 rtk git status; rtk ls src"));
  assert.ok(reason('git commit -m "a; b && c"').includes('rtk git commit -m "a; b && c"'));
  assert.ok(reason("cat > a <<EOF\nls; pwd\nEOF").includes("rtk cat > a <<EOF\nls; pwd\nEOF"));
});
