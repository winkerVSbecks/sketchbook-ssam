import Random from 'canvas-sketch-util/random';
import { formatHex, interpolate } from 'culori';
import type { DomainToWorld } from '../nalee';
import { fieldPalette, overlayPalette } from './palette';
import type { PlotColors } from './palette';

type Side = -1 | 1;

export interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Parcel extends Area {
  seed: string;
  outline: Path2D;
  toWorld: DomainToWorld;
  colors: PlotColors;
  pitch: number;
  weight: number;
  delay: number;
}

interface Channel {
  path: Path2D;
  width: number;
}

interface Tree {
  point: Point;
  radius: number;
}

interface District {
  plots: Parcel[];
  feeder?: Channel;
  trees: Tree[];
}

const plan = {
  districtWidth: 154,
  bandDepth: 94,
  seam: 1.15,
  bank: 4.2,
  canalHalfWidth: 8.6,
  slope: 0.28,
  bend: 47,
  bendLength: 255,
  ripple: 10,
  rippleLength: 108,
  boundaryStep: 12,
};

const mix = (a: string, b: string, amount: number): string =>
  formatHex(interpolate([a, b], 'oklab')(amount));

const { crop, green, earth } = fieldPalette.plots;
const silt = earth[1].underlay;
const straw = earth[2].lines[0];
const earthTone = mix(earth[0].underlay, silt, 0.55);
const palette = {
  ground: mix(fieldPalette.ground, earthTone, 0.75),
  towpath: mix(straw, earthTone, 0.57),
  bank: mix(fieldPalette.ground, earthTone, 0.61),
  water: mix('#354c4e', green[0].lines[1], 0.23),
  waterEdge: mix('#354c4e', overlayPalette.shadow, 0.35),
  feeder: mix('#354c4e', green[0].lines[0], 0.32),
  bridge: mix(straw, silt, 0.56),
  tree: green[1].underlay,
  leaf: mix(green[2].lines[0], green[1].underlay, 0.56),
  shadow: 'rgb(26 24 15 / 32%)',
};

const cropFamilies = [
  [mix(silt, straw, 0.25), mix(silt, earth[0].lines[0], 0.5)],
  [mix(crop[1].underlay, straw, 0.45), mix(crop[1].underlay, crop[0].underlay, 0.42)],
  [mix(crop[0].underlay, silt, 0.44), mix(green[0].lines[0], straw, 0.59)],
  [mix(green[3].lines[0], silt, 0.39), mix(green[0].lines[0], earthTone, 0.42)],
  [mix(green[0].lines[1], earthTone, 0.34), mix(green[1].underlay, earthTone, 0.34)],
].map(([a, b], family) =>
  Array.from({ length: 9 }, (_, i): PlotColors => {
    const base = mix(a, b, i / 8);
    return {
      underlay: base,
      lines: [
        mix(base, straw, family < 2 ? 0.29 : 0.23),
        mix(base, straw, 0.12),
        mix(base, fieldPalette.ground, 0.17),
      ],
    };
  }),
);

type SeededRandom = ReturnType<typeof Random.createRandom>;

