/**
 * Generic per-GM-family research page controller.
 *
 * Each of the 16 `docs/families/<slug>.html` pages sets
 * `window.__GM_FAMILY_SLUG` inline (a plain string, e.g. `'guitar'`)
 * before loading this bundle, so one compiled script drives all 16
 * pages instead of duplicating this logic 16 times. The page:
 *  - looks up the real `GmFamily` + its 8 `GmInstrumentCatalogEntry`
 *    rows from `buildGmInstrumentCatalog()` (the same live registry the
 *    master instrument-index page uses, so family membership and
 *    voice-model status can never drift between the two pages),
 *  - renders that 8-row program table into `#family-program-table`,
 *  - fetches and renders `./<slug>.md` (this family's real research
 *    notes) into `#family-research-panel` via `initResearchPanel()`,
 *  - and wires "previous family" / "next family" / "back to index"
 *    navigation links using the family list's own ordering.
 */
import { buildGmInstrumentCatalog, GM_FAMILIES, type GmFamily } from '../../src/gm-instrument-catalog.ts';
import { initResearchPanel } from '../research-panel.ts';
import { initTuningDemo } from '../tuning-demo.ts';
import { initPianoFamilyDemo } from './piano.ts';
import { initPianoFamilyCharts } from './piano-charts.ts';

declare global {
  interface Window {
    __GM_FAMILY_SLUG?: string;
  }
}

function escapeHtml(text: string): string {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function renderProgramTable(family: GmFamily): void {
  const container = document.getElementById('family-program-table');
  if (!container) return;
  const rows = buildGmInstrumentCatalog().filter((e) => e.family.id === family.id);
  // Safe: every interpolated value below is either a number we computed
  // or a GM program name from this package's own fixed table
  // (`GENERAL_MIDI_PROGRAM_NAMES`), never user input.
  const tableRows = rows
    .map(
      (entry) => `
      <tr>
        <td>${entry.program}</td>
        <td>${escapeHtml(entry.name)}</td>
        <td>${entry.hasVoiceModel ? `✅ Real model (“${escapeHtml(entry.voiceModelName ?? '')}”)` : '— Flat oscillator fallback'}</td>
      </tr>`
    )
    .join('');
  container.innerHTML = `
    <table>
      <thead><tr><th>Program</th><th>Name</th><th>Voice model status</th></tr></thead>
      <tbody>${tableRows}</tbody>
    </table>`;
}

function wireFamilyNav(family: GmFamily): void {
  const nav = document.getElementById('family-nav');
  if (!nav) return;
  const sorted = [...GM_FAMILIES].sort((a, b) => a.id - b.id);
  const currentIndex = sorted.findIndex((f) => f.id === family.id);
  const prev = sorted[(currentIndex - 1 + sorted.length) % sorted.length];
  const next = sorted[(currentIndex + 1) % sorted.length];
  nav.innerHTML = `
    <a href="../instruments.html">&larr; All 128 instruments</a>
    <span class="nav-sep">·</span>
    <a href="./${prev.slug}.html">&larr; ${escapeHtml(prev.name)}</a>
    <span class="nav-sep">·</span>
    <a href="./${next.slug}.html">${escapeHtml(next.name)} &rarr;</a>`;
}

function init(): void {
  const slug = window.__GM_FAMILY_SLUG;
  const family = GM_FAMILIES.find((f) => f.slug === slug);
  const heading = document.getElementById('family-heading');
  if (!family) {
    if (heading) heading.textContent = `Unknown family slug: ${slug ?? '(none set)'}`;
    return;
  }
  if (heading) {
    heading.textContent = `${family.name} family (GM programs ${family.programRange[0]}-${family.programRange[1]})`;
  }
  renderProgramTable(family);
  wireFamilyNav(family);
  void initResearchPanel('family-research-panel', `./${family.slug}.md`);

  // Piano is the only family with its own rich interactive demo content
  // today (isolated effects, full-piece A/B, acoustic charts, the
  // player-level tuning-fault A/B demo, and the full piano-acoustics
  // research doc) -- see docs-src/families/piano.ts and piano-charts.ts.
  // This keeps the other 15 family pages on the exact same generic
  // bundle/template; only docs/families/piano.html provides the extra
  // DOM elements these initializers look for.
  if (family.slug === 'piano') {
    initPianoFamilyDemo();
    initPianoFamilyCharts();
    initTuningDemo(() => null);
    void initResearchPanel('piano-acoustics-research-panel', '../piano-acoustics-research.md');
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
