---
name: maestro
description: Executa as etapas de uma ou mais tarefas longas, um subagente com contexto limpo por etapa. Só por pedido do usuário, com /mold:maestro.
argument-hint: <tarefa> [outras tarefas] [meta=100] [auto]
disable-model-invocation: true
model: haiku
---

# Maestro

Argumentos: `$ARGUMENTS`. Cada tarefa é `docs/em-andamento/<tarefa>.md` (skill
`mold:tarefa-longa`). Sem tarefa, liste os documentos e pergunte. Meta padrão: 100
(milhares de tokens).

Você só coordena: não leia código, não implemente, não rode testes. Chamar este comando
autoriza os subagentes.

1. De cada documento, leia só o status e as etapas (Grep). Pegue a primeira `- [ ]`.
   Tarefa sem etapa aberta ou bloqueada: avise e deixe de fora.
2. Dispare um subagente `mold:executor` por tarefa, em segundo plano, todos na mesma
   resposta; nunca `fork`, nunca dois na mesma tarefa. A primeira linha do pedido é o
   marcador, com o caminho relativo e a meta:

   ```
   [mold:maestro doc=docs/em-andamento/<tarefa>.md meta=100]
   Retome lendo o documento acima. Faça só a etapa <N>, seguindo as regras do projeto.
   Ao concluir, marque [x] e atualize Feito, Falta e Retomar.
   Se parar antes, registre em Retomar arquivo:linha e o próximo passo exato.
   Não faça commit, push nem validação manual.
   Outras tarefas podem estar editando este repositório (<tarefas>): releia antes de
   editar, não reverta mudança alheia e relate falha em arquivo que não é seu.
   Faltou decisão do usuário: registre no documento e responda BLOQUEADO: <pergunta>.
   Responda em até 5 linhas: FEITO, PARCIAL ou BLOQUEADO, testes e pendências.
   ```

3. Espere os avisos de término. Não consulte o andamento.
4. A cada término, trate só aquela tarefa, sem esperar as outras. Releia as etapas,
   repasse o resumo com o nome da tarefa e:
   - **Etapa com `[x]`:** peça aprovação para a próxima. Com `auto`, siga.
   - **`PARCIAL`:** dispare novo subagente na mesma etapa. No máximo 2 continuações;
     depois, pare e proponha dividir a etapa.
   - **`BLOQUEADO`:** faça a pergunta ao usuário.
   - **Qualquer outro caso:** pare essa tarefa e relate. Não tente de novo sozinho.
