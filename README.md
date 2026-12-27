# Miriam 360 · Lojas & Pessoas (v50)

Reconstrução da Miriam 360 (base funcional V43.3) com design inspirado no One UI 8, a funcionar em três plataformas a partir do mesmo código:

| Plataforma | Tecnologia | Onde fica |
|---|---|---|
| Web | HTML + JavaScript (sem compilação) | GitHub Pages |
| Windows | Tauri 2 (instalador `.exe` / `.msi`) | GitHub Actions → Artifacts / Releases |
| Android | Capacitor 7 (`.apk`) | GitHub Actions → Artifacts / Releases |

O servidor é um projeto Supabase próprio (Auth + base de dados + uma Edge Function).

## Módulos

- **Horários:** Horário Lojas (mapa de turnos fixos, horários por pessoa, folha de ponto e eventos com até 5 pessoas por dia) e Horário ao Colaborador (gerado automaticamente, com PDF).
- **Faturação:** faturação diária por loja, Acumulado Mensal e Vendas Totais (PDF e CSV).
- **Vencimentos:** por colaborador (valor ao dia ou base fixa, com 2% de comissão sobre o faturado) e totais do mês.
- **Processos RH:** Colaboradores, Mapa de Férias, Contratos, Recrutamento e Pedidos de Trocas.
- **Backoffice** (só administradores): contas e perfis, lojas, menus e cópia de segurança.

## Segurança e fiabilidade

- Todos os dados ficam num esquema privado (`miriam`). O acesso faz-se apenas através de funções no servidor que validam o perfil.
- **Perfis** (validados no servidor):
  - Administrador: tudo, incluindo o Backoffice.
  - Administrador de RH: tudo exceto o Backoffice.
  - Gestor de RH: operação + Mapa de Férias, Recrutamento e Pedidos.
  - Operador: operação (horários, faturação, colaboradores). No Mapa de Férias vê os registos e só cria pedidos novos («Planeado»); não altera, aprova nem elimina.
- **Férias aprovadas:** o servidor recusa trabalho atribuído nesses dias, em qualquer loja, turno ou evento.
- **Modo offline:** os dados operacionais ficam no dispositivo (IndexedDB) e são enviados quando há ligação, com controlo de revisões e resolução de conflitos.
- Os dados de RH nunca ficam guardados no dispositivo.
- **Primeira conta:** a primeira conta criada no ecrã inicial torna-se administradora. As seguintes são criadas no Backoffice.

## Instalação do servidor (uma vez)

1. Criar um projeto Supabase.
2. Executar por ordem os ficheiros de `supabase/migrations/` (001, 002, …) no editor SQL.
3. Publicar a função `supabase/functions/miriam-admin` com **Verify JWT desligado** (a função valida o administrador sozinha).
4. Preencher `www/js/config.js` com o URL do projeto e a chave publicável (*publishable key*).
5. Abrir a app e criar a conta de administrador no ecrã «Primeira configuração».

## Publicação

- **Web:** cada `push` para `main` publica `www/` no GitHub Pages (Settings → Pages → Source: *GitHub Actions*).
- **Apps:** cada `push` gera o instalador Windows e o APK Android, que ficam em Actions → execução → Artifacts.
- **Release:** uma etiqueta `vX.Y.Z` cria uma Release com os ficheiros:

```powershell
git tag v50.0.0
git push origin v50.0.0
```

O APK é uma compilação *debug*, instalável diretamente no telemóvel (é preciso autorizar «fontes desconhecidas»). A Play Store exigiria outro tipo de compilação.

**Chave fixa do Android:** o segredo `ANDROID_KEYSTORE` (Settings → Secrets and variables → Actions) guarda a chave que assina o APK, em base64 (PKCS#12, alias e palavra-passe `miriam360`). Com a mesma chave, cada versão instala-se por cima da anterior. Sem o segredo, a compilação avisa e usa uma chave temporária. Guarda uma cópia num gestor de palavras-passe: se a chave se perder ou mudar, é preciso desinstalar a app uma vez em cada aparelho.

## Manutenção automática (plano gratuito do Supabase)

| Tarefa | Quando | Ficheiro |
|---|---|---|
| Manter o servidor ativo (o Supabase suspende projetos gratuitos ao fim de 7 dias sem uso) | A cada 3 dias | `.github/workflows/keepalive.yml` |
| Cópia de segurança encriptada de todos os dados (incluindo RH) | Segundas-feiras, 03:00 UTC | `.github/workflows/backup.yml` |
| Verificação automática de integridade e testes | Em cada push / PR | `.github/workflows/check.yml` |

A cópia precisa de dois segredos em **Settings → Secrets and variables → Actions**: `SUPABASE_SECRET_KEY` (chave secreta do Supabase) e `BACKUP_PASSWORD` (palavra-passe longa, guardada num gestor de palavras-passe). Cada cópia fica 90 dias em **Actions → Cópia de segurança → execução → Artifacts**.

> O GitHub desliga as tarefas agendadas de repositórios públicos sem alterações durante 60 dias (e avisa por email antes). Se isso acontecer, basta reativá-las em **Actions**.

### Abrir e restaurar uma cópia de segurança

1. Descarregar o artefacto e extrair o ficheiro `Miriam360-backup-AAAA-MM-DD.json.enc`.
2. Desencriptar localmente (no PowerShell, o `openssl` vem com o Git para Windows):

```powershell
& "$env:LOCALAPPDATA\Programs\Git\usr\bin\openssl.exe" enc -d -aes-256-cbc -pbkdf2 -iter 300000 -in Miriam360-backup-AAAA-MM-DD.json.enc -out Miriam360-backup.json
```

3. Validar (pré-visualização segura) e, se necessário, restaurar via `miriam_backup_restore` (migração `005`):

```bash
node tools/restaurar-backup.mjs Miriam360-backup.json
SUPABASE_SECRET_KEY=... node tools/restaurar-backup.mjs Miriam360-backup.json --apply
```

4. Apaga o ficheiro `Miriam360-backup.json` assim que terminares (contém dados pessoais).

## Desenvolvimento local (Antigravity)

```bash
npm run dev    # servidor local em memória (http://localhost:5360)
npm run check  # valida sintaxe JS, versões (5 ficheiros) e sw.js SHELL
npm test       # testes unitários da lógica de negócio e documentos PDF
```

As regras e skills do projeto estão em `AGENTS.md` e `.agents/skills/`.

## Estrutura

```
www/                 aplicação (web, Windows e Android usam a mesma)
  js/core/           cliente Supabase, sincronização, IndexedDB, utilitários
  js/domain/         regras de negócio, lojas, catálogo, documentos PDF
  js/ui/             estrutura One UI, ícones, componentes
  js/views/          ecrãs
supabase/            base de dados (migrações 001–005) e função de gestão de contas
src-tauri/           aplicação Windows
android-overrides/   ponte de impressão PDF e partilha WhatsApp para Android
tools/               servidor de testes, assinatura APK e restauro de backups
tests/               testes unitários (Node nativo)
.agents/skills/      skills Antigravity da Miriam 360
.github/workflows/   publicação, verificação e manutenção automática
```
