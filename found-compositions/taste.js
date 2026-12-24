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
