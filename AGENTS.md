<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Architecture

- Built-in sounds are synthesized with the Web Audio API in `src/lib/drum/` (the app ships no audio files; `sounds.ts` is the catalogue, `voices.ts` the synthesis): live playback and the offline WAV render must go through the same `buildChain` / `scheduleStep` / `createDrone` code, so an export always sounds like the machine.
- User-uploaded samples keep their file bytes in IndexedDB (`samples.ts`), never `localStorage`, and are played through the same `triggerVoice` path as built-in sounds so track controls and export apply to them.
- Timing comes from the audio clock with a lookahead scheduler (`engine.ts`); never trigger notes from timers or React state.
- Pure rhythm rules (tempo, swing, meters, MIDI, storage) stay free of React and are covered by `src/test/drum.test.ts`.
- Patterns and settings persist in `localStorage` at the user's request; read it only in effects (SSR).
