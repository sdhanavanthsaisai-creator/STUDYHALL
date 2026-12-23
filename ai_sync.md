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

- **[2026-12-23] Buffy**
  - **Changed:** `README.md`, `.gitignore`, `package.json`, `.github/workflows/health-check.yml` (new), `scripts/mp-two-tab-check.mjs` (new). Applied `supabase/apply-missing-migrations.sql` to the Supabase project `fsskictkphtpxduasylq` (`support_youpi_contributions`, `policy_acceptances`, `study_rooms`, `study_room_members` now exist). Live `/api/health` returns `ok: true`.
  - **Shared impact:** New npm script `mp:check` (needs `playwright-core`, dev-only `__nexusMp`/`__nexusWorld` handles). New dev dependency `playwright-core`. `.gitignore` now ignores `.zscripts/dev.pid`, `artifacts/`, `screenshots/`, `android/.gradle/`, `android/local.properties`.
  - **Next / Heads-up for other AI:** `support_youpi_contributions` and `policy_acceptances` are closed to the anon and authenticated roles on purpose (RLS, no policies). Do not add grants or policies to them. `study_rooms` select is open to public rooms, host and members only.
- **[2026-12-22] Buffy**
  - **Changed:** `src/lib/multiplayer.ts` (new), `src/components/nexus/world/{RemotePlayers.tsx,MultiplayerPanel.tsx}` (new), `src/components/nexus/world/{GameMode.tsx,WorldHud.tsx,VoxelCampus.tsx,voxel-player.tsx}` — live Supabase Realtime multiplayer. One shared channel per room `world-room:<roomCode>` (broadcast `self: false`, `ack: false`; presence key = local player id). Presence covers only join/leave, name, skin id and initial spawn, with a 6.5 s guard on `track()` (never called on movement). Broadcast carries `player_state` (x, y, z, rotY, anim) at max 10 Hz with a 0.02 dead-band, and `player_emote` at once. Remote players use the existing Bedrock skin avatar and lerp position / shortest-angle rotation inside `useFrame` from a mutable targets map, with canvas sprite nameplates. HUD Multiplayer panel: name, room code + Join / Create Room (default `shrine-1`), Copy Invite Link (`?room=<code>`), status dot + online count, Leave Room. Player id is per-tab (`sessionStorage`) so two tabs are two players; display name is `localStorage`. `?room=` only pre-fills and never auto-joins; the legacy `NEX-###` auto-join ignores other room codes.
  - **Shared impact:** New exports in `src/lib/multiplayer.ts`: `useMultiplayerRoom`, `MultiplayerRoomApi`, `RemotePlayer`, `RemoteTarget`, `MoveAnimState`, `ConnectionStatus`, `DEFAULT_ROOM_CODE`, `normalizeRoomCode`, `sanitizePlayerName`, `getLocalPlayerId`, `loadPlayerName`, `savePlayerName`, `loadRoomPrefill`. New optional props: `VoxelCampus` `realtime`; `WorldHud` `realtime`, `mpRoom`, `mpName`, `onMpNameChange`, `onMpJoin`, `onMpLeave`; `VoxelPlayer` `onTransformBroadcast`. No new env vars (reuses `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` via `getSupabaseClient()`). Dev-only `window.__nexusMp` handle for browser checks.
  - **Next / Heads-up for other AI:** `src/lib/nexus/world-multiplayer.ts` (legacy `NEX-###` study rooms) is unchanged. Never call presence `track()` from `useFrame`; use `broadcastTransform` for movement.

- **[2026-12-22] Buffy**
  - **Changed:** `src/components/nexus/world/{CameraRig.tsx,camera-collision.ts}` (new `camera-collision.ts`), `src/components/nexus/world/__tests__/camera-collision.test.ts` — third-person and over-the-shoulder camera collision now uses a packed-grid collider built once per world, with a cached, allocation-free march (`cachedCameraPullIn`) along the look-target ray. A wall hit pulls the camera toward the player with a 0.4 wall margin and 0.65 minimum distance, fast pull-in and slow ease-out. Camera height stays on the pitch-defined ray (never above the ideal height). Removed `pushIn` and all per-frame `new THREE.Vector3` allocations in the rig. Dev-only `__nexusCamera` handle now also exposes `pos` and `look`.
  - **Shared impact:** New exports in `camera-collision.ts`: `CAMERA_MIN_DIST`, `CAMERA_WALL_MARGIN`, `CameraCollider`, `CameraPullCache`, `buildCameraCollider`, `cameraBlockedAt`, `createCameraPullCache`, `resolveCameraPullIn`, `cachedCameraPullIn`, `easeCameraPull`. Cell queries use `floor()` block bounds and terrain solid below `ground + 1` (matches rendered voxels, unlike `isSolidAt`'s `round()`).
  - **Next / Heads-up for other AI:** `pushIn` no longer exists in `CameraRig.tsx`; use the `camera-collision.ts` helpers for camera checks. No changes to `voxel-player.tsx` or `voxel-world.ts`.

- **[2026-12-21] Buffy**
  - **Changed:** `src/components/nexus/world/{world-layout.ts,voxel-scene.tsx,voxel-world.ts,VoxelCampus.tsx}` — added `PLAZA_CHERRY` at (-7, -7), a big blossom-pink `PlazaCherryTree` mesh in the spawn plaza (sways with motion, snow caps in winter, warm studs at night), and a solid trunk footprint (y=3..5) in world generation. Checked that the listed 25 Sanctuary effects already exist in `AmbientEffects.tsx`, `RainEffects.tsx`, `voxel-scene.tsx` and `VoxelCampus.tsx`; no effect code changed.
  - **Shared impact:** New layout constant `PLAZA_CHERRY` in `world-layout.ts`; new exported `PlazaCherryTree` in `voxel-scene.tsx`. The spawn plaza now has a solid block at (-7, 3..5, -7) for collision and A*.
  - **Next / Heads-up for other AI:** Keep props off the plaza block (-7, -7); the canvas renders the tree visually, so do not also place voxel blocks there.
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
