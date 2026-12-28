/** 화면 아래쪽에 잠깐 보이는 안내. 어디서든 showToast('저장했습니다.') */
let toast = { text: '', on: false }
let timer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()

function change(next: typeof toast) {
  toast = next
  listeners.forEach((listener) => listener())
}

export function showToast(text: string) {
  clearTimeout(timer)
  change({ text, on: true })
  // 글자는 남겨 두어야 사라지는 동안 빈 상자가 보이지 않는다
  timer = setTimeout(() => change({ text, on: false }), 4000)
}

/** 다른 화면으로 옮길 때 남아 있는 안내를 치운다 */
export function hideToast() {
  clearTimeout(timer)
  if (toast.on) change({ ...toast, on: false })
}

export const toastStore = {
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
  read: () => toast,
}
