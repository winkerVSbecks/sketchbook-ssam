import type { SketchProps } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { drawDomain } from './domain';
import { step, makeWalker, walkerToPaths } from './walker';
import { drawPath } from './paths';
import { Node, Config, DomainToWorld, Coord } from './types';
import { State } from './state';
import spawns from './spawns';

export function createNaleeSystem(
  domain: Node[] = [],
  config: Config,
  domainToWorld: DomainToWorld,
  colors: string[] = [
    '#FFDE73',
    '#EE7744',
    '#F9BC4F',
    '#2C7C79',
    '#4C4D78',
    '#FFF5E0',
  ],
  bg: string = '#101019',
  debugGrid = false
) {
  function spawnWalker(colors: string[], initialPosition?: Coord) {
    if (state.mode !== 'complete') {
      const start = initialPosition
        ? state.getPoint(initialPosition.x, initialPosition.y)
        : state.getStart();

      if (start) {
        const walker = makeWalker(
          start,
          Random.pick(colors),
          Random.pick(colors),
          config.pathStyle,
          config.flat,
          config.size,
          config.stepSize,
          state.validOption,
          config.walkerType
        );
        state.setOccupied(start);
        state.walkers.push(walker);
      }
    }
  }

  const state = new State(domain);

  if (config.spawnType) {
    spawns[config.spawnType](
      (position?: Coord) => spawnWalker(colors, position),
      config.resolution,
      config.walkerCount
    );
  } else {
    spawns.random(
      (position?: Coord) => spawnWalker(colors, position),
      config.resolution,
      config.walkerCount
    );
  }
  // Spawn a bunch of random walkers
  Array.from({ length: config.walkerCount }).forEach(() => spawnWalker(colors));

  let initialWalkers = true;

  if (!config.quiet) {
    console.table({
      seed: Random.getSeed(),
      size: config.size,
      stepSize: config.stepSize,
      walkerCount: config.walkerCount,
      pathStyle: config.pathStyle,
    });
  }

  // Run the simulation to fill the grid with walkers
  function runSimulation() {
    // Run the simulation to fill the grid with walkers
    while (state.mode !== 'complete') {
      state.walkers.forEach((walker) => {
        if (walker.state === 'alive') {
          const next = step(walker);
          if (next) {
            state.setOccupied(next);
          }
        }
      });

      // spawn new walkers if there are dead ones
      const activeWalkers = state.walkers.filter(
        (walker) => walker.state === 'alive'
      );

      if (activeWalkers.length === 0 && initialWalkers) {
        initialWalkers = false;
      }

      if (activeWalkers.length === 0 && !initialWalkers) {
        spawnWalker(colors);
      }

      if (state.domain.every((cell) => cell.occupied)) {
        state.mode = 'complete';
      }
    }
  }

  runSimulation();

  function render({ context, playhead }: SketchProps) {
    state.walkers.forEach((walker) => {
      const paths = walkerToPaths(walker);

      const pathsInWorldCoords = paths.map((pts) => {
        return pts.map(([x, y]) => domainToWorld(x, y));
      });

      drawPath(context, walker, playhead, bg, pathsInWorldCoords);
    });

    if (debugGrid) {
      drawDomain(context, state.domain, '#000', config.size);
    }
  }

  render.reset = () => {
    state.walkers = [];
    state.domain.forEach((cell) => {
      cell.occupied = false;
    });
    Array.from({ length: config.walkerCount }).forEach(() =>
      spawnWalker(colors)
    );
  };

  render.grow = (domain: Node[]) => {
    state.domain = domain;
    state.mode = 'draw';

    // // Prune points from path that were removed from domain
    // state.walkers.forEach((walker) => {
    //   walker.path = walker.path.filter((point) =>
    //     state.domain.some((cell) => cell.x === point.x && cell.y === point.y)
    //   );

    //   if (walker.path.length < 2) {
    //     walker.state = 'dead';
    //   }
    // });

    for (const walker of state.walkers) {
      // if any point in walker.path is not in domain
      // then reset walker to [] and recompute walker
      if (
        walker.path.some(
          (point) =>
            !state.domain.some(
              (cell) => cell.x === point.x && cell.y === point.y
            )
        )
      ) {
        walker.path = [];
        // recompute walker
        while (walker.state === 'alive') {
          const next = step(walker);
          if (next) {
            state.setOccupied(next);
          }
        }
      }
    }

    // Mark all cells that have walker paths as occupied
    state.domain.forEach((cell) => {
      cell.occupied = state.walkers.some((walker) =>
        walker.path.some((point) => point.x === cell.x && point.y === cell.y)
      );
    });

    state.walkers.forEach((walker) => {
      walker.state = Random.pick(['alive', 'dead']);
    });

    runSimulation();
  };

  render.walkers = state.walkers;

  return render;
}
