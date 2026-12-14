#!/usr/bin/env python3
"""Phase 11 CI guard for Supabase migrations.

Fails (exit 1) when:
- a migration file is empty,
- destructive statements appear (DROP TABLE/COLUMN, TRUNCATE, DELETE FROM
  without WHERE), or
- the Phase 10 workspace migration loses any expected table/policy.

Run from the frontend repo root: python3 scripts/validate_migrations.py
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MIGRATIONS = ROOT / "supabase" / "migrations"

EXPECTED_PHASE14_TABLES = [
    "marketplace_creators",
    "marketplace_resources",
    "marketplace_resource_versions",
    "marketplace_resource_payloads",
    "marketplace_installations",
    "marketplace_purchases",
    "marketplace_reviews",
    "marketplace_moderation_records",
]

EXPECTED_PHASE13_TABLES = [
    "billing_plans",
    "billing_customers",
    "subscriptions",
    "payment_transactions",
    "billing_invoices",
    "billing_refunds",
    "billing_webhook_events",
    "credit_accounts",
    "credit_transactions",
    "usage_events",
    "billing_audit_log",
]

EXPECTED_PHASE12_TABLES = [
    "developer_api_keys",
    "developer_api_usage",
    "developer_idempotency_keys",
    "developer_events",
    "webhook_endpoints",
    "webhook_deliveries",
]

EXPECTED_PHASE10_TABLES = [
    "workspaces",
    "workspace_members",
    "workspace_invites",
    "clients",
    "project_collaborators",
    "project_activity",
    "studio_comments",
    "review_requests",
    "notifications",
    "notification_preferences",
    "workspace_brand_profiles",
]

DESTRUCTIVE = [
    re.compile(r"\bDROP\s+TABLE\b", re.IGNORECASE),
    re.compile(r"\bDROP\s+COLUMN\b", re.IGNORECASE),
    re.compile(r"\bTRUNCATE\b", re.IGNORECASE),
    re.compile(r"\bDELETE\s+FROM\b(?!\s+[^;]*\bWHERE\b)", re.IGNORECASE),
]


def main() -> int:
    errors: list[str] = []
    files = sorted(MIGRATIONS.glob("*.sql"))
    if not files:
        errors.append(f"No migration files found under {MIGRATIONS}")
    for path in files:
        text = path.read_text(encoding="utf-8")
        if not text.strip():
            errors.append(f"{path.name}: empty migration")
        for pattern in DESTRUCTIVE:
            if pattern.search(text):
                errors.append(f"{path.name}: destructive statement matched {pattern.pattern!r}")
        if "workspace_phase10" in path.name:
            for table in EXPECTED_PHASE10_TABLES:
                if f"create table if not exists public.{table}" not in text:
                    errors.append(f"{path.name}: missing expected table public.{table}")
            if "enable row level security" not in text:
                errors.append(f"{path.name}: RLS is not enabled")
            if "can_access_project" not in text:
                errors.append(f"{path.name}: missing can_access_project helper")
        if "developer_platform_phase12" in path.name:
            for table in EXPECTED_PHASE12_TABLES:
                if f"create table if not exists public.{table}" not in text:
                    errors.append(f"{path.name}: missing expected table public.{table}")
            if "enable row level security" not in text:
                errors.append(f"{path.name}: RLS is not enabled")
            if "dedupe_key" not in text:
                errors.append(f"{path.name}: missing outbox dedupe_key")
        if "billing_phase13" in path.name:
            for table in EXPECTED_PHASE13_TABLES:
                if f"create table if not exists public.{table}" not in text:
                    errors.append(f"{path.name}: missing expected table public.{table}")
            if "enable row level security" not in text:
                errors.append(f"{path.name}: RLS is not enabled")
            if "amount_minor" not in text:
                errors.append(f"{path.name}: missing integer minor-unit money columns")
            if "apply_credit_transaction" not in text:
                errors.append(f"{path.name}: missing credit ledger function")
        if "marketplace_phase14" in path.name:
            for table in EXPECTED_PHASE14_TABLES:
                if f"create table if not exists public.{table}" not in text:
                    errors.append(f"{path.name}: missing expected table public.{table}")
            if "enable row level security" not in text:
                errors.append(f"{path.name}: RLS is not enabled")
            if "revoke all on public.marketplace_resource_payloads" not in text:
                errors.append(f"{path.name}: payload table must stay service-role only")
    if errors:
        print("Migration validation FAILED:")
        for error in errors:
            print(f" - {error}")
        return 1
    print(f"Migration validation passed ({len(files)} file(s), Phase 10 + Phase 12 + Phase 13 + Phase 14 tables/RLS intact).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
