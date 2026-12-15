import { useQuery } from '@tanstack/react-query'
import { fetchCurrent } from '../../../api/results.ts'
import { RESULTS_KEY } from './useResultBundle.ts'

/** 기간마다 지금 쓰는 파일 */
export function useCurrentResults() {
  return useQuery({ queryKey: [...RESULTS_KEY, 'current'], queryFn: ({ signal }) => fetchCurrent(signal) })
}
