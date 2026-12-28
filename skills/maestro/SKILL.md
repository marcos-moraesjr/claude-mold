---
name: maestro
description: Executa as etapas de uma ou mais tarefas longas, um subagente com contexto limpo por etapa. Só por pedido do usuário, com /mold:maestro.
argument-hint: <tarefa> [outras tarefas] [meta=120] [parado=10]
disable-model-invocation: true
model: haiku
---

# Maestro

Argumentos: `$ARGUMENTS`. Cada tarefa é `docs/em-andamento/<tarefa>.md` (skill
`mold:tarefa-longa`). Sem tarefa, liste os documentos e pergunte. Meta padrão: 120
(milhares de tokens).

Você só coordena: não leia código, não implemente, não rode testes. Chamar este comando
autoriza os subagentes e todas as etapas abertas: siga sem pedir aprovação e só interrompa
para perguntar algo. O executor que termina abaixo de 75k já recebe a próxima etapa por hook.

1. De cada documento, leia só o status e as etapas (Grep). Pegue a primeira `- [ ]`.
   Sem etapa aberta: vá direto à auditoria (passo 5). Bloqueada: avise e deixe de fora.
2. Dispare um subagente `mold:executor` por tarefa, em segundo plano, todos na mesma
   resposta; nunca `fork`, nunca dois na mesma tarefa. A primeira linha do pedido é o
   marcador, com o caminho relativo e a meta:

   ```
   [mold:maestro doc=docs/em-andamento/<tarefa>.md meta=120]
   Retome lendo o documento acima. Faça só a etapa <N>, seguindo as regras do projeto.
   Ao concluir, marque [x] e atualize Feito, Falta e Retomar.
   Se parar antes, registre em Retomar arquivo:linha e o próximo passo exato.
   Não faça commit, push nem validação manual.
   Nunca apague nem mova o documento, mesmo na última etapa.
   Outras tarefas podem estar editando este repositório (<tarefas>): releia antes de
   editar, não reverta mudança alheia e relate falha em arquivo que não é seu.
   Faltou decisão do usuário: registre no documento e responda BLOQUEADO: <pergunta>.
   Responda em até 5 linhas: FEITO, PARCIAL ou BLOQUEADO, testes e pendências.
   ```

3. Depois do primeiro disparo, ligue o vigia uma vez, em segundo plano (`run_in_background`).
   Ele descobre sozinho os executores e auditores da sessão, inclusive os disparados depois.
   Padrão: `parado=10` (minutos). Se o projeto exigir RTK, use `rtk bypass node`, que não resume a saída.

   ```
   node "${CLAUDE_PLUGIN_ROOT}/hooks/vigia-executor.mjs" ${CLAUDE_SESSION_ID} 10
   ```

   Não pare nem religue o vigia a cada subagente. Só ligue outro se ele já terminou e há
   subagente em andamento. Espere os avisos. Não consulte o andamento por conta própria.
   Aviso sem ação para você (nada a disparar, perguntar ou relatar): não responda.
   - **`PARADO` com ferramenta sem resposta:** pode ser permissão esperando o usuário. Mostre
     o relatório e pergunte com `AskUserQuestion`: esperar (recomendada) ou reiniciar.
   - **`PARADO` sem ferramenta pendente:** reinicie.
   - **Reiniciar:** `TaskStop` no subagente e dispare outro na mesma etapa, mandando retomar
     por `Retomar` e incluindo as últimas ações do relatório. Máximo 1 reinício por etapa;
     travou de novo, pare a tarefa e relate.
   - **`ENCERRADOS` ou `SEM TRANSCRIPT`:** não ligue outro vigia sem disparar subagente; relate o segundo.
4. A cada término, trate só aquela tarefa, sem esperar as outras. Releia as etapas,
   repasse o resumo com o nome da tarefa e:
   - **`FEITO`:** com etapa aberta, dispare novo subagente nela. Sem etapa aberta, audite (passo 5).
   - **`PARCIAL`:** dispare novo subagente na mesma etapa. No máximo 2 continuações;
     depois, pare e proponha dividir a etapa.
   - **`BLOQUEADO`:** pergunte com `AskUserQuestion`, a recomendada primeiro. Com a resposta,
     dispare novo subagente na etapa e inclua a decisão no pedido.
   - **Qualquer outro caso:** pare essa tarefa e relate. Não tente de novo sozinho.
5. **Auditoria:** dispare um `mold:auditor` na tarefa, com o mesmo marcador na primeira
   linha e "Audite a tarefa do documento acima." Só ele apaga o documento; você, nunca.
   - **`APROVADO`:** encerre a tarefa e repasse as pendências de validação manual.
   - **`REPROVADO`:** execute as etapas novas (passo 2) e audite outra vez. Reprovou de
     novo: pare, mantenha o documento e relate.
   - **`PARCIAL`:** dispare outro auditor, no máximo 2 continuações.
