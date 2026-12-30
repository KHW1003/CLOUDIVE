"""상태 이동 규칙. API 설계서 2.4와 요구사항 명세서 3장의 표를 그대로 옮겼다."""

from dataclasses import dataclass

from app.common.codes import CaseStatus as S
from app.common.codes import NoticeKind, Role


@dataclass(frozen=True)
class Move:
    """한 가지 일. moves 는 {지금 상태: 다음 상태} 이고, 없는 상태에서는 할 수 없다."""

    role: Role
    moves: dict[S, S]
    notice: NoticeKind | None = None
    needs_reason: bool = False


BEFORE_DELIVERY = (
    S.NEW,
    S.CHECKED,
    S.TEAM_WAIT,
    S.DRAFTING,
    S.APPROVAL_WAIT,
    S.AUTHOR_CHECK,
    S.REJECTED,
)

MOVES: dict[str, Move] = {
    # 작성자
    "open": Move(Role.WRITER, {S.NEW: S.CHECKED}),
    "write_request": Move(
        Role.WRITER,
        {
            S.CHECKED: S.DRAFTING,
            S.DONE_REPLY: S.DRAFTING,
            S.UNABLE_REPLY: S.DRAFTING,
            S.CANCELED: S.DRAFTING,
        },
    ),
    "save": Move(Role.WRITER, {S.DRAFTING: S.DRAFTING}),
    "submit": Move(Role.WRITER, {S.DRAFTING: S.APPROVAL_WAIT}, NoticeKind.APPROVAL_NEEDED),
    "withdraw": Move(Role.WRITER, {S.APPROVAL_WAIT: S.DRAFTING}),
    "agree": Move(Role.WRITER, {S.AUTHOR_CHECK: S.APPROVAL_WAIT}, NoticeKind.APPROVAL_NEEDED),
    "revise": Move(Role.WRITER, {S.AUTHOR_CHECK: S.DRAFTING, S.REJECTED: S.DRAFTING}),
    "cancel": Move(
        Role.WRITER,
        {S.DELIVERED: S.CANCELED, S.IN_PROGRESS: S.CANCELED},
        NoticeKind.CANCELED,
        needs_reason=True,
    ),
    "close": Move(Role.WRITER, {S.DONE_REPLY: S.CLOSED, S.UNABLE_REPLY: S.CLOSED}),
    "reassign": Move(Role.WRITER, {S.UNABLE_REPLY: S.TEAM_WAIT}, NoticeKind.TEAM_NEEDED),
    "dismiss": Move(
        Role.WRITER,
        dict.fromkeys((*BEFORE_DELIVERY, S.UNABLE_REPLY, S.CANCELED), S.DISMISSED),
        needs_reason=True,
    ),
    # 승인자
    "approve": Move(Role.APPROVER, {S.APPROVAL_WAIT: S.DELIVERED}, NoticeKind.DELIVERED),
    "reject": Move(
        Role.APPROVER, {S.APPROVAL_WAIT: S.REJECTED}, NoticeKind.REJECTED, needs_reason=True
    ),
    "approver_edit": Move(Role.APPROVER, {S.APPROVAL_WAIT: S.AUTHOR_CHECK}, NoticeKind.EDITED),
    # 받는 팀
    "start": Move(Role.RECEIVER, {S.DELIVERED: S.IN_PROGRESS}),
    "complete": Move(
        Role.RECEIVER,
        {S.IN_PROGRESS: S.DONE_REPLY},
        NoticeKind.REPLIED,
        needs_reason=True,
    ),
    "unable": Move(
        Role.RECEIVER,
        {S.DELIVERED: S.UNABLE_REPLY, S.IN_PROGRESS: S.UNABLE_REPLY},
        NoticeKind.REPLIED,
        needs_reason=True,
    ),
    # 관리자
    "set_team": Move(Role.ADMIN, {S.TEAM_WAIT: S.CHECKED}, NoticeKind.TEAM_SET),
}

# 2단계 기능. API 를 만들 때까지 버튼을 보여 주지 않는다
NOT_READY = {"approver_edit"}


def allowed_actions(status: str, role: str) -> list[str]:
    """이 상태에서 이 역할이 할 수 있는 일. 화면은 이것만 보고 버튼을 그린다."""
    return [
        action
        for action, move in MOVES.items()
        if move.role == role and status in move.moves and action not in NOT_READY
    ]
