// node 시험에서 샘플 원본 CSV(읽기만)로 만든 재생 답
import { readFileSync } from 'node:fs'
import { sampleAnswer } from './replayData.ts'

const read = (name: string) =>
  readFileSync(new URL(`../../../data/재활용_수거_우선순위/샘플 CSV/${name}.csv`, import.meta.url), 'utf8')

export const readSample = () =>
  sampleAnswer({ master: read('master'), measurements: read('measurements'), collections: read('collections') })
