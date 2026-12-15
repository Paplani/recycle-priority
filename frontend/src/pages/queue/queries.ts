import { fetchQueue } from '../../api/queue.ts'
import { queueQuery, type QueueFilter } from '../../lib/queue.ts'

/** 담거나 바꾸면 이 열쇠로 다시 부른다. */
export const QUEUE_KEY = ['queue']

export function queueListOptions(filter: QueueFilter) {
  const query = queueQuery(filter)
  return {
    queryKey: [...QUEUE_KEY, 'list', query],
    queryFn: ({ signal }: { signal: AbortSignal }) => fetchQueue(query, { signal }),
  }
}
