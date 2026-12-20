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
| *(empty)* | — | — | — | — |

## Shared Contracts & Fragile Areas
*(Optional: list files that require extra care before editing, e.g., database schemas, auth config, `.env.example`, package manifests, global styles.)*
- None specified yet.

## Blocked / Conflicts
If you need to edit a file locked by another agent, or spotted a conflict, stop and write a note here for the user or other agent.
- *(none)*

## Handoff Log (Newest First)
Leave brief, clear notes for the other agent whenever you finish a task.

- **[YYYY-MM-DD HH:MM] [Agent Name]**
  - **Changed:** *(files/modules touched)*
  - **Shared impact:** *(new/changed types, APIs, routes, props, env vars, or "None")*
  - **Next / Heads-up for other AI:** *(anything the other agent should know or do next)*
