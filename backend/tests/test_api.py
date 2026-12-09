"""End-to-end FastAPI integration tests using ephemeral PostgreSQL schemas and synthetic Supabase JWTs.

Test Architecture:
- Spins up isolated PostgreSQL test schemas per suite using `Base.metadata.create_all()` (never mutates prod data).
- Generates synthetic EC (ES256 JWKS) and HS256 JWTs to exercise `get_current_user`, RBAC guards,
  CSV/XLSX staging/upload, Validation Lab edits/revalidation, rules overrides, exceptions,
  immutable audit gates, and PDF/XLSX/CSV report exports against FastAPI `TestClient`.
"""
# Standard library utilities for JWT encoding, in-memory file buffers, temp dirs, and schemas
import base64
import io
import json
import os
import shutil
import sys
import tempfile
import uuid
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

# Ensure the repository root is importable when running test_api.py directly.
_PROJECT_ROOT = str(Path(__file__).resolve().parents[2])
if _PROJECT_ROOT not in sys.path:
    sys.path.insert(0, _PROJECT_ROOT)

# Third-party testing, spreadsheet generation, cryptography, and SQLAlchemy packages
import openpyxl
import pandas as pd
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient
from jose import jwt
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker

# Application modules under test: app instance, DB engine, models, config, and security
from backend.app.api import health as health_routes
from backend.app.utils import upload_storage
from backend.app.core import security as security_module
from backend.app.core.config import normalize_database_url, settings
from backend.app.core.dependencies import get_db
from backend.app.database.supabase_client import Base
from backend.app.main import app
from backend.app.models import DBAuditEvent, DBConfigRule, DBUser
from backend.app.utils.constants import DEFAULT_STAGE_WASTAGE_DICT

# Synthetic Supabase Auth issuer, JWKS endpoint, audience, and HS256 secret used only by tests
_TEST_SUPABASE_ISSUER = "https://test-project.supabase.co/auth/v1"
_TEST_SUPABASE_JWKS_URL = "https://test-project.supabase.co/auth/v1/.well-known/jwks.json"
_TEST_SUPABASE_AUDIENCE = "authenticated"
_TEST_SUPABASE_HS256_SECRET = "test-supabase-jwt-secret-for-unit-tests-only-32bytes"


def _int_to_b64url(val: int, length: int = 32) -> str:
    """Encode an EC public coordinate integer as unpadded base64url for synthetic JWKs."""
    return base64.urlsafe_b64encode(val.to_bytes(length, "big")).rstrip(b"=").decode("ascii")


def _generate_ec_keypair(kid: str):
    """Generate an ephemeral P-256 EC keypair and matching JWK dict for ES256 token tests."""
    private_key = ec.generate_private_key(ec.SECP256R1())
    public_numbers = private_key.public_key().public_numbers()
    private_pem = private_key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    ).decode("ascii")
    jwk = {
        "kty": "EC",
        "crv": "P-256",
        "alg": "ES256",
        "use": "sig",
        "kid": kid,
        "x": _int_to_b64url(public_numbers.x, 32),
        "y": _int_to_b64url(public_numbers.y, 32),
    }
    return private_pem, jwk


_TEST_ES256_KID = "test-supabase-kid-1"
_TEST_ES256_PRIVATE_PEM, _TEST_ES256_JWK = _generate_ec_keypair(_TEST_ES256_KID)


def _issue_supabase_jwt(
    *,
    sub: str,
    email: str,
    role: str = "authenticated",
    audience: str = _TEST_SUPABASE_AUDIENCE,
    issuer: str = _TEST_SUPABASE_ISSUER,
    expires_delta: timedelta = timedelta(hours=1),
    alg: str = "ES256",
    kid: str = _TEST_ES256_KID,
    private_pem: str = _TEST_ES256_PRIVATE_PEM,
    secret: str = _TEST_SUPABASE_HS256_SECRET,
    app_metadata: dict | None = None,
    user_metadata: dict | None = None,
    email_verified: bool = True,
) -> str:
    """Sign a synthetic Supabase-compatible ES256 or HS256 JWT for API integration testing."""
    now = datetime.now(timezone.utc)
    claims = {
        "sub": sub,
        "email": email,
        "email_verified": email_verified,
        "role": role,
        "aud": audience,
        "iss": issuer,
        "iat": int(now.timestamp()),
        "exp": int((now + expires_delta).timestamp()),
        "app_metadata": app_metadata or {},
        "user_metadata": user_metadata or {},
    }
    if alg == "HS256":
        return jwt.encode(claims, secret, algorithm="HS256")
    return jwt.encode(claims, private_pem, algorithm=alg, headers={"kid": kid})


@contextmanager
def _isolated_client():
    """Provides a FastAPI TestClient backed by an isolated PostgreSQL schema and verified Supabase JWT."""
    # Require a PostgreSQL connection string; skip cleanly when tests run without DB credentials
    raw_pg_url = os.getenv("TEST_DATABASE_URL") or settings.DATABASE_URL
    if not raw_pg_url:
        pytest.skip("PostgreSQL TEST_DATABASE_URL or DATABASE_URL is required for database integration tests.")

    # Normalize DSN and isolate each test run inside a unique schema and temp upload directory
    pg_url = normalize_database_url(raw_pg_url)
    schema_name = f"test_eb_{uuid.uuid4().hex[:12]}"
    tmp_upload_dir = Path(tempfile.mkdtemp(prefix="eb_uploads_test_"))
    orig_upload_dir = upload_storage.UPLOAD_STORAGE_DIR
    orig_health_engine = health_routes.engine
    orig_db_url = settings.DATABASE_URL
    orig_supabase_url = settings.SUPABASE_URL
    orig_jwks_url = settings.SUPABASE_JWKS_URL
    orig_issuer = settings.SUPABASE_JWT_ISSUER
    orig_secret = settings.SUPABASE_JWT_SECRET
    orig_aud = settings.SUPABASE_JWT_AUDIENCE
    orig_fetch_jwks = security_module._fetch_jwks_keys

    # Override upload folder and JWKS fetcher with deterministic test fixtures
    upload_storage.UPLOAD_STORAGE_DIR = tmp_upload_dir
    settings.DATABASE_URL = pg_url
    settings.SUPABASE_URL = "https://test-project.supabase.co"
    settings.SUPABASE_JWKS_URL = _TEST_SUPABASE_JWKS_URL
    settings.SUPABASE_JWT_ISSUER = _TEST_SUPABASE_ISSUER
    settings.SUPABASE_JWT_SECRET = _TEST_SUPABASE_HS256_SECRET
    settings.SUPABASE_JWT_AUDIENCE = _TEST_SUPABASE_AUDIENCE
    security_module.clear_jwks_cache()
    security_module._fetch_jwks_keys = lambda _url, force_refresh=False: [_TEST_ES256_JWK]

    # Create ephemeral PostgreSQL schema and build all ORM tables inside search_path
    admin_engine = create_engine(pg_url, connect_args={"prepare_threshold": None})
    with admin_engine.begin() as conn:
        conn.execute(text(f'CREATE SCHEMA "{schema_name}"'))

    tmp_engine = create_engine(
        pg_url,
        connect_args={"prepare_threshold": None, "options": f"-csearch_path={schema_name}"},
    )
    health_routes.engine = tmp_engine
    Base.metadata.create_all(bind=tmp_engine)
    TempSession = sessionmaker(autocommit=False, autoflush=False, bind=tmp_engine)

    # Seed ONLY default threshold rule, RBAC user profiles, and initial system audit marker (empty ERP operational dataset)
    with TempSession() as db:
        db.add(
            DBConfigRule(
                id="default",
                min_target_achievement_critical=75.0,
                min_target_achievement_warning=85.0,
                max_downtime_warning_mins=45,
                max_downtime_critical_mins=75,
                stage_wastage_thresholds=json.dumps(DEFAULT_STAGE_WASTAGE_DICT),
                flag_negative_wastage=True,
                enforce_unique_shift_machine_stage=True,
                last_modified_at=datetime.now(timezone.utc),
                last_modified_by="Test Harness",
            )
        )
        db.add(
            DBUser(
                id="USR-QA-01",
                supabase_user_id="11111111-1111-4111-8111-111111111111",
                username="disha.qa",
                email="jugumayasahadisha@gmail.com",
                full_name="Jugumaya Saha Disha",
                role="production_manager",
                role_title="Production Manager (Lead QA & Spinning Operations)",
                department="Quality Assurance & Spinning Operations",
                avatar_initials="JD",
                password_hash=None,
                is_active=True,
                created_at=datetime.now(timezone.utc),
            )
        )
        db.add(
            DBUser(
                id="USR-GM-02",
                supabase_user_id=None,
                username="tariqul.admin",
                email="tariqul.islam@eurobangla-it.com",
                full_name="Engr. Tariqul Islam",
                role="admin",
                role_title="Admin (Plant Operations Administrator)",
                department="Executive Plant Administration",
                avatar_initials="TI",
                password_hash=None,
                is_active=True,
                created_at=datetime.now(timezone.utc),
            )
        )
        db.add(
            DBAuditEvent(
                id="AUD-INIT-001",
                timestamp=datetime.now(timezone.utc),
                user_id="USR-SYS",
                user_name="System Database Engine",
                user_role="Core Service",
                category="AUTH",
                action="INITIALIZE_PERSISTENCE",
                details="Isolated test database initialized.",
                target_resource="Relational Database",
                status="SUCCESS",
            )
        )
        db.commit()

    # Override FastAPI DB dependency and issue a default Production Manager bearer token
    def override_get_db():
        db = TempSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    client = TestClient(app)

    pm_token = _issue_supabase_jwt(
        sub="11111111-1111-4111-8111-111111111111",
        email="jugumayasahadisha@gmail.com",
    )
    headers = {"Authorization": f"Bearer {pm_token}"}

    # Yield test client and restore global settings/schemas deterministically on teardown
    try:
        yield client, headers
    finally:
        health_routes.engine = orig_health_engine
        upload_storage.UPLOAD_STORAGE_DIR = orig_upload_dir
        settings.DATABASE_URL = orig_db_url
        settings.SUPABASE_URL = orig_supabase_url
        settings.SUPABASE_JWKS_URL = orig_jwks_url
        settings.SUPABASE_JWT_ISSUER = orig_issuer
        settings.SUPABASE_JWT_SECRET = orig_secret
        settings.SUPABASE_JWT_AUDIENCE = orig_aud
        security_module._fetch_jwks_keys = orig_fetch_jwks
        security_module.clear_jwks_cache()
        app.dependency_overrides.clear()
        tmp_engine.dispose()
        try:
            with admin_engine.begin() as conn:
                conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema_name}" CASCADE'))
        finally:
            admin_engine.dispose()
        shutil.rmtree(tmp_upload_dir, ignore_errors=True)


def test_health_endpoint():
    """Verify /api/health returns healthy PostgreSQL connectivity metadata."""
    with _isolated_client() as (client, _headers):
        response = client.get("/api/health")
        assert response.status_code == 200
        data = response.json()
        assert data["status"] == "healthy"
        assert data["backend"] == "Python FastAPI"
        assert data["zero_erp_mutation"] is True


