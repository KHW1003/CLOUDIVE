"""DB 에 저장하는 영어 코드. 화면의 한국어는 frontend/src/lib/codes.ts 에 있다."""

from enum import StrEnum


class Role(StrEnum):
    WRITER = "writer"
    APPROVER = "approver"
    RECEIVER = "receiver"
    ADMIN = "admin"


class Theme(StrEnum):
    SYSTEM = "system"
    LIGHT = "light"
    DARK = "dark"


class DataKind(StrEnum):
    SYNTHETIC = "synthetic"
    PROVIDED = "provided"


class RunStatus(StrEnum):
    RUNNING = "running"
    DONE = "done"
    FAILED = "failed"


class CaseKind(StrEnum):
    INCREASE = "increase"
    IDLE = "idle"


class Grade(StrEnum):
    CAUTION = "caution"
    WARNING = "warning"


class CaseStatus(StrEnum):
    NEW = "new"
    CHECKED = "checked"
    TEAM_WAIT = "team_wait"
    DRAFTING = "drafting"
    APPROVAL_WAIT = "approval_wait"
    AUTHOR_CHECK = "author_check"
    REJECTED = "rejected"
    DELIVERED = "delivered"
    IN_PROGRESS = "in_progress"
    DONE_REPLY = "done_reply"
    UNABLE_REPLY = "unable_reply"
    CANCELED = "canceled"
    CLOSED = "closed"
    DISMISSED = "dismissed"


class NoticeKind(StrEnum):
    WARNING = "warning"
    CAUTION_GROUP = "caution_group"
    REMINDER = "reminder"
    TEAM_NEEDED = "team_needed"
    TEAM_SET = "team_set"
    APPROVAL_NEEDED = "approval_needed"
    REJECTED = "rejected"
    EDITED = "edited"
    DELIVERED = "delivered"
    REPLIED = "replied"
    CANCELED = "canceled"
    OVERDUE = "overdue"
    SYSTEM_FAILED = "system_failed"


class EventType(StrEnum):
    FOUND = "found"
    STATUS = "status"
    GRADE_UP = "grade_up"
    TEAM_SET = "team_set"


class LlmPurpose(StrEnum):
    INVESTIGATE = "investigate"
    REQUEST_DRAFT = "request_draft"
    BRIEFING = "briefing"
    MONTHLY = "monthly"
