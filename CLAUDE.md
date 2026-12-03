# CLAUDE.md

@AGENTS.md

The shared project guidance (scope, architecture, dependency rules, data conventions, coding standards, React Moveable workaround) is in `AGENTS.md`, imported above. This file adds the Claude Code workflow rules.

## Workflow rules for Claude Code

1. **Checkpoints.** Work in the checkpoints the user defines (Phase 1.5's six are all done; Phase 2 has six, planned in the approved plan). Stop at the end of each one, report, and wait for approval before the next. Do not start the next checkpoint on your own.
2. **No commits without approval.** Do not run `git commit`, `git add` for commits, or `git push` unless the user has approved that specific commit in this conversation. Approval of one commit does not cover later ones.
3. **Stay in scope.** Phase 1 and Phase 1.5 are complete and approved. Phase 2 (animation) follows the plan the user approved, one checkpoint at a time: Checkpoint 1 (data model, schema v2) is complete and approved, Checkpoint 2 (the animation engine) is complete and approved, and Checkpoints 3 to 6 have not been started. Do not start the next checkpoint, and do not start CSS/GSAP export, advanced presets, a custom Bézier editor, AI or backend work. Make only the changes the user asks for. If a request would add out-of-scope features, say so and ask.
4. **Don't change working domain logic** unless a real bug is found. If you change it, say what the bug was and why the change is needed.
5. **Use the commands.** UI code calls `src/state/editorCommands.ts`. It must not duplicate state logic or write to the stores directly.
6. **Report real results.** Paste or summarise actual test, lint and build output. Never state a result that wasn't run.
7. **Explain decisions.** The user is learning. When you make an architectural choice, say why in the report.
8. **Dependencies.** Check versions and peer dependencies before installing. Ask before forcing an install or ignoring a peer conflict. Change dependencies only with npm 10 under Node 22 (`npx --yes -p node@22 -p npm@10 npm install ...`) and run `npm run verify:clean-install`: npm 11 rewrites the lockfile in a way CI rejects (`AGENTS.md` §10).
9. **Throwaway code.** Experiments and spikes are temporary. Put them in a `spikes/` folder and remove them only at the checkpoint the user specifies. (The Moveable spike was removed in Checkpoint 3.)
10. **Browser checks.** For `src/ui/` changes, run `npm run verify:browser` from PowerShell and report the real result. Browser tests found real bugs that unit tests could not (for example handles drawn at the wrong position).
11. **Docs.** Update `README.md` and the files in `docs/` when behaviour, data or architecture changes. List new limitations and debt in `docs/ROADMAP.md`.
