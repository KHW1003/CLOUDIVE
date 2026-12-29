"""상태 이동 규칙표가 API 설계서 2.4와 같은지 본다 (담당 채은)."""

import pytest

from app.requests.rules import MOVES

TABLE = [
    ("open", "writer", "new", "checked"),
    ("write_request", "writer", "checked done_reply unable_reply canceled", "drafting"),
    ("save", "writer", "drafting", "drafting"),
    ("submit", "writer", "drafting", "approval_wait"),
    ("withdraw", "writer", "approval_wait", "drafting"),
    ("agree", "writer", "author_check", "approval_wait"),
    ("revise", "writer", "author_check rejected", "drafting"),
    ("cancel", "writer", "delivered in_progress", "canceled"),
    ("close", "writer", "done_reply unable_reply", "closed"),
    (
        "dismiss",
        "writer",
        "new checked team_wait drafting approval_wait author_check rejected unable_reply canceled",
        "dismissed",
    ),
    ("approve", "approver", "approval_wait", "delivered"),
    ("reject", "approver", "approval_wait", "rejected"),
    ("approver_edit", "approver", "approval_wait", "author_check"),
    ("start", "receiver", "delivered", "in_progress"),
    ("complete", "receiver", "delivered in_progress", "done_reply"),
    ("unable", "receiver", "delivered in_progress", "unable_reply"),
    ("set_team", "admin", "team_wait", "checked"),
]


@pytest.mark.parametrize(("action", "role", "before", "after"), TABLE)
def test_moves_match_design(action: str, role: str, before: str, after: str) -> None:
    move = MOVES[action]
    assert move.role == role
    assert move.moves == dict.fromkeys(before.split(), after)


def test_no_extra_action() -> None:
    assert set(MOVES) == {row[0] for row in TABLE}


def test_actions_that_need_reason() -> None:
    needs = {action for action, move in MOVES.items() if move.needs_reason}
    assert needs == {"cancel", "dismiss", "reject", "complete", "unable"}
