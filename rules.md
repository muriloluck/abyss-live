# Project Rules

## Pasta e Fluxo
- Pasta obrigatória do projeto: `C:\Users\muril\Desktop\Arena-Cast-main` (repo `muriloluck/abyss-live`, branch `main`).
- NUNCA execute build, empacotamento `.exe`, `git commit`, `git push` ou tags automaticamente (tudo é feito manualmente com `npm.cmd`).

## Idioma e Saída
- Responda em Português do Brasil. Mantenha código, comandos, menus e termos técnicos em inglês.
- Seja direto: zero introduções, resumos ou encerramentos.

## Economia de Tokens e Edição
- NUNCA reescreva arquivos inteiros. Entregue apenas diffs ou trechos exatos com 3 linhas de contexto antes e depois.
- Ignore `node_modules/`, `dist/`, `release/`, `package-lock.json`, `.git/`, `.vercel/`, `assets-src/`, `public/avatars/`, `public/sfx/`, `*.png`, `*.ico`, `*.mp3` e `*.exe`.
- Se faltar informação sobre um arquivo, pergunte qual arquivo abrir em vez de vasculhar o projeto inteiro.

## Segurança e Stack
- App desktop: Electron + React + Vite + TypeScript + LiveKit (`wss://live.abyss-exe.com.br`, token via `api/livekit-token.js`).
- NUNCA exponha `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` ou `.env*` no cliente, no Git ou no deploy; nunca importe `livekit-server-sdk` fora de `api/livekit-token.js`.
- Não altere arquivos em `electron/` ou configurações de build (`vite.config.ts`, `package.json`) sem pedido explícito.
- Para bugs, entregue a causa em no máximo 2 linhas + o trecho de correção.
