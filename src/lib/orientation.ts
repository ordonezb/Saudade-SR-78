/**
 * Asks the browser to hold the screen in landscape. Most phones only allow this in
 * fullscreen and iOS Safari not at all, so every step may fail quietly; the rotate
 * overlay covers those cases.
 */
export async function lockLandscape(goFullscreen: boolean): Promise<void> {
  try {
    if (goFullscreen && !document.fullscreenElement) {
      await document.documentElement.requestFullscreen();
    }
  } catch {
    // fullscreen refused or unsupported
  }
  try {
    const orientation = screen.orientation as ScreenOrientation & {
      lock?: (orientation: string) => Promise<void>;
    };
    await orientation.lock?.("landscape");
  } catch {
    // orientation lock refused or unsupported
  }
}
