---
name: tarefa-longa
description: Memória de tarefa longa. Use em plan mode, ao iniciar trabalho longo, com 3+ passos ou várias sessões, ao retomar tarefa em docs/em-andamento e ao concluir cada etapa.
---

# Tarefa longa

Estado em `docs/em-andamento/<tarefa>.md`, para outro agente retomar lendo só ele.

- Início: crie após o plano aprovado. Retomada: leia antes de explorar.
- Perguntas em aberto: faça todas com `AskUserQuestion` antes de documentar as etapas
  (no plan mode, antes de entregar o plano). Mais de 4: várias chamadas seguidas.
  Registre as respostas em Decisões.
- Tamanho das etapas: cada uma cabe em 90k tokens de contexto, contados os ~30k iniciais.
  Ao planejar, busque este projeto em `~/.claude/mold/consumo.jsonl` (se existir): etapa com
  `PARCIAL` ou `pico` menos `inicio` alto indica trabalho a dividir mais.
- Não crie etapa só de checagem completa: ela é decidida no commit. Cada etapa roda
  só os testes do que mudou.
- Fim de cada etapa: atualize antes de seguir.
- Durante a execução, pergunte só sobre achado novo, que o planejamento não podia prever.
  Dúvida ou decisão nova surgida ao fim da etapa N: não deixe só no texto de
  entrega. Registre cada uma como etapa intermediária N.1, N.2, N.3… no checklist e
  feche todas antes de iniciar a etapa N+1. Se a decisão for do humano, abra a pergunta
  com a ferramenta `AskUserQuestion` (uma pergunta por dúvida, opções com a recomendada
  primeiro), nunca como texto no chat, e registre a resposta em Decisões.
- Concluída: delete o arquivo e a pasta que criou. Sem stage sem consentimento.
  Em execução pelo `/mold:maestro`, só o `mold:auditor` apaga, depois de conferir.

Conteúdo: título; `Status: em andamento | bloqueada | concluída`; Objetivo; Decisões
(com porquê); Etapas em checklist; Feito (arquivo:linha, teste, commit); Falta;
Retomar (arquivos, comandos, armadilhas, pendências do humano). Só o que o código
e o git não dizem.

Se o projeto tiver `.claude/complementos/tarefa-longa.md`, leia e siga: ele detalha esta skill e vence em caso de conflito.
