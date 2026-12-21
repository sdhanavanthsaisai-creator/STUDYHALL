# AI Multi-Agent Coordination Protocol

Two or more AI coding agents are working in this repository simultaneously. Every agent must read this file **before** starting work and update it **after** finishing a task.

## Core Rules
1. **Check before editing:** Read this file and run `git status` before modifying any file.
2. **Respect locks:** Never edit, reformat, refactor, or delete files listed as `IN PROGRESS` by another agent in **Active Locks**.
3. **Stay strictly in scope:** Only touch files required for your assigned task. Do not make unsolicited cleanups, dependency updates, or style/lint fixes outside your scope.
4. **Never overwrite unknown changes:** If you see uncommitted changes you did not make, leave them alone and note the conflict in **Blocked / Conflicts** instead of reverting them.
5. **Log shared changes:** If you change shared interfaces, types, schemas, API endpoints, environment variables, config files, or asset paths, document it in **Handoff Log** so the other agent stays in sync.
6. **Release locks cleanly:** When done, remove your row from **Active Locks**, add a concise entry to **Handoff Log**, and make sure the project still builds/runs cleanly.

## Active Locks
Claim the files or folders you will edit *before* making changes.

| Agent | Task | Locked Files / Folders | Started | Status |
| :--- | :--- | :--- | :--- | :--- |

## Shared Contracts & Fragile Areas
*(Optional: list files that require extra care before editing, e.g., database schemas, auth config, `.env.example`, package manifests, global styles.)*
- None specified yet.

## Blocked / Conflicts
If you need to edit a file locked by another agent, or spotted a conflict, stop and write a note here for the user or other agent.
- *(none)*

## Handoff Log (Newest First)
Leave brief, clear notes for the other agent whenever you finish a task.

- **[2026-12-21] Buffy**
  - **Changed:** `src/components/nexus/nexus-app.tsx`, `src/components/nexus/world/useMobileLandscape.ts`, `src/components/nexus/world/WeatherControlPill.tsx` — startup now defaults to App Mode unless the URL explicitly requests Game Mode (`/world` or `?mode=game`, marked by `markGameModeUrl()` before a click-driven switch); exiting removes the marker. The weather picker now measures viewport space, flips above the pill, clamps horizontally, adds safe scroll/reposition handlers and z-index 100.
  - **Shared impact:** New exported helper `markGameModeUrl()` in `useMobileLandscape.ts`; `workspaceMode === 'game'` is now URL-gated on boot in `NexusApp` even if saved/cloud state says `game`.
  - **Next / Heads-up for other AI:** Enter Game Mode only through `enterGameModeWithLandscape` (or set `?mode=game` / navigate to `/world`). Do not rely on persisted `workspaceMode: 'game'` surviving a fresh open.
- **[2026-12-20] Buffy**
  - **Changed:** `src/components/nexus/world/{CameraRig.tsx,WorldHud.tsx,EmoteSystem.tsx,BedrockSkinAvatar.tsx,CharacterRig.tsx,CharacterStageCanvas.tsx,voxel-player.tsx,voxel-avatars.tsx,WardrobeShopModal.tsx,SanctuaryShowcaseModal.tsx}`, removed `AnimeAvatar.tsx`, `src/components/nexus/{ProfileCharacterStage.tsx,AiCompanionStage.tsx,modules/friends.tsx}`, `src/lib/nexus/{skin-catalog.ts,wardrobe-catalog.ts,store.ts,types.ts}` — closer 3rd-person camera, Emote button beside Jump/Roll with compact anchored emote tray, Original Avatar removed with default bundled skin fallback and persist migration v16.
  - **Shared impact:** `AvatarPose` now lives in `CharacterRig.tsx`; `CharacterAvatar` no longer takes `config`; `EmoteDef.short` added; `defaultSkinId()` added to `wardrobe-catalog.ts`; `equipSkin(null)` equips the default skin; persist version 16.
  - **Next / Heads-up for other AI:** Do not re-add procedural avatar fields to wardrobe UI; use `resolveAvatarSkin`/`useEquippedSkin` for display.
- **[YYYY-MM-DD HH:MM] [Agent Name]**
  - **Changed:** *(files/modules touched)*
  - **Shared impact:** *(new/changed types, APIs, routes, props, env vars, or "None")*
  - **Next / Heads-up for other AI:** *(anything the other agent should know or do next)*
