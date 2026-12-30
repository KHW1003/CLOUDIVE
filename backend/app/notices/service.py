"""알림 (담당 세환). 받는 사람은 분석서 5.2와 명세서 3장, 문구는 명세서 5.4를 따른다."""

from datetime import UTC, date, datetime, timedelta, timezone
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy.orm import Session

from app.auth.models import User
from app.cases.models import Case
from app.common.codes import Grade, NoticeKind, Role
from app.common.errors import ApiError
from app.common.schemas import Page, PageParams
from app.detection.models import DetectionResult, DetectionRun
from app.notices import repository
from app.notices.models import Notification
from app.notices.schemas import NoticeOut
from app.settings.service import get_settings

KST = timezone(timedelta(hours=9))


def notify(
    db: Session,
    *,
    kind: NoticeKind,
    base_date: date,
    case_id: int | None = None,
    count: int | None = None,
    visible_at: datetime | None = None,
) -> int:
    """받을 사람을 kind 로 찾아 알림을 넣고, 새로 넣은 수를 돌려준다. commit 은 하지 않는다."""
    team_id = None
    if kind == NoticeKind.CAUTION_GROUP:
        key = f"{kind}:{base_date}" + (f":{case_id}" if case_id else "")
        messages = {Role.WRITER: f"확인할 주의가 {count}건 있습니다."}
    elif kind == NoticeKind.SYSTEM_FAILED:
        key = f"{kind}:{base_date}"
        messages = {Role.ADMIN: "자동 탐지나 적재가 실패했습니다. 데이터 관리에서 확인해 주십시오."}
    else:
        target = db.get_one(Case, case_id)
        # 반려처럼 같은 건에서 여러 번 생기는 일은 version 으로 나눈다
        key = f"{kind}:{target.id}:{target.version}"
        if kind in (NoticeKind.WARNING, NoticeKind.REMINDER):
            key = f"{kind}:{target.id}"
            messages = _case_messages(db, kind, target, base_date)
        elif kind == NoticeKind.TEAM_NEEDED:
            messages = {Role.ADMIN: "확인 부서를 지정해야 하는 비용이 있습니다."}
        elif kind == NoticeKind.TEAM_SET:
            messages = {
                Role.WRITER: f"{target.project_id}의 {target.service} 확인 부서가 정해졌습니다."
            }
        else:
            request, author, team = repository.find_request(db, target.id)
            team_id = request.team_id
            if kind == NoticeKind.OVERDUE:
                key = f"{kind}:{target.id}:{request.request_no}"
            # 승인하는 순간에는 due_date 가 아직 비어 있을 수 있어 같은 방법으로 계산한다
            due = base_date + timedelta(days=request.due_days)
            messages = _request_messages(kind, author, team, due)

    return repository.add_notices(
        db,
        [
            {
                "user_id": user_id,
                "kind": kind,
                "case_id": case_id,
                "message": message,
                "dedupe_key": key,
                "base_date": base_date,
                "visible_at": visible_at or datetime.now(UTC),
            }
            for role, message in messages.items()
            for user_id in repository.find_user_ids(db, role, team_id)
        ],
    )


def _case_messages(db: Session, kind: NoticeKind, target: Case, base_date: date) -> dict[Role, str]:
    name = f"{target.project_id}의 {target.service}"
    if kind == NoticeKind.REMINDER:
        # 작성자에게 먼저, 다음 기준일에도 열지 않았으면 승인자에게 (RQ-ALERT-07)
        is_second = repository.was_reminded(db, target.id, before=base_date)
        text = f"아직 확인하지 않은 경고가 있습니다. {name}를 확인해 주십시오."
        return {Role.APPROVER if is_second else Role.WRITER: text}
    rate = db.get_one(DetectionResult, target.result_id).increase_rate
    if rate is None:
        return {Role.WRITER: f"{name}에 새 비용이 생겼습니다."}
    percent = (rate * 100).quantize(Decimal("0.1"), ROUND_HALF_UP)
    return {Role.WRITER: f"{name} 비용이 지난 4주 평균보다 {percent:,}% 늘었습니다."}


