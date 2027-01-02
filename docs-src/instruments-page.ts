/**
 * Master "all 128 General MIDI instruments" index page controller
 * (`docs/instruments.html`). Renders one row per GM program (0-127),
 * grouped under its family's header row, straight from
 * `buildGmInstrumentCatalog()` — the same live data the 16 per-family
 * pages (`family-page.ts`) use — so this table can never show a program
 * count, family grouping, or voice-model status that disagrees with the
 * real registry in `src/instrument-family-voices.ts`.
 */
import { buildGmInstrumentCatalog, GM_FAMILIES } from '../src/gm-instrument-catalog.ts';

function escapeHtml(text: string): string {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function renderIndexTable(): void {
  const container = document.getElementById('gm-instrument-table');
  if (!container) return;
  const catalog = buildGmInstrumentCatalog();

  const rowsHtml = GM_FAMILIES.map((family) => {
    const entries = catalog.filter((e) => e.family.id === family.id);
    const familyHeaderRow = `
      <tr class="family-header-row">
        <td colspan="4">
          <strong>${family.id + 1}. ${escapeHtml(family.name)}</strong>
          (programs ${family.programRange[0]}-${family.programRange[1]})
          <span class="family-tag">family ${family.id + 1} of 16</span>
          &mdash; <a href="./families/${family.slug}.html">research page &rarr;</a>
        </td>
      </tr>`;
    // Safe: `entry.name` comes from this package's own fixed
    // GENERAL_MIDI_PROGRAM_NAMES table and `family.name`/`family.slug`
    // from the fixed GM_FAMILIES constant — neither is user input —
    // but both are still escaped below out of caution.
    const programRows = entries
      .map(
        (entry) => `
        <tr>
          <td>${entry.program}</td>
          <td>${escapeHtml(entry.name)}</td>
          <td><a href="./families/${family.slug}.html">${escapeHtml(family.name)}</a></td>
          <td>${entry.hasVoiceModel ? '✅ Real model' : '— Flat oscillator fallback'}</td>
        </tr>`
      )
      .join('');
    return familyHeaderRow + programRows;
  }).join('');

  container.innerHTML = `
    <table>
      <thead><tr><th>Program</th><th>Name</th><th>Family</th><th>Voice model status</th></tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table>`;
}

function init(): void {
  renderIndexTable();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
