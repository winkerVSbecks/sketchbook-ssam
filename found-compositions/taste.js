// DRAFT by Claude. Varun: edit freely, then delete this line.

/** How much each measure counts towards a frame's score. They add up to 1. */
export const WEIGHTS = {
  few: 0.25,
  clean: 0.2,
  crop: 0.15,
  imbalance: 0.15,
  hard: 0.15,
  tension: 0.1,
};

/** What a frame earns for its number of shapes. */
export const FEW_SHAPES = { 2: 0.8, 3: 1, 4: 0.8, 5: 0.5, 6: 0.3 };

/** Below this, the image has no composition. */
export const MIN_SCORE = 0.45;

/** Sets of two or three colours. Code chooses between them and never makes one. */
export const PALETTES = [
  ['tomato', 'gold', 'black'],
  ['royalblue', 'tomato', 'white'],
  ['black', 'white'],
  ['seagreen', 'white', 'black'],
  ['gold', 'royalblue', 'white'],
  ['orangered', 'midnightblue'],
  ['yellow', 'black'],
  ['crimson', 'pink', 'white'],
  ['darkorange', 'navy', 'ivory'],
  ['dodgerblue', 'forestgreen'],
  ['hotpink', 'orangered'],
  ['rebeccapurple', 'gold', 'white'],
  ['chocolate', 'khaki', 'black'],
  ['firebrick', 'lightgrey'],
  ['dimgray', 'whitesmoke', 'black'],
  ['steelblue', 'linen', 'black'],
  ['olivedrab', 'gold', 'ivory'],
  ['lightskyblue', 'white', 'tomato'],
  ['teal', 'salmon', 'white'],
  ['slategray', 'white', 'crimson'],
  ['indigo', 'orange'],
  ['limegreen', 'blue', 'white'],
  ['darkslategray', 'wheat', 'orangered'],
  ['mediumvioletred', 'lightpink', 'black'],
];

/** Every colour a palette can use, and how its name reads in a title. */
export const CSS_COLOURS = {
  black: { hex: '#000000', words: 'Black' },
  blue: { hex: '#0000ff', words: 'Blue' },
  chocolate: { hex: '#d2691e', words: 'Chocolate' },
  crimson: { hex: '#dc143c', words: 'Crimson' },
  darkorange: { hex: '#ff8c00', words: 'Dark Orange' },
  darkslategray: { hex: '#2f4f4f', words: 'Dark Slate Gray' },
  dimgray: { hex: '#696969', words: 'Dim Gray' },
  dodgerblue: { hex: '#1e90ff', words: 'Dodger Blue' },
  firebrick: { hex: '#b22222', words: 'Fire Brick' },
  forestgreen: { hex: '#228b22', words: 'Forest Green' },
  gold: { hex: '#ffd700', words: 'Gold' },
  hotpink: { hex: '#ff69b4', words: 'Hot Pink' },
  indigo: { hex: '#4b0082', words: 'Indigo' },
  ivory: { hex: '#fffff0', words: 'Ivory' },
  khaki: { hex: '#f0e68c', words: 'Khaki' },
  lightgrey: { hex: '#d3d3d3', words: 'Light Grey' },
  lightpink: { hex: '#ffb6c1', words: 'Light Pink' },
  lightskyblue: { hex: '#87cefa', words: 'Light Sky Blue' },
  limegreen: { hex: '#32cd32', words: 'Lime Green' },
  linen: { hex: '#faf0e6', words: 'Linen' },
  mediumvioletred: { hex: '#c71585', words: 'Medium Violet Red' },
  midnightblue: { hex: '#191970', words: 'Midnight Blue' },
  navy: { hex: '#000080', words: 'Navy' },
  olivedrab: { hex: '#6b8e23', words: 'Olive Drab' },
  orange: { hex: '#ffa500', words: 'Orange' },
  orangered: { hex: '#ff4500', words: 'Orange Red' },
  pink: { hex: '#ffc0cb', words: 'Pink' },
  rebeccapurple: { hex: '#663399', words: 'Rebecca Purple' },
  royalblue: { hex: '#4169e1', words: 'Royal Blue' },
  salmon: { hex: '#fa8072', words: 'Salmon' },
  seagreen: { hex: '#2e8b57', words: 'Sea Green' },
  slategray: { hex: '#708090', words: 'Slate Gray' },
  steelblue: { hex: '#4682b4', words: 'Steel Blue' },
  teal: { hex: '#008080', words: 'Teal' },
  tomato: { hex: '#ff6347', words: 'Tomato' },
  wheat: { hex: '#f5deb3', words: 'Wheat' },
  white: { hex: '#ffffff', words: 'White' },
  whitesmoke: { hex: '#f5f5f5', words: 'White Smoke' },
  yellow: { hex: '#ffff00', words: 'Yellow' },
};

/** The words for each form. A shape takes the first one that fits it, and so does the title. */
export const FORMS = {
  discs: 'Discs',
  disc: 'Disc',
  curve: 'Curve',
  diagonal: 'Diagonal',
  band: 'Band',
  corner: 'Corner',
  panel: 'Panel',
  form: 'Form',
};
