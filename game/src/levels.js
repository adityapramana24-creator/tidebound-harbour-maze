// TIDEBOUND level table: five harbour mazes, one new tool taught per level.
// The order is the tutorial: plain maze, tide gate, turning wall,
// slippery algae, then the wardens and the crystal that turns them back.

export const LEVELS = [
  {
    id: 1,
    name: 'Low Quay',
    subtitle: 'Learn the harbour chart',
    width: 11,
    height: 11,
    seed: 120101,
    tideSeconds: 130,
    loops: 4,
    pearls: 5,
    mechanic: 'plain',
    objective: 'Reach the lighthouse gate before the tide fills the harbour.',
    teach: 'WASD or arrow keys to walk. Click a quay to chart a route there.',
  },
  {
    id: 2,
    name: 'The Sluice Gates',
    subtitle: 'A brass switch raises the bridge',
    width: 13,
    height: 13,
    seed: 120202,
    tideSeconds: 165,
    loops: 3,
    pearls: 6,
    mechanic: 'gate',
    objective: 'The tide gate bars the way. Find the brass switch and raise the bridge.',
    teach: 'Step on the round brass switch. Watch the gate it opens.',
  },
  {
    id: 3,
    name: 'Buoy Reach',
    subtitle: 'Walls that turn with the tide',
    width: 15,
    height: 15,
    seed: 120303,
    tideSeconds: 195,
    loops: 6,
    pearls: 7,
    mechanic: 'rotator',
    objective: 'Turning walls open and close on the tide bell. Time your crossing.',
    teach: 'Brass-banded walls swing every few seconds. The sluice wheel opens a canal shortcut.',
  },
  {
    id: 4,
    name: 'Algae Steps',
    subtitle: 'Green stone does not hold your boots',
    width: 15,
    height: 15,
    seed: 120404,
    tideSeconds: 195,
    loops: 7,
    pearls: 8,
    mechanic: 'slippery',
    objective: 'Algae-slick stone slides you onward. Aim before you step.',
    teach: 'Glossy teal slabs are slippery: you slide until dry stone or a wall stops you.',
  },
  {
    id: 5,
    name: 'The Ninth Tide',
    subtitle: 'Wardens walk the last harbour',
    width: 17,
    height: 17,
    seed: 120505,
    tideSeconds: 230,
    loops: 9,
    pearls: 9,
    mechanic: 'wardens',
    objective: 'Two wardens guard the lighthouse. The tide crystal turns the hunt around.',
    teach: 'One warden patrols, one hunts. Grab the crystal to freeze both and throw every gate wide.',
  },
];

export const ZONE_NAMES = ['Low Quay', 'Sluice Yards', 'Buoy Reach', 'Lighthouse Steps'];
export const ZONE_FLOOR = [0xe6c98a, 0xb9d97e, 0xf0b46e, 0x9fd3c0];
export const ZONE_ACCENT = [0xe4572e, 0x7bc47f, 0xf2b134, 0x4f9dd8];

// Quadrant of a cell: 0 south-west (start), 1 south-east, 2 north-west,
// 3 north-east (lighthouse). Each zone gets its own floor and landmark.
export function zoneOf(level, x, y) {
  const east = x >= level.width / 2 ? 1 : 0;
  const north = y < level.height / 2 ? 1 : 0;
  if (east && north) return 3;
  if (north) return 2;
  if (east) return 1;
  return 0;
}

export function levelById(id) {
  return LEVELS[Math.min(LEVELS.length, Math.max(1, id)) - 1];
}
