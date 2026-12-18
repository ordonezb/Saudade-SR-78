import { createFileRoute } from "@tanstack/react-router";

import { DrumMachine } from "@/components/drum/DrumMachine";
import { APP_NAME } from "@/lib/drum/brand";

const TITLE = `${APP_NAME} — Vintage Drum Machine`;
const DESCRIPTION =
  "A vintage analog-style drum machine in your browser for bossa nova, folk and lo-fi grooves, with swing, accents and WAV / MIDI export for GarageBand.";

// The home route ships no og:image, so serve-time hosting can inject the
// project's social preview (explicit og:image or latest screenshot).
export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  return <DrumMachine />;
}
