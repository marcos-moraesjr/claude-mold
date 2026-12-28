---
name: relatorio
description: Relatório de gasto de tokens por skill, projeto, versão do mold, modelo ou sessão. Use quando o usuário perguntar quanto gastou ou pedir métricas de consumo.
---

Rode, com o caminho a partir da pasta base desta skill:

`node "<pasta base>/../../hooks/relatorio.mjs" [--por skill|projeto|versao|modelo|sessao] [--projeto <trecho do caminho>] [--importar]`

- Sem opções: por skill, todos os projetos.
- `--importar`: grava antes as sessões antigas que ainda têm transcript. Use na primeira vez.

Mostre a tabela como veio, em bloco de código, e no máximo duas linhas de leitura.

Ao interpretar:

- `equiv.` pondera os tokens em unidades de entrada: cache lido 0,1; cache escrito 1,25 (5 min)
  ou 2 (1 h); saída 5. Não compara modelos de preços diferentes e não é valor em dinheiro.
- O gasto de uma skill é o das requisições feitas com ela ativa, não o custo extra que ela causa.
- Economia não sai deste relatório: exige comparar com e sem o plugin.
