import { expect, test } from 'vitest'
import { cloudOf, whereIs } from './cloud'

test('리전 코드의 모양으로 클라우드 회사를 구분한다', () => {
  expect(cloudOf('us-east-1')).toBe('Amazon Web Services')
  expect(cloudOf('us-gov-west-1')).toBe('Amazon Web Services')
  expect(cloudOf('us-east1')).toBe('Google Cloud')
  expect(cloudOf('eastus2')).toBe('Microsoft Azure')
  expect(cloudOf('본사 전산실')).toBeNull()
})

test('서버가 있는 곳을 정식 이름으로 적는다', () => {
  expect(whereIs(['ap-northeast-2'])).toBe('Amazon Web Services 서울')
  expect(whereIs(['koreacentral', 'japaneast'])).toBe('Microsoft Azure 한국 중부 외 1곳')
  expect(whereIs(['eu-west-3'])).toBe('Amazon Web Services eu-west-3')
  expect(whereIs([])).toBeNull()
})
