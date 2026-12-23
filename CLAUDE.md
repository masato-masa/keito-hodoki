# けいとほどき（keito-hodoki） + Claude Code Game Studios

このリポジトリはゲーム本体に [Claude Code Game Studios](https://github.com/Donchitos/Claude-Code-Game-Studios) 1.3.0 を直接入れてある（2026-12-23、じしゃくにゃんと同じ版）。**ゲームの決まり（先頭の節）が Game Studios の一般論より優先**。

## このゲームの決まり

毛糸玉をドラッグして、毛糸がどれもまじわらないようにほどくパズル（プラナリティ系・全 40 面・8 ワールド）。規則は `src/logic.ts`・`src/geom.ts`、仕様・検証は README.md。全アプリ共通の進め方は Vault の CLAUDE.md。

- 2026-12-23 ユーザー指定: 動かしている間は玉が指についてくるだけで、指を離したところに置く。クリアの判定は置いたときだけ（途中でほどけてもクリアにしない）。
- ヘッダー・シート・ホームは shared-ui（`src/styles/shared/`・`src/ui/shared/` は生成物。直接編集しない）。
- 面・規則を変えたら `npm test`。保存キーの接頭辞は `keito:`。公開は `npm run deploy`（gh-pages）。ゲーム棚（all-game）にも写す（`scripts/games.txt`）。
- 絵は ChatGPT 製（`assets-src/` のマゼンタ地のシート、git 管理外）→ `node scripts/slice-art.mjs` → `public/art/*.webp`。コードで描いた絵を本番に使わない（毛糸の線・まじわりの印・しかけの小さな記号だけはコード）。音はにゃんどくの録音と BGM（`src/assets/`）。 アイコンは `npm run icons`（子猫の絵から作る）。
- ゲームは必ず `?mute` を付けて開く。

---

# Claude Code Game Studios -- Game Studio Agent Architecture

Indie game development managed through 49 coordinated Claude Code subagents.
Each agent owns a specific domain, enforcing separation of concerns and quality.

## Technology Stack

- **Engine**: Web (Vite 7.3.8; ライブラリなし — DOM + SVG)
- **Language**: TypeScript
- **Version Control**: Git with trunk-based development
- **Build System**: Vite — `npm run build`（このリポジトリのスクリプト。1 ファイル版はない）
- **Asset Pipeline**: ChatGPT 製の透明 PNG（`assets-src/`、git 管理外）→ `npm run art`（`scripts/slice-art.mjs`）→ `public/art/*.webp`

> **Note**: Engine-specialist agents exist for Godot, Unity, and Unreal with
> dedicated sub-specialists. Use the set matching your engine.

## Project Structure

@.claude/docs/directory-structure.md

## Engine Version Reference

@docs/engine-reference/web/VERSION.md


## Technical Preferences

`project.yaml` at the repo root is the primary config store — engine, specialists,
naming, platform, performance, modes. Skills resolve it via `resolve_config`
(see `.claude/docs/config-resolution.md`).

`.claude/docs/technical-preferences.md` is the **legacy fallback**, read on demand
when a key is absent from `project.yaml`. It is not imported here: before
`/setup-engine` runs it is almost entirely `[TO BE CONFIGURED]` placeholders, and
after it runs `project.yaml` holds the real values.

## Coordination Rules

@.claude/docs/coordination-rules.md

## Collaboration Protocol

**User-driven collaboration, not autonomous execution.**
Every task follows: **Question -> Options -> Decision -> Draft -> Approval**

- Agents MUST ask "May I write this to [filepath]?" before using Write/Edit tools
  (exempt: `active.md` appends, agent memory, a subagent's new file at the path
  its orchestrating skill named; see `.claude/rules/agent-memory.md`)
- Agents MUST show drafts or summaries before requesting approval
- Multi-file changes require explicit approval for the full changeset
- No commits without user instruction
- A skipped or dismissed question is not an answer: act on nothing, re-ask in
  plain text and wait
- Started outside this file's folder? Warn first: hooks, deny rules and the
  ask-first mode load only when Claude Code starts here

See `docs/COLLABORATIVE-DESIGN-PRINCIPLE.md` for full protocol and examples.

> **First session?** Say "make me a game" (`/prototype`), or run `/start` to begin
> the guided onboarding flow.

## Coding Standards

@.claude/docs/coding-standards.md

## Context Management

Read `.claude/docs/context-management.md` on demand — it is a reference, not
session context. Two of its conventions are load-bearing and cited by name
elsewhere in the repo, so they are restated here rather than lost:

- **`production/session-state/active.md` is the session checkpoint.** The file is
  the memory, not the conversation. Read it first after any compaction, crash, or
  `/clear`.
- **Helpers in `.claude/scripts/` emit observations, never verdicts.** A script
  that scores or judges will eventually contradict a mode or override it cannot
  see. (Cited by `artifact-check.sh` and `adr-dep-graph.sh`.)
