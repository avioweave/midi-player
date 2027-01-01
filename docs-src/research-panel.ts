/**
 * Renders `docs/piano-acoustics-research.md`'s actual content as real
 * readable HTML sections on the demo page (not a link-out) -- the
 * physics/sourcing behind the Piano family's synthesis model, fetched at
 * runtime and converted with `marked` (bundled, not a CDN script) so the
 * rendered page always matches whatever's actually in the .md file.
 */
import { marked } from 'marked';

export async function initResearchPanel(containerId: string, mdPath: string): Promise<void> {
  const container = document.getElementById(containerId);
  if (!container) return;
  try {
    const response = await fetch(mdPath);
    if (!response.ok) throw new Error(`fetch ${mdPath} failed: ${response.status}`);
    const markdown = await response.text();
    const html = await marked.parse(markdown);
    container.innerHTML = html; // trusted: our own repo's research doc, fetched same-origin, not user input
  } catch (error) {
    const fallback = document.createElement('p');
    fallback.textContent = `Could not load ${mdPath}: ${(error as Error).message}`;
    container.replaceChildren(fallback);
  }
}
