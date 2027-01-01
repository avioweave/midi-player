/**
 * Static-from-real-data SVG charts for the Piano family's acoustic model.
 * Every number plotted here comes from this package's real exported
 * functions/constants (`stretchedPartialFrequencyHz`, `getPianoRegisterProfile`,
 * `velocityToBrightness`) -- not illustrative mockups -- so the charts stay
 * correct if those coefficients ever change.
 */
import { getPianoRegisterProfile, stretchedPartialFrequencyHz, velocityToBrightness } from '../../src/index.ts';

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

export function initPianoFamilyCharts(): void {
  const inharmonicityContainer = document.getElementById('chart-inharmonicity');
  const velocityContainer = document.getElementById('chart-velocity');
  if (inharmonicityContainer) renderInharmonicityChart(inharmonicityContainer);
  if (velocityContainer) renderVelocityRolloffChart(velocityContainer);
}
