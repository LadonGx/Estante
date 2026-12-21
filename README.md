# Estante

Aplicativo local-first e open-source para guardar e ler quadrinhos, mangás e livros (`.cbz`, `.cbr`, `.epub` e `.pdf`) direto no navegador.

## O que é

A **Estante** é um leitor e organizador de biblioteca pessoal distribuído sob a licença AGPL-3.0, construído para rodar na web como um PWA instalável. Todo o funcionamento da Fase 1 acontece localmente no aparelho, sem necessidade de conta ou servidor: os arquivos, as capas, o progresso de leitura e as preferências ficam armazenados no próprio dispositivo e continuam acessíveis offline.

O aplicativo Android (via Capacitor), contas opcionais, grupos fechados de compartilhamento com armazenamento próprio (BYO Storage) e sincronização pessoal entre dispositivos estão planejados para as próximas fases do projeto.

## Screenshots

Todas as capturas abaixo foram feitas no build de produção com o tema padrão **Dark Matte** em viewport desktop (`1440 × 900`), usando apenas arquivos de teste gerados pelo próprio repositório.

**Biblioteca**

![Tela da biblioteca da Estante com a faixa Continuar lendo, abas de filtro, controles de densidade e grade de obras](.github/screenshots/biblioteca.png)

**Página da obra**

![Página de detalhes da obra Coleção Teste com capa, sinopse, lista de dois capítulos e painel de detalhes técnicos](.github/screenshots/obra.png)

**Leitor visual (`.cbz`)**

![Leitor visual de quadrinhos exibindo uma página em modo tela cheia com HUD retrátil, controle deslizante vertical e barra de ferramentas](.github/screenshots/leitor-visual.png)

**Leitor de EPUB**

![Leitor de EPUB exibindo o texto do primeiro capítulo com fonte serifada, indicador de progresso e barra lateral de ferramentas](.github/screenshots/leitor-epub.png)

**Leitor de PDF**

![Leitor de PDF exibindo a primeira página de um documento com controles de página e zoom na parte inferior](.github/screenshots/leitor-pdf.png)

**Configurações**

![Tela de configurações da Estante com as seções Aparência, Biblioteca e Armazenamento](.github/screenshots/configuracoes.png)

## Funcionalidades

- **Importação no dispositivo**: suporta `.cbz`, `.cbr` (convertido automaticamente para `.cbz`), `.epub` e `.pdf`, com detecção de formato por assinatura de bytes, deduplicação por hash SHA-256, extração de capa e metadados (`ComicInfo.xml`, EPUB 2/3 e PDF) e agrupamento automático em séries.
- **Biblioteca**: faixa _Continuar lendo_, abas fixas (`Todos`, `Lendo`, `Mangás`, `HQs`, `Livros`, `PDFs` e `Concluídos`), categorias personalizadas, busca por título, ordenação e alternância de visualização (`Confortável`, `Compacta` e `Lista`).
- **Página da obra**: sinopse, ficha de detalhes, lista de capítulos/volumes com filtro de não lidos, edição de metadados, seleção em lote e ajuste manual de agrupamento (_Mover para obra…_ e _Separar_).
- **Leitor visual (`.cbz`)**: leitura em página única ou rolagem contínua virtualizada, direção da esquerda para a direita (LTR) ou da direita para a esquerda (RTL), ajuste à tela ou à largura, HUD retrátil, atalhos de teclado e configurações salvas por obra.
- **Leitor de EPUB**: leitura paginada em coluna única editorial, quatro temas de leitura (`Papel`, `Sépia`, `Escuro` e `OLED`), escolha de tipografia (`Literata` ou `Plus Jakarta Sans`), tamanho de fonte, largura de coluna, sumário navegável e retomada exata por CFI.
- **Leitor de PDF**: rolagem vertical contínua virtualizada, seleção de texto nativa, zoom (`Ajustar à largura` e níveis de 50% a 300%), salto direto para página e sumário quando presente no documento.
- **Histórico e Novos**: histórico agrupado por dia com retomada exata na posição salva (ou avanço automático para o próximo arquivo após a conclusão) e aba _Novos_ com os arquivos importados recentemente.
- **PWA instalável e offline**: funciona sem conexão após o primeiro acesso, com precache da interface, fontes e motores de leitura/importação, aviso discreto quando há atualização disponível e tela informativa para navegadores sem suporte a OPFS.
- **Configurações**: troca de tema (`Dark Matte`, `OLED` e `Claro`), barra lateral opcional em telas largas, exibição de _Continuar lendo_, densidade padrão da grade, acompanhamento de espaço usado e solicitação de armazenamento persistente.

## Stack e arquitetura

O repositório é um monorepo gerenciado com `pnpm` workspaces dividido hoje em dois pacotes:

- `apps/web`: aplicação web (PWA) construída com **React 19**, **Vite 8**, **React Router 8** e **TypeScript 6** em modo estrito (`strict`), com virtualização via `@tanstack/react-virtual` e fontes auto-hospedadas (`Plus Jakarta Sans`, `Sora`, `JetBrains Mono` e `Literata`).
- `packages/shared`: tipos, utilitários compartilhados e esquemas de validação **Zod 4** (`uuid` v7 para geração de identificadores no cliente).

Camadas principais da aplicação atual:

