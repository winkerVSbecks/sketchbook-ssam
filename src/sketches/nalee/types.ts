import { pathStyles } from './paths';

export type PathStyle =
  | keyof typeof pathStyles
  | ((
      context: CanvasRenderingContext2D,
      walker: Walker,
      pts: Point[],
      playhead: number
    ) => void);

export type SpawnTypes =
  | 'random'
  | 'mandala'
  | 'middle-out'
  | 'quad-centres'
  | 'middle-out-cross';

/**
 * How walkers choose their next step.
 *
 * - `mixed`: each walker draws a habit at random: mostly horizontal, mostly
 *   vertical or, unless `flat`, squiggly.
 * - `turning`: every walker turns at each step where it can. `flat` has no effect.
 */
export type WalkerType = 'mixed' | 'turning';

export type DomainToWorld = (x: number, y: number) => Point;

export interface Config {
  resolution: number[];
  size: number;
  stepSize: number;
  walkerCount: number;
  flat: boolean;
  padding: number;
  pathStyle: PathStyle;
  spawnType?: SpawnTypes;
  /** Defaults to `mixed`. */
  walkerType?: WalkerType;
  /** Skip the console table printed when the system is created. Defaults to false. */
  quiet?: boolean;
}

export interface Coord {
  x: number;
  y: number;
}

export interface Node extends Coord {
  id: string;
  occupied?: boolean;
  moveTo?: boolean;
  worldX: number;
  worldY: number;
}

export interface Walker {
  path: Node[];
  lengths: number[];
  color: string;
  highlightColor: string;
  state: 'alive' | 'dead';
  nextStep: (current: Node) => Node;
  pathStyle: PathStyle;
  size: number;
  stepSize: number;
}
