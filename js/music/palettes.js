// Rhythm notation, one character per sixteenth.
// Drums: X anchor, x regular, o optional, - ghost.  Bass: R root, F fifth, O octave, T third, A approach (lower case is optional), _ hold.
// Chords: X strike, o optional strike, _ hold.  Melody: N note, _ hold (two bars).
export const PARTS = [
  { id: 'drums', name: 'Drums', hue: '#FF8067' }, { id: 'bass', name: 'Bass', hue: '#6FA8FF' },
  { id: 'chords', name: 'Chords', hue: '#9280FF' }, { id: 'melody', name: 'Melody', hue: '#F0FFC0' },
  { id: 'air', name: 'Air', hue: '#9FD8D6' },
];
export const partName = id => PARTS.find(p => p.id === id)?.name ?? id;

export const PATCHES = {
  'brush@1': { part: 'drums', name: 'Brushes', tags: 'soft, dusty' },
  'metal@1': { part: 'drums', name: 'Rail kit', tags: 'round kick, ticking metal' },
  'stone@1': { part: 'drums', name: 'Stones', tags: 'low, distant' },
  'muted@1': { part: 'bass', name: 'Muted string', tags: 'warm, short' },
  'sub@1': { part: 'bass', name: 'Tunnel sub', tags: 'deep, driving' },
  'hull@1': { part: 'bass', name: 'Hull', tags: 'bowed, slow' },
  'felt@1': { part: 'chords', name: 'Felt keys', tags: 'soft, wooden' },
  'clip@1': { part: 'chords', name: 'Clipped synth', tags: 'bright, short' },
  'bowed@1': { part: 'chords', name: 'Bowed glass', tags: 'long, blooming' },
  'glass@1': { part: 'melody', name: 'Glass pluck', tags: 'clear, small' },
  'neon@1': { part: 'melody', name: 'Neon lead', tags: 'resonant, sharp' },
  'bell@1': { part: 'melody', name: 'Far bell', tags: 'long, metallic' },
  'harp@1': { part: 'melody', name: 'Harp', tags: 'plucked, warm' },
  'marimba@1': { part: 'melody', name: 'Marimba', tags: 'wooden, round' },
  'crystal@1': { part: 'melody', name: 'Crystal', tags: 'glass, ringing' },
  'choir@1': { part: 'melody', name: 'Choir', tags: 'sung, wide' },
  'bow@1': { part: 'melody', name: 'Bowed strings', tags: 'long, rich' },
  'aura@1': { part: 'melody', name: 'Aura', tags: 'pure, airy' },
  'breath@1': { part: 'air', name: 'Breath', tags: 'close, warm' },
  'wire@1': { part: 'air', name: 'Overhead wire', tags: 'thin, electric' },
  'mist@1': { part: 'air', name: 'Mist', tags: 'wide, slow' },
};

const MINOR = [[0, 5, 2, 6], [0, 3, 6, 2], [0, 5, 3, 4], [0, 2, 5, 3], [3, 0, 5, 6], [0, 6, 5, 3], [5, 6, 0, 2], [0, 3, 5, 4]];
const MAJOR = [[0, 5, 3, 4], [0, 2, 3, 4], [3, 0, 4, 5], [1, 4, 0, 5], [0, 3, 5, 4], [3, 4, 2, 5], [5, 3, 0, 4], [0, 4, 5, 3]];
export const PROGRESSIONS = {
  minor: MINOR, dorian: [[0, 3, 0, 6], [0, 3, 6, 2], [0, 2, 3, 6], [0, 6, 3, 0], [2, 3, 0, 6], ...MINOR.slice(0, 2)],
  phrygian: [[0, 1, 0, 6], [0, 1, 2, 1], [0, 5, 1, 0], [0, 6, 1, 0]],
  major: MAJOR, mixolydian: [[0, 6, 3, 0], [0, 3, 6, 3], [0, 4, 6, 3], [3, 0, 6, 0]],
  lydian: [[0, 1, 0, 4], [0, 1, 5, 1], [5, 1, 0, 4], [0, 4, 1, 5]],
};

