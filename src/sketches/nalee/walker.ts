import Random from 'canvas-sketch-util/random';
import type { Node, Walker, Coord, PathStyle, WalkerType } from './types';

/**
 * Walker
 */

const walkerTypes = (flat?: boolean) =>
  Random.pick(
    [
      // Prefer to move horizontally
      (validOption: (node: Coord) => boolean) => {
        let preferredOption = Random.pick([0, 1]);

        return ({ x, y }: Node) => {
          const options = [
            { x: x + 1, y: y },
            { x: x - 1, y: y },
            { x: x, y: y + 1 },
            { x: x, y: y - 1 },
          ];
          let preferred = options[preferredOption];

          // Try bouncing once
          if (!validOption(preferred)) {
            preferredOption = preferredOption === 0 ? 1 : 0;
            preferred = options[preferredOption];
          }

          if (validOption(preferred)) {
            return preferred;
          }

          return Random.pick(options.filter((s) => validOption(s)));
        };
      },
      // Prefer to move vertically
      (validOption: (node: Coord) => boolean) => {
        let preferredOption = Random.pick([2, 3]);

        return ({ x, y }: Node) => {
          const options = [
            { x: x + 1, y: y },
            { x: x - 1, y: y },
            { x: x, y: y + 1 },
            { x: x, y: y - 1 },
          ];
          let preferred = options[preferredOption];

          // Try bouncing once
          if (!validOption(preferred)) {
            preferredOption = preferredOption === 2 ? 3 : 2;
            preferred = options[preferredOption];
          }

          if (validOption(preferred)) {
            return preferred;
          }

          return Random.pick(options.filter((s) => validOption(s)));
        };
      },
    ].concat(
      flat
        ? []
        : [
            (validOption) =>
              // Makes the walker squiggly
              ({ x, y }: Node) =>
                Random.pick(
                  [
                    { x: x + 1, y: y },
                    { x: x - 1, y: y },
                    { x: x, y: y + 1 },
                    { x: x, y: y - 1 },
                  ].filter((s) => validOption(s))
                ),
          ]
    )
  );

/**
 * Turns at every step: each move is perpendicular to the one before, left or
 * right at random. With no turn open it carries straight on if it can, and
 * otherwise returns nothing, so the walker dies as any other does. The first
 * step goes any open way.
 */
const turningWalker = (validOption: (node: Coord) => boolean) => {
  let previous: Coord | undefined;

  return ({ x, y }: Node) => {
    const horizontal = [
      { x: x + 1, y: y },
      { x: x - 1, y: y },
    ].filter((s) => validOption(s));
    const vertical = [
      { x: x, y: y + 1 },
      { x: x, y: y - 1 },
    ].filter((s) => validOption(s));

    let options = [...horizontal, ...vertical];
    if (previous) {
      const [turns, straight] =
        previous.y === y ? [vertical, horizontal] : [horizontal, vertical];
      // The cell behind is occupied, so `straight` can only lead onwards.
      options = turns.length > 0 ? turns : straight;
    }

    previous = { x, y };
    return Random.pick(options);
  };
};

export function makeWalker(
  start: Node,
  color: string,
  highlightColor: string,
  pathStyle: PathStyle,
  flat: boolean, // Turn on or off squiggly walks
  size: number,
  stepSize: number,
  validOption: (node: Coord) => boolean,
  walkerType: WalkerType = 'mixed'
): Walker {
  start.moveTo = true;

  return {
    path: [start],
    lengths: [Random.range(0.5, 0.75), Random.range(0.2, 0.4)],
    color,
    highlightColor,
    state: 'alive',
    nextStep:
      walkerType === 'turning'
        ? turningWalker(validOption)
        : walkerTypes(flat)(validOption),
    pathStyle,
    size,
    stepSize,
  };
}

export function step(walker: Walker): Coord | void {
  let currentIndex = walker.path.length - 1;
  let current = walker.path[currentIndex];
  let next = current ? walker.nextStep(current) : undefined;

  if (next) {
    walker.path.push(next);
    return next;
  }

  walker.state = 'dead';
}

export function walkerToPaths(walker: Walker): Line[] {
  const paths = walker.path.reduce<Coord[][]>((acc, { x, y, moveTo }) => {
    if (moveTo) {
      acc.push([{ x, y }]);
    } else if (acc[acc.length - 1]) {
      acc[acc.length - 1].push({ x, y });
    }
    return acc;
  }, []);

  return paths.map((pts) => {
    return pts.map(({ x, y }) => [x, y]);
  });
}
