import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { look, setGraphic } from '@/lib/look'
import { SettingsPage } from './SettingsPage'
import { SettingsView } from './SettingsView'

const show = () => render(<SettingsView theme="light" onTheme={() => {}} />)
const button = (name: string) => screen.getByRole('button', { name })

afterEach(() => {
  cleanup()
  setGraphic('strong')
  vi.restoreAllMocks()
})

it('로그인한 설정 화면에서도 도시 그래픽을 고른다', () => {
  render(<SettingsPage />)
  fireEvent.click(button('약함'))
  expect(look.read().graphic).toBe('weak')
  expect(screen.queryByText('화면 모드')).toBeNull()
})

it('도시 그래픽은 강함이 기본이고, 고르면 바로 바뀌고 브라우저에 남는다', () => {
  show()
  expect(button('강함').getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(button('중간'))
  expect(button('중간').getAttribute('aria-pressed')).toBe('true')
  expect(look.read().graphic).toBe('middle')
  expect(localStorage.getItem('city-graphic')).toBe('middle')
})

it('3D 를 쓸 수 없는 브라우저에서 강함을 고르면 중간으로 보여 준다고 알린다', () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  show()
  fireEvent.click(button('강함'))
  expect(screen.getByText(/강함을 쓸 수 없어 중간으로 보여 줍니다/)).toBeTruthy()
})
