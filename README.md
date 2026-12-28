# claude-mold

Plugin `mold` para Claude Code: um padrão de trabalho em pt-BR, neutro quanto à stack.

## Instalação

Requer Node.js e git.

```
/plugin marketplace add marcos-moraesjr/claude-mold
/plugin install mold@mold
```

Se você já tem hooks ou skills equivalentes em `~/.claude`, remova-os: senão rodam em dobro,
e skill pessoal de mesmo nome convive com a do plugin.

## O que vem

- **Instruções** (injetadas no início da sessão): um pedido por vez, TDD, regras de Git,
  dívida técnica, código, documentação e estilo de resposta curto (desliga com "normal mode").
- **Skills:** `mold:commit`, `mold:deploy`, `mold:documentar`, `mold:fechar-entrega`,
  `mold:guardiao`, `mold:maestro`, `mold:protocolo-remoto`, `mold:relatorio`, `mold:tarefa-longa`.
- **Hooks:** reserva de arquivos entre sessões paralelas (a primeira edição reserva; arquivo de
  outra sessão é bloqueado), proteção do stage, do push e das mensagens de commit, sugestão de skill, exigência da `tarefa-longa` em plano e lista de 3+ passos, checagem de qualidade
  no fim do turno e aviso de contexto grande (a partir de 150k, uma vez por sessão).

## Maestro

`/mold:maestro <tarefa> [outras tarefas] [meta=120]` executa as etapas de
`docs/em-andamento/<tarefa>.md`, um subagente por etapa. Várias tarefas rodam em paralelo.
Segue até a última etapa e só para para perguntar algo.
O subagente que termina uma etapa abaixo de 75k já faz a próxima.

O subagente é o `mold:executor`, que recebe as mesmas instruções e o índice do projeto.
Ao final de cada tarefa, o `mold:auditor` confere as etapas contra o documento, roda a
testa os arquivos editados na tarefa e só ele apaga o documento.
Um vigia em segundo plano acusa executor sem atividade há 10 minutos (`parado=10`); o
maestro reinicia da mesma etapa, perguntando antes se houver ferramenta sem resposta.

Na meta de contexto (padrão 120, em milhares de tokens) o subagente documenta e encerra, e outro continua.
Na meta, ele ainda termina a etapa se o que falta for pouco.
50k acima dela, só o documento da tarefa pode ser lido ou editado.
O pico de contexto de cada etapa fica em `~/.claude/mold/consumo.jsonl`, usado para dimensionar as próximas.
O limite depende do formato interno do transcript; se não puder ler, avisa.

Subagentes da mesma sessão dividem a reserva de arquivos: ela não os protege entre si.

## Reservas entre sessões

- A primeira edição cria uma reserva automática, liberada no fim do turno.
- `claim` cria uma reserva manual, que exige `release`. Sobre um arquivo automático, torna-o manual.
- As duas bloqueiam outras sessões.
- Ao reservar arquivo não commitado, há aviso se o último dono for outra sessão ou desconhecido.
- O hook `Stop` não roda se o usuário interromper a resposta. A reserva automática fica até o
  próximo fim de turno, o fim da sessão ou 30 min sem uso de ferramenta.

## Proteções Git

Valem em Bash e PowerShell.

| Operação | Decisão |
| --- | --- |
| `add` em massa (`-A`, `-u`, `.`, glob, diretório) | nega |
| `commit --no-verify`, `-c core.hooksPath`, atribuição de IA | nega |
| `.env*` (exceto `.env.example`), chave privada | nega |
| Push forçado em `main`, `master`, `develop` | nega |
| Demais `push`, `commit -a`, documentação no stage | pergunta |

Documentação: `.md`, `.mdx`, `.rst` ou qualquer arquivo em `docs/`.

Os hooks não são barreira de segurança: só reconhecem formas comuns de comando
(alias, script, variável, `sudo`, `env` e caminho completo do git escapam). Proteja as
branches no servidor Git.
Segredos: só `.env` e chave privada; tokens de API passam. Use um scanner no CI.

## Opção RTK (desligada por padrão)

Ligue na configuração do plugin, em `/plugin`. Exige o RTK instalado e no `PATH`;
sem ele, a sessão avisa e nada é bloqueado.
A opção exige o prefixo: comando sem `rtk` em nenhum trecho é negado. Quem comprime a saída é o hook do próprio RTK, registrado uma
vez com `rtk init -g --hook-only`.

## Ajustes por projeto

| Arquivo | Efeito |
| --- | --- |
| `.claude/complementos/<skill>.md` | Detalha a skill; vence em conflito |
| `.claude/gatilhos.json` | `{"<skill>": "<regex>"}` sugere a skill pelo pedido |
| `.claude/skills/INDEX.md` | Injetado no início da sessão |

## Checagem de qualidade

Declare o comando por projeto em `~/.claude/qualidade.json`, fora do repositório:

```json
{ "/caminho/do/projeto": "npm run lint" }
```

Arquivo com cabeçalho de código gerado (`@generated`, `auto-generated`, `DO NOT EDIT`)
fica fora do limite de linhas.
Sem declaração, só o limite de 500 linhas por arquivo é conferido, com aviso uma vez
por sessão. A comparação parte do `HEAD` do início da sessão, então commit no meio
não esconde mudança. Reprovação repetida no mesmo turno vira aviso, sem bloquear.
Troca de branch ou `pull` na sessão inclui as mudanças trazidas.

## Gasto de tokens

No fim de cada turno e da sessão, um hook grava o gasto em
`~/.claude/mold/metricas/<sessão>.json`, por skill, agente e modelo. Não chama o modelo.
`/mold:relatorio` soma por skill, projeto, versão do plugin, modelo ou sessão, e importa
as sessões antigas. A atribuição usa campos internos do transcript, que podem mudar.
Sessão retomada em fork repete o histórico e conta em dobro entre as duas.

## Testes

```
node --test tests/*.test.mjs
```
