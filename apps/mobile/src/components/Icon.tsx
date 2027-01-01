import type { ColorValue } from 'react-native';
import Svg, { Path } from 'react-native-svg';

// Stroke icons drawn exactly as on the design canvas (24×24, round caps).
const PATHS = {
  back: ['M15 18l-6-6 6-6'],
  forward: ['M9 18l6-6-6-6'],
  down: ['M6 9l6 6 6-6'],
  plus: ['M12 5v14', 'M5 12h14'],
  swap: ['M7 7h13l-3-3', 'M17 17H4l3 3'],
  close: ['M6 6l12 12', 'M18 6L6 18'],
  check: ['M20 6L9 17l-5-5'],
  // A pencil.
  edit: ['M4 20h4L19 9l-4-4L4 16v4z', 'M13.5 6.5l4 4'],
  // Lucide's trash (1.81.0, from Feather, MIT: see categoryIcons.LICENSE.txt).
  bin: [
    'M10 11v6',
    'M14 11v6',
    'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6',
    'M3 6h18',
    'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2',
  ],
  calendar: [
    'M5 5h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z',
    'M4 10h16',
    'M8 3v4',
    'M16 3v4',
  ],
  // Three dots: zero-length strokes drawn round with a thick pen.
  more: ['M5 12h.01', 'M12 12h.01', 'M19 12h.01'],
  // Tab bar. Circles are two arcs, since only <Path> is drawn.
  home: ['M3 10.5L12 3l9 7.5', 'M5 9v11a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9'],
  budget: [
    'M3 7a2 2 0 0 1 2-2h12v4',
    'M3 7v11a2 2 0 0 0 2 2h14a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2',
    'M16 14h.01',
  ],
  // A banknote with an arrow in: Lucide's banknote-arrow-down (1.81.0, ISC: see categoryIcons.LICENSE.txt).
  income: [
    'M12 18H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5',
    'M16 19l3 3 3-3',
    'M18 12h.01',
    'M19 16v6',
    'M6 12h.01',
    'M10 12a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  ],
  expenses: ['M6 3h12v18l-3-2-3 2-3-2-3 2z', 'M9 8h6', 'M9 12h6', 'M9 16h3'],
  // A piggy bank: Lucide's, as in categoryIcons.ts.
  savings: [
    'M11 17h3v2a1 1 0 0 0 1 1h2a1 1 0 0 0 1 -1v-3a3.16 3.16 0 0 0 2 -2h1a1 1 0 0 0 1 -1v-2a1 1 0 0 0 -1 -1h-1a5 5 0 0 0 -2 -4V3a4 4 0 0 0 -3.2 1.6l-.3 .4H11a6 6 0 0 0 -6 6v1a5 5 0 0 0 2 4v3a1 1 0 0 0 1 1h2a1 1 0 0 0 1 -1z',
    'M16 10h.01',
    'M2 8v1a2 2 0 0 0 2 2h1',
  ],
  stats: ['M4 20h16', 'M7 16v-5', 'M12 16V6', 'M17 16V9'],
  // A grid: Statistics' Table view (brief 134).
  table: ['M4 5h16v14H4z', 'M4 10h16', 'M4 15h16', 'M10 5v14'],
  // Four squares, and lines with dots: Expenses' Categories and List views (brief 143).
  categories: ['M4 4h6v6H4z', 'M14 4h6v6h-6z', 'M4 14h6v6H4z', 'M14 14h6v6h-6z'],
  list: ['M9 6h11', 'M9 12h11', 'M9 18h11', 'M4.5 6h.01', 'M4.5 12h.01', 'M4.5 18h.01'],
  settings: [
    'M4 6h9',
    'M17 6h3',
    'M4 12h3',
    'M11 12h9',
    'M4 18h11',
    'M19 18h1',
    'M13 6a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
    'M7 12a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
    'M15 18a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  ],
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({
  name,
  size = 20,
  color,
  strokeWidth = name === 'more' ? 3.6 : 2,
}: {
  name: IconName;
  size?: number;
  color: ColorValue;
  strokeWidth?: number;
}) {
  return <StrokeIcon paths={PATHS[name]} size={size} color={color} strokeWidth={strokeWidth} />;
}

/** Any 24×24 stroke icon given as paths: the app's own above, and the category icons (brief 114). */
export function StrokeIcon({
  paths,
  size,
  color,
  strokeWidth = 2,
}: {
  paths: readonly string[];
  size: number;
  color: ColorValue;
  strokeWidth?: number;
}) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths.map((path) => (
        <Path key={path} d={path} />
      ))}
    </Svg>
  );
}