export function createIrrigationPlan(seed: string, width: number, height: number) {
  const random = Random.createRandom(seed + ':canal');
  const phase = random.range(-0.7, 0.7);
  const minorPhase = random.range(0, Math.PI * 2);
  const elevation = height * random.range(0.43, 0.55);
  const slope = plan.slope * (random.chance() ? -1 : 1);
  const base = (u: number): number => elevation + slope * (u - width / 2);
  const canal = (u: number): number =>
    base(u) +
    plan.bend * Math.sin((u - width / 2) / plan.bendLength + phase) +
    plan.ripple * Math.sin(u / plan.rippleLength + minorPhase);
  const halfWidth = (u: number): number => plan.canalHalfWidth + 1.5 * Math.sin(u / 310 + phase);
  const shear = (side: Side): number => (side === -1 ? -0.28 : -0.68);
  const bank =
    (side: Side): DomainToWorld =>
    (u, depth) => [u + shear(side) * depth, canal(u) + side * (halfWidth(u) + plan.bank + depth)];

  const seam = (side: Side, index: number): number =>
    plan.districtWidth *
    (index + Random.createRandom(`${seed}:${side}:seam:${index}`).range(-0.29, 0.29));
  const band = (side: Side, index: number): number =>
    index === 0
      ? 0
      : plan.bandDepth *
        (index + Random.createRandom(`${seed}:${side}:band:${index}`).range(-0.28, 0.28));

  const districts = new Map<string, District>();
  const getDistrict = (side: Side, col: number, row: number): District => {
    const key = `${side}:${col}:${row}`;
    const existing = districts.get(key);
    if (existing) return existing;
    const rng = Random.createRandom(`${seed}:${key}`);
    const toWorld = bank(side);
    const x = seam(side, col);
    const y = band(side, row);
    const w = seam(side, col + 1) - x;
    const h = band(side, row + 1) - y;
    const outlet = Random.createRandom(`${seed}:${side}:outlet:${col}`);
    const irrigated = outlet.chance(0.43);
    const ends = outlet.rangeFloor(2, 5);
    const feederWidth = outlet.range(2.1, 3.6);
    const damp = Math.exp(-y / 230) + (irrigated && row <= ends ? 0.42 : 0);
    const family = Math.min(4, Math.floor(rng.range(-0.4, 3.4) + damp * 1.5));
    const feeder =
      irrigated && row < ends
        ? {
            path: plotPath(toWorld, [
              [x, row ? y : -plan.bank - 2],
              [x, y + h],
              ...(row === ends - 1 ? [[x + w * 0.72, y + h] as Point] : []),
            ]),
            width: feederWidth,
          }
        : undefined;
    const trees: Tree[] = [];
    if (row > 0 && rng.chance(irrigated ? 0.19 : 0.055)) {
      const offset = rng.range(11, h * 0.45);
      const count = rng.rangeFloor(3, 8);
      for (let i = 0; i < count; i++) {
        trees.push({
          point: toWorld(x + rng.range(3.0, 4.8), y + offset + i * 4.8),
          radius: rng.range(1.15, 2.25),
        });
      }
    }

    const parcels = divideDistrict({ x, y, w, h }, rng, row === 0);
    const plots = parcels.map((rect, index): Parcel => {
      const inset = plan.seam + (parcels.length < 4 ? 0.24 : 0);
      const area = {
        x: rect.x + inset,
        y: rect.y + inset,
        w: rect.w - inset * 2,
        h: rect.h - inset * 2,
      };
      const variation = rng.value();
      const kind = Math.max(
        0,
        Math.min(4, family + (variation < 0.2 ? -1 : variation > 0.83 ? 1 : 0)),
      );
      return {
        ...area,
        toWorld,
        outline: outlineOf(area, toWorld),
        seed: `${seed}:${key}:${index}`,
        colors: rng.pick(cropFamilies[kind]),
        pitch: rng.range(2.65, 4.1) + (kind < 2 ? 0.6 : 0),
        weight: rng.range(0.34, 0.58),
        delay: rng.range(0, 0.62),
      };
    });
    const district = { plots, feeder, trees };
    districts.set(key, district);
    return district;
  };

  function visible(area: Area): District[] {
    const result: District[] = [];
    for (const side of [-1, 1] as const) {
      // Invert the straight baseline. The largest possible bend expands the search on each axis.
      const drift = shear(side);
      const divisor = side - slope * drift;
      const margin = (plan.bend + plan.ripple + 1.5) / Math.abs(divisor);
      const depths: number[] = [];
      const positions: number[] = [];
      for (const x of [area.x, area.x + area.w]) {
        for (const y of [area.y, area.y + area.h]) {
          const depth = (y - base(x) - side * (plan.canalHalfWidth + plan.bank)) / divisor;
          depths.push(depth);
          positions.push(x - drift * depth);
        }
      }
      const firstCol = Math.floor(
        (Math.min(...positions) - Math.abs(drift) * margin) / plan.districtWidth - 0.29,
      );
      const lastCol = Math.floor(
        (Math.max(...positions) + Math.abs(drift) * margin) / plan.districtWidth + 0.29,
      );
      const firstRow = Math.max(
        0,
        Math.floor((Math.min(...depths) - margin) / plan.bandDepth - 0.28),
      );
      const lastRow = Math.floor((Math.max(...depths) + margin) / plan.bandDepth + 0.28);
      for (let row = firstRow; row <= lastRow; row++) {
        for (let col = firstCol; col <= lastCol; col++) {
          result.push(getDistrict(side, col, row));
        }
      }
    }
    return result;
  }

  function drawWater(context: CanvasRenderingContext2D, area: Area, tiles: District[]): void {
    const left = area.x - 45;
    const right = area.x + area.w + 45;
    const upper: DomainToWorld = (u, inset) => [u, canal(u) - halfWidth(u) + inset];
    const lower: DomainToWorld = (u, inset) => [u, canal(u) + halfWidth(u) - inset];
    const fill = (inset: number, color: string): void => {
      const path = new Path2D();
      appendSide(path, upper, [left, inset], [right, inset], true);
      appendSide(path, lower, [right, inset], [left, inset], false);
      path.closePath();
      context.fillStyle = color;
      context.fill(path);
    };
    fill(-plan.bank, palette.bank);
    for (const side of [-1, 1] as const) {
      const towpath = plotPath(
        (u, depth) => [u, canal(u) + side * (halfWidth(u) + depth)],
        [
          [left, plan.bank - 0.8],
          [right, plan.bank - 0.8],
        ],
      );
      stroke(context, towpath, palette.towpath, 1.5);
    }
    for (const { feeder, trees } of tiles) {
      if (feeder) {
        stroke(context, feeder.path, palette.bank, feeder.width + 2.2);
        stroke(context, feeder.path, palette.feeder, feeder.width);
      }
      for (const {
        point: [x, y],
        radius,
      } of trees) {
        disk(context, x + radius, y + radius * 1.2, radius, palette.shadow);
        disk(context, x, y, radius, palette.tree);
        disk(context, x - radius * 0.26, y - radius * 0.28, radius * 0.55, palette.leaf);
      }
    }
    fill(0, palette.waterEdge);
    fill(1.35, palette.water);

    const crossings = plan.districtWidth * 6;
    for (let i = Math.floor(left / crossings); i <= Math.floor(right / crossings); i++) {
      const rng = Random.createRandom(`${seed}:bridge:${i}`);
      const u = (i + rng.range(0.34, 0.72)) * crossings;
      if (u < left || u > right) continue;
      const y = canal(u);
      const length = (halfWidth(u) + plan.bank) * 1.24;
      const bridge = plotPath(
        (x, y) => [x, y],
        [
          [u - 7, y - length],
          [u + 7, y + length],
        ],
      );
      stroke(context, bridge, palette.bank, 7.6);
      stroke(context, bridge, palette.bridge, 5.1);
    }
  }

  return { visible, drawWater, ground: palette.ground };
}

