import { useEffect } from 'react'

export type Theme = 'system' | 'light' | 'dark'

/** 계정에 저장한 화면 모드를 적용한다. system 이면 기기 설정이 바뀔 때 함께 바뀐다 */
export function useTheme(theme: Theme) {
  useEffect(() => {
    const light = matchMedia('(prefers-color-scheme: light)')
    const apply = () => {
      const mode = theme === 'system' ? (light.matches ? 'light' : 'dark') : theme
      document.documentElement.dataset.theme = mode
    }
    apply()
    light.addEventListener('change', apply)
    return () => light.removeEventListener('change', apply)
  }, [theme])
}