def test_empty_initial_erp_state_and_authenticated_endpoints():
    """Verify clean initial database state, auth gating, and append-only audit immutability."""
    with _isolated_client() as (client, headers):
        # Unauthenticated summary must return 401
        assert client.get("/api/summary").status_code == 401

        # Authenticated summary on fresh database must be cleanly empty
        summary_res = client.get("/api/summary", headers=headers)
        assert summary_res.status_code == 200
        agg = summary_res.json()["aggregates"]
        assert agg["total_records"] == 0
        assert agg["total_output_kg"] == 0

        assert client.get("/api/records", headers=headers).json()["total"] == 0
        assert "min_target_achievement_critical" in client.get("/api/rules", headers=headers).json()
        assert "exceptions" in client.get("/api/exceptions", headers=headers).json()
        assert client.get("/api/maintenance", headers=headers).status_code == 404
        assert "notifications" in client.get("/api/notifications", headers=headers).json()
        audit_res = client.get("/api/audit-events", headers=headers)
        assert audit_res.status_code == 200
        audit_events = audit_res.json()["events"]
        assert any(
            ev["id"] == "AUD-INIT-001"
            and "ip_address" not in ev
            and "ipAddress" not in ev
            for ev in audit_events
        )

        # Audit immutability enforced
        assert client.delete("/api/audit-events/AUD-INIT-001", headers=headers).status_code == 403

        # Session verification
        sess = client.get("/api/auth/session", headers=headers)
        assert sess.status_code == 200
        assert sess.json()["authenticated"] is True
        assert sess.json()["roles_available"] == ["admin", "production_manager"]


def test_kpi_ratio_of_sums_and_dwn_rules():
    """Verify ratio-of-sums KPI aggregation and DWN-01/DWN-02 downtime exception triggers."""
    from backend.app.schemas import ConfigurableRulesSchema
    from backend.app.services.kpi_service import compute_aggregates_from_records
    from backend.app.services.validation_service import evaluate_raw_records

    # Evaluate rows against default rules and aggregate KPIs via true ratio-of-sums math
    rules = ConfigurableRulesSchema()
    sample = [
        {
            "production_order_id": "PO-1",
            "log_date": "2026-10-25",
            "stage_name": "Ring Spinning",
            "machine_id": "RF-01",
            "shift_name": "Shift A",
            "output_qty_kg": 1000.0,
            "target_qty_kg": 1000.0,
            "input_qty_kg": 1020.0,
            "downtime_mins": 50,
        },
        {
            "production_order_id": "PO-2",
            "log_date": "2026-10-25",
            "stage_name": "Ring Spinning",
            "machine_id": "RF-01",
            "shift_name": "Shift B",
            "output_qty_kg": 200.0,
            "target_qty_kg": 500.0,
            "input_qty_kg": 210.0,
            "downtime_mins": 80,
        },
    ]
    res = evaluate_raw_records(sample, rules)
    agg = compute_aggregates_from_records(res["records"])["aggregates"]
    # Confirm ratio-of-sums achievement (1200/1500 = 80%), net wastage, and both DWN rules
    assert agg["average_achievement_pct"] == 80.0
    assert agg["net_wastage_kg"] == 30.0
    assert agg["spinning_yield_pct"] == round((1200.0 / 1230.0) * 100.0, 2)
    assert agg["unique_machines_count"] == 1
    triggers = {e.triggering_rule for e in res["exceptions"]}
    assert "DWN-01" in triggers
    assert "DWN-02" in triggers


def test_import_specification_and_template():
    """Verify ERP import schema specification and downloadable CSV template headers."""
    with _isolated_client() as (client, headers):
        spec_res = client.get("/api/import/specification", headers=headers)
        assert spec_res.status_code == 200
        spec = spec_res.json()
        assert spec["max_file_size_mb"] == 20
        assert set(spec["supported_formats"]) == {"csv", "xlsx", "xls"}
        req_fields = [f["field"] for f in spec["required_fields"]]
        assert req_fields == [
            "production_order_id",
            "log_date",
            "stage_name",
            "machine_id",
            "shift_name",
            "output_qty_kg",
            "target_qty_kg",
            "input_qty_kg",
        ]

        tpl_res = client.get("/api/import/template", headers=headers)
        assert tpl_res.status_code == 200
        assert "production_order_id,log_date,stage_name" in tpl_res.text