def _request_messages(kind: NoticeKind, author: str, team: str, due: date) -> dict[Role, str]:
    return {
        NoticeKind.APPROVAL_NEEDED: {
            Role.APPROVER: f"{author} 님이 요청서 승인을 요청했습니다.",
        },
        NoticeKind.REJECTED: {
            Role.WRITER: "요청서가 반려되었습니다. 이유를 확인해 주십시오.",
        },
        NoticeKind.EDITED: {
            Role.WRITER: "승인자가 요청서의 문구를 고쳤습니다. 내용을 확인해 주십시오.",
        },
        NoticeKind.DELIVERED: {
            Role.RECEIVER: f"{team}에 새 조치 요청서가 도착했습니다. "
            f"{due.month}월 {due.day}일까지 회신해 주십시오.",
            Role.WRITER: f"요청서가 승인되어 {team}에 전달되었습니다.",
        },
        NoticeKind.REPLIED: {
            Role.WRITER: f"{team}에서 회신했습니다. 내용을 확인해 주십시오.",
        },
        NoticeKind.CANCELED: dict.fromkeys(
            (Role.RECEIVER, Role.APPROVER), "요청서가 취소되었습니다. 이유를 확인해 주십시오."
        ),
        NoticeKind.OVERDUE: dict.fromkeys(
            (Role.RECEIVER, Role.WRITER), "회신 기한이 지난 요청서가 있습니다."
        ),
    }[kind]


def send_case_alerts(db: Session, run_id: int, *, is_auto: bool = False) -> None:
    """탐지가 끝난 뒤 경고와 주의를 알린다 (F-20-04).

    매일 저절로 도는 탐지는 is_auto=True 로 부른다. 그러면 설정한 알림 시각부터 보인다.
    """
    base_date = db.get_one(DetectionRun, run_id).base_date
    settings = get_settings(db)
    visible_at = None
    if is_auto:
        visible_at = datetime.now(KST).replace(
            hour=settings.notify_hour, minute=0, second=0, microsecond=0
        )
    for case_id in repository.find_new_warnings(db, base_date):
        notify(
            db,
            kind=NoticeKind.WARNING,
            base_date=base_date,
            case_id=case_id,
            visible_at=visible_at,
        )
    cautions = repository.find_new_cautions(db, base_date)
    # 묶어 알리기를 끄면 건마다 하나씩 알린다
    groups = [(None, len(cautions))] if settings.group_cautions else [(one, 1) for one in cautions]
    for case_id, count in groups:
        if count:
            notify(
                db,
                kind=NoticeKind.CAUTION_GROUP,
                base_date=base_date,
                case_id=case_id,
                count=count,
                visible_at=visible_at,
            )


def read_notices(db: Session, user: User, paging: PageParams) -> Page[NoticeOut]:
    rows, total = repository.find_notices(
        db, user.id, datetime.now(UTC), paging.offset, paging.size
    )
    return Page(
        items=[
            NoticeOut(
                id=notice.id,
                kind=notice.kind,
                text=notice.message,
                about=f"{project_id} {service}" if project_id else None,
                base_date=notice.base_date,
                is_read=notice.read_at is not None,
                link=_link_to(notice, user.role, request_id),
            )
            for notice, project_id, service, request_id in rows
        ],
        total=total,
        page=paging.page,
        size=paging.size,
    )


def _link_to(notice: Notification, role: str, request_id: int | None) -> str:
    """알림을 누르면 가는 화면 (F-03-01)."""
    match notice.kind:
        case NoticeKind.SYSTEM_FAILED:
            return "/data"
        case NoticeKind.CAUTION_GROUP if notice.case_id is None:
            # 그새 닫은 건도 보여야 알림의 건수와 맞는다
            return f"/cases?state=all&grade={Grade.CAUTION}&found_date={notice.base_date}"
        case NoticeKind.TEAM_NEEDED:
            return f"/tags?id={notice.case_id}"
        case (
            NoticeKind.WARNING
            | NoticeKind.REMINDER
            | NoticeKind.CAUTION_GROUP
            | NoticeKind.TEAM_SET
        ):
            return f"/cases/{notice.case_id}"
        case NoticeKind.APPROVAL_NEEDED:
            return f"/approvals?id={request_id}"
    # 나머지는 모두 요청서의 알림이다
    return f"/inbox?id={request_id}" if role == Role.RECEIVER else f"/requests/{request_id}"


def read_notice(db: Session, notice_id: int, user: User) -> None:
    """읽음으로 바꾼다. 남의 알림과 아직 보이지 않는 알림은 없는 것으로 답한다."""
    now = datetime.now(UTC)
    notice = repository.find_notice(db, notice_id, user.id, now)
    if notice is None:
        raise ApiError("not_found")
    notice.read_at = notice.read_at or now
