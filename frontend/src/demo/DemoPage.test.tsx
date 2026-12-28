import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DemoPage } from './DemoPage'

// 도시는 브라우저에서만 그릴 수 있다
vi.mock('@/features/city/engine', () => ({ createCity: () => null }))

// 아래쪽 메뉴는 휴대폰에서만 보이지만 여기서는 함께 잡힌다. 위쪽 메뉴를 누른다
const press = (name: string) => fireEvent.click(screen.getAllByRole('button', { name })[0]!)
const title = () => screen.getByRole('heading', { level: 1 }).textContent

beforeEach(() => {
  vi.stubGlobal('scrollTo', () => {})
  // jsdom 에는 대화 상자를 여는 기능이 없다
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
  render(<RouterProvider router={createMemoryRouter([{ path: '/', element: <DemoPage /> }])} />)
})
afterEach(cleanup)

it('하루를 넘긴 뒤 원인 확인부터 종료까지 이어진다', () => {
  expect(title()).toBe('알림 기준을 넘은 곳이 없습니다.')
  press('다음 날로 넘기기')
  expect(title()).toBe('평소보다 많이 쓴 곳 3건을 찾았습니다.')

  press('윤서진 작성자')
  expect(title()).toBe('stage-live 비용이 65.0% 늘었습니다.')
  press('원인 보기')
  press('요청서 쓰기')
  press('승인 요청하기')

  press('한도윤 승인자')
  press('승인할 요청서 보기')
  press('승인하기')
  press('승인합니다')

  press('오하람 공연 팀')
  expect(title()).toMatch(/^평소보다 .* 많습니다\.$/)
  press('1새 요청서')
  press('처리 시작하기')
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '밤에는 끄도록 했습니다.' } })
  press('회신 보내기')
  press('회신합니다')

  press('윤서진 작성자')
  press('요청서')
  press('stage-live Compute 비용 확인 요청')
  expect(title()).toBe('공연 팀이 처리를 마쳤다고 회신했습니다.')
  press('확인하고 닫기')
  press('마칩니다')
  expect(title()).toBe('이 건을 마쳤습니다.')
})

it('반려하려면 이유를 적어야 한다', () => {
  press('5승인')
  press('반려하기')
  press('반려합니다')
  screen.getByText('반려하는 이유를 적어 주십시오.')
  expect(title()).toBe('승인을 기다리는 요청서가 1건 있습니다.')
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '근거가 부족합니다.' } })
  press('반려합니다')
  expect(title()).toBe('지금 승인할 요청서가 없습니다.')
})

it('통화 기호를 어디에도 쓰지 않는다', () => {
  for (const scene of screen.getAllByRole('listitem').slice(0, 17)) {
    fireEvent.click(scene.firstElementChild!)
    expect(document.body.textContent).not.toMatch(/[$₩]|달러|원화/)
  }
})

it('건 목록을 조건으로 거르고 비운다', () => {
  press('13건 목록')
  expect(title()).toBe('이 가운데 2건이 경고입니다.')
  expect(screen.getAllByRole('row')).toHaveLength(6)
  fireEvent.change(screen.getByLabelText('프로젝트 이름 찾기'), { target: { value: '없는 이름' } })
  screen.getByText('조건에 맞는 건이 없습니다.')
  press('조건 지우기')
  expect(screen.getAllByRole('row')).toHaveLength(6)
})

it('범위를 벗어난 설정은 저장하지 못하고 이유를 보여 준다', () => {
  press('15설정')
  const rate = screen.getByLabelText('경고 증가율')
  fireEvent.change(rate, { target: { value: '20' } })
  screen.getByText(/주의보다 크고 500%를 넘지 않아야 합니다/)
  expect(screen.getByRole('button', { name: '저장하기' })).toHaveProperty('disabled', true)
  fireEvent.change(rate, { target: { value: '70' } })
  press('저장하기')
  screen.getByText('경고 증가율 50%에서 70%')
})

it('알림을 누르면 읽은 것이 되고 그 화면으로 간다', () => {
  press('12알림')
  expect(title()).toBe('읽지 않은 알림이 4건 있습니다.')
  fireEvent.click(screen.getByText('회신 기한이 지났습니다.'))
  screen.getByRole('table', { name: '요청서 목록' })
  screen.getByRole('button', { name: '알림 3' })
})
