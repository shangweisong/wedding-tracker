// Drawn decoration for the guest pages: leaf branches (Garden) and a paper-cut
// double happiness (Chinese). All of it is decorative, so it is hidden from
// screen readers. Shapes are worked out once, when the module loads.

const DARK = ["#2f5620", "#477a33", "#5f9145"];
const LIGHT = ["#a9cc93", "#bddba9", "#94bd7c"];
const DARK_STEM = "#3d6b2a";
const LIGHT_STEM = "#8db675";
// Fixed wobble, so the leaves look hand-placed but never change between visits.
const WOBBLE = [-5, 3, 7, -8, 1, -3, 6, -6, 4, 8, -1, -7, 2, 5, -4, 0];

const n = (v) => Math.round(v * 10) / 10;

// A curved stem from p0 to p2 (bending towards p1) with pairs of leaves that
// get smaller towards the tip.
function branch([x0, y0], [x1, y1], [x2, y2], { pairs, length, width, light = false }) {
  const fills = light ? LIGHT : DARK;
  const leaves = [];
  let angle = 0;
  for (let i = 0; i < pairs; i++) {
    const t = (i + 0.6) / pairs;
    const u = 1 - t;
    const x = u * u * x0 + 2 * t * u * x1 + t * t * x2;
    const y = u * u * y0 + 2 * t * u * y1 + t * t * y2;
    const dx = 2 * u * (x1 - x0) + 2 * t * (x2 - x1);
    const dy = 2 * u * (y1 - y0) + 2 * t * (y2 - y1);
    angle = (Math.atan2(dy, dx) * 180) / Math.PI;
    const scale = 1 - 0.45 * t;
    for (const side of [-1, 1]) {
      const wobble = WOBBLE[(i * 2 + (side > 0 ? 1 : 0) + pairs) % WOBBLE.length];
      leaves.push({
        x: n(x), y: n(y), a: n(angle + side * (48 + wobble)),
        l: length * scale, w: width * scale, fill: fills[(i + (side > 0 ? 1 : 0)) % fills.length],
      });
    }
  }
  leaves.push({ x: x2, y: y2, a: n(angle), l: length * 0.6, w: width * 0.6, fill: fills[0] });
  return { stem: `M${x0} ${y0}Q${x1} ${y1} ${x2} ${y2}`, stroke: light ? LIGHT_STEM : DARK_STEM, leaves };
}

function Branches({ of }) {
  return of.map((b) => (
    <g key={b.stem}>
      <path d={b.stem} fill="none" stroke={b.stroke} strokeWidth="2" />
      {b.leaves.map((f, i) => (
        <g key={i} transform={`translate(${f.x} ${f.y}) rotate(${f.a})`}>
          <path
            d={`M0 0C${n(f.l * 0.25)} ${n(-f.w)} ${n(f.l * 0.7)} ${n(-f.w * 0.9)} ${n(f.l)} 0C${n(f.l * 0.7)} ${n(f.w * 0.7)} ${n(f.l * 0.25)} ${n(f.w * 0.8)} 0 0Z`}
            fill={f.fill}
          />
          <path d={`M4 0L${n(f.l * 0.86)} 0`} stroke="#f1f7ed" strokeOpacity="0.45" />
        </g>
      ))}
    </g>
  ));
}

// Each corner is drawn in its own box, measured from that corner of the screen.
const CORNERS = {
  tl: { viewBox: "0 0 340 240", branches: [
    branch([-10, 210], [70, 110], [250, 26], { pairs: 8, length: 74, width: 19, light: true }),
    branch([-20, 70], [80, 60], [170, 128], { pairs: 6, length: 66, width: 18 }),
  ] },
  tr: { viewBox: "0 0 340 240", branches: [
    branch([360, -10], [290, 70], [280, 230], { pairs: 8, length: 72, width: 19 }),
    branch([350, 120], [280, 60], [190, 40], { pairs: 5, length: 58, width: 16, light: true }),
  ] },
  br: { viewBox: "0 0 340 240", branches: [
    branch([350, 50], [250, 150], [80, 212], { pairs: 8, length: 72, width: 19, light: true }),
    branch([350, 200], [250, 190], [150, 130], { pairs: 6, length: 62, width: 17 }),
  ] },
  bl: { viewBox: "0 0 340 240", branches: [
    branch([-20, 250], [40, 170], [48, 20], { pairs: 8, length: 70, width: 19 }),
  ] },
};

export function LeafFrame() {
  return Object.entries(CORNERS).map(([corner, { viewBox, branches }]) => (
    <svg key={corner} className={`leaf-corner leaf-corner-${corner}`} viewBox={viewBox} aria-hidden="true">
      <Branches of={branches} />
    </svg>
  ));
}

const ARCH = [
  branch([30, 520], [10, 400], [44, 262], { pairs: 8, length: 52, width: 14 }),
  branch([56, 510], [110, 500], [168, 470], { pairs: 5, length: 44, width: 12, light: true }),
  branch([360, 520], [384, 400], [348, 262], { pairs: 8, length: 52, width: 14, light: true }),
  branch([334, 510], [290, 500], [226, 474], { pairs: 5, length: 44, width: 12 }),
];

// Branches that hug the lower half of an arched photo.
export function LeafArch() {
  return (
    <svg className="leaf-arch" viewBox="0 0 390 540" aria-hidden="true"><Branches of={ARCH} /></svg>
  );
}

const SPRIG_L = [branch([-20, -6], [30, 30], [44, 104], { pairs: 5, length: 50, width: 14 })];
const SPRIG_R = [branch([170, -10], [120, 40], [115, 140], { pairs: 6, length: 54, width: 15, light: true })];

// Two small branches for the top corners of a page that is mostly content.
export function LeafSprigs() {
  return (
    <>
      <svg className="leaf-sprig leaf-sprig-l" viewBox="0 0 160 200" aria-hidden="true"><Branches of={SPRIG_L} /></svg>
      <svg className="leaf-sprig leaf-sprig-r" viewBox="0 0 160 200" aria-hidden="true"><Branches of={SPRIG_R} /></svg>
    </>
  );
}

const bar = (x, y, w, h) => `M${x} ${y}h${w}v${h}h${-w}z`;
const box = (x, y, w, h) => `${bar(x, y, w, h)}${bar(x + 9, y + 9, w - 18, h - 18)}`;
const XI = [
  bar(2, 14, 196, 9), bar(0, 92, 200, 9),
  ...[0, 104].flatMap((x) => [
    bar(x + 43.5, 0, 9, 40), bar(x + 14, 33, 68, 9),
    box(x + 18, 52, 60, 28), box(x + 14, 112, 68, 34),
    bar(x + 30, 78, 9, 16), bar(x + 57, 78, 9, 16),
  ]),
];

export function DoubleHappiness({ className = "" }) {
  return (
    <svg className={`xi ${className}`} viewBox="0 0 200 146" fill="currentColor" aria-hidden="true">
      {XI.map((d) => <path key={d} fillRule="evenodd" d={d} />)}
    </svg>
  );
}
