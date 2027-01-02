/**
 * Static-from-real-data SVG charts for the Piano family's acoustic model.
 * Every number plotted here comes from this package's real exported
 * functions/constants (`stretchedPartialFrequencyHz`, `getPianoRegisterProfile`,
 * `velocityToBrightness`) -- not illustrative mockups -- so the charts stay
 * correct if those coefficients ever change.
 */
import {
  getPianoRegisterProfile,
  stretchedPartialFrequencyHz,
  velocityToBrightness,
  HAMMER_CUTOFF_MIN_HZ,
  HAMMER_CUTOFF_MAX_HZ,
} from '../../src/index.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  return el;
}

/**
 * Inharmonicity chart: for bass/mid/treble registers, plots each
 * partial's stretched frequency (from `stretchedPartialFrequencyHz()`,
 * the real `f_n = n*f0*sqrt(1+B*n^2)` formula this package's voice uses)
 * against the ideal harmonic series (n*f0), as percent deviation per
 * partial number -- this is literally what makes a real piano not sound
 * like a clean harmonic stack.
 */
export function renderInharmonicityChart(container: HTMLElement): void {
  const width = 640;
  const height = 280;
  const margin = { top: 20, right: 200, bottom: 36, left: 56 };
  const plotW = width - margin.left - margin.right;
  const plotH = height - margin.top - margin.bottom;

  const fundamentalHz = 110; // representative A2-ish reference pitch
  const maxPartial = 12;
  const registers: { label: string; note: number; color: string }[] = [
    { label: 'Bass (note 33)', note: 33, color: '#ff6b6b' },
    { label: 'Mid (note 60)', note: 60, color: '#ffd93d' },
    { label: 'Treble (note 96)', note: 96, color: '#6bcBef' },
  ];

  let maxDeviationPercent = 0;
  const series = registers.map((register) => {
    const profile = getPianoRegisterProfile(register.note);
    const points: { n: number; deviationPercent: number }[] = [];
    for (let n = 1; n <= maxPartial; n += 1) {
      const idealHz = n * fundamentalHz;
      const stretchedHz = stretchedPartialFrequencyHz(fundamentalHz, n, profile.inharmonicityCoefficient);
      const deviationPercent = ((stretchedHz - idealHz) / idealHz) * 100;
      points.push({ n, deviationPercent });
      maxDeviationPercent = Math.max(maxDeviationPercent, deviationPercent);
    }
    return { ...register, profile, points };
  });

  const svg = svgEl('svg', { width, height, viewBox: `0 0 ${width} ${height}`, role: 'img' });
  svg.setAttribute('aria-label', 'Stretched piano partials vs. ideal harmonic series, by register');

  const x = (n: number) => margin.left + ((n - 1) / (maxPartial - 1)) * plotW;
  const y = (deviationPercent: number) => margin.top + plotH - (deviationPercent / (maxDeviationPercent * 1.1)) * plotH;

  // Axes
  svg.appendChild(svgEl('line', { x1: margin.left, y1: margin.top, x2: margin.left, y2: margin.top + plotH, stroke: '#555' }));
  svg.appendChild(svgEl('line', { x1: margin.left, y1: margin.top + plotH, x2: margin.left + plotW, y2: margin.top + plotH, stroke: '#555' }));

  // Zero-deviation reference line (the ideal harmonic series)
  svg.appendChild(
    svgEl('line', { x1: margin.left, y1: y(0), x2: margin.left + plotW, y2: y(0), stroke: '#888', 'stroke-dasharray': '4,3' })
  );
  const zeroLabel = svgEl('text', { x: margin.left + plotW + 6, y: y(0) + 4, fill: '#888', 'font-size': 11 });
  zeroLabel.textContent = 'ideal (0%)';
  svg.appendChild(zeroLabel);

  for (const { label, points, color } of series) {
    const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${x(p.n).toFixed(1)} ${y(p.deviationPercent).toFixed(1)}`).join(' ');
    svg.appendChild(svgEl('path', { d: path, fill: 'none', stroke: color, 'stroke-width': 2 }));
    for (const p of points) {
      svg.appendChild(svgEl('circle', { cx: x(p.n), cy: y(p.deviationPercent), r: 2.5, fill: color }));
    }
  }

  // Legend
  series.forEach(({ label, color, profile }, i) => {
    const ly = margin.top + i * 20;
    svg.appendChild(svgEl('rect', { x: margin.left + plotW + 10, y: ly - 9, width: 10, height: 10, fill: color }));
    const text = svgEl('text', { x: margin.left + plotW + 24, y: ly, fill: '#ccc', 'font-size': 11 });
    text.textContent = `${label} (B=${profile.inharmonicityCoefficient})`;
    svg.appendChild(text);
  });

  // Axis labels
  const xLabel = svgEl('text', { x: margin.left + plotW / 2, y: height - 6, fill: '#aaa', 'font-size': 12, 'text-anchor': 'middle' });
  xLabel.textContent = 'Partial number (n)';
  svg.appendChild(xLabel);
  const yLabel = svgEl('text', {
    x: 14,
    y: margin.top + plotH / 2,
    fill: '#aaa',
    'font-size': 12,
    'text-anchor': 'middle',
    transform: `rotate(-90 14 ${margin.top + plotH / 2})`,
  });
  yLabel.textContent = '% sharp of ideal n*f0';
  svg.appendChild(yLabel);

  container.replaceChildren(svg);
}

/**
 * Velocity/brightness chart: plots `velocityToBrightness()` itself, plus
 * the resulting relative upper-partial gain (the same
 * `0.4 + 0.6*brightness` weighting `schedulePianoVoice()` actually
 * applies to non-fundamental partials) across the 0-127 velocity range.
 */
export function renderVelocityRolloffChart(container: HTMLElement): void {
  const width = 640;
  const height = 260;
  const margin = { top: 20, right: 170, bottom: 36, left: 56 };
  const plotW = width - margin.left - margin.right;
  const plotH = height - margin.top - margin.bottom;

  const velocities = Array.from({ length: 128 }, (_, v) => v);
  const brightness = velocities.map((v) => velocityToBrightness(v));
  const upperPartialWeight = brightness.map((b) => 0.4 + 0.6 * b); // same formula as schedulePianoVoice()

  const svg = svgEl('svg', { width, height, viewBox: `0 0 ${width} ${height}`, role: 'img' });
  svg.setAttribute('aria-label', 'Velocity-driven brightness and upper-partial gain weighting');

  const x = (v: number) => margin.left + (v / 127) * plotW;
  const y = (value: number) => margin.top + plotH - value * plotH;

  svg.appendChild(svgEl('line', { x1: margin.left, y1: margin.top, x2: margin.left, y2: margin.top + plotH, stroke: '#555' }));
  svg.appendChild(svgEl('line', { x1: margin.left, y1: margin.top + plotH, x2: margin.left + plotW, y2: margin.top + plotH, stroke: '#555' }));

  const brightnessPath = velocities.map((v, i) => `${i === 0 ? 'M' : 'L'} ${x(v).toFixed(1)} ${y(brightness[i]).toFixed(1)}`).join(' ');
  svg.appendChild(svgEl('path', { d: brightnessPath, fill: 'none', stroke: '#6bcbef', 'stroke-width': 2 }));

  const weightPath = velocities.map((v, i) => `${i === 0 ? 'M' : 'L'} ${x(v).toFixed(1)} ${y(upperPartialWeight[i]).toFixed(1)}`).join(' ');
  svg.appendChild(svgEl('path', { d: weightPath, fill: 'none', stroke: '#ffd93d', 'stroke-width': 2 }));

  const legendEntries = [
    { label: 'brightness(velocity)', color: '#6bcbef' },
    { label: 'upper-partial gain weight', color: '#ffd93d' },
  ];
  legendEntries.forEach(({ label, color }, i) => {
    const ly = margin.top + i * 20;
    svg.appendChild(svgEl('rect', { x: margin.left + plotW + 10, y: ly - 9, width: 10, height: 10, fill: color }));
    const text = svgEl('text', { x: margin.left + plotW + 24, y: ly, fill: '#ccc', 'font-size': 11 });
    text.textContent = label;
    svg.appendChild(text);
  });

  const xLabel = svgEl('text', { x: margin.left + plotW / 2, y: height - 6, fill: '#aaa', 'font-size': 12, 'text-anchor': 'middle' });
  xLabel.textContent = 'MIDI velocity (0-127)';
  svg.appendChild(xLabel);

  container.replaceChildren(svg);
}

/**
 * Hammer excitation lowpass cutoff: plots the EXACT `fc = clamp(1 /
 * contactSeconds)` formula `createHammerTransient()` uses at note-on,
 * per register, across the full velocity range -- reusing the real
 * measured contact times (`getPianoRegisterProfile()`,
 * `hammerContactSecondsAtPp`/`AtFf`, Askenfelt & Jansson 1993) and the
 * same clamp bounds the voice itself applies
 * (`HAMMER_CUTOFF_MIN_HZ`/`MAX_HZ`). This is the fix shipped in
 * 9a0a2ff/47833d7 (lowpass felt-thud, not a highpass click) made
 * visible: every curve should sit in the ~100Hz-2.5kHz band, an order
 * of magnitude below where the old highpass design ran (1.8-6.3kHz).
 */
export function renderHammerCutoffChart(container: HTMLElement): void {
  const width = 640;
  const height = 280;
  const margin = { top: 20, right: 150, bottom: 36, left: 56 };
  const plotW = width - margin.left - margin.right;
  const plotH = height - margin.top - margin.bottom;

  const velocities = Array.from({ length: 128 }, (_, v) => v);
  const registers: { label: string; note: number; color: string }[] = [
    { label: 'Bass (note 33)', note: 33, color: '#ff6b6b' },
    { label: 'Mid (note 60)', note: 60, color: '#ffd93d' },
    { label: 'Treble (note 96)', note: 96, color: '#6bcbef' },
  ];

  const series = registers.map((register) => {
    const profile = getPianoRegisterProfile(register.note);
    const cutoffHz = velocities.map((v) => {
      const brightness = velocityToBrightness(v);
      const contactSeconds =
        profile.hammerContactSecondsAtPp -
        (profile.hammerContactSecondsAtPp - profile.hammerContactSecondsAtFf) * brightness;
      return Math.max(HAMMER_CUTOFF_MIN_HZ, Math.min(HAMMER_CUTOFF_MAX_HZ, 1 / contactSeconds));
    });
    return { ...register, cutoffHz };
  });

  const maxCutoffHz = Math.max(...series.flatMap((s) => s.cutoffHz));

  const svg = svgEl('svg', { width, height, viewBox: `0 0 ${width} ${height}`, role: 'img' });
  svg.setAttribute('aria-label', "Hammer excitation's lowpass cutoff frequency by register and velocity");

  const x = (v: number) => margin.left + (v / 127) * plotW;
  const y = (hz: number) => margin.top + plotH - (hz / (maxCutoffHz * 1.05)) * plotH;

  svg.appendChild(svgEl('line', { x1: margin.left, y1: margin.top, x2: margin.left, y2: margin.top + plotH, stroke: '#555' }));
  svg.appendChild(svgEl('line', { x1: margin.left, y1: margin.top + plotH, x2: margin.left + plotW, y2: margin.top + plotH, stroke: '#555' }));

  for (const { cutoffHz, color } of series) {
    const path = velocities.map((v, i) => `${i === 0 ? 'M' : 'L'} ${x(v).toFixed(1)} ${y(cutoffHz[i]).toFixed(1)}`).join(' ');
    svg.appendChild(svgEl('path', { d: path, fill: 'none', stroke: color, 'stroke-width': 2 }));
  }

  // 2kHz reference line: the old highpass design's LOW end, shown so
  // the gap between "where the fix now runs" and "where the bug used
  // to run" is visible at a glance, not just asserted in prose.
  const refHz = 2000;
  if (refHz < maxCutoffHz * 1.05) {
    svg.appendChild(
      svgEl('line', { x1: margin.left, y1: y(refHz), x2: margin.left + plotW, y2: y(refHz), stroke: '#888', 'stroke-dasharray': '4,3' })
    );
    const refLabel = svgEl('text', { x: margin.left + plotW + 6, y: y(refHz) + 4, fill: '#888', 'font-size': 11 });
    refLabel.textContent = 'old highpass floor (2kHz)';
    svg.appendChild(refLabel);
  }

  series.forEach(({ label, color }, i) => {
    const ly = margin.top + i * 20;
    svg.appendChild(svgEl('rect', { x: margin.left + plotW + 10, y: ly - 9, width: 10, height: 10, fill: color }));
    const text = svgEl('text', { x: margin.left + plotW + 24, y: ly, fill: '#ccc', 'font-size': 11 });
    text.textContent = label;
    svg.appendChild(text);
  });

  const xLabel = svgEl('text', { x: margin.left + plotW / 2, y: height - 6, fill: '#aaa', 'font-size': 12, 'text-anchor': 'middle' });
  xLabel.textContent = 'MIDI velocity (0-127)';
  svg.appendChild(xLabel);
  const yLabel = svgEl('text', {
    x: 14,
    y: margin.top + plotH / 2,
    fill: '#aaa',
    'font-size': 12,
    'text-anchor': 'middle',
    transform: `rotate(-90 14 ${margin.top + plotH / 2})`,
  });
  yLabel.textContent = 'Excitation lowpass cutoff (Hz)';
  svg.appendChild(yLabel);

  container.replaceChildren(svg);
}

export function initPianoFamilyCharts(): void {
  const inharmonicityContainer = document.getElementById('chart-inharmonicity');
  const velocityContainer = document.getElementById('chart-velocity');
  const hammerCutoffContainer = document.getElementById('chart-hammer-cutoff');
  if (inharmonicityContainer) renderInharmonicityChart(inharmonicityContainer);
  if (velocityContainer) renderVelocityRolloffChart(velocityContainer);
  if (hammerCutoffContainer) renderHammerCutoffChart(hammerCutoffContainer);
}
