/** Catalogue numbers: `P0446` for a sketch, or any other prefix and width. */
export const catalogueNumber = (n: number, prefix = 'P', digits = 4): string =>
  `${prefix}${String(n).padStart(digits, '0')}`;

const counts = new Intl.NumberFormat('en-US');
export const formatCount = (n: number): string => counts.format(n);
