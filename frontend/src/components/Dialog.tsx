import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { Button } from './Button'
import { Icon } from './Icon'

type DialogProps = { title: string; onClose: () => void; children: ReactNode; actions?: ReactNode }

/** 열려 있을 때만 그린다. 예: {open && <Dialog ... />} */
export function Dialog({ title, onClose, children, actions }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  // 화면에서 빠지기 전에 닫아야 열기 전에 누른 버튼으로 초점이 돌아간다
  useLayoutEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      <div className="dialog-head">
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="icon-button" aria-label="닫기" onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      <div className="dialog-body">
        {children}
        {actions && <div className="dialog-actions">{actions}</div>}
      </div>
    </dialog>
  )
}

type ConfirmProps = {
  title: string
  children: ReactNode
  /** "확인" 대신 할 일을 적는다. 예: "승인합니다" (F-00-05) */
  actionLabel: string
  onConfirm: () => void
  onClose: () => void
  pending?: boolean
  disabled?: boolean
}

/** 되돌릴 수 없는 일을 하기 전에 한 번 더 묻는다 */
export function ConfirmDialog(props: ConfirmProps) {
  return (
    <Dialog
      title={props.title}
      onClose={props.onClose}
      actions={
        <>
          <Button onClick={props.onClose}>돌아가기</Button>
          <Button
            primary
            pending={props.pending}
            disabled={props.disabled}
            onClick={props.onConfirm}
          >
            {props.actionLabel}
          </Button>
        </>
      }
    >
      {props.children}
    </Dialog>
  )
}