export const PALETTES = {
  afterglow: {
    name: 'Afterglow', blurb: 'Felt keys, muted bass, brushed noise', scenes: ['ink', 'silk'],
    tempo: [78, 94], swing: [.14, .26], loose: 11,
    scales: [['dorian', 3], ['minor', 3], ['major', 3]], ext: [[7, 4], [9, 4], [0, 1]],
    layouts: [[0, 1, 2, 3, 0, 1, 2, 3], [0, 0, 1, 1, 2, 2, 3, 3], [0, 1, 2, 3, 0, 1, 2, 3]],
    range: { bass: [31, 52], chords: [52, 75], melody: [64, 88], air: [60, 84] },
    patches: { drums: 'brush@1', bass: 'muted@1', chords: 'felt@1', melody: 'glass@1', air: 'breath@1' },
    mix: { drums: [.86, 0], bass: [.62, 0], chords: [.74, -.12], melody: [1, .16], air: [1, 0] },
    kick: ['X......o..x.....', 'X.........x....-', 'X..o......x..o..', 'X.....x...o.....', 'X......x..x....-', 'X.......-.x..o..'],
    snare: ['....X.......X...', '....X..-....X...', '....X.......X..-', '....X....-..X...'],
    hat: ['x-x-x-x-x-x-x-x-', 'x.xox.x.x.xox.xo', 'x-xox-x-x-xox-o-', '..x-..xo..x-..xo'],
    perc: ['...-......o.....', '......o......-..', '..-....o......-.', '.......o..-.....'],
    bass: ['R____...R_..A_..', 'R______.f_R___a.', 'R___..R_....O_a.', 'R_____R_..F___a.', 'R____.o_R_....A.'],
    chords: ['X_________......', 'X______..X______', 'X_____X_________', '..X_______X_____', 'X_________o_____', 'X__X____________'],
    strum: 26,
    melody: [
      '....N__N__N_____......N_N_______', '......N_N__N____....N___________', 'N__N__N_____......N__N__........',
      '....N_N_N_______......N___......', '..N___N_N___....N_______........', '......N__N__N___________........',
      '....N___N_N_....N__N____........', '..N__N_____.....N_N_N___........', '........N_N_N___....N_____......',
    ],
    air: ['whole', 'pair'],
    words: [['Paper', 'Amber', 'Late', 'Soft', 'Velvet', 'Slow', 'Copper', 'Kitchen', 'Window', 'Honey'], ['Lanterns', 'Light', 'Balcony', 'Letters', 'Radio', 'Hours', 'August', 'Curtains', 'Embers', 'Staircase']],
  },
  transit: {
    name: 'Night Transit', blurb: 'Rounded kick, syncopated sub, clipped chords', scenes: ['orrery', 'resonance'],
    tempo: [112, 126], swing: [0, .07], loose: 4,
    scales: [['minor', 5], ['dorian', 3], ['phrygian', 2]], ext: [[7, 4], [0, 3], [9, 2]],
    layouts: [[0, 1, 2, 3, 0, 1, 2, 3], [0, 0, 1, 1, 2, 2, 3, 3], [0, 0, 1, 1, 2, 2, 3, 3]],
    range: { bass: [28, 48], chords: [53, 76], melody: [62, 86], air: [67, 91] },
    patches: { drums: 'metal@1', bass: 'sub@1', chords: 'clip@1', melody: 'neon@1', air: 'wire@1' },
    mix: { drums: [.8, 0], bass: [.62, 0], chords: [1, -.18], melody: [.92, .2], air: [1, .1] },
    kick: ['X...X...X...X...', 'X...X...X...X..-', 'X...X...X...X.o.', 'X...X..oX...X...'],
    snare: ['....X.......X...', '....X.......X..-', '....X..-....X...', '............X...'],
    hat: ['..x-..x-..x-..x-', '--x---x---x---x-', 'o.xoo.xoo.xoo.xo', '..x...xo..x...xo'],
    perc: ['...o..x....o..-.', '......o..x....o.', '.o....-..o..-...', '...x.....-.x....'],
    bass: ['..R_..R_..R_..R_', 'R..R..R_..R..Ro.', '..R_.R....R_.O..', 'R_...R_..R_...A_', '..RR..O...RR..a.', '...R..R_...R..F_'],
    chords: ['..X...X....X....', '...X..X......X..', 'X..X..X.........', '..X..X....X..o..', '....X_....X_.o..', 'X.....X...X.....'],
    strum: 0,
    melody: [
      '..N_N_..N___......N_N___........', 'N_..N_N_....N_..N_______........', '......N_N_N_......N___..........',
      '..N__N__N_......N_..N___........', 'N__N__N_........N__N____........', '....N_..N_N_....N_______........',
      '..N_..N_N___......N_____........', '......N_..N_N___....N___........',
    ],
    air: ['pair', 'whole'],
    words: [['Last', 'Neon', 'Third', 'Empty', 'Silver', 'Northbound', 'Glass', 'Midnight', 'Signal', 'Fast'], ['Platform', 'Carriage', 'Tunnel', 'Overpass', 'Timetable', 'Rails', 'Junction', 'Terminal', 'Arrival', 'Underpass']],
  },
  still: {
    name: 'Still Water', blurb: 'Bowed tones, distant bells, filtered air', scenes: ['tide', 'halo'],
    tempo: [60, 76], swing: [0, .1], loose: 14,
    scales: [['major', 4], ['lydian', 4], ['mixolydian', 2], ['dorian', 2]], ext: [[9, 4], [7, 3], [0, 3]],
    layouts: [[0, 0, 1, 1, 2, 2, 3, 3]],
    range: { bass: [31, 50], chords: [50, 74], melody: [67, 93], air: [62, 86] },
    patches: { drums: 'stone@1', bass: 'hull@1', chords: 'bowed@1', melody: 'bell@1', air: 'mist@1' },
    mix: { drums: [.74, 0], bass: [.62, 0], chords: [.76, 0], melody: [1, .14], air: [1, -.1] },
    kick: ['X...............', 'X.........o.....', 'X.............-.', 'X......-........'],
    snare: ['........x.......', '........x......-', '........o.......'],
    hat: ['....o.......o...', '......-...o...-.', '............o...', '..-...o...-...o.'],
    perc: ['...........-....', '.....o..........', '..............o.', '...-......-.....'],
    bass: ['R_______________', 'R___________f___', 'R_________O_____'],
    chords: ['X_______________', 'X_______________', 'X_______o_______'],
    strum: 60,
    melody: [
      '........N_______....N_______....', '....N_______N___........N_______', 'N_______........N___N_______....',
      '........N___N___N_______........', '....N_______........N___N_______', '........N_____N_N_______........',
    ],
    air: ['pair', 'pair'],
    words: [['Low', 'Grey', 'Quiet', 'Inland', 'Drifting', 'Pale', 'Winter', 'Harbour', 'Distant', 'Far'], ['Estuary', 'Tide', 'Heron', 'Shoreline', 'Fog', 'Reeds', 'Lighthouse', 'Current', 'Water', 'Mooring']],
  },
};
/** Each palette has two scenes; the seed picks one, so a score always opens the same way. */
export const sceneOf = (palette, seed) => PALETTES[palette].scenes[seed % 2];
export const STARTERS = [
  { palette: 'afterglow', seed: 674921 }, { palette: 'afterglow', seed: 20418 },
  { palette: 'transit', seed: 88123 }, { palette: 'transit', seed: 5150 },
  { palette: 'still', seed: 31007 }, { palette: 'still', seed: 90210 },
];
