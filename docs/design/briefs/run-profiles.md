# Composer and Settings · Run profiles — proposed 2026-12-22

1. **Surface** — PD-CONFIG-020, REQ-SHELL-023: existing Workspace composer and Settings › Models / Personas. No navigation change.
2. **Journey** — Pick for a new session, send, inspect its fixed name. Edit a copy in Settings, choose where it applies, return to a new session. A refusal retains the choice.
3. **Content** — Name before revision; Standard means no overlay, inherited default names the resolved choice. Scope and source accompany values. No credential fields.
4. **States** — Composer: loading hides the picker, empty offers Standard, ready offers names, active shows the captured name, refused keeps the draft; the persona, model, reasoning and strategy chips name the profile's values, and read “Reading the run profile…” or the refusal's reason, disabled, while there are none to name. Settings: loading waits, empty offers create/import, ready edits, stale refuses overwrite of that profile, each reasoning field tells “As configured (…)” from “Provider default”, deletion requires confirmation.
5. **Interaction** — Explicit selection wins once. A chip changed under a profile is for the next run alone; choosing another profile drops it. Global and workspace defaults are separate. Never infer consent from import. Delete resets affected references to Standard.
6. **Copy** — “Run profile”, “Standard”, “Use global default”, “Save profile”, “Delete profile”. State the fallback in the confirmation.
7. **Access** — Named selects, native arrows, keyboard buttons, visible focus, alert for failure; return focus to the list after removal.
8. **Composition** — §7 Workspace and Settings reference: align compact controls with the existing chip strip; settings uses ruled sections on the view ground, label then field, muted secondary text, Space Grotesk, existing control gaps. At narrow widths wrap actions before truncating values. Retain the parent containment contracts.
9. **Components** — Design-system Select, Input, Button and existing assignment editors; shared confirmation.
10. **Open** — Measure long names at minimum width; no new tab or screen.
11. **Evidence** — app:drive empty, selected, running, deleted and refused at minimum and normal width. Must move: two distinct profile choices produce distinct audit names. Must hold: zero clipped actions, zero extra stops on Standard-only starts, unchanged navigation.
