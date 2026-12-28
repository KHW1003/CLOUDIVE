/** 화면 아래쪽에 잠깐 보이는 안내. 어디서든 showToast('저장했습니다.') */
let message: string | null = null
let timer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()

function change(next: string | null) {
  message = next
  listeners.forEach((listener) => listener())
}

export function showToast(text: string) {
  clearTimeout(timer)
  change(text)
  timer = setTimeout(() => change(null), 4000)
}

export const toastStore = {
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
  read: () => message,
}
