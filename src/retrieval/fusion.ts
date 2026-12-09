/** Reciprocal rank fusion: merge several ranked lists into one. */

/**
 * Score each item by the sum of 1 / (k + rank) across lists and sort by that score.
 *
 * Items that appear high in several lists rank first. Ties are broken by ID so results are
 * deterministic.
 */
export function reciprocalRankFusion(rankings: readonly (readonly string[])[], k = 60): string[] {
  const scores = new Map<string, number>();
  for (const ranking of rankings) {
    ranking.forEach((item, position) => {
      scores.set(item, (scores.get(item) ?? 0) + 1 / (k + position + 1));
    });
  }
  return [...scores.keys()].sort((a, b) => {
    const difference = (scores.get(b) ?? 0) - (scores.get(a) ?? 0);
    if (difference !== 0) return difference;
    return a < b ? -1 : a > b ? 1 : 0;
  });
}
