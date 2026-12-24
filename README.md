# Abyss Live

Aplicativo desktop (Windows) para transmissão direta de jogos e áudio entre amigos via **P2P (WebRTC)**, com salas persistentes em **Supabase**, captura de áudio isolada por janela e atualização automática via **GitHub Releases**.

**Versão atual:** `v1.4.0`

---

## Principais Recursos

* **Interface Unificada:** sistema de salas P2P/Supabase integrado ao cabeçalho e ao painel **Settings** do Electron em uma única janela.
* **Tema Dark Slime Green:** visual escuro padronizado com destaque em `#2e6f2b` (hover `#3b8c37` / borda `#4d9e48`).
* **3 Lobbies Fixos:** acesso direto a **Lobby 1**, **Lobby 2** e **Lobby 3** com contagem de participantes online em tempo real (sem criação avulsa de salas).
* **Qualidade de Vídeo Padronizada:** transmissão travada no preset único **`720p · 60 fps · 20 Mbps`** (interface e WebRTC sincronizados).
* **Áudio Isolado por Janela:** captura exclusiva do áudio da janela selecionada via `loopback-capture` (WASAPI Process Loopback), sem conflitos com microfone ou dispositivo padrão do sistema.
* **Painel Settings:**
  * **Start with Windows** (iniciar com o sistema)
  * **Minimize to Tray** (minimizar para a bandeja do sistema)
  * **Check for Updates** e exibição da versão atual via `electronAPI.getAppVersion()`
* **Auto-Update Integrado:** atualização automática usando `electron-updater` conectada ao GitHub Releases (`latest.yml`).
* **Controles de Visualização:** controle de volume/mudo, **PiP** (Picture-in-Picture) e **Tela cheia**.

---

## Stack Tecnológica

* **Desktop:** Electron (`electron/main.js`, `electron/preload.cjs`), `electron-builder`, `electron-updater`
* **Front-end:** React, TypeScript, Vite, Tailwind CSS
* **Transmissão & Salas:** WebRTC (P2P), Supabase (presença e sinalização), WASAPI Process Loopback (`loopback-capture`)
* **Repositório & Releases:** GitHub (`muriloluck/abyss-live`)

---

## Instalação (Usuários)

1. Acesse a aba **Releases** do repositório `muriloluck/abyss-live`.
2. Baixe e execute o instalador **`Abyss-Live-Setup-1.4.0.exe`**.
3. Para atualizações futuras, clique em **Check Update** no topo direito do aplicativo (ou dentro de **Settings**).

---

## Desenvolvimento e Build (Windows / PowerShell)

```powershell
# Instalar dependências
npm.cmd install

# Rodar apenas o front-end em modo desenvolvimento (Vite)
npm.cmd run dev

# Gerar build de produção (React/Vite) + instalador Windows (.exe e latest.yml)
npm.cmd run build
npm.cmd run electron:build
