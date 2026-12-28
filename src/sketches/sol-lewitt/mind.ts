import { COLOURS, createWall, following, solution1113 } from './wall';
import type { Dice, Vec2 } from './wall';

/**
 * The wall, and the person who will not leave it alone. Pressing down abandons the plan that is
 * running, even halfway along a band. The line drawn before letting go becomes the next one.
 */

export const options = {
  /** How fast bands are laid, in wall units a second: for 1113, and for a change of mind. */
  pace: 6500,
  whimPace: 9000,
  /** Band thickness as a share of the wall, from a slow hand to a quick one. */
  slow: 0.009,
  quick: 0.05,
  /** How often a stretch is left out, so that the abandoned plans show. */
  holes: 0.2,
};

/** What a hand may reach for instead of the colour it has just pressed on. */
const REPLACEMENTS = ['#111111', '#FFFFFF', '#FF8AC4'];

type Layer = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const channels = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

export function createMind(layer: Layer, [width, height]: Vec2, dice: Dice) {
  const size = Math.max(width, height);
  const wall = createWall(layer);
  let colours = COLOURS;
  let pace = options.pace;
  let changes = 0;
  /** The line being drawn, and when it was started. */
  let hand: { line: Vec2[]; since: number } | undefined;

  /** The nearest of the colours in use to what is on the wall there, if anything is. */
  const colourAt = ([x, y]: Vec2) => {
    const { a, b, c, d, e, f } = layer.getTransform();
    const { data } = layer.getImageData(
      Math.min(layer.canvas.width - 1, Math.max(0, Math.round(a * x + c * y + e))),
      Math.min(layer.canvas.height - 1, Math.max(0, Math.round(b * x + d * y + f))),
      1,
      1,
    );
    const off = (hex: string) =>
      channels(hex).reduce((sum, value, i) => sum + (value - data[i]) ** 2, 0);
    const [nearest] = [...colours].sort((p, q) => off(p) - off(q));
    return off(nearest) < 1200 ? nearest : undefined;
  };

  const start = () => {
    layer.fillStyle = 'white';
    layer.fillRect(0, 0, width, height);
    colours = COLOURS;
    pace = options.pace;
    changes = 0;
    hand = undefined;
    wall.begin(solution1113(width, height, dice));
  };
  start();

  return {
    start,
    get changes() {
      return changes;
    },
    get working() {
      return wall.working;
    },
    /** Enough of the wall for this many seconds. Nothing is laid while the hand is drawing. */
    pass(seconds: number) {
      if (!hand) wall.lay(pace * seconds);
    },
    press(at: Vec2, time: number) {
      wall.begin();
      const disliked = colourAt(at);
      if (disliked) {
        const [instead] = dice.shuffle(REPLACEMENTS.filter((c) => !colours.includes(c)));
        colours = colours.filter((c) => c !== disliked).concat(instead ?? []);
      }
      // Never so few that a band has nothing to break into.
      if (colours.length < 4)
        colours = [...colours, ...REPLACEMENTS.filter((c) => !colours.includes(c))];
      hand = { line: [at], since: time };
    },
    draw(at: Vec2) {
      if (!hand) return;
      const last = hand.line[hand.line.length - 1];
      if (Math.hypot(at[0] - last[0], at[1] - last[1]) < 3) return;
      hand.line.push(at);
      layer.strokeStyle = '#111111';
      layer.lineWidth = size * 0.004;
      layer.lineCap = 'round';
      layer.beginPath();
      layer.moveTo(...last);
      layer.lineTo(...at);
      layer.stroke();
    },
    release(time: number) {
      if (!hand) return;
      const { line, since } = hand;
      hand = undefined;
      const length = line.reduce(
        (sum, p, i) => (i ? sum + Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) : 0),
        0,
      );
      // Two walls' lengths a second is a quick hand. A tap has no speed, so it could be anything.
      const speed = length / size / Math.max(0.05, (time - since) / 1000);
      const haste = length < size * 0.01 ? dice.range(0.1, 0.8) : Math.min(1, speed / 2);
      const thickness = size * (options.slow + (options.quick - options.slow) * haste);
      changes++;
      pace = options.whimPace;
      wall.begin(
        following({ line, thickness, colours, holes: options.holes }, [width, height], dice),
      );
    },
    /** Leaves the wall as it is, finished or not. */
    walkAway() {
      hand = undefined;
      wall.begin();
    },
  };
}
