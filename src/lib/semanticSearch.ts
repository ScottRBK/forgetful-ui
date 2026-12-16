import type { MemorySearchScore } from '../api/types'

/**
 * Order semantic search results by relevance using the scores array.
 *
 * Sorts by `rerank_score` descending, with `similarity` as the tie-breaker.
 * The per-record `similarity` field on a returned memory summary is null in
 * a semantic search response, and the summaries arrive in importance order
 * rather than relevance order, so `scores[].rerank_score` is the only field
 * the response carries that ranks results by relevance. Memories without a
 * score entry keep their relative position after the scored ones; no full
 * records are fetched to fill in a missing score. When `rerank_score` is
 * null for every result, as a response that skipped reranking carries, all
 * results tie on that key and `similarity` decides the order instead.
 */
export function orderMemoriesBySemanticScores<T extends { id: number }>(
  memories: readonly T[],
  scores: readonly MemorySearchScore[],
): T[] {
  const byId = semanticScoreById(scores)
  const scoreValue = (value: number | null | undefined): number =>
    typeof value === 'number' && Number.isFinite(value) ? value : Number.NEGATIVE_INFINITY

  return [...memories].sort((left, right) => {
    const leftScore = byId.get(left.id)
    const rightScore = byId.get(right.id)
    const leftRerank = scoreValue(leftScore?.rerank_score)
    const rightRerank = scoreValue(rightScore?.rerank_score)
    if (leftRerank !== rightRerank) return rightRerank - leftRerank
    const leftSimilarity = scoreValue(leftScore?.similarity)
    const rightSimilarity = scoreValue(rightScore?.similarity)
    if (leftSimilarity !== rightSimilarity) return rightSimilarity - leftSimilarity
    return 0
  })
}

export function semanticScoreById(
  scores: readonly MemorySearchScore[],
): Map<number, MemorySearchScore> {
  const byId = new Map<number, MemorySearchScore>()
  for (const score of scores) {
    if (!byId.has(score.memory_id)) byId.set(score.memory_id, score)
  }
  return byId
}
