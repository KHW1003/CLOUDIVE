"""표 23개, 고칠 수 없는 표의 트리거, 공용 설정의 처음 값

Revision ID: 0001
Revises:
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0001"
down_revision: str | None = None
# 고치거나 한 줄씩 지울 수 없는 표 (RQ-FLOW-01, 07). 처음 상태로 되돌릴 때의 TRUNCATE 는 된다
LOCKED_TABLES = ("case_events", "request_versions")

branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "app_state",
        sa.Column("id", sa.BigInteger(), server_default="1", autoincrement=False, nullable=False),
        sa.Column("data_kind", sa.Text(), nullable=False),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("base_date", sa.Date(), nullable=False),
        sa.Column("last_date", sa.Date(), nullable=False),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "data_kind IN ('synthetic', 'provided')", name=op.f("ck_app_state_data_kind")
        ),
        sa.CheckConstraint(
            "base_date BETWEEN start_date AND last_date", name=op.f("ck_app_state_base_date")
        ),
        sa.CheckConstraint("id = 1", name=op.f("ck_app_state_single_row")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_app_state")),
    )
    op.create_table(
        "load_runs",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("data_kind", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("raw_hash", sa.Text(), nullable=False),
        sa.Column("mart_hash", sa.Text(), nullable=False),
        sa.Column("raw_rows", sa.Integer(), nullable=True),
        sa.Column("mart_rows", sa.Integer(), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column(
            "started_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "data_kind IN ('synthetic', 'provided')", name=op.f("ck_load_runs_data_kind")
        ),
        sa.CheckConstraint(
            "status IN ('running', 'done', 'failed')", name=op.f("ck_load_runs_status")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_load_runs")),
    )
    op.create_table(
        "teams",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("code", sa.Text(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_teams")),
        sa.UniqueConstraint("code", name=op.f("uq_teams_code")),
    )
    op.create_table(
        "billing_raw",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("load_run_id", sa.BigInteger(), nullable=False),
        sa.Column("line_item_id", sa.Text(), nullable=False),
        sa.Column("usage_date", sa.Date(), nullable=False),
        sa.Column("invoice_month", sa.Text(), nullable=True),
        sa.Column("account_id", sa.Text(), nullable=True),
        sa.Column("project_id", sa.Text(), nullable=False),
        sa.Column("service", sa.Text(), nullable=False),
        sa.Column("sku", sa.Text(), nullable=True),
        sa.Column("region", sa.Text(), nullable=True),
        sa.Column("usage_amount", sa.Numeric(precision=20, scale=6), nullable=True),
        sa.Column("cost", sa.Numeric(precision=20, scale=6), nullable=False),
        sa.Column("resource_id", sa.Text(), nullable=True),
        sa.Column("tag_team", sa.Text(), nullable=True),
        sa.Column("tag_env", sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(
            ["load_run_id"], ["load_runs.id"], name=op.f("fk_billing_raw_load_run_id")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_billing_raw")),
        sa.UniqueConstraint("line_item_id", name=op.f("uq_billing_raw_line_item_id")),
    )
    op.create_index(
        op.f("ix_billing_raw_project_id_service_usage_date"),
        "billing_raw",
        ["project_id", "service", "usage_date"],
        unique=False,
    )
    op.create_index(
        op.f("ix_billing_raw_sku_usage_date"), "billing_raw", ["sku", "usage_date"], unique=False
    )
    op.create_table(
        "cost_daily",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("load_run_id", sa.BigInteger(), nullable=False),
        sa.Column("usage_date", sa.Date(), nullable=False),
        sa.Column("invoice_month", sa.Text(), nullable=True),
        sa.Column("account_id", sa.Text(), nullable=True),
        sa.Column("project_id", sa.Text(), nullable=False),
        sa.Column("service", sa.Text(), nullable=False),
        sa.Column("region", sa.Text(), nullable=True),
        sa.Column("tag_team", sa.Text(), nullable=True),
        sa.Column("tag_env", sa.Text(), nullable=True),
        sa.Column("total_usage_amount", sa.Numeric(precision=20, scale=6), nullable=True),
        sa.Column("total_cost", sa.Numeric(precision=20, scale=6), nullable=False),
        sa.Column("resource_count", sa.Integer(), nullable=True),
        sa.Column("line_item_count", sa.Integer(), nullable=True),
        sa.ForeignKeyConstraint(
            ["load_run_id"], ["load_runs.id"], name=op.f("fk_cost_daily_load_run_id")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_cost_daily")),
    )
    op.create_index(
        op.f("ix_cost_daily_project_id_service_usage_date"),
        "cost_daily",
        ["project_id", "service", "usage_date"],
        unique=False,
    )
    op.create_index(op.f("ix_cost_daily_usage_date"), "cost_daily", ["usage_date"], unique=False)
    op.create_table(
        "quality_checks",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("load_run_id", sa.BigInteger(), nullable=False),
        sa.Column("source", sa.Text(), nullable=False),
        sa.Column("check_code", sa.Text(), nullable=False),
        sa.Column("item_count", sa.Integer(), nullable=False),
        sa.Column("action", sa.Text(), nullable=False),
        sa.CheckConstraint("action IN ('excluded', 'kept')", name=op.f("ck_quality_checks_action")),
        sa.CheckConstraint(
            "source IN ('raw', 'mart', 'both')", name=op.f("ck_quality_checks_source")
        ),
        sa.ForeignKeyConstraint(
            ["load_run_id"], ["load_runs.id"], name=op.f("fk_quality_checks_load_run_id")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_quality_checks")),
        sa.UniqueConstraint(
            "load_run_id",
            "source",
            "check_code",
            name=op.f("uq_quality_checks_load_run_id_source_check_code"),
        ),
    )
    op.create_table(
        "users",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("email", sa.Text(), nullable=False),
        sa.Column("password_hash", sa.Text(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("role", sa.Text(), nullable=False),
        sa.Column("team_id", sa.BigInteger(), nullable=True),
        sa.Column("theme", sa.Text(), server_default="system", nullable=False),
        sa.Column("failed_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("locked_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "(role = 'receiver') = (team_id IS NOT NULL)", name=op.f("ck_users_receiver_team")
        ),
        sa.CheckConstraint(
            "role IN ('writer', 'approver', 'receiver', 'admin')", name=op.f("ck_users_role")
        ),
        sa.CheckConstraint("theme IN ('system', 'light', 'dark')", name=op.f("ck_users_theme")),
        sa.CheckConstraint("email = lower(email)", name=op.f("ck_users_email_lower")),
        sa.ForeignKeyConstraint(["team_id"], ["teams.id"], name=op.f("fk_users_team_id")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_users")),
        sa.UniqueConstraint("email", name=op.f("uq_users_email")),
    )
    op.create_table(
        "llm_calls",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("purpose", sa.Text(), nullable=False),
        sa.Column("case_id", sa.BigInteger(), nullable=True),
        sa.Column("called_by", sa.BigInteger(), nullable=True),
        sa.Column("model_name", sa.Text(), nullable=False),
        sa.Column("prompt_version", sa.Text(), nullable=False),
        sa.Column("input", sa.Text(), nullable=False),
        sa.Column("output", sa.Text(), nullable=True),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("input_tokens", sa.Integer(), nullable=True),
        sa.Column("output_tokens", sa.Integer(), nullable=True),
        sa.Column("cost", sa.Numeric(precision=12, scale=6), nullable=True),
        sa.Column("duration_ms", sa.Integer(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "purpose IN ('investigate', 'request_draft', 'briefing', 'monthly')",
            name=op.f("ck_llm_calls_purpose"),
        ),
        sa.CheckConstraint(
            "status IN ('success', 'failed', 'timeout', 'wrong_number')",
            name=op.f("ck_llm_calls_status"),
        ),
        sa.ForeignKeyConstraint(["called_by"], ["users.id"], name=op.f("fk_llm_calls_called_by")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_llm_calls")),
    )
    op.create_table(
        "settings_versions",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("caution_rate", sa.Numeric(precision=9, scale=4), nullable=False),
        sa.Column("warning_rate", sa.Numeric(precision=9, scale=4), nullable=False),
        sa.Column("caution_share", sa.Numeric(precision=9, scale=4), nullable=False),
        sa.Column("warning_share", sa.Numeric(precision=9, scale=4), nullable=False),
        sa.Column("cost_limit", sa.Numeric(precision=20, scale=6), nullable=True),
        sa.Column("group_cautions", sa.Boolean(), nullable=False),
        sa.Column("notify_hour", sa.Integer(), nullable=False),
        sa.Column("due_days", sa.Integer(), nullable=False),
        sa.Column("remind_days", sa.Integer(), nullable=False),
        sa.Column("change_kind", sa.Text(), nullable=False),
        sa.Column("changed_by", sa.BigInteger(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "change_kind IN ('initial', 'edit', 'reset')",
            name=op.f("ck_settings_versions_change_kind"),
        ),
        sa.CheckConstraint(
            "caution_rate BETWEEN 0.10 AND 3.00", name=op.f("ck_settings_versions_caution_rate")
        ),
        sa.CheckConstraint(
            "caution_share BETWEEN 0 AND 1", name=op.f("ck_settings_versions_caution_share")
        ),
        sa.CheckConstraint("cost_limit >= 0", name=op.f("ck_settings_versions_cost_limit")),
        sa.CheckConstraint("due_days BETWEEN 1 AND 30", name=op.f("ck_settings_versions_due_days")),
        sa.CheckConstraint(
            "notify_hour BETWEEN 0 AND 23", name=op.f("ck_settings_versions_notify_hour")
        ),
        sa.CheckConstraint(
            "remind_days BETWEEN 1 AND 7", name=op.f("ck_settings_versions_remind_days")
        ),
        sa.CheckConstraint(
            "warning_rate > caution_rate AND warning_rate <= 5.00",
            name=op.f("ck_settings_versions_warning_rate"),
        ),
        sa.CheckConstraint(
            "warning_share BETWEEN caution_share AND 1",
            name=op.f("ck_settings_versions_warning_share"),
        ),
        sa.ForeignKeyConstraint(
            ["changed_by"], ["users.id"], name=op.f("fk_settings_versions_changed_by")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_settings_versions")),
    )
    op.create_table(
        "user_sessions",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("token_hash", sa.Text(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name=op.f("fk_user_sessions_user_id")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_user_sessions")),
        sa.UniqueConstraint("token_hash", name=op.f("uq_user_sessions_token_hash")),
    )
    op.create_index(op.f("ix_user_sessions_user_id"), "user_sessions", ["user_id"], unique=False)
    op.create_table(
        "detection_runs",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("base_date", sa.Date(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("model_name", sa.Text(), nullable=False),
        sa.Column("used_fallback", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("settings_id", sa.BigInteger(), nullable=False),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column(
            "started_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("kind IN ('daily', 'backfill')", name=op.f("ck_detection_runs_kind")),
        sa.CheckConstraint(
            "status IN ('running', 'done', 'failed')", name=op.f("ck_detection_runs_status")
        ),
        sa.ForeignKeyConstraint(
            ["settings_id"], ["settings_versions.id"], name=op.f("fk_detection_runs_settings_id")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_detection_runs")),
    )
    op.create_index(
        "uq_detection_runs_done",
        "detection_runs",
        ["base_date"],
        unique=True,
        postgresql_where=sa.text("status = 'done'"),
    )
    op.create_table(
        "monthly_summaries",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("month", sa.Date(), nullable=False),
        sa.Column("version_no", sa.Integer(), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("numbers", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("llm_call_id", sa.BigInteger(), nullable=False),
        sa.Column("created_by", sa.BigInteger(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"], name=op.f("fk_monthly_summaries_created_by")
        ),
        sa.ForeignKeyConstraint(
            ["llm_call_id"], ["llm_calls.id"], name=op.f("fk_monthly_summaries_llm_call_id")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_monthly_summaries")),
        sa.UniqueConstraint(
            "month", "version_no", name=op.f("uq_monthly_summaries_month_version_no")
        ),
    )
    op.create_table(
        "detection_results",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("run_id", sa.BigInteger(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("project_id", sa.Text(), nullable=False),
        sa.Column("service", sa.Text(), nullable=False),
        sa.Column("sku", sa.Text(), nullable=True),
        sa.Column("result_code", sa.Text(), nullable=False),
        sa.Column("recent_cost", sa.Numeric(precision=20, scale=6), nullable=False),
        sa.Column("baseline_cost", sa.Numeric(precision=20, scale=6), nullable=True),
        sa.Column("expected_cost", sa.Numeric(precision=20, scale=6), nullable=True),
        sa.Column("expected_low", sa.Numeric(precision=20, scale=6), nullable=True),
        sa.Column("expected_high", sa.Numeric(precision=20, scale=6), nullable=True),
        sa.Column("increase_amount", sa.Numeric(precision=20, scale=6), nullable=True),
        sa.Column("increase_rate", sa.Numeric(precision=9, scale=4), nullable=True),
        sa.Column("share", sa.Numeric(precision=9, scale=4), nullable=True),
        sa.Column("is_over", sa.Boolean(), nullable=False),
        sa.Column("usage_ratio", sa.Numeric(precision=9, scale=4), nullable=True),
        sa.Column("cost_ratio", sa.Numeric(precision=9, scale=4), nullable=True),
        sa.CheckConstraint("kind IN ('increase', 'idle')", name=op.f("ck_detection_results_kind")),
        sa.CheckConstraint(
            "result_code IN ('normal', 'new_cost', 'short_history')",
            name=op.f("ck_detection_results_result_code"),
        ),
        sa.ForeignKeyConstraint(
            ["run_id"], ["detection_runs.id"], name=op.f("fk_detection_results_run_id")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_detection_results")),
    )
    op.create_index(
        op.f("ix_detection_results_project_id_service_run_id"),
        "detection_results",
        ["project_id", "service", "run_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_detection_results_run_id"), "detection_results", ["run_id"], unique=False
    )
    op.create_table(
        "cases",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("project_id", sa.Text(), nullable=False),
        sa.Column("service", sa.Text(), nullable=False),
        sa.Column("sku", sa.Text(), nullable=True),
        sa.Column("grade", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), server_default="new", nullable=False),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.Column("run_id", sa.BigInteger(), nullable=False),
        sa.Column("result_id", sa.BigInteger(), nullable=False),
        sa.Column("found_date", sa.Date(), nullable=False),
        sa.Column("increase_amount", sa.Numeric(precision=20, scale=6), nullable=False),
        sa.Column("is_declining", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("team_id", sa.BigInteger(), nullable=True),
        sa.Column("team_source", sa.Text(), nullable=True),
        sa.Column("warned_date", sa.Date(), nullable=True),
        sa.Column("warning_opened_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("closed_date", sa.Date(), nullable=True),
        sa.Column("closed_amount", sa.Numeric(precision=20, scale=6), nullable=True),
        sa.Column("dismiss_reason", sa.Text(), nullable=True),
        sa.Column("dismiss_note", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "dismiss_reason IN ('planned', 'temporary', 'false_alarm', 'other')",
            name=op.f("ck_cases_dismiss_reason"),
        ),
        sa.CheckConstraint("grade IN ('caution', 'warning')", name=op.f("ck_cases_grade")),
        sa.CheckConstraint("kind IN ('increase', 'idle')", name=op.f("ck_cases_kind")),
        sa.CheckConstraint(
            "status <> 'dismissed' OR dismiss_reason IS NOT NULL",
            name=op.f("ck_cases_dismiss_needs_reason"),
        ),
        sa.CheckConstraint(
            "status IN ('new', 'checked', 'team_wait', 'drafting', 'approval_wait', 'author_check', 'rejected', 'delivered', 'in_progress', 'done_reply', 'unable_reply', 'canceled', 'closed', 'dismissed')",
            name=op.f("ck_cases_status"),
        ),
        sa.CheckConstraint("team_source IN ('tag', 'admin')", name=op.f("ck_cases_team_source")),
        sa.ForeignKeyConstraint(
            ["result_id"], ["detection_results.id"], name=op.f("fk_cases_result_id")
        ),
        sa.ForeignKeyConstraint(["run_id"], ["detection_runs.id"], name=op.f("fk_cases_run_id")),
        sa.ForeignKeyConstraint(["team_id"], ["teams.id"], name=op.f("fk_cases_team_id")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_cases")),
    )
    op.create_index(
        op.f("ix_cases_status_grade_increase_amount"),
        "cases",
        ["status", "grade", "increase_amount"],
        unique=False,
    )
    op.create_index(
        "uq_cases_open",
        "cases",
        ["kind", "project_id", "service", "sku"],
        unique=True,
        postgresql_nulls_not_distinct=True,
        postgresql_where=sa.text("status NOT IN ('closed', 'dismissed')"),
    )
    op.create_table(
        "briefing_items",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("base_date", sa.Date(), nullable=False),
        sa.Column("rank_no", sa.Integer(), nullable=False),
        sa.Column("case_id", sa.BigInteger(), nullable=False),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column("llm_call_id", sa.BigInteger(), nullable=True),
        sa.CheckConstraint("rank_no BETWEEN 1 AND 3", name=op.f("ck_briefing_items_rank_no")),
        sa.ForeignKeyConstraint(["case_id"], ["cases.id"], name=op.f("fk_briefing_items_case_id")),
        sa.ForeignKeyConstraint(
            ["llm_call_id"], ["llm_calls.id"], name=op.f("fk_briefing_items_llm_call_id")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_briefing_items")),
        sa.UniqueConstraint(
            "base_date", "rank_no", name=op.f("uq_briefing_items_base_date_rank_no")
        ),
    )
    op.create_table(
        "case_team_shares",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("case_id", sa.BigInteger(), nullable=False),
        sa.Column("team_id", sa.BigInteger(), nullable=True),
        sa.Column("increase_amount", sa.Numeric(precision=20, scale=6), nullable=False),
        sa.ForeignKeyConstraint(
            ["case_id"], ["cases.id"], name=op.f("fk_case_team_shares_case_id")
        ),
        sa.ForeignKeyConstraint(
            ["team_id"], ["teams.id"], name=op.f("fk_case_team_shares_team_id")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_case_team_shares")),
    )
    op.create_index(
        op.f("ix_case_team_shares_case_id"), "case_team_shares", ["case_id"], unique=False
    )
    op.create_table(
        "investigations",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("case_id", sa.BigInteger(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("cause_code", sa.Text(), nullable=True),
        sa.Column("summary", sa.Text(), nullable=True),
        sa.Column("check_points", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("base_date", sa.Date(), nullable=False),
        sa.Column("requested_by", sa.BigInteger(), nullable=True),
        sa.Column("llm_call_id", sa.BigInteger(), nullable=True),
        sa.Column(
            "started_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "cause_code IN ('usage_up', 'new_resource', 'pricier_sku', 'idle', 'moved')",
            name=op.f("ck_investigations_cause_code"),
        ),
        sa.CheckConstraint(
            "status IN ('running', 'done', 'held', 'failed')", name=op.f("ck_investigations_status")
        ),
        sa.ForeignKeyConstraint(["case_id"], ["cases.id"], name=op.f("fk_investigations_case_id")),
        sa.ForeignKeyConstraint(
            ["llm_call_id"], ["llm_calls.id"], name=op.f("fk_investigations_llm_call_id")
        ),
        sa.ForeignKeyConstraint(
            ["requested_by"], ["users.id"], name=op.f("fk_investigations_requested_by")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_investigations")),
    )
    op.create_index(op.f("ix_investigations_case_id"), "investigations", ["case_id"], unique=False)
    op.create_table(
        "notifications",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("case_id", sa.BigInteger(), nullable=True),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("dedupe_key", sa.Text(), nullable=False),
        sa.Column("base_date", sa.Date(), nullable=False),
        sa.Column("visible_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "kind IN ('warning', 'caution_group', 'reminder', 'team_needed', 'team_set', 'approval_needed', 'rejected', 'edited', 'delivered', 'replied', 'canceled', 'overdue', 'system_failed')",
            name=op.f("ck_notifications_kind"),
        ),
        sa.ForeignKeyConstraint(["case_id"], ["cases.id"], name=op.f("fk_notifications_case_id")),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name=op.f("fk_notifications_user_id")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_notifications")),
        sa.UniqueConstraint(
            "user_id", "dedupe_key", name=op.f("uq_notifications_user_id_dedupe_key")
        ),
    )
    op.create_index(
        op.f("ix_notifications_user_id_read_at"),
        "notifications",
        ["user_id", "read_at"],
        unique=False,
    )
    op.create_table(
        "requests",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("case_id", sa.BigInteger(), nullable=False),
        sa.Column("request_no", sa.Integer(), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("author_id", sa.BigInteger(), nullable=False),
        sa.Column("team_id", sa.BigInteger(), nullable=False),
        sa.Column("base_date", sa.Date(), nullable=False),
        sa.Column("recent_cost", sa.Numeric(precision=20, scale=6), nullable=False),
        sa.Column("baseline_cost", sa.Numeric(precision=20, scale=6), nullable=True),
        sa.Column("increase_amount", sa.Numeric(precision=20, scale=6), nullable=False),
        sa.Column("increase_rate", sa.Numeric(precision=9, scale=4), nullable=True),
        sa.Column("other_shares", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("due_days", sa.Integer(), nullable=False),
        sa.Column("approver_id", sa.BigInteger(), nullable=True),
        sa.Column("delivered_date", sa.Date(), nullable=True),
        sa.Column("due_date", sa.Date(), nullable=True),
        sa.Column("reply_note", sa.Text(), nullable=True),
        sa.Column("replied_by", sa.BigInteger(), nullable=True),
        sa.Column("ended_status", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "ended_status IN ('new', 'checked', 'team_wait', 'drafting', 'approval_wait', 'author_check', 'rejected', 'delivered', 'in_progress', 'done_reply', 'unable_reply', 'canceled', 'closed', 'dismissed')",
            name=op.f("ck_requests_ended_status"),
        ),
        sa.CheckConstraint("approver_id <> author_id", name=op.f("ck_requests_not_own_approval")),
        sa.CheckConstraint(
            "delivered_date IS NULL OR approver_id IS NOT NULL",
            name=op.f("ck_requests_delivery_needs_approval"),
        ),
        sa.CheckConstraint("due_days BETWEEN 1 AND 30", name=op.f("ck_requests_due_days")),
        sa.ForeignKeyConstraint(
            ["approver_id"], ["users.id"], name=op.f("fk_requests_approver_id")
        ),
        sa.ForeignKeyConstraint(["author_id"], ["users.id"], name=op.f("fk_requests_author_id")),
        sa.ForeignKeyConstraint(["case_id"], ["cases.id"], name=op.f("fk_requests_case_id")),
        sa.ForeignKeyConstraint(["replied_by"], ["users.id"], name=op.f("fk_requests_replied_by")),
        sa.ForeignKeyConstraint(["team_id"], ["teams.id"], name=op.f("fk_requests_team_id")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_requests")),
        sa.UniqueConstraint("case_id", "request_no", name=op.f("uq_requests_case_id_request_no")),
    )
    op.create_index(
        op.f("ix_requests_team_id_delivered_date"),
        "requests",
        ["team_id", "delivered_date"],
        unique=False,
    )
    op.create_table(
        "tag_suggestions",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("case_id", sa.BigInteger(), nullable=False),
        sa.Column("tag_name", sa.Text(), nullable=False),
        sa.Column("rank_no", sa.Integer(), nullable=False),
        sa.Column("value", sa.Text(), nullable=False),
        sa.Column("confidence", sa.Numeric(precision=9, scale=4), nullable=False),
        sa.Column("model_name", sa.Text(), nullable=False),
        sa.CheckConstraint("tag_name IN ('team', 'env')", name=op.f("ck_tag_suggestions_tag_name")),
        sa.CheckConstraint("rank_no BETWEEN 1 AND 3", name=op.f("ck_tag_suggestions_rank_no")),
        sa.ForeignKeyConstraint(["case_id"], ["cases.id"], name=op.f("fk_tag_suggestions_case_id")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_tag_suggestions")),
        sa.UniqueConstraint(
            "case_id",
            "tag_name",
            "rank_no",
            name=op.f("uq_tag_suggestions_case_id_tag_name_rank_no"),
        ),
    )
    op.create_table(
        "case_events",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("case_id", sa.BigInteger(), nullable=False),
        sa.Column("request_id", sa.BigInteger(), nullable=True),
        sa.Column("event_type", sa.Text(), nullable=False),
        sa.Column("from_status", sa.Text(), nullable=True),
        sa.Column("to_status", sa.Text(), nullable=True),
        sa.Column("actor_id", sa.BigInteger(), nullable=True),
        sa.Column("base_date", sa.Date(), nullable=False),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "event_type IN ('found', 'status', 'grade_up', 'team_set')",
            name=op.f("ck_case_events_event_type"),
        ),
        sa.CheckConstraint(
            "from_status IN ('new', 'checked', 'team_wait', 'drafting', 'approval_wait', 'author_check', 'rejected', 'delivered', 'in_progress', 'done_reply', 'unable_reply', 'canceled', 'closed', 'dismissed')",
            name=op.f("ck_case_events_from_status"),
        ),
        sa.CheckConstraint(
            "to_status IN ('new', 'checked', 'team_wait', 'drafting', 'approval_wait', 'author_check', 'rejected', 'delivered', 'in_progress', 'done_reply', 'unable_reply', 'canceled', 'closed', 'dismissed')",
            name=op.f("ck_case_events_to_status"),
        ),
        sa.ForeignKeyConstraint(["actor_id"], ["users.id"], name=op.f("fk_case_events_actor_id")),
        sa.ForeignKeyConstraint(["case_id"], ["cases.id"], name=op.f("fk_case_events_case_id")),
        sa.ForeignKeyConstraint(
            ["request_id"], ["requests.id"], name=op.f("fk_case_events_request_id")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_case_events")),
    )
    op.create_index(
        op.f("ix_case_events_case_id_id"), "case_events", ["case_id", "id"], unique=False
    )
    op.create_table(
        "investigation_evidence",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("investigation_id", sa.BigInteger(), nullable=False),
        sa.Column("order_no", sa.Integer(), nullable=False),
        sa.Column("sentence", sa.Text(), nullable=False),
        sa.Column("query_name", sa.Text(), nullable=False),
        sa.Column("query_params", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("query_result", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.CheckConstraint(
            "query_name IN ('trend', 'sku_change', 'resource_count', 'project_move', 'tag_status')",
            name=op.f("ck_investigation_evidence_query_name"),
        ),
        sa.ForeignKeyConstraint(
            ["investigation_id"],
            ["investigations.id"],
            name=op.f("fk_investigation_evidence_investigation_id"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_investigation_evidence")),
    )
    op.create_index(
        op.f("ix_investigation_evidence_investigation_id"),
        "investigation_evidence",
        ["investigation_id"],
        unique=False,
    )
    op.create_table(
        "request_versions",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("request_id", sa.BigInteger(), nullable=False),
        sa.Column("version_no", sa.Integer(), nullable=False),
        sa.Column("written_by", sa.Text(), nullable=False),
        sa.Column("user_id", sa.BigInteger(), nullable=True),
        sa.Column("cause_text", sa.Text(), nullable=False),
        sa.Column("actual_reason", sa.Text(), nullable=True),
        sa.Column("action_text", sa.Text(), nullable=False),
        sa.Column("llm_call_id", sa.BigInteger(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "written_by IN ('ai', 'writer', 'approver')",
            name=op.f("ck_request_versions_written_by"),
        ),
        sa.ForeignKeyConstraint(
            ["llm_call_id"], ["llm_calls.id"], name=op.f("fk_request_versions_llm_call_id")
        ),
        sa.ForeignKeyConstraint(
            ["request_id"], ["requests.id"], name=op.f("fk_request_versions_request_id")
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_request_versions_user_id")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_request_versions")),
        sa.UniqueConstraint(
            "request_id", "version_no", name=op.f("uq_request_versions_request_id_version_no")
        ),
    )

    op.execute(
        """
        CREATE FUNCTION reject_change() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            RAISE EXCEPTION '% rows cannot be changed or deleted', TG_TABLE_NAME
                USING ERRCODE = 'restrict_violation';
        END $$
        """
    )
    for table in LOCKED_TABLES:
        op.execute(
            f"CREATE TRIGGER {table}_locked BEFORE UPDATE OR DELETE ON {table} "
            "FOR EACH ROW EXECUTE FUNCTION reject_change()"
        )

    # 요구사항 명세서 9.3의 기본값
    op.execute(
        """
        INSERT INTO settings_versions (
            caution_rate, warning_rate, caution_share, warning_share, cost_limit,
            group_cautions, notify_hour, due_days, remind_days, change_kind
        ) VALUES (0.30, 0.50, 0.05, 0.10, NULL, true, 9, 7, 1, 'initial')
        """
    )


def downgrade() -> None:
    op.drop_table("request_versions")
    op.drop_index(
        op.f("ix_investigation_evidence_investigation_id"), table_name="investigation_evidence"
    )
    op.drop_table("investigation_evidence")
    op.drop_index(op.f("ix_case_events_case_id_id"), table_name="case_events")
    op.drop_table("case_events")
    op.drop_table("tag_suggestions")
    op.drop_index(op.f("ix_requests_team_id_delivered_date"), table_name="requests")
    op.drop_table("requests")
    op.drop_index(op.f("ix_notifications_user_id_read_at"), table_name="notifications")
    op.drop_table("notifications")
    op.drop_index(op.f("ix_investigations_case_id"), table_name="investigations")
    op.drop_table("investigations")
    op.drop_index(op.f("ix_case_team_shares_case_id"), table_name="case_team_shares")
    op.drop_table("case_team_shares")
    op.drop_table("briefing_items")
    op.drop_index(
        "uq_cases_open",
        table_name="cases",
        postgresql_nulls_not_distinct=True,
        postgresql_where=sa.text("status NOT IN ('closed', 'dismissed')"),
    )
    op.drop_index(op.f("ix_cases_status_grade_increase_amount"), table_name="cases")
    op.drop_table("cases")
    op.drop_index(op.f("ix_detection_results_run_id"), table_name="detection_results")
    op.drop_index(
        op.f("ix_detection_results_project_id_service_run_id"), table_name="detection_results"
    )
    op.drop_table("detection_results")
    op.drop_table("monthly_summaries")
    op.drop_index(
        "uq_detection_runs_done",
        table_name="detection_runs",
        postgresql_where=sa.text("status = 'done'"),
    )
    op.drop_table("detection_runs")
    op.drop_index(op.f("ix_user_sessions_user_id"), table_name="user_sessions")
    op.drop_table("user_sessions")
    op.drop_table("settings_versions")
    op.drop_table("llm_calls")
    op.drop_table("users")
    op.drop_table("quality_checks")
    op.drop_index(op.f("ix_cost_daily_usage_date"), table_name="cost_daily")
    op.drop_index(op.f("ix_cost_daily_project_id_service_usage_date"), table_name="cost_daily")
    op.drop_table("cost_daily")
    op.drop_index(op.f("ix_billing_raw_sku_usage_date"), table_name="billing_raw")
    op.drop_index(op.f("ix_billing_raw_project_id_service_usage_date"), table_name="billing_raw")
    op.drop_table("billing_raw")
    op.drop_table("teams")
    op.drop_table("load_runs")
    op.drop_table("app_state")
    op.execute("DROP FUNCTION reject_change()")