function divideDistrict(area: Area, rng: SeededRandom, atBank: boolean): Area[] {
  const style = rng.value();
  if (style < 0.14)
    return rng.chance(0.56) ? [area] : split(area, rng.chance(), rng.range(0.38, 0.65));
  const sides = style < 0.69 ? split(area, rng.chance(), rng.range(0.34, 0.67)) : [area];
  return sides.flatMap((part, index) => {
    const across = atBank && index === 0 ? rng.chance(0.84) : rng.chance(0.55);
    const length = across ? part.w : part.h;
    const count = Math.max(1, Math.round(length / rng.range(15, 32)));
    const cuts = Array.from({ length: count + 1 }, (_, i) =>
      i === 0 || i === count ? i / count : (i + rng.range(-0.27, 0.27)) / count,
    );
    return cuts
      .slice(0, -1)
      .map((position, i) =>
        across
          ? { ...part, x: part.x + position * length, w: (cuts[i + 1] - position) * length }
          : { ...part, y: part.y + position * length, h: (cuts[i + 1] - position) * length },
      );
  });
}

function split(area: Area, across: boolean, at: number): [Area, Area] {
  if (across) {
    return [
      { ...area, w: area.w * at },
      { ...area, x: area.x + area.w * at, w: area.w * (1 - at) },
    ];
  }
  return [
    { ...area, h: area.h * at },
    { ...area, y: area.y + area.h * at, h: area.h * (1 - at) },
  ];
}

function outlineOf({ x, y, w, h }: Area, project: DomainToWorld): Path2D {
  const outline = plotPath(project, [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ]);
  outline.closePath();
  return outline;
}

function plotPath(project: DomainToWorld, points: Point[]): Path2D {
  const path = new Path2D();
  path.moveTo(...project(...points[0]));
  for (let i = 1; i < points.length; i++) {
    appendSide(path, project, points[i - 1], points[i], false);
  }
  return path;
}

function appendSide(
  path: Path2D,
  project: DomainToWorld,
  [ax, ay]: Point,
  [bx, by]: Point,
  start: boolean,
): void {
  if (start) path.moveTo(...project(ax, ay));
  if (ax !== bx) {
    const direction = Math.sign(bx - ax);
    const step = plan.boundaryStep * direction;
    for (let x = (Math.floor(ax / step) + 1) * step; (bx - x) * direction > 0; x += step) {
      path.lineTo(...project(x, ay + ((by - ay) * (x - ax)) / (bx - ax)));
    }
  }
  path.lineTo(...project(bx, by));
}

function stroke(ctx: CanvasRenderingContext2D, path: Path2D, color: string, width: number): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke(path);
}

function disk(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
): void {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}
