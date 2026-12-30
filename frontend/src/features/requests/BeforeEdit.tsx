import { useLayoutEffect, useRef, useState } from 'react'
import { changedSentences } from './RequestForm'

/** 승인자가 고치기 전 문장. 길면 두 줄로 줄이고, 바뀐 문장이 가려지지 않게 그 문장부터 보여 준다 */
export function BeforeEdit({ text, next }: { text: string; next: string }) {
  const line = useRef<HTMLParagraphElement>(null)
  const [long, setLong] = useState(false)
  const [open, setOpen] = useState(false)

  useLayoutEffect(() => {
    const box = line.current
    if (box) setLong(box.scrollHeight > box.clientHeight + 1)
  }, [])

  const sentences = changedSentences(text, next)
  const first = sentences.findIndex((sentence) => typeof sentence !== 'string')
  const short = long && !open
  return (
    <>
      <p ref={line} className={open ? 'before-edit open' : 'before-edit'}>
        <span className="by">고치기 전</span>{' '}
        {short && first > 0 ? <>… {sentences.slice(first)}</> : sentences}
      </p>
      {long && (
        <button
          type="button"
          className="small-button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? '줄여 보기' : '모두 보기'}
        </button>
      )}
    </>
  )
}