- **Dados e arquivos locais**: **Dexie 4** (IndexedDB) para metadados da biblioteca, progresso e preferências, acessado via repositórios dedicados; **OPFS** (Origin Private File System) atrás de uma interface `FileStore` para guardar os arquivos das obras e miniaturas de capa.
- **Importação**: coordenador na thread principal combinado com um Web Worker dedicado usando `@zip.js/zip.js`, `libarchive.js` (WASM para `.cbr`), `hash-wasm` (SHA-256 em streaming) e `fast-xml-parser`.
- **Leitores**: `@zip.js/zip.js` para `.cbz`, `foliate-js` (vendored no repositório) para `.epub` dentro de um `iframe` isolado e `pdfjs-dist` (PDF.js 6) com assets servidos localmente para `.pdf`.
- **PWA e cache offline**: `vite-plugin-pwa` 2 e Workbox (`workbox-window`), com script de validação no build para garantir o precache do worker do PDF.js, WASM, fontes padrão e fontes da interface.
- **Testes e qualidade**: **Vitest 5**, Testing Library e `fake-indexeddb` para testes unitários e de integração; **Playwright** (Chromium) para testes E2E smoke sobre o build de produção; ESLint 10 e Prettier 3.

Para fases futuras, estão planejados o empacotamento Android com **Capacitor** (reaproveitando `apps/web`) e um backend em `apps/api` com **NestJS**, **Prisma** e **PostgreSQL** para contas, grupos e sincronização pessoal.

## Como rodar

### Pré-requisitos

- **Node.js 26** (versão definida em `.nvmrc`).
- **pnpm 12** habilitado via Corepack (`corepack enable`, conforme `packageManager` no `package.json`).

### Instalação e desenvolvimento

```sh
pnpm install
pnpm dev
```

### Build de produção e pré-visualização

```sh
pnpm build
pnpm --filter @estante/web preview
```

### Validação, testes e ícones

```sh
pnpm lint
pnpm typecheck
pnpm test
```

Para executar os testes E2E smoke (requer o navegador Chromium do Playwright instalado uma vez e o build de produção gerado antes):

```sh
pnpm exec playwright install chromium
pnpm build
pnpm e2e
```

Para regenerar os ícones do PWA a partir de `apps/web/public/logo.svg`:

```sh
pnpm --filter @estante/web icons
```

## Decisões técnicas

**Local-first e modelo pronto para sincronização.** A Estante funciona por completo sem conta e sem servidor: os dados ficam no dispositivo do usuário. Ainda assim, o banco local foi modelado desde o primeiro dia para suportar sincronização futura sem reescrita, usando IDs UUID v7 gerados no cliente, `updatedAt` em todos os registros, exclusões lógicas (_tombstones_) e associação explícita de proprietário.

**Pipeline de importação dividido.** O processamento pesado que não depende do DOM — detecção de formato por assinatura de bytes, cálculo de SHA-256 em streaming com uso constante de memória, conversão `.cbr` → `.cbz`, extração de metadados/capa de `.cbz` e toda escrita em OPFS — roda em um Web Worker dedicado. A thread principal coordena um arquivo por vez, extrai metadados de EPUB (via `DOMParser`) e PDF e grava as alterações no IndexedDB em transações curtas, mantendo a interface responsiva.

**OPFS para arquivos locais.** Guardar obras inteiras e miniaturas de capa no Origin Private File System evita a sobrecarga de blobs grandes no IndexedDB e permite escrita eficiente dentro do worker (`createSyncAccessHandle`), atrás de uma interface `FileStore` preparada para ser trocada no Android. Em navegadores ou janelas privadas sem suporte a OPFS, o aplicativo detecta a limitação na inicialização e exibe um aviso direto ao usuário.

**Isolamento (sandbox) de EPUB.** Livros EPUB são renderizados pelo `foliate-js` em um `iframe` após sanitização de documentos XHTML/HTML/SVG e folhas CSS, removendo scripts, manipuladores inline e referências remotas, além de injetar uma Content Security Policy restritiva (`default-src 'none'`, sem execução de scripts nem chamadas à rede). Links externos exigem confirmação explícita antes de abrir em nova aba.

**Licença AGPL-3.0.** A escolha da AGPL-3.0 assegura que tanto o cliente quanto os futuros serviços de servidor para contas, grupos e sincronização permaneçam software livre e abertos à comunidade, inclusive quando executados em rede.

## Roadmap

- **Fase 1 — MVP (concluída):** PWA local-first com importação, biblioteca, página da obra, histórico, configurações e leitura offline de `.cbz`, `.cbr`, `.epub` e `.pdf`.
- **Fase 1.5 — Refinamento visual e leitor avançado:** ajustes visuais nas telas da Fase 1 e opções avançadas de leitura (página dupla, zoom, filtros de exibição, corte de bordas e leitura automática).
- **Fase 2 — Android:** empacotamento em APK via Capacitor com armazenamento nativo de arquivos no aparelho.
- **Fase 3 — Contas:** backend próprio com autenticação segura, preservando o uso completo sem conta.
- **Fase 4 — Grupos:** grupos fechados de compartilhamento com papéis e permissões, convites, armazenamento próprio (S3 compatível ou disco local) e proteção rígida de cota.
- **Fase 5 — Leitor completo e social:** marcações, notas e busca interna em EPUB, acompanhamento de progresso no grupo e comentários por capítulo com proteção contra spoilers.
- **Fase 6 — Fontes externas:** cliente OPDS para catálogos compatíveis e integração com rastreadores de leitura.
- **Fase 7 — Sincronização pessoal:** biblioteca, arquivos e progresso sincronizados entre os dispositivos do mesmo usuário.

## Licença

Este projeto é distribuído sob a licença [AGPL-3.0](LICENSE).