def test_excel_upload_replacement_and_date_filtering():
    """Verify multi-batch .xlsx staging/commit, date filtering, invalid upload isolation, and active switching."""
    with _isolated_client() as (client, headers):
        # Upload Batch 1 (.xlsx)
        df1 = pd.DataFrame(
            [
                {
                    "production_order_id": "PO-XL-01",
                    "log_date": "2026-11-10",
                    "stage_name": "Carding",
                    "machine_id": "CD-01",
                    "shift_name": "Shift A",
                    "output_qty_kg": 900.0,
                    "target_qty_kg": 1000.0,
                    "input_qty_kg": 940.0,
                    "downtime_mins": 10,
                },
                {
                    "production_order_id": "PO-XL-02",
                    "log_date": "2026-11-15",
                    "stage_name": "Ring Spinning",
                    "machine_id": "RF-01",
                    "shift_name": "Shift B",
                    "output_qty_kg": 600.0,
                    "target_qty_kg": 600.0,
                    "input_qty_kg": 615.0,
                    "downtime_mins": 0,
                },
            ]
        )
        buf1 = io.BytesIO()
        df1.to_excel(buf1, index=False, engine="openpyxl")
        buf1.seek(0)

        stage1 = client.post(
            "/api/upload-file/stage",
            headers=headers,
            files={"file": ("november_batch1.xlsx", buf1, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        )
        assert stage1.status_code == 200
        s1 = stage1.json()
        commit1 = client.post(
            "/api/upload",
            headers=headers,
            json={
                "staged_batch_id": s1["staged_batch_id"],
                "filename": "november_batch1.xlsx",
                "records": s1["records"],
                "file_columns": s1["found_columns"],
                "append": False,
            },
        )
        assert commit1.status_code == 200
        assert client.get("/api/records", headers=headers).json()["total"] == 2

        # Date range filtering check
        filtered_sum = client.get("/api/summary?start_date=2026-11-14&end_date=2026-11-16", headers=headers)
        assert filtered_sum.status_code == 200
        assert filtered_sum.json()["aggregates"]["total_output_kg"] == 600.0

        # Invalid file upload must NOT wipe existing active Batch 1 records
        bad_stage = client.post(
            "/api/upload-file/stage",
            headers=headers,
            files={"file": ("corrupt.txt", io.BytesIO(b"invalid"), "text/plain")},
        )
        assert bad_stage.status_code == 400
        assert client.get("/api/records", headers=headers).json()["total"] == 2

        # Upload Batch 2 (.xlsx, append=False) -> atomically supersedes Batch 1 active records
        df2 = pd.DataFrame(
            [
                {
                    "production_order_id": "PO-XL-99",
                    "log_date": "2026-11-20",
                    "stage_name": "Winding",
                    "machine_id": "WD-04",
                    "shift_name": "Shift A",
                    "output_qty_kg": 1250.0,
                    "target_qty_kg": 1300.0,
                    "input_qty_kg": 1275.0,
                    "downtime_mins": 5,
                }
            ]
        )
        buf2 = io.BytesIO()
        df2.to_excel(buf2, index=False, engine="openpyxl")
        buf2.seek(0)
        s2 = client.post(
            "/api/upload-file/stage",
            headers=headers,
            files={"file": ("november_batch2.xlsx", buf2, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        ).json()
        commit2 = client.post(
            "/api/upload",
            headers=headers,
            json={
                "staged_batch_id": s2["staged_batch_id"],
                "filename": "november_batch2.xlsx",
                "records": s2["records"],
                "file_columns": s2["found_columns"],
                "append": False,
            },
        )
        assert commit2.status_code == 200

        active_after_replace = client.get("/api/records", headers=headers).json()["records"]
        assert len(active_after_replace) == 1
        assert active_after_replace[0]["production_order_id"] == "PO-XL-99"


def test_validation_date_and_missing_fields():
    """Verify header validation, strict YYYY-MM-DD date parsing, and mass-balance checks."""
    from backend.app.schemas import ConfigurableRulesSchema
    from backend.app.services.validation_service import evaluate_raw_records, validate_file_headers

    hdr = validate_file_headers(["production_order_id", "log_date", "stage_name"])
    assert hdr["is_structurally_valid"] is False
    assert "output_qty_kg" in hdr["missing_columns"]

    rules = ConfigurableRulesSchema()
    bad_rows = [
        {
            "production_order_id": "PO-901",
            "log_date": "12/11/2026",
            "stage_name": "Carding",
            "machine_id": "CD-01",
            "shift_name": "Shift A",
            "output_qty_kg": 450,
            "target_qty_kg": 500,
            "input_qty_kg": 480,
        },
        {
            "production_order_id": "PO-902",
            "log_date": "2026-11-12",
            "stage_name": "Carding",
            "machine_id": "CD-02",
            "shift_name": "Shift A",
            "output_qty_kg": 510,
            "target_qty_kg": 500,
            "input_qty_kg": 480,
        },
    ]
    res = evaluate_raw_records(bad_rows, rules)
    assert res["records"][0].is_valid is False
    assert any(e.code == "INVALID_DATE" for e in res["records"][0].validation_errors)
    assert res["records"][1].is_valid is False
    assert any(e.code == "INCONSISTENT_WASTAGE" for e in res["records"][1].validation_errors)


def test_data_import_staging_and_original_file_download():
    """Verify file staging preserves raw files without mutating active KPIs until validated."""
    with _isolated_client() as (client, headers):
        csv_payload = (
            "production_order_id,log_date,stage_name,machine_id,shift_name,output_qty_kg,target_qty_kg,input_qty_kg\n"
            "PO-X1,2026-11-12,Ring Spinning,RF-01,Shift A,950,1000,980\n"
        ).encode("utf-8")
        stage_csv = client.post(
            "/api/upload-file/stage",
            headers=headers,
            files={"file": ("erp_run.csv", io.BytesIO(csv_payload), "text/csv")},
            data={"uploaded_by": "Disha", "uploaded_by_id": "USR-QA-01", "user_role": "production_manager"},
        )
        assert stage_csv.status_code == 200
        staged = stage_csv.json()
        assert staged["staged"] is True
        assert staged["staged_batch_id"].startswith("BATCH-")
        assert staged["missing_columns"] == []
        assert client.get("/api/records", headers=headers).json()["total"] == 0

        raw_dl = client.get(f"/api/imports/{staged['staged_batch_id']}/original-file", headers=headers)
        assert raw_dl.status_code == 200
        assert raw_dl.content == csv_payload

        batches = client.get("/api/imports", headers=headers).json()
        assert any(b["id"] == staged["staged_batch_id"] and b["status"] == "uploaded" for b in batches)


def test_validation_lab_remediation_and_soft_delete():
    """Verify KPI blocking until errors are edited or soft-deleted, followed by XLSX export and release."""
    with _isolated_client() as (client, headers):
        csv_bytes = (
            "production_order_id,log_date,stage_name,machine_id,shift_name,output_qty_kg,target_qty_kg,input_qty_kg,downtime_mins\n"
            "PO-DEL-0,2026-11-12,Ring Spinning,RF-01,Shift A,-50,1000,980,10\n"
            "PO-EDIT-1,2026-11-12,Carding,CD-01,Shift B,480,0,500,5\n"
            "PO-OK-2,2026-11-12,Winding,WD-01,Shift C,600,620,615,0\n"
        ).encode("utf-8")

        staged = client.post(
            "/api/upload-file/stage",
            headers=headers,
            files={"file": ("erp_gate_test.csv", io.BytesIO(csv_bytes), "text/csv")},
        ).json()
        batch_id = staged["staged_batch_id"]

        val_res = client.post(
            "/api/upload",
            headers=headers,
            json={
                "staged_batch_id": batch_id,
                "filename": "erp_gate_test.csv",
                "records": staged["records"],
                "file_columns": staged["found_columns"],
                "append": False,
            },
        )
        assert val_res.status_code == 200
        assert val_res.json()["batch"]["status"] == "validation_required"

        # KPI summary & release block until unresolved invalid records are edited or soft-deleted
        assert client.get(f"/api/summary?batch_id={batch_id}", headers=headers).json().get("kpi_blocked") is True
        assert client.post("/api/validation/release-kpi", headers=headers, json={"batch_id": batch_id}).status_code == 400

        # Soft delete row 0
        del_res = client.request(
            "DELETE",
            "/api/records/by-index/0",
            headers=headers,
            json={"deletion_reason": "Duplicate corrupted scale reading; excluded cleanly."},
        )
        assert del_res.status_code == 200
        assert del_res.json()["soft_deleted"] is True

        # Edit row 1
        edit_res = client.put(
            "/api/records/edit",
            headers=headers,
            json={
                "row_index": 1,
                "updated_fields": {"target_qty_kg": 500},
                "audit_note": "Restored verified Carding shift target from production plan",
            },
        )
        assert edit_res.status_code == 200
        assert edit_res.json()["is_valid"] is True

        # Revalidate & export XLSX
        reval = client.post("/api/validation/revalidate", headers=headers, json={"batch_id": batch_id}).json()
        assert reval["batch_status"] == "validated"
        assert reval["eligible_for_kpi"] is True

        xlsx_res = client.get(f"/api/validation/export-xlsx?batch_id={batch_id}", headers=headers)
        assert xlsx_res.status_code == 200
        wb = openpyxl.load_workbook(io.BytesIO(xlsx_res.content))
        assert wb["Validated_Production_Data"].max_row == 3

        rel_res = client.post("/api/validation/release-kpi", headers=headers, json={"batch_id": batch_id})
        assert rel_res.status_code == 200
        assert rel_res.json()["eligible_for_kpi"] is True


def test_supabase_dsn_normalization():
    """Verify PostgreSQL/Supabase key-value and URI DSN normalization plus non-PostgreSQL scheme rejection."""
    kv_dsn = (
        "host=aws-0-ap-northeast-2.pooler.supabase.com "
        "port=5432 "
        "database=postgres "
        "user=postgres.tzmqsehnfjdyyifqewxt,aws-0-ap-northeast-2.pooler.supabase.com "
        "password=sample-pass"
    )
    normalized = normalize_database_url(kv_dsn)
    assert normalized == (
        "postgresql+psycopg://postgres.tzmqsehnfjdyyifqewxt:sample-pass"
        "@aws-0-ap-northeast-2.pooler.supabase.com:5432/postgres?sslmode=require"
    )

    uri_with_comma = (
        "postgresql://postgres.tzmqsehnfjdyyifqewxt,aws-0-ap-northeast-2.pooler.supabase.com"
        ":sample-pass@aws-0-ap-northeast-2.pooler.supabase.com:5432/postgres"
    )
    normalized_uri = normalize_database_url(uri_with_comma)
    assert normalized_uri == (
        "postgresql+psycopg://postgres.tzmqsehnfjdyyifqewxt:sample-pass"
        "@aws-0-ap-northeast-2.pooler.supabase.com:5432/postgres?sslmode=require"
    )

    with pytest.raises(ValueError):
        normalize_database_url("mysql://user:pass@localhost:3306/local_db")

    with pytest.raises(ValueError):
        normalize_database_url("")


def test_validation_visibility_quarantine_log_and_resolve_workflow():
    """Verify quarantine log persistence, critical resolve guardrails, warning sign-off, and KPI release."""
    from backend.app.models import DBValidationError

    with _isolated_client() as (client, headers):
        # Build an .xlsx workbook with 9 validation issues (critical errors + 1 warning) across 5 rows + 1 valid row
        rows = [
            {
                # Row 2 (row_index=0): VALID clean baseline
                "production_order_id": "PO-VAL-001",
                "log_date": "2026-11-18",
                "stage_name": "Ring Spinning",
                "machine_id": "RF-01",
                "shift_name": "Shift A",
                "output_qty_kg": 900.0,
                "target_qty_kg": 1000.0,
                "input_qty_kg": 920.0,
                "downtime_mins": 15,
                "operator_name": "A. Karim",
                "yarn_count": "30s Ne Combed",
            },
            {
                # Row 3 (row_index=1): INVALID_DATE + NEGATIVE_QTY + INVALID_CATEGORY
                "production_order_id": "PO-VAL-002",
                "log_date": "18/11/2026",
                "stage_name": "Unknown Stage",
                "machine_id": "CD-01",
                "shift_name": "Shift B",
                "output_qty_kg": -25.0,
                "target_qty_kg": 500.0,
                "input_qty_kg": 490.0,
                "downtime_mins": 10,
                "operator_name": "M. Hasan",
                "yarn_count": "30s Ne Carded",
            },
            {
                # Row 4 (row_index=2): MISSING_FIELD (machine_id) + INVALID_TARGET (0) + INCONSISTENT_WASTAGE (output > input)
                "production_order_id": "PO-VAL-003",
                "log_date": "2026-11-18",
                "stage_name": "Carding",
                "machine_id": "",
                "shift_name": "Shift C",
                "output_qty_kg": 650.0,
                "target_qty_kg": 0.0,
                "input_qty_kg": 600.0,
                "downtime_mins": 5,
                "operator_name": "R. Mia",
                "yarn_count": "40s Ne Combed",
            },
            {
                # Row 5 (row_index=3): INVALID_TYPE (output_qty_kg) + OUT_OF_RANGE (downtime_mins > 480)
                "production_order_id": "PO-VAL-004",
                "log_date": "2026-11-18",
                "stage_name": "Winding",
                "machine_id": "WD-01",
                "shift_name": "Shift A",
                "output_qty_kg": "abc",
                "target_qty_kg": 800.0,
                "input_qty_kg": 810.0,
                "downtime_mins": 520,
                "operator_name": "S. Begum",
                "yarn_count": "40s Ne Combed",
            },
            {
                # Row 6 (row_index=4): Non-blocking WARNING (yarn_count lacks numeric Ne spec)
                "production_order_id": "PO-VAL-005",
                "log_date": "2026-11-18",
                "stage_name": "Simplex",
                "machine_id": "SM-01",
                "shift_name": "Shift B",
                "output_qty_kg": 700.0,
                "target_qty_kg": 750.0,
                "input_qty_kg": 710.0,
                "downtime_mins": 20,
                "operator_name": "T. Islam",
                "yarn_count": "Combed Cotton",
            },
        ]
        df = pd.DataFrame(rows)
        buf = io.BytesIO()
        df.to_excel(buf, index=False, engine="openpyxl")
        buf.seek(0)

        stage = client.post(
            "/api/upload-file/stage",
            headers=headers,
            files={"file": ("audit_9_errors.xlsx", buf, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        )
        assert stage.status_code == 200, stage.text
        s_data = stage.json()
        batch_id = s_data["staged_batch_id"]

        commit = client.post(
            "/api/upload",
            headers=headers,
            json={
                "staged_batch_id": batch_id,
                "filename": "audit_9_errors.xlsx",
                "records": s_data["records"],
                "file_columns": s_data["found_columns"],
                "append": False,
            },
        )
        assert commit.status_code == 200, commit.text
        c_data = commit.json()
        assert c_data["batch"]["status"] == "validation_required"

        # 1. KPI Isolation: /api/records (default) returns 0 KPI-eligible records while /api/records?include_unvalidated=true returns all 5
        kpi_recs = client.get("/api/records", headers=headers).json()
        assert kpi_recs["total"] == 0
        val_recs = client.get("/api/records?include_unvalidated=true", headers=headers).json()
        assert val_recs["total"] == 5

        # 2. All detected validation errors + warnings are returned with enriched metadata
        err_res = client.get("/api/validation-errors", headers=headers)
        assert err_res.status_code == 200
        err_payload = err_res.json()
        assert err_payload["total"] >= 8
        codes_found = {e["code"] for e in err_payload["errors"]}
        assert {
            "INVALID_DATE",
            "NEGATIVE_QTY",
            "INVALID_CATEGORY",
            "MISSING_FIELD",
            "INVALID_TARGET",
            "INCONSISTENT_WASTAGE",
            "INVALID_TYPE",
            "OUT_OF_RANGE",
        }.issubset(codes_found)
        for item in err_payload["errors"]:
            assert item["row_number"] == item["row_index"] + 2
            assert item["rule_name"]
            assert item["column_name"]
            assert item["error_description"]

        # 3. DBValidationError rows were persisted in validation_quarantine_log
        from backend.app.core.dependencies import get_db as _get_db
        override_fn = app.dependency_overrides[_get_db]
        db_gen = override_fn()
        db_sess = next(db_gen)
        try:
            persisted_errs = db_sess.query(DBValidationError).all()
            assert len(persisted_errs) == err_payload["total"]
        finally:
            try:
                next(db_gen)
            except StopIteration:
                pass

        # 4. Resolve guardrail rejects unresolved critical error (HTTP 400)
        crit_err = next(e for e in err_payload["errors"] if e["severity"] == "critical")
        bad_resolve = client.post(
            "/api/validation/resolve-issue",
            headers=headers,
            json={
                "record_id": crit_err["record_id"],
                "row_index": crit_err["row_index"],
                "batch_id": batch_id,
                "field": crit_err["field"],
                "code": crit_err["code"],
            },
        )
        assert bad_resolve.status_code == 400

        # 5. Non-blocking warning can be verified & resolved via /api/validation/resolve-issue
        warn_err = next(e for e in err_payload["errors"] if e["severity"] == "warning" and e["row_index"] == 4)
        ok_warn_resolve = client.post(
            "/api/validation/resolve-issue",
            headers=headers,
            json={
                "record_id": warn_err["record_id"],
                "row_index": warn_err["row_index"],
                "batch_id": batch_id,
                "field": warn_err["field"],
                "code": warn_err["code"],
                "resolution_note": "Production Manager verified planned shift stoppage duration.",
            },
        )
        assert ok_warn_resolve.status_code == 200
        assert ok_warn_resolve.json()["resolved"] is True

        # Resolved warning is filtered out from default GET /api/validation-errors
        after_warn_errs = client.get("/api/validation-errors", headers=headers).json()["errors"]
        assert not any(
            e["record_id"] == warn_err["record_id"] and e["field"] == warn_err["field"] and e["code"] == warn_err["code"]
            for e in after_warn_errs
        )

        # 6. Soft-delete row 1 (index 1) and edit rows 2 & 3 to resolve all remaining critical errors
        del_r1 = client.request(
            "DELETE",
            "/api/records/by-index/1",
            headers=headers,
            json={"deletion_reason": "Corrupted stage and negative output; removed cleanly.", "batch_id": batch_id},
        )
        assert del_r1.status_code == 200

        edit_r2 = client.put(
            "/api/records/edit",
            headers=headers,
            json={
                "row_index": 2,
                "batch_id": batch_id,
                "updated_fields": {"machine_id": "CD-02", "target_qty_kg": 700.0, "output_qty_kg": 580.0},
                "audit_note": "Corrected missing machine ID, target, and output mass balance",
            },
        )
        assert edit_r2.status_code == 200
        assert edit_r2.json()["is_valid"] is True

        edit_r3 = client.put(
            "/api/records/edit",
            headers=headers,
            json={
                "row_index": 3,
                "batch_id": batch_id,
                "updated_fields": {"output_qty_kg": 780.0, "downtime_mins": 20},
                "audit_note": "Replaced non-numeric output and corrected shift downtime",
            },
        )
        assert edit_r3.status_code == 200
        assert edit_r3.json()["is_valid"] is True

        # 7. Revalidate -> 0 critical errors, eligible for KPIs, and release to KPIs
        reval = client.post("/api/validation/revalidate", headers=headers, json={"batch_id": batch_id}).json()
        assert reval["critical_errors_count"] == 0
        assert reval["invalid_records"] == 0
        assert reval["eligible_for_kpi"] is True

        release = client.post("/api/validation/release-kpi", headers=headers, json={"batch_id": batch_id})
        assert release.status_code == 200
        assert release.json()["eligible_for_kpi"] is True

        # 8. KPI Summary now reflects strictly the 4 valid non-deleted rows (900 + 580 + 780 + 700 = 2960 kg)
        summary = client.get(f"/api/summary?batch_id={batch_id}", headers=headers).json()
        assert summary["kpi_blocked"] is False
        assert summary["aggregates"]["valid_records_count"] == 4
        assert summary["aggregates"]["total_output_kg"] == 2960.0


def test_e2e_15_rows_10_valid_5_invalid_corrected_xlsx_export():
    """Scenario 1: 15-row Excel (10 valid + 5 invalid), edit 4 + delete 1, revalidate, verify corrected XLSX & KPI."""
    with _isolated_client() as (client, headers):
        rows = []
        for idx in range(1, 11):
            rows.append({
                "production_order_id": f"PO-E2E-{idx:03d}",
                "log_date": "2026-11-19",
                "stage_name": "Ring Spinning",
                "machine_id": f"RF-{idx:02d}",
                "shift_name": "Shift A",
                " Output_Qty_Kg ": 950.0,
                "target_qty_kg": 1000.0,
                "input_qty_kg": 980.0,
                "downtime_mins": 10,
                "Notes": f"Clean row {idx}",
            })
        # 5 invalid rows (rows 11-15 -> row_index 10..14)
        rows.extend([
            {
                "production_order_id": "PO-E2E-011",
                "log_date": "2026-11-19",
                "stage_name": "Carding",
                "machine_id": "CD-11",
                "shift_name": "Shift A",
                " Output_Qty_Kg ": -40.0,
                "target_qty_kg": 800.0,
                "input_qty_kg": 790.0,
                "downtime_mins": 15,
                "Notes": "Negative output fix me",
            },
            {
                "production_order_id": "PO-E2E-012",
                "log_date": "2026-11-19",
                "stage_name": "Carding",
                "machine_id": "CD-12",
                "shift_name": "Shift B",
                " Output_Qty_Kg ": 720.0,
                "target_qty_kg": 0.0,
                "input_qty_kg": 750.0,
                "downtime_mins": 20,
                "Notes": "Zero target fix me",
            },
            {
                "production_order_id": "PO-E2E-013",
                "log_date": "19/11/2026",
                "stage_name": "Winding",
                "machine_id": "WD-13",
                "shift_name": "Shift C",
                " Output_Qty_Kg ": 600.0,
                "target_qty_kg": 650.0,
                "input_qty_kg": 620.0,
                "downtime_mins": 0,
                "Notes": "Bad date fix me",
            },
            {
                "production_order_id": "PO-E2E-014",
                "log_date": "2026-11-19",
                "stage_name": "Simplex",
                "machine_id": "SM-14",
                "shift_name": "Shift A",
                " Output_Qty_Kg ": 700.0,
                "target_qty_kg": 700.0,
                "input_qty_kg": 650.0,
                "downtime_mins": 60,
                "Notes": "Mass balance fix me",
            },
            {
                "production_order_id": "PO-E2E-015",
                "log_date": "2026-11-19",
                "stage_name": "Drawing",
                "machine_id": "",
                "shift_name": "Shift B",
                " Output_Qty_Kg ": "bad_num",
                "target_qty_kg": 500.0,
                "input_qty_kg": 510.0,
                "downtime_mins": 0,
                "Notes": "Corrupted row delete me",
            },
        ])
        df = pd.DataFrame(rows)
        buf = io.BytesIO()
        df.to_excel(buf, index=False, engine="openpyxl")
        buf.seek(0)

        staged = client.post(
            "/api/upload-file/stage",
            headers=headers,
            files={"file": ("scenario1_15rows.xlsx", buf, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        ).json()
        batch_id = staged["staged_batch_id"]
        upload = client.post(
            "/api/upload",
            headers=headers,
            json={
                "staged_batch_id": batch_id,
                "filename": "scenario1_15rows.xlsx",
                "records": staged["records"],
                "file_columns": staged["found_columns"],
                "append": False,
            },
        ).json()
        assert upload["processedSummary"]["validRecords"] == 10
        assert upload["processedSummary"]["invalidRecords"] == 5

        # Edit 4 invalid rows (10..13) and soft-delete row 14
        edits = [
            (10, {"output_qty_kg": 760.0}, "Corrected negative scale output"),
            (11, {"target_qty_kg": 750.0}, "Restored Carding target quota"),
            (12, {"log_date": "2026-11-19"}, "Standardized ISO-8601 date"),
            (13, {"output_qty_kg": 620.0}, "Adjusted mass balance output <= input"),
        ]
        for r_idx, fields, note in edits:
            res = client.put(
                "/api/records/edit",
                headers=headers,
                json={"row_index": r_idx, "batch_id": batch_id, "updated_fields": fields, "audit_note": note},
            )
            assert res.status_code == 200 and res.json()["is_valid"] is True

        del_res = client.request(
            "DELETE",
            "/api/records/by-index/14",
            headers=headers,
            json={"batch_id": batch_id, "deletion_reason": "Corrupted unrecoverable row removed"},
        )
        assert del_res.status_code == 200

        reval = client.post("/api/validation/revalidate", headers=headers, json={"batch_id": batch_id}).json()
        assert reval["valid_records"] == 14
        assert reval["invalid_records"] == 0
        assert reval["eligible_for_kpi"] is True

        # Verify corrected XLSX reflects edits + preserves original structure & extra 'Notes' column
        xlsx_res = client.get(f"/api/validation/export-xlsx?batch_id={batch_id}", headers=headers)
        assert xlsx_res.status_code == 200
        wb = openpyxl.load_workbook(io.BytesIO(xlsx_res.content))
        ws = wb["Validated_Production_Data"]
        sheet_headers = [ws.cell(row=1, column=c).value for c in range(1, ws.max_column + 1)]
        assert " Output_Qty_Kg " in sheet_headers
        assert "Notes" in sheet_headers
        assert ws.max_row == 15  # 1 header + 14 clean rows (deleted PO-E2E-015 excluded)

        po_col = sheet_headers.index("production_order_id") + 1
        out_col = sheet_headers.index(" Output_Qty_Kg ") + 1
        tgt_col = sheet_headers.index("target_qty_kg") + 1
        date_col = sheet_headers.index("log_date") + 1
        notes_col = sheet_headers.index("Notes") + 1
        exported_by_po = {
            ws.cell(row=r, column=po_col).value: {
                "output": ws.cell(row=r, column=out_col).value,
                "target": ws.cell(row=r, column=tgt_col).value,
                "date": ws.cell(row=r, column=date_col).value,
                "notes": ws.cell(row=r, column=notes_col).value,
            }
            for r in range(2, ws.max_row + 1)
        }
        assert "PO-E2E-015" not in exported_by_po
        assert exported_by_po["PO-E2E-011"]["output"] == 760.0
        assert exported_by_po["PO-E2E-012"]["target"] == 750.0
        assert exported_by_po["PO-E2E-013"]["date"] == "2026-11-19"
        assert exported_by_po["PO-E2E-014"]["output"] == 620.0
        assert exported_by_po["PO-E2E-001"]["notes"] == "Clean row 1"

        rel = client.post("/api/validation/release-kpi", headers=headers, json={"batch_id": batch_id})
        assert rel.status_code == 200
        summary = client.get("/api/summary", headers=headers).json()
        assert summary["aggregates"]["valid_records_count"] == 14
        assert summary["aggregates"]["total_output_kg"] == round(10 * 950.0 + 760.0 + 720.0 + 600.0 + 620.0, 2)


def test_e2e_zero_error_and_exception_threshold_recalc_and_zero_carryover():
    """Scenarios 2, 4, and 5: Clean upload, critical/warning/0 exceptions + threshold recalc, second upload zero carryover."""
    with _isolated_client() as (client, headers):
        # File 1: Clean 0-error upload with critical + warning exceptions and downtime
        df1 = pd.DataFrame([
            {
                "production_order_id": "PO-F1-CRIT",
                "log_date": "2026-11-10",
                "stage_name": "Ring Spinning",
                "machine_id": "RF-91",
                "shift_name": "Shift A",
                "output_qty_kg": 600.0,  # 60% ach -> critical (<75%)
                "target_qty_kg": 1000.0,
                "input_qty_kg": 700.0,   # 14.29% wastage -> critical
                "downtime_mins": 90,     # >75 -> critical DWN-01
            },
            {
                "production_order_id": "PO-F1-WARN",
                "log_date": "2026-11-10",
                "stage_name": "Carding",
                "machine_id": "CD-92",
                "shift_name": "Shift B",
                "output_qty_kg": 800.0,  # 80% ach -> warning (<85%)
                "target_qty_kg": 1000.0,
                "input_qty_kg": 820.0,
                "downtime_mins": 50,     # >45 -> warning DWN-02
            },
        ])
        b1 = io.BytesIO()
        df1.to_excel(b1, index=False, engine="openpyxl")
        b1.seek(0)
        s1 = client.post(
            "/api/upload-file/stage",
            headers=headers,
            files={"file": ("file1_exceptions.xlsx", b1, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        ).json()
        u1 = client.post(
            "/api/upload",
            headers=headers,
            json={
                "staged_batch_id": s1["staged_batch_id"],
                "filename": "file1_exceptions.xlsx",
                "records": s1["records"],
                "file_columns": s1["found_columns"],
                "append": False,
            },
        ).json()
        assert u1["batch"]["status"] == "validated"
        assert u1["batch"]["eligible_for_kpi"] is True

        exs1 = client.get("/api/exceptions", headers=headers).json()["exceptions"]
        assert any(e["severity"] == "critical" for e in exs1)
        assert any(e["severity"] == "warning" for e in exs1)

        sum1 = client.get("/api/summary", headers=headers).json()
        assert sum1["aggregates"]["total_downtime_mins"] == 140

        # Scenario 4: Relax rules (Admin-only) so all File 1 alerts drop to 0 exceptions dynamically
        admin_headers = {
            "Authorization": f"Bearer {_issue_supabase_jwt(sub='22222222-2222-4222-8222-222222222222', email='tariqul.islam@eurobangla-it.com')}"
        }
        relaxed = client.put(
            "/api/rules",
            headers=admin_headers,
            json={
                "min_target_achievement_critical": 50.0,
                "min_target_achievement_warning": 55.0,
                "max_downtime_warning_mins": 120,
                "max_downtime_critical_mins": 150,
                "stage_wastage_thresholds": {
                    stg: {"warning_pct": 25.0, "critical_pct": 30.0}
                    for stg in ["Blow Room", "Carding", "Drawing", "Simplex", "Ring Spinning", "Winding"]
                },
            },
        )
        assert relaxed.status_code == 200
        assert relaxed.json()["recalculated_exceptions"] == 0
        active_after_relax = [
            e for e in client.get("/api/exceptions", headers=headers).json()["exceptions"]
            if e["status"] != "Resolved"
        ]
        assert len(active_after_relax) == 0

        # Scenario 5: Second upload (first has an invalid row -> deferred replacement without false duplicate conflict)
        df2 = pd.DataFrame([
            {
                "production_order_id": "PO-F2-NEW1",
                "log_date": "2026-11-10",  # Same date/machine/shift/stage as File 1 RF-91: must NOT duplicate-conflict!
                "stage_name": "Ring Spinning",
                "machine_id": "RF-91",
                "shift_name": "Shift A",
                "output_qty_kg": 1000.0,
                "target_qty_kg": 1000.0,
                "input_qty_kg": 1015.0,
                "downtime_mins": 0,
            },
            {
                "production_order_id": "PO-F2-NEW2",
                "log_date": "2026-11-21",
                "stage_name": "Winding",
                "machine_id": "WD-55",
                "shift_name": "Shift C",
                "output_qty_kg": -10.0,  # initially invalid
                "target_qty_kg": 500.0,
                "input_qty_kg": 510.0,
                "downtime_mins": 15,
            },
        ])
        b2 = io.BytesIO()
        df2.to_excel(b2, index=False, engine="openpyxl")
        b2.seek(0)
        s2 = client.post(
            "/api/upload-file/stage",
            headers=headers,
            files={"file": ("file2_replace.xlsx", b2, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        ).json()
        batch2_id = s2["staged_batch_id"]
        u2 = client.post(
            "/api/upload",
            headers=headers,
            json={
                "staged_batch_id": batch2_id,
                "filename": "file2_replace.xlsx",
                "records": s2["records"],
                "file_columns": s2["found_columns"],
                "append": False,
            },
        ).json()
        assert u2["processedSummary"]["invalidRecords"] == 1
        # File 1 remains active until File 2 invalid record is resolved
        assert len(client.get("/api/records", headers=headers).json()["records"]) == 2
        assert client.get("/api/records", headers=headers).json()["records"][0]["production_order_id"].startswith("PO-F1")

        # Edit File 2 invalid row -> deferred replacement archives File 1 cleanly
        edit2 = client.put(
            "/api/records/edit",
            headers=headers,
            json={
                "row_index": 1,
                "batch_id": batch2_id,
                "updated_fields": {"output_qty_kg": 495.0},
                "audit_note": "Corrected negative Winding output",
            },
        )
        assert edit2.status_code == 200 and edit2.json()["is_valid"] is True
        client.post("/api/validation/release-kpi", headers=headers, json={"batch_id": batch2_id})

        # Verify ZERO carryover from File 1 across Records, Summary, Exceptions, and Reports
        recs2 = client.get("/api/records", headers=headers).json()["records"]
        assert {r["production_order_id"] for r in recs2} == {"PO-F2-NEW1", "PO-F2-NEW2"}

        sum2 = client.get("/api/summary", headers=headers).json()["aggregates"]
        assert sum2["total_output_kg"] == 1495.0
        assert sum2["total_downtime_mins"] == 15

        assert client.get("/api/exceptions", headers=headers).json()["total"] == 0

        rep_prev = client.get("/api/reports/preview/production", headers=headers).json()
        assert {r["production_order_id"] for r in rep_prev["records"]} == {"PO-F2-NEW1", "PO-F2-NEW2"}
        assert len(rep_prev["exceptions"]) == 0

        exp_rep = client.get("/api/reports/export/production?format=xlsx", headers=headers)
        assert exp_rep.status_code == 200
        audits = client.get("/api/audit-events", headers=headers).json()["events"]
        assert any(ev["action"] == "REPORT_EXPORTED" for ev in audits)


def test_unlimited_multi_file_isolation_switching_and_deletion():
    """Verify unlimited dynamic file uploads stay preserved, isolated, switchable, clearable, and cleanly deletable."""
    with _isolated_client() as (client, headers):
        uploaded_batches = []
        # Upload 5 distinct XLSX files with identical date/machine/shift/stage keys (no arbitrary 3-file cap, no false duplicates)
        specs = [
            ("multi_1.xlsx", "PO-M1", 920.0, 1000.0, 950.0, 10),
            ("multi_2.xlsx", "PO-M2", 610.0, 1000.0, 720.0, 85),  # triggers critical achievement, wastage, downtime
            ("multi_3.xlsx", "PO-M3", 980.0, 1000.0, 1000.0, 5),
            ("multi_4.xlsx", "PO-M4", 890.0, 1000.0, 910.0, 15),
            ("multi_5.xlsx", "PO-M5", 955.0, 1000.0, 975.0, 20),
        ]
        for fname, po_id, out_kg, tgt_kg, inp_kg, dwn_mins in specs:
            df = pd.DataFrame([
                {
                    "production_order_id": po_id,
                    "log_date": "2026-11-18",
                    "stage_name": "Ring Spinning",
                    "machine_id": "RF-01",
                    "shift_name": "Shift A",
                    "output_qty_kg": out_kg,
                    "target_qty_kg": tgt_kg,
                    "input_qty_kg": inp_kg,
                    "downtime_mins": dwn_mins,
                }
            ])
            buf = io.BytesIO()
            df.to_excel(buf, index=False, engine="openpyxl")
            buf.seek(0)
            staged = client.post(
                "/api/upload-file/stage",
                headers=headers,
                files={"file": (fname, buf, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
            ).json()
            up = client.post(
                "/api/upload",
                headers=headers,
                json={
                    "staged_batch_id": staged["staged_batch_id"],
                    "filename": fname,
                    "records": staged["records"],
                    "file_columns": staged["found_columns"],
                    "append": False,
                },
            )
            assert up.status_code == 200
            up_json = up.json()
            assert up_json["batch"]["status"] == "validated"
            assert up_json["batch"]["invalid_rows"] == 0
            uploaded_batches.append(up_json["batch"]["id"])

        # All 5 files preserved in /api/imports (zero overwritten/superseded), strictly latest (File 5) active
        imports_res = client.get("/api/imports", headers=headers).json()
        assert len(imports_res) == 5
        assert all(b["status"] == "validated" for b in imports_res)
        active_flags = [b["id"] for b in imports_res if b["is_active_scope"]]
        assert active_flags == [uploaded_batches[4]]

        # Default scope reflects strictly File 5 across every module
        assert [r["production_order_id"] for r in client.get("/api/records", headers=headers).json()["records"]] == ["PO-M5"]
        s5 = client.get("/api/summary", headers=headers).json()
        assert s5["active_batch_id"] == uploaded_batches[4]
        assert s5["aggregates"]["total_output_kg"] == 955.0
        assert s5["aggregates"]["total_downtime_mins"] == 20
        assert client.get("/api/exceptions", headers=headers).json()["total"] == 0
        rep5 = client.get("/api/reports/preview/production", headers=headers).json()
        assert [r["production_order_id"] for r in rep5["records"]] == ["PO-M5"]

        # Switch Active Dataset to File 2 (with exceptions & 85m downtime)
        act2 = client.post(f"/api/imports/{uploaded_batches[1]}/activate", headers=headers)
        assert act2.status_code == 200
        assert act2.json()["active_batch_id"] == uploaded_batches[1]

        assert [r["production_order_id"] for r in client.get("/api/records", headers=headers).json()["records"]] == ["PO-M2"]
        s2 = client.get("/api/summary", headers=headers).json()
        assert s2["active_batch_id"] == uploaded_batches[1]
        assert s2["aggregates"]["total_output_kg"] == 610.0
        assert s2["aggregates"]["total_downtime_mins"] == 85
        assert client.get("/api/exceptions", headers=headers).json()["total"] >= 1
        rep2 = client.get("/api/reports/preview/production", headers=headers).json()
        assert [r["production_order_id"] for r in rep2["records"]] == ["PO-M2"]
        assert client.get("/api/reports/export/production?format=xlsx", headers=headers).status_code == 200

        # Explicit Combined View (batch_id=ALL) aggregates all 5 independent files
        all_recs = client.get("/api/records?batch_id=ALL", headers=headers).json()["records"]
        assert {r["production_order_id"] for r in all_recs} == {"PO-M1", "PO-M2", "PO-M3", "PO-M4", "PO-M5"}
        all_sum = client.get("/api/summary?batch_id=ALL", headers=headers).json()["aggregates"]
        assert all_sum["total_output_kg"] == round(920.0 + 610.0 + 980.0 + 890.0 + 955.0, 2)

        # Deactivate active dataset -> clean empty state everywhere without deleting files
        deact = client.post("/api/datasets/deactivate", headers=headers)
        assert deact.status_code == 200
        assert client.get("/api/records", headers=headers).json()["records"] == []
        empty_sum = client.get("/api/summary", headers=headers).json()
        assert empty_sum["active_batch_id"] is None
        assert empty_sum["aggregates"]["total_records"] == 0
        assert empty_sum["aggregates"]["total_downtime_mins"] == 0
        assert empty_sum["kpi_blocked"] is False
        assert client.get("/api/exceptions", headers=headers).json()["total"] == 0
        assert client.get("/api/reports/preview/production", headers=headers).json()["records"] == []
        assert len(client.get("/api/imports", headers=headers).json()) == 5

        # Delete File 5 -> remaining 4 files intact and switchable
        del5 = client.delete(f"/api/imports/{uploaded_batches[4]}", headers=headers)
        assert del5.status_code == 200
        rem_imports = client.get("/api/imports", headers=headers).json()
        assert len(rem_imports) == 4
        assert uploaded_batches[4] not in {b["id"] for b in rem_imports}
        act3 = client.post(f"/api/imports/{uploaded_batches[2]}/activate", headers=headers)
        assert act3.status_code == 200
        assert [r["production_order_id"] for r in client.get("/api/records", headers=headers).json()["records"]] == ["PO-M3"]


def test_dynamic_report_filtering_and_blue_white_pdf_exports():
    """Verify each report type generates report-specific payloads and blue-and-white PDFs with dynamic titles."""
    with _isolated_client() as (client, headers):
        # 1. Upload a validated batch containing a breach (triggers exception) and a normal row
        df = pd.DataFrame([
            {
                "production_order_id": "PO-REP-01",
                "log_date": "2026-11-19",
                "stage_name": "Ring Spinning",
                "machine_id": "RF-01",
                "shift_name": "Shift A",
                "output_qty_kg": 620.0,
                "target_qty_kg": 1000.0,
                "input_qty_kg": 720.0,
                "downtime_mins": 95,
            },
            {
                "production_order_id": "PO-REP-02",
                "log_date": "2026-11-20",
                "stage_name": "Carding",
                "machine_id": "CD-02",
                "shift_name": "Shift B",
                "output_qty_kg": 980.0,
                "target_qty_kg": 1000.0,
                "input_qty_kg": 1000.0,
                "downtime_mins": 10,
            },
        ])
        buf = io.BytesIO()
        df.to_excel(buf, index=False, engine="openpyxl")
        buf.seek(0)
        staged = client.post(
            "/api/upload-file/stage",
            headers=headers,
            files={"file": ("rep_valid.xlsx", buf, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        ).json()
        up = client.post(
            "/api/upload",
            headers=headers,
            json={
                "staged_batch_id": staged["staged_batch_id"],
                "filename": "rep_valid.xlsx",
                "records": staged["records"],
                "file_columns": staged["found_columns"],
                "append": False,
            },
        )
        assert up.status_code == 200
        valid_batch_id = up.json()["batch"]["id"]

        expected_titles = {
            "production": ("Production Summary Report", "Stage-Wise Material Balance"),
            "target_vs_actual": ("KPI Performance Analysis", "Period Target vs Actual Performance Breakdown"),
            "machine_performance": ("Machine Performance Report", "Individual Machine Performance"),
            "shift_performance": ("Shift Performance Report", "Shift-Wise Production"),
            "wastage_analysis": ("Wastage Analysis Report", "Stage-Wise Fiber Wastage"),
            "efficiency": ("Efficiency Report", "Stage-Wise KPI Performance Matrix"),
            "downtime": ("Downtime Report", "Production Downtime Logs"),
            "validation": ("Validation Summary Report", "Production Record Validation Audit"),
            "exception_analytics": ("Exception Summary Report", "Operational Exceptions & Resolution Log"),
            "audit_tracker": ("Audit Tracker Report", "System Audit Trail & Activity Log"),
        }

        for rtype, (expected_title, expected_section) in expected_titles.items():
            prev = client.get(f"/api/reports/preview/{rtype}?batch_id={valid_batch_id}", headers=headers)
            assert prev.status_code == 200, f"Preview failed for {rtype}: {prev.text}"
            prev_json = prev.json()
            assert prev_json["title"] == expected_title
            assert prev_json["report_type"] == rtype

            pdf_res = client.get(f"/api/reports/export/{rtype}?format=pdf&batch_id={valid_batch_id}", headers=headers)
            assert pdf_res.status_code == 200, f"PDF export failed for {rtype}: {pdf_res.text}"
            assert pdf_res.headers["content-type"].startswith("application/pdf")
            pdf_bytes = pdf_res.content
            assert pdf_bytes.startswith(b"%PDF-1.4")
            assert b"%%EOF" in pdf_bytes
            # Verify landscape US Letter geometry and corporate Helvetica fonts
            assert b"/MediaBox [0 0 792 612]" in pdf_bytes
            assert b"/BaseFont /Helvetica-Bold" in pdf_bytes
            # Verify dynamic report title and report-specific section appear in PDF content stream
            assert expected_title.encode("latin-1") in pdf_bytes
            assert expected_section.encode("latin-1") in pdf_bytes
            if rtype == "audit_tracker":
                assert b"IP Address" not in pdf_bytes
                assert all(
                    "ip_address" not in ev and "ipAddress" not in ev
                    for ev in prev_json.get("audit_events", [])
                )
                audit_csv = client.get(
                    f"/api/reports/export/audit_tracker?format=csv&batch_id={valid_batch_id}",
                    headers=headers,
                ).text
                assert "IP Address" not in audit_csv

        # 2. Verify validation report on a batch with quarantined errors reports error breakdown
        err_df = pd.DataFrame([
            {
                "production_order_id": "PO-VAL-BAD",
                "log_date": "2026-11-20",
                "stage_name": "Ring Spinning",
                "machine_id": "RF-01",
                "shift_name": "Shift A",
                "output_qty_kg": -50.0,
                "target_qty_kg": 1000.0,
                "input_qty_kg": 900.0,
                "downtime_mins": 5,
            }
        ])
        err_buf = io.BytesIO()
        err_df.to_excel(err_buf, index=False, engine="openpyxl")
        err_buf.seek(0)
        staged_err = client.post(
            "/api/upload-file/stage",
            headers=headers,
            files={"file": ("rep_errors.xlsx", err_buf, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        ).json()
        up_err = client.post(
            "/api/upload",
            headers=headers,
            json={
                "staged_batch_id": staged_err["staged_batch_id"],
                "filename": "rep_errors.xlsx",
                "records": staged_err["records"],
                "file_columns": staged_err["found_columns"],
                "append": True,
            },
        )
        assert up_err.status_code == 200
        bad_batch_id = up_err.json()["batch"]["id"]
        val_prev = client.get(f"/api/reports/preview/validation?batch_id={bad_batch_id}", headers=headers).json()
        assert val_prev["validation_summary"]["flagged_records"] == 1
        assert len(val_prev["validation_error_breakdown"]) >= 1
        val_pdf = client.get(f"/api/reports/export/validation?format=pdf&batch_id={bad_batch_id}", headers=headers).content
        assert b"Validation Summary Report" in val_pdf
        assert b"PO-VAL-BAD" in val_pdf
        assert b"FLAGGED" in val_pdf


def test_supabase_jwt_verification_and_rbac_authorization():
    """Verifies Supabase JWT (ES256 JWKS + rotation + HS256), strict 2-role RBAC, no auto-provisioning, and Admin /api/users governance."""
    with _isolated_client() as (client, pm_headers):
        # 1. Unauthenticated /api/auth/session reports authenticated=False and strictly 2 approved roles; protected routes return 401
        session_payload = client.get("/api/auth/session").json()
        assert session_payload["authenticated"] is False
        assert session_payload["roles_available"] == ["admin", "production_manager"]
        assert "operator" not in session_payload["roles_available"]
        assert "supervisor" not in session_payload["roles_available"]
        assert client.get("/api/auth/me").status_code == 401
        assert client.post("/api/auth/sync", json={"recordLoginEvent": True}).status_code == 401
        assert client.get("/api/summary").status_code == 401

        # 2. Tampered / expired / wrong-aud / wrong-iss / alg=none / anon-role JWTs all rejected with 401
        expired_tok = _issue_supabase_jwt(
            sub="11111111-1111-4111-8111-111111111111",
            email="jugumayasahadisha@gmail.com",
            expires_delta=timedelta(minutes=-5),
        )
        wrong_aud_tok = _issue_supabase_jwt(
            sub="11111111-1111-4111-8111-111111111111",
            email="jugumayasahadisha@gmail.com",
            audience="service_role",
        )
        wrong_iss_tok = _issue_supabase_jwt(
            sub="11111111-1111-4111-8111-111111111111",
            email="jugumayasahadisha@gmail.com",
            issuer="https://evil.example.com/auth/v1",
        )
        anon_role_tok = _issue_supabase_jwt(
            sub="11111111-1111-4111-8111-111111111111",
            email="jugumayasahadisha@gmail.com",
            role="anon",
        )
        bad_sig_tok = f"{pm_headers['Authorization'].split(' ')[1][:-4]}AAAA"
        alg_none_header = base64.urlsafe_b64encode(b'{"alg":"none","typ":"JWT"}').rstrip(b"=").decode("ascii")
        alg_none_payload = (
            base64.urlsafe_b64encode(
                json.dumps(
                    {
                        "sub": "11111111-1111-4111-8111-111111111111",
                        "aud": _TEST_SUPABASE_AUDIENCE,
                        "iss": _TEST_SUPABASE_ISSUER,
                        "role": "authenticated",
                        "exp": int((datetime.now(timezone.utc) + timedelta(hours=1)).timestamp()),
                    }
                ).encode("utf-8")
            )
            .rstrip(b"=")
            .decode("ascii")
        )
        alg_none_tok = f"{alg_none_header}.{alg_none_payload}."

        for bad_token in [expired_tok, wrong_aud_tok, wrong_iss_tok, anon_role_tok, bad_sig_tok, alg_none_tok]:
            assert client.get("/api/summary", headers={"Authorization": f"Bearer {bad_token}"}).status_code == 401

        # 3. JWKS key rotation refresh: new kid succeeds once JWKS mock serves rotated key
        rotated_kid = "test-supabase-kid-rotated"
        rotated_priv, rotated_jwk = _generate_ec_keypair(rotated_kid)
        rotated_tok = _issue_supabase_jwt(
            sub="11111111-1111-4111-8111-111111111111",
            email="jugumayasahadisha@gmail.com",
            kid=rotated_kid,
            private_pem=rotated_priv,
        )
        assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {rotated_tok}"}).status_code == 401
        security_module._fetch_jwks_keys = lambda _url, force_refresh=False: [_TEST_ES256_JWK, rotated_jwk]
        assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {rotated_tok}"}).status_code == 200

        # 4. HS256 token verification using SUPABASE_JWT_SECRET (Production Manager)
        hs_tok = _issue_supabase_jwt(
            sub="11111111-1111-4111-8111-111111111111",
            email="jugumayasahadisha@gmail.com",
            alg="HS256",
        )
        hs_me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {hs_tok}"})
        assert hs_me.status_code == 200
        hs_user = hs_me.json()["user"]
        assert hs_user["userId"] == "USR-QA-01"
        assert hs_user["role"] == "production_manager"
        assert hs_user["permissions"]["isAdmin"] is False
        assert hs_user["permissions"]["canManageUsers"] is False
        assert hs_user["permissions"]["canConfigureThresholds"] is False
        assert hs_user["permissions"]["canRequestThresholdChanges"] is True
        assert hs_user["permissions"]["canAccessAuditLogs"] is True

        # 5. Pre-authorized Admin linked securely via verified email (without creating duplicate rows)
        admin_sub = "22222222-2222-4222-8222-222222222222"
        admin_tok = _issue_supabase_jwt(sub=admin_sub, email="tariqul.islam@eurobangla-it.com")
        admin_headers = {"Authorization": f"Bearer {admin_tok}"}
        admin_sync = client.post(
            "/api/auth/sync",
            headers=admin_headers,
            json={"recordLoginEvent": True},
        )
        assert admin_sync.status_code == 200
        assert admin_sync.json()["user"]["userId"] == "USR-GM-02"
        assert admin_sync.json()["user"]["role"] == "admin"
        assert admin_sync.json()["user"]["permissions"]["isAdmin"] is True
        assert admin_sync.json()["user"]["permissions"]["canManageUsers"] is True
        assert admin_sync.json()["user"]["permissions"]["canConfigureThresholds"] is True

        # Reject sub hijack on already-bound email
        hijack_tok = _issue_supabase_jwt(
            sub="99999999-9999-4999-8999-999999999999",
            email="tariqul.islam@eurobangla-it.com",
        )
        assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {hijack_tok}"}).status_code == 401

        # 6. Strict zero auto-provisioning: unrecognized valid Supabase JWT returns HTTP 403
        #    even if metadata or headers falsely claim role='admin'.
        new_sub = "77777777-7777-4777-8777-777777777777"
        new_tok = _issue_supabase_jwt(
            sub=new_sub,
            email="fresh.viewer@eurobangla-it.com",
            app_metadata={"role": "admin"},
            user_metadata={"role": "admin", "full_name": "Fresh Viewer"},
        )
        spoofed_headers = {"Authorization": f"Bearer {new_tok}", "x-user-role": "admin"}
        assert client.get("/api/auth/me", headers=spoofed_headers).status_code == 403
        assert client.post("/api/auth/sync", headers=spoofed_headers, json={"recordLoginEvent": True}).status_code == 403
        assert client.get("/api/summary", headers=spoofed_headers).status_code == 403

        # Legacy demo failure simulation endpoint has been removed
        assert client.post("/api/auth/simulate-failure", headers=admin_headers).status_code == 404

        # 7. Production Manager RBAC restrictions vs Admin threshold & user governance
        assert client.get("/api/audit-events", headers=pm_headers).status_code == 200
        assert client.get("/api/rules", headers=pm_headers).status_code == 200
        assert client.put(
            "/api/rules",
            headers=pm_headers,
            json={"min_target_achievement_critical": 10.0},
        ).status_code == 403
        assert client.get("/api/users", headers=pm_headers).status_code == 403
        assert client.post(
            "/api/users",
            headers=pm_headers,
            json={"email": "blocked@eurobangla-it.com", "full_name": "Blocked", "role": "production_manager"},
        ).status_code == 403

        req_res = client.post(
            "/api/threshold-requests",
            headers=pm_headers,
            json={
                "parameter_name": "Stage Wastage",
                "stage_or_scope": "Carding",
                "previous_value": 7.5,
                "proposed_value": 8.0,
                "justification": "Fiber batch trash content variation",
            },
        )
        assert req_res.status_code == 200
        req_id = req_res.json()["request_id"]
        assert client.patch(
            f"/api/threshold-requests/{req_id}",
            headers=pm_headers,
            json={"status": "approved", "review_notes": "Self-approval must fail"},
        ).status_code == 403
        assert client.patch(
            f"/api/threshold-requests/{req_id}",
            headers=admin_headers,
            json={"status": "approved", "review_notes": "Approved by Admin"},
        ).status_code == 200

        # 8. Admin /api/users governance CRUD (strictly 2 roles, self-lockout blocked, deactivation returns 403)
        users_list = client.get("/api/users", headers=admin_headers)
        assert users_list.status_code == 200
        users_data = users_list.json()
        assert users_data["roles_available"] == ["admin", "production_manager"]
        assert users_data["total"] == 2
        assert all("password_hash" not in u for u in users_data["users"])

        # Reject disallowed role 'operator' via schema validation (422)
        bad_role_res = client.post(
            "/api/users",
            headers=admin_headers,
            json={"email": "op@eurobangla-it.com", "full_name": "Invalid Operator", "role": "operator"},
        )
        assert bad_role_res.status_code == 422

        # Admin manually authorizes fresh.viewer@eurobangla-it.com as production_manager
        create_res = client.post(
            "/api/users",
            headers=admin_headers,
            json={
                "email": "fresh.viewer@eurobangla-it.com",
                "full_name": "Fresh Manager",
                "role": "production_manager",
            },
        )
        assert create_res.status_code == 201
        created_uid = create_res.json()["user"]["id"]

        # Newly authorized user can now sign in and auto-binds their Supabase UUID
        authorized_me = client.get("/api/auth/me", headers=spoofed_headers)
        assert authorized_me.status_code == 200
        assert authorized_me.json()["user"]["role"] == "production_manager"
        assert authorized_me.json()["user"]["supabaseUserId"] == new_sub

        # Admin promotes user to admin, then deactivates account (returns HTTP 403 on access)
        promote_res = client.patch(
            f"/api/users/{created_uid}",
            headers=admin_headers,
            json={"role": "admin"},
        )
        assert promote_res.status_code == 200
        assert promote_res.json()["user"]["role"] == "admin"

        deactivate_res = client.patch(
            f"/api/users/{created_uid}",
            headers=admin_headers,
            json={"is_active": False},
        )
        assert deactivate_res.status_code == 200
        assert client.get("/api/auth/me", headers=spoofed_headers).status_code == 403

        # Admin cannot demote, deactivate, or delete themselves
        assert client.patch(
            "/api/users/USR-GM-02",
            headers=admin_headers,
            json={"role": "production_manager"},
        ).status_code == 400
        assert client.patch(
            "/api/users/USR-GM-02",
            headers=admin_headers,
            json={"is_active": False},
        ).status_code == 400
        assert client.delete("/api/users/USR-GM-02", headers=admin_headers).status_code == 400

        # Admin revokes managed user and verifies USER_MANAGEMENT audit entries without ip_address
        del_res = client.delete(f"/api/users/{created_uid}", headers=admin_headers)
        assert del_res.status_code == 200
        assert client.get("/api/auth/me", headers=spoofed_headers).status_code == 403

        mgmt_audit = client.get("/api/audit-events?category=USER_MANAGEMENT", headers=admin_headers)
        assert mgmt_audit.status_code == 200
        assert len(mgmt_audit.json()["events"]) >= 4
        assert all("ip_address" not in ev and "ipAddress" not in ev for ev in mgmt_audit.json()["events"])

        assert client.post("/api/auth/logout", headers=pm_headers).status_code == 200


def test_scoped_threshold_configuration_and_dynamic_stage_machines():
    """Verify dynamic stage-driven machine loading and strictly scoped threshold persistence & recalculation."""
    with _isolated_client() as (client, headers):
        df = pd.DataFrame([
            {
                "production_order_id": "PO-SCP-1",
                "log_date": "2026-11-20",
                "stage_name": "Ring Spinning",
                "machine_id": "RF-101",
                "shift_name": "Shift A",
                "output_qty_kg": 800.0,   # 80% achievement -> warning under default (85/75), critical if crit raised to 85
                "target_qty_kg": 1000.0,
                "input_qty_kg": 820.0,
                "downtime_mins": 20,
            },
            {
                "production_order_id": "PO-SCP-2",
                "log_date": "2026-11-20",
                "stage_name": "Ring Spinning",
                "machine_id": "RF-101",
                "shift_name": "Shift B",  # Unselected shift on same machine
                "output_qty_kg": 800.0,
                "target_qty_kg": 1000.0,
                "input_qty_kg": 820.0,
                "downtime_mins": 20,
            },
            {
                "production_order_id": "PO-SCP-3",
                "log_date": "2026-11-20",
                "stage_name": "Ring Spinning",
                "machine_id": "RF-102",   # Unselected machine on same stage & shift
                "shift_name": "Shift A",
                "output_qty_kg": 800.0,
                "target_qty_kg": 1000.0,
                "input_qty_kg": 820.0,
                "downtime_mins": 20,
            },
            {
                "production_order_id": "PO-SCP-4",
                "log_date": "2026-11-20",
                "stage_name": "Carding",  # Unselected stage
                "machine_id": "CD-201",
                "shift_name": "Shift A",
                "output_qty_kg": 800.0,
                "target_qty_kg": 1000.0,
                "input_qty_kg": 840.0,
                "downtime_mins": 20,
            },
        ])
        buf = io.BytesIO()
        df.to_excel(buf, index=False, engine="openpyxl")
        buf.seek(0)
        staged = client.post(
            "/api/upload-file/stage",
            headers=headers,
            files={"file": ("scoped_rules_test.xlsx", buf, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        ).json()
        up = client.post(
            "/api/upload",
            headers=headers,
            json={
                "staged_batch_id": staged["staged_batch_id"],
                "filename": "scoped_rules_test.xlsx",
                "records": staged["records"],
                "file_columns": staged["found_columns"],
                "append": False,
            },
        )
        assert up.status_code == 200

        # 1. Dynamic machine loading per stage merges active dataset machines with canonical plant machines
        rs_machines = client.get("/api/rules/machines?stage_name=Ring+Spinning", headers=headers)
        assert rs_machines.status_code == 200
        rs_list = set(rs_machines.json()["machines"])
        assert {"RF-101", "RF-102", "RF-01", "RF-02", "RF-03", "RF-04", "RF-08"}.issubset(rs_list)

        cd_machines = client.get("/api/rules/machines?stage_name=Carding", headers=headers)
        assert cd_machines.status_code == 200
        cd_list = set(cd_machines.json()["machines"])
        assert {"CD-201", "CD-01", "CD-02", "CD-03"}.issubset(cd_list)

        # 1b. Multi-stage machine loading returns merged machines across all selected stages
        multi_machines = client.get(
            "/api/rules/machines?stage_names=Blow+Room&stage_names=Simplex",
            headers=headers,
        )
        assert multi_machines.status_code == 200
        multi_payload = multi_machines.json()
        assert multi_payload["stage_names"] == ["Blow Room", "Simplex"]
        assert {"BR-01", "BR-02", "SX-01", "SX-02"}.issubset(set(multi_payload["machines"]))
        assert multi_payload["machine_stages"]["BR-01"] == "Blow Room"
        assert multi_payload["machine_stages"]["SX-01"] == "Simplex"

        # 2. Validation: empty shifts or empty machines rejected for scoped update (Admin-only endpoint)
        admin_headers = {
            "Authorization": f"Bearer {_issue_supabase_jwt(sub='22222222-2222-4222-8222-222222222222', email='tariqul.islam@eurobangla-it.com')}"
        }
        empty_shift_res = client.put(
            "/api/rules",
            headers=admin_headers,
            json={
                "selected_stage": "Ring Spinning",
                "selected_stages": ["Ring Spinning"],
                "selected_shifts": [],
                "selected_machines": ["RF-101"],
                "apply_scope_only": True,
                "min_target_achievement_warning": 90.0,
                "min_target_achievement_critical": 85.0,
            },
        )
        assert empty_shift_res.status_code == 400

        empty_machine_res = client.put(
            "/api/rules",
            headers=admin_headers,
            json={
                "selected_stage": "Ring Spinning",
                "selected_stages": ["Ring Spinning"],
                "selected_shifts": ["Shift A"],
                "selected_machines": [],
                "apply_scope_only": True,
                "min_target_achievement_warning": 90.0,
                "min_target_achievement_critical": 85.0,
            },
        )
        assert empty_machine_res.status_code == 400

        # 3. Update thresholds ONLY for Stage='Ring Spinning', Shifts=['Shift A'], Machines=['RF-101']
        scoped_save = client.put(
            "/api/rules",
            headers=admin_headers,
            json={
                "selected_stage": "Ring Spinning",
                "selected_stages": ["Ring Spinning"],
                "selected_shifts": ["Shift A"],
                "selected_machines": ["RF-101"],
                "apply_scope_only": True,
                "min_target_achievement_warning": 92.0,
                "min_target_achievement_critical": 85.0,
                "max_downtime_warning_mins": 45,
                "max_downtime_critical_mins": 75,
                "stage_wastage_thresholds": {
                    **DEFAULT_STAGE_WASTAGE_DICT,
                    "Ring Spinning": {"warning_pct": 2.5, "critical_pct": 4.0},
                },
            },
        )
        assert scoped_save.status_code == 200
        saved_rules = scoped_save.json()["rules"]
        assert saved_rules["selected_stage"] == "Ring Spinning"
        assert saved_rules["selected_stages"] == ["Ring Spinning"]
        assert saved_rules["selected_shifts"] == ["Shift A"]
        assert saved_rules["selected_machines"] == ["RF-101"]
        assert "Ring Spinning||Shift A||RF-101" in saved_rules["scoped_rules"]
        # Global baseline remains untouched for unselected configurations
        assert saved_rules["min_target_achievement_warning"] == 85.0
        assert saved_rules["min_target_achievement_critical"] == 75.0

        # Persisted state in GET /api/rules matches
        fetched_rules = client.get("/api/rules", headers=headers).json()
        assert fetched_rules["selected_stage"] == "Ring Spinning"
        assert fetched_rules["selected_stages"] == ["Ring Spinning"]
        assert fetched_rules["selected_shifts"] == ["Shift A"]
        assert fetched_rules["selected_machines"] == ["RF-101"]
        assert fetched_rules["scoped_rules"]["Ring Spinning||Shift A||RF-101"]["min_target_achievement_critical"] == 85.0

        # 4. Verify exception recalculation applied ONLY to (Ring Spinning, Shift A, RF-101)
        exs = client.get("/api/exceptions", headers=headers).json()["exceptions"]
        active_by_po = {e["production_order_id"]: e for e in exs if e["status"] != "Resolved"}
        assert active_by_po["PO-SCP-1"]["severity"] == "critical"   # 80% < 85% scoped crit
        assert active_by_po["PO-SCP-2"]["severity"] == "warning"    # Shift B unaffected (80% >= 75% default crit)
        assert active_by_po["PO-SCP-3"]["severity"] == "warning"    # RF-102 unaffected
        assert active_by_po["PO-SCP-4"]["severity"] == "warning"    # Carding unaffected

        # 5. Multi-stage scoped update maps machines only to their matching stages without cross-stage pollution
        multi_scoped_save = client.put(
            "/api/rules",
            headers=admin_headers,
            json={
                "selected_stages": ["Blow Room", "Simplex"],
                "selected_shifts": ["Shift B"],
                "selected_machines": ["BR-01", "SX-01"],
                "apply_scope_only": True,
                "min_target_achievement_warning": 88.0,
                "min_target_achievement_critical": 78.0,
                "max_downtime_warning_mins": 40,
                "max_downtime_critical_mins": 70,
                "stage_wastage_thresholds": {
                    **DEFAULT_STAGE_WASTAGE_DICT,
                    "Blow Room": {"warning_pct": 4.2, "critical_pct": 6.2},
                    "Simplex": {"warning_pct": 1.1, "critical_pct": 1.9},
                },
            },
        )
        assert multi_scoped_save.status_code == 200
        multi_scoped_rules = multi_scoped_save.json()["rules"]["scoped_rules"]
        assert "Blow Room||Shift B||BR-01" in multi_scoped_rules
        assert "Simplex||Shift B||SX-01" in multi_scoped_rules
        assert "Blow Room||Shift B||SX-01" not in multi_scoped_rules
        assert "Simplex||Shift B||BR-01" not in multi_scoped_rules
        # Previously saved Ring Spinning scope remains intact
        assert "Ring Spinning||Shift A||RF-101" in multi_scoped_rules

        # 6. Multi-stage report preview filter returns records matching any selected stage
        multi_rep = client.get(
            "/api/reports/preview/production?stage_names=Ring+Spinning&stage_names=Carding",
            headers=headers,
        )
        assert multi_rep.status_code == 200
        rep_stages = {r["stage_name"] for r in multi_rep.json()["records"]}
        assert rep_stages == {"Ring Spinning", "Carding"}


def test_legacy_supervisor_role_migration_preserves_users():
    """Verify safe migration of legacy 'supervisor' and 'operator' rows to strict 2-role RBAC without data loss."""
    from sqlalchemy import create_engine, text
    from sqlalchemy.orm import sessionmaker
    import backend.app.database.supabase_client as db_client_mod
    from backend.app.services import bootstrap_service

    raw_pg_url = os.getenv("TEST_DATABASE_URL") or settings.DATABASE_URL
    if not raw_pg_url:
        pytest.skip("PostgreSQL TEST_DATABASE_URL or DATABASE_URL is required for PostgreSQL role migration tests.")

    pg_url = normalize_database_url(raw_pg_url)
    schema_name = f"test_eb_mig_{uuid.uuid4().hex[:12]}"
    admin_engine = create_engine(pg_url, connect_args={"prepare_threshold": None})
    with admin_engine.begin() as conn:
        conn.execute(text(f'CREATE SCHEMA "{schema_name}"'))

    mig_engine = create_engine(
        pg_url,
        connect_args={"prepare_threshold": None, "options": f"-csearch_path={schema_name}"},
    )
    MigSession = sessionmaker(autocommit=False, autoflush=False, bind=mig_engine)

    with mig_engine.begin() as conn:
        conn.execute(text(
            """
            CREATE TABLE users (
                id VARCHAR(50) PRIMARY KEY,
                supabase_user_id VARCHAR(64) UNIQUE,
                username VARCHAR(100) UNIQUE NOT NULL,
                email VARCHAR(255) UNIQUE NOT NULL,
                full_name VARCHAR(150) NOT NULL,
                role VARCHAR(30) NOT NULL,
                role_title VARCHAR(150) NOT NULL,
                department VARCHAR(150) NOT NULL,
                avatar_initials VARCHAR(10) NOT NULL,
                password_hash TEXT,
                is_active BOOLEAN DEFAULT true,
                created_at TIMESTAMPTZ,
                last_login_at TIMESTAMPTZ
            )
            """
        ))
        conn.execute(text(
            """
            CREATE TABLE threshold_rules (
                id VARCHAR(50) PRIMARY KEY,
                selected_scope_json TEXT,
                scoped_rules_json TEXT,
                notification_settings_json TEXT
            )
            """
        ))
        conn.execute(text(
            """
            CREATE TABLE app_notifications (
                id VARCHAR(100) PRIMARY KEY,
                recipient_role VARCHAR(100)
            )
            """
        ))
        conn.execute(text(
            """
            INSERT INTO users (id, username, email, full_name, role, role_title, department, avatar_initials, is_active)
            VALUES
                ('USR-DEMO-DISHA', 'disha.demo', 'disha.demo@eurobangla-it.com', 'Demo User', 'production_manager', 'Demo Profile', 'QA', 'DU', true),
                ('USR-SUP-03', 'rashidul.sup', 'rashidul.hasan@eurobangla-it.com', 'Rashidul Hasan', 'supervisor', 'Supervisor (Spinning Shift Supervisor)', 'Ring Spinning Floor', 'RH', true),
                ('USR-GM-02', 'tariqul.gm', 'tariqul.islam@eurobangla-it.com', 'Engr. Tariqul Islam', 'admin', 'Admin (Plant Operations General Manager)', 'Executive Plant Administration', 'TI', true),
                ('USR-OP-04', 'karim.op', 'karim.uddin@eurobangla-it.com', 'Karim Uddin', 'operator', 'Operator (Spinning Frame Mill Operator)', 'Ring Frame Bank #3', 'KU', true)
            """
        ))
        conn.execute(text(
            """
            INSERT INTO threshold_rules (id, selected_scope_json, scoped_rules_json, notification_settings_json)
            VALUES ('default', '{}', '{}', '{"in_app_critical_alerts":true,"notify_supervisors_approval_status":false}')
            """
        ))
        conn.execute(text(
            """
            INSERT INTO app_notifications (id, recipient_role)
            VALUES ('NOTIF-1', 'Shift Supervisors & QA Leads'), ('NOTIF-2', 'Plant Operations General Manager')
            """
        ))

    orig_get_active = db_client_mod.get_active_engine
    orig_bs_get_active = bootstrap_service.get_active_engine
    db_client_mod.get_active_engine = lambda: mig_engine
    bootstrap_service.get_active_engine = lambda: mig_engine
    try:
        bootstrap_service.ensure_schema_compatibility()
        with MigSession() as db:
            rows = {
                r[0]: (r[1], r[2], r[3], bool(r[4]))
                for r in db.execute(text("SELECT id, role, role_title, email, is_active FROM users")).fetchall()
            }
            assert set(rows.keys()) == {"USR-SUP-03", "USR-GM-02", "USR-OP-04"}
            assert rows["USR-SUP-03"][0] == "production_manager"
            assert rows["USR-SUP-03"][1] == "Production Manager (Ring Spinning Floor - Shift B)"
            assert rows["USR-SUP-03"][2] == "rashidul.hasan@eurobangla-it.com"
            assert rows["USR-SUP-03"][3] is True
            assert rows["USR-GM-02"][0] == "admin"
            assert rows["USR-GM-02"][1] == "Admin (Plant Operations Administrator)"
            assert rows["USR-OP-04"][0] == "production_manager"
            assert rows["USR-OP-04"][1] == "Production Manager"
            assert rows["USR-OP-04"][3] is False

            notif_rows = dict(db.execute(text("SELECT id, recipient_role FROM app_notifications")).fetchall())
            assert notif_rows["NOTIF-1"] == "Production Managers"
            assert notif_rows["NOTIF-2"] == "Admin"

            raw_settings = db.execute(
                text("SELECT notification_settings_json FROM threshold_rules WHERE id='default'")
            ).scalar()
            parsed_settings = json.loads(raw_settings)
            assert "notify_supervisors_approval_status" not in parsed_settings
            assert parsed_settings["notify_managers_approval_status"] is False
    finally:
        db_client_mod.get_active_engine = orig_get_active
        bootstrap_service.get_active_engine = orig_bs_get_active
        mig_engine.dispose()
        try:
            with admin_engine.begin() as conn:
                conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema_name}" CASCADE'))
        finally:
            admin_engine.dispose()


def test_alembic_migrations_to_two_role_no_ip_schema():
    """Verify single Alembic migration creates the 9-table schema with strictly 2 roles, zero IP columns, and idempotent reconciliation."""
    from alembic import command
    from alembic.config import Config
    from alembic.script import ScriptDirectory
    from sqlalchemy import inspect as sa_inspect

    versions_dir = Path(_PROJECT_ROOT) / "alembic" / "versions"
    migration_files = sorted(p.name for p in versions_dir.glob("*.py"))
    assert migration_files == ["0001_initial_migration.py"]

    alembic_cfg = Config(str(Path(_PROJECT_ROOT) / "alembic.ini"))
    script = ScriptDirectory.from_config(alembic_cfg)
    assert script.get_heads() == ["0001_initial_migration"]
    head_rev = script.get_revision("0001_initial_migration")
    assert head_rev is not None and head_rev.down_revision is None

    # Create an isolated PostgreSQL schema and run `alembic upgrade head` end-to-end
    raw_pg_url = os.getenv("TEST_DATABASE_URL") or settings.DATABASE_URL
    if not raw_pg_url:
        pytest.skip("PostgreSQL TEST_DATABASE_URL or DATABASE_URL is required to execute Alembic upgrade head.")

    pg_url = normalize_database_url(raw_pg_url)
    schema_name = f"test_eb_alembic_{uuid.uuid4().hex[:12]}"
    admin_engine = create_engine(pg_url, connect_args={"prepare_threshold": None})
    with admin_engine.begin() as conn:
        conn.execute(text(f'CREATE SCHEMA "{schema_name}"'))

    orig_db_url = settings.DATABASE_URL
    orig_env_db_url = os.environ.get("DATABASE_URL")
    schema_engine = create_engine(
        pg_url,
        connect_args={"prepare_threshold": None, "options": f"-csearch_path={schema_name}"},
    )
    try:
        sep = "&" if "?" in pg_url else "?"
        os.environ["DATABASE_URL"] = pg_url
        settings.DATABASE_URL = f"{pg_url}{sep}options=-csearch_path%3D{schema_name}"
        command.upgrade(alembic_cfg, "head")

        # Inspect generated tables, indexes, and verify ip_address is completely absent
        insp = sa_inspect(schema_engine)
        tables = set(insp.get_table_names(schema=schema_name))
        expected_tables = {
            "alembic_version",
            "users",
            "threshold_rules",
            "import_batches",
            "production_records",
            "validation_quarantine_log",
            "performance_exceptions",
            "threshold_approval_requests",
            "app_notifications",
            "system_audit_logs",
        }
        assert tables == expected_tables
        assert "maintenance_incidents" not in tables

        all_indexes = {
            idx["name"]
            for tbl in expected_tables - {"alembic_version"}
            for idx in insp.get_indexes(tbl, schema=schema_name)
        }
        assert {
            "uq_users_supabase_user_id",
            "idx_prod_rec_batch",
            "idx_prod_rec_stage_shift_date",
            "idx_prod_rec_machine",
            "idx_prod_rec_validity",
            "idx_validation_batch",
            "idx_exceptions_status_sev",
            "idx_exceptions_machine",
            "idx_exceptions_record",
            "idx_audit_logs_timestamp",
            "idx_audit_logs_user",
            "idx_audit_logs_category",
            "idx_notifications_read",
        }.issubset(all_indexes)

        audit_col_names = {c["name"] for c in insp.get_columns("system_audit_logs", schema=schema_name)}
        assert "ip_address" not in audit_col_names

        role_chk = next(
            c for c in insp.get_check_constraints("users", schema=schema_name)
            if c.get("name") == "chk_users_role_allowed"
        )
        assert "admin" in role_chk["sqltext"]
        assert "production_manager" in role_chk["sqltext"]
        assert "operator" not in role_chk["sqltext"]
    finally:
        settings.DATABASE_URL = orig_db_url
        if orig_env_db_url is None:
            os.environ.pop("DATABASE_URL", None)
        else:
            os.environ["DATABASE_URL"] = orig_env_db_url
        schema_engine.dispose()
        try:
            with admin_engine.begin() as conn:
                conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema_name}" CASCADE'))
        finally:
            admin_engine.dispose()


# Allow direct standalone test runner execution (`python backend/tests/test_api.py`)
if __name__ == "__main__":
    test_health_endpoint()
    test_empty_initial_erp_state_and_authenticated_endpoints()
    test_kpi_ratio_of_sums_and_dwn_rules()
    test_import_specification_and_template()
    test_excel_upload_replacement_and_date_filtering()
    test_validation_date_and_missing_fields()
    test_data_import_staging_xlsx_and_testing_options_isolated()
    test_validation_lab_remediation_and_soft_delete()
    test_supabase_dsn_normalization()
    test_validation_visibility_quarantine_log_and_resolve_workflow()
    test_e2e_15_rows_10_valid_5_invalid_corrected_xlsx_export()
    test_e2e_zero_error_and_exception_threshold_recalc_and_zero_carryover()
    test_unlimited_multi_file_isolation_switching_and_deletion()
    test_dynamic_report_filtering_and_blue_white_pdf_exports()
    test_supabase_jwt_verification_and_rbac_authorization()
    test_scoped_threshold_configuration_and_dynamic_stage_machines()
    test_legacy_supervisor_role_migration_preserves_users()
    test_alembic_migrations_to_two_role_no_ip_schema()
    print("ALL API TESTS PASSED SUCCESSFULLY!")
