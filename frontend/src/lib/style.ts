import type { CSSProperties } from 'react'

/** CSS 변수를 style 로 넘긴다. 예: style={vars({ '--h': '40%' })} */
export const vars = (values: Record<`--${string}`, string | number>) => values as CSSProperties
