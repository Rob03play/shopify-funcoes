# Shopify Funções — entrada de desenvolvimento

Leia o [mapa técnico](README.md) antes de escolher uma pasta. São dois apps distintos, não duas versões do mesmo app. Esta revisão documenta o código do repositório, não uma implantação.

| Projeto | Organização | Referências |
| --- | --- | --- |
| PixMais | Aplicação web React Router → backend e persistência Prisma/PostgreSQL → extensões e Functions | [Guia](PixMais_Backup_2026-09-12_1150/README.md) · [Histórico](PixMais_Backup_2026-09-12_1150/CHANGELOG.md) |
| Bloqueio de Pix | App de extensões → regras do carrinho, variantes e métodos de pagamento, sem backend próprio | [Guia](app-bloqueio-pix/README.md) · [Histórico](app-bloqueio-pix/CHANGELOG.md) |

## Retomada

1. Confirme o app, o branch e o diretório. Leia o AGENTS.md da pasta escolhida. Não copie configurações de um aplicativo para outro.
2. Para o PixMais, distinguir desconto nas linhas do carrinho de transformação dos métodos disponíveis. A existência das Functions não confirma o que uma loja ativou. Um backup não comprova a versão enviada para revisão nem a instalada.
3. Antes de concluir que uma correção já foi enviada, compare o código com a versão registrada no painel do app. Valide em ambiente de teste os cenários de Pix manual, cartão, troca do método, carrinho misto e ausência da configuração. Registre resultado, versão e limitações por aplicativo.
4. Não faça deploy, migração nem alteração de loja sem confirmação do destino. Este repositório é público: não inclua credenciais, dados de lojas, material de revisão, gravações, logs ou informações privadas de clientes.
