/** 숫자 뒤의 조사. 통화 기호를 쓰지 않으니 숫자를 읽는 소리에 맞춘다 (0은 십, 백, 천, 만으로 읽는다) */
const endsWith = (text: string, digits: string) => digits.includes(text.at(-1) ?? '')

/** withObject("5,940") → "5,940을" */
export const withObject = (text: string) => text + (endsWith(text, '013678') ? '을' : '를')

/** withTo("5,940") → "5,940으로" */
export const withTo = (text: string) => text + (endsWith(text, '036') ? '으로' : '로')
