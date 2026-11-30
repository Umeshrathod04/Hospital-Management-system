"""
CareWell Hospital Management System - Python Flask & MySQL Backend.

Serves the CareWell HMS dashboard and Patient Registration/Login pages along
with REST API endpoints backed by MySQL. Passwords are always hashed with
Werkzeug PBKDF2-SHA256 before persistence; plain text passwords are never stored.
"""

from __future__ import annotations

from datetime import date, datetime
import os
from pathlib import Path
import re
import secrets
import threading
from typing import Any
from urllib.parse import unquote, urlparse

from dotenv import load_dotenv
from flask import Flask, Response, jsonify, request, send_from_directory, session
import mysql.connector
from mysql.connector import Error as MySQLError
from werkzeug.middleware.proxy_fix import ProxyFix
from werkzeug.security import check_password_hash, generate_password_hash

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(Path(__file__).resolve().parent / ".env")

EMAIL_REGEX = re.compile(
    r"^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$"
)
PHONE_ALLOWED_CHARS_REGEX = re.compile(r"^\+?[\d\s().-]+$")
ALLOWED_GENDERS = {"Female", "Male", "Non-binary", "Prefer not to say", "Other"}
ALLOWED_APPOINTMENT_STATUSES = {"Scheduled", "Completed", "Cancelled"}
ALLOWED_BILL_STATUSES = {"Pending", "Partial", "Paid"}

SCHEMA_STATEMENTS = [
    """
    CREATE TABLE IF NOT EXISTS Users (
        User_ID INT UNSIGNED NOT NULL AUTO_INCREMENT,
        Full_Name VARCHAR(120) NOT NULL,
        Email VARCHAR(255) NOT NULL,
        Phone VARCHAR(20) NOT NULL,
        Password_Hash VARCHAR(255) NOT NULL,
        Role ENUM('patient', 'doctor', 'staff', 'admin') NOT NULL DEFAULT 'patient',
        Created_At TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (User_ID),
        UNIQUE KEY uq_users_email (Email),
        KEY idx_users_phone (Phone),
        KEY idx_users_role (Role)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """,
    """
    CREATE TABLE IF NOT EXISTS Departments (
        Department_ID VARCHAR(32) NOT NULL,
        Department_Name VARCHAR(120) NOT NULL,
        Description TEXT NOT NULL,
        Created_At TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (Department_ID),
        UNIQUE KEY uq_department_name (Department_Name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """,
    """
    CREATE TABLE IF NOT EXISTS Doctors (
        Doctor_ID VARCHAR(32) NOT NULL,
        Doctor_Name VARCHAR(120) NOT NULL,
        Specialization VARCHAR(120) NOT NULL,
        Department_ID VARCHAR(32) NOT NULL,
        Created_At TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (Doctor_ID),
        KEY idx_doctors_department (Department_ID),
        CONSTRAINT fk_doctors_department
            FOREIGN KEY (Department_ID) REFERENCES Departments (Department_ID)
            ON DELETE RESTRICT
            ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """,
    """
    CREATE TABLE IF NOT EXISTS Patients (
        Patient_ID VARCHAR(32) NOT NULL,
        User_ID INT UNSIGNED NULL,
        Full_Name VARCHAR(120) NOT NULL,
        Date_Of_Birth DATE NOT NULL,
        Gender ENUM('Female', 'Male', 'Non-binary', 'Prefer not to say', 'Other') NOT NULL,
        Email VARCHAR(255) NOT NULL,
        Phone VARCHAR(20) NOT NULL,
        Address TEXT NOT NULL,
        Created_At TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (Patient_ID),
        UNIQUE KEY uq_patients_user_id (User_ID),
        UNIQUE KEY uq_patients_email (Email),
        KEY idx_patients_phone (Phone),
        CONSTRAINT fk_patients_user
            FOREIGN KEY (User_ID) REFERENCES Users (User_ID)
            ON DELETE CASCADE
            ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """,
    """
    CREATE TABLE IF NOT EXISTS Appointments (
        Appointment_ID VARCHAR(32) NOT NULL,
        Patient_ID VARCHAR(32) NOT NULL,
        Doctor_ID VARCHAR(32) NOT NULL,
        Appointment_Date DATE NOT NULL,
        Status ENUM('Scheduled', 'Completed', 'Cancelled') NOT NULL DEFAULT 'Scheduled',
        Created_At TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (Appointment_ID),
        KEY idx_appointments_patient (Patient_ID),
        KEY idx_appointments_doctor (Doctor_ID),
        CONSTRAINT fk_appointments_patient
            FOREIGN KEY (Patient_ID) REFERENCES Patients (Patient_ID)
            ON DELETE CASCADE
            ON UPDATE CASCADE,
        CONSTRAINT fk_appointments_doctor
            FOREIGN KEY (Doctor_ID) REFERENCES Doctors (Doctor_ID)
            ON DELETE RESTRICT
            ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """,
    """
    CREATE TABLE IF NOT EXISTS Bills (
        Bill_ID VARCHAR(32) NOT NULL,
        Patient_ID VARCHAR(32) NOT NULL,
        Amount DECIMAL(10, 2) NOT NULL,
        Bill_Date DATE NOT NULL,
        Payment_Status ENUM('Pending', 'Partial', 'Paid') NOT NULL DEFAULT 'Pending',
        Created_At TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (Bill_ID),
        KEY idx_bills_patient (Patient_ID),
        CONSTRAINT fk_bills_patient
            FOREIGN KEY (Patient_ID) REFERENCES Patients (Patient_ID)
            ON DELETE CASCADE
            ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """,
    """
    CREATE TABLE IF NOT EXISTS Payments (
        Payment_ID VARCHAR(32) NOT NULL,
        Bill_ID VARCHAR(32) NOT NULL,
        Payment_Amount DECIMAL(10, 2) NOT NULL,
        Payment_Date DATE NOT NULL,
        Created_At TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (Payment_ID),
        KEY idx_payments_bill (Bill_ID),
        CONSTRAINT fk_payments_bill
            FOREIGN KEY (Bill_ID) REFERENCES Bills (Bill_ID)
            ON DELETE CASCADE
            ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """,
]

DEFAULT_DEPARTMENTS = [
    ("DEPT-01", "Cardiology", "Diagnosis and treatment of heart and vascular disorders."),
    ("DEPT-02", "Neurology", "Comprehensive care for brain, spine, and nervous system conditions."),
    ("DEPT-03", "Orthopedics", "Joint replacement, fracture care, and sports medicine."),
    ("DEPT-04", "Pediatrics", "Medical care for infants, children, and adolescents."),
    ("DEPT-05", "General Medicine", "Primary consultations, preventive health checks, and acute care."),
]

DEFAULT_DOCTORS = [
    ("DOC-201", "Dr. Meera Nair", "Interventional Cardiologist", "DEPT-01"),
    ("DOC-202", "Dr. Rohan Kulkarni", "Consultant Neurologist", "DEPT-02"),
    ("DOC-203", "Dr. Priya Deshmukh", "Orthopedic Surgeon", "DEPT-03"),
    ("DOC-204", "Dr. Arjun Verma", "Senior Pediatrician", "DEPT-04"),
    ("DOC-205", "Dr. Sneha Iyer", "General Physician", "DEPT-05"),
]

_schema_lock = threading.Lock()
_schema_ready = False


def calculate_age(dob: date | str | None) -> int | None:
    """Calculate age in years from a date of birth."""
    if dob is None:
        return None
    if isinstance(dob, str):
        try:
            dob = datetime.strptime(dob, "%Y-%m-%d").date()
        except ValueError:
            return None
    today = date.today()
    return today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))


def is_valid_full_name(full_name: str) -> bool:
    if len(full_name) < 2 or len(full_name) > 120:
        return False
    if not full_name[0].isalpha():
        return False
    return all(ch.isalpha() or ch in " '.-" for ch in full_name)


def create_app() -> Flask:
    """Create and configure the Flask application."""
    app = Flask(__name__, static_folder=str(BASE_DIR / "assets"), static_url_path="/assets")
    app.wsgi_app = ProxyFix(app.wsgi_app, x_proto=1, x_host=1)

    secret_key = os.environ.get("FLASK_SECRET_KEY") or os.environ.get("SECRET_KEY")
    if not secret_key:
        secret_key = secrets.token_hex(32)

    is_dev = os.environ.get("FLASK_ENV") == "development"
    app.config.update(
        SECRET_KEY=secret_key,
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE="Lax",
        SESSION_COOKIE_SECURE=not is_dev,
    )

    register_routes(app)
    return app


def _open_mysql_connection():
    """Open a raw MySQL connection supporting Railway MYSQL_URL and standard env vars."""
    mysql_url = os.environ.get("MYSQL_URL") or os.environ.get("DATABASE_URL")
    if mysql_url:
        parsed = urlparse(mysql_url)
        return mysql.connector.connect(
            host=parsed.hostname or "127.0.0.1",
            port=parsed.port or 3306,
            user=unquote(parsed.username or "root"),
            password=unquote(parsed.password or ""),
            database=(parsed.path or "/railway").lstrip("/") or "railway",
        )

    return mysql.connector.connect(
        host=os.environ.get("MYSQL_HOST") or os.environ.get("MYSQLHOST") or "127.0.0.1",
        port=int(os.environ.get("MYSQL_PORT") or os.environ.get("MYSQLPORT") or "3306"),
        user=os.environ.get("MYSQL_USER") or os.environ.get("MYSQLUSER") or "root",
        password=os.environ.get("MYSQL_PASSWORD") or os.environ.get("MYSQLPASSWORD") or "",
        database=(
            os.environ.get("MYSQL_DATABASE")
            or os.environ.get("MYSQLDATABASE")
            or "hospital_management_system"
        ),
    )


def ensure_schema_initialized(conn) -> None:
    """Create required tables and reference departments/doctors if empty (idempotent)."""
    global _schema_ready
    if _schema_ready:
        return

    with _schema_lock:
        if _schema_ready:
            return
        cursor = conn.cursor()
        for statement in SCHEMA_STATEMENTS:
            cursor.execute(statement)

        cursor.execute("SELECT COUNT(*) FROM Departments")
        dept_count = cursor.fetchone()[0]
        if dept_count == 0:
            cursor.executemany(
                "INSERT IGNORE INTO Departments (Department_ID, Department_Name, Description) VALUES (%s, %s, %s)",
                DEFAULT_DEPARTMENTS,
            )
            cursor.executemany(
                "INSERT IGNORE INTO Doctors (Doctor_ID, Doctor_Name, Specialization, Department_ID) VALUES (%s, %s, %s, %s)",
                DEFAULT_DOCTORS,
            )

        conn.commit()
        cursor.close()
        _schema_ready = True


def get_db_connection():
    """Open a MySQL connection and ensure schema tables exist."""
    conn = _open_mysql_connection()
    ensure_schema_initialized(conn)
    return conn


def normalize_email(value: Any) -> str:
    return str(value or "").strip().lower()


def normalize_phone(value: Any) -> str:
    raw = str(value or "").strip()
    if not raw or not PHONE_ALLOWED_CHARS_REGEX.match(raw):
        return ""
    has_plus = raw.startswith("+")
    digits = re.sub(r"\D", "", raw)
    return f"+{digits}" if has_plus else digits


def is_valid_email(email: str) -> bool:
    if not email or len(email) > 255 or ".." in email:
        return False
    return bool(EMAIL_REGEX.match(email))


def is_valid_phone(normalized_phone: str) -> bool:
    digits = normalized_phone[1:] if normalized_phone.startswith("+") else normalized_phone
    return digits.isdigit() and 10 <= len(digits) <= 15


def validate_registration_payload(payload: dict[str, Any]) -> tuple[dict[str, str], dict[str, Any]]:
    """Validate and sanitize patient registration fields."""
    errors: dict[str, str] = {}

    full_name = re.sub(r"\s+", " ", str(payload.get("fullName") or "").strip())
    dob_str = str(payload.get("dateOfBirth") or "").strip()
    gender = str(payload.get("gender") or "").strip()
    email = normalize_email(payload.get("email"))
    phone = normalize_phone(payload.get("mobile"))
    address = str(payload.get("address") or "").strip()
    password = str(payload.get("password") or "")
    confirm_password = str(payload.get("confirmPassword") or "")

    if not full_name:
        errors["fullName"] = "Full name is required."
    elif not is_valid_full_name(full_name):
        errors["fullName"] = "Enter a valid full name (at least 2 letters)."

    if not dob_str:
        errors["dateOfBirth"] = "Date of birth is required."
    else:
        try:
            dob = datetime.strptime(dob_str, "%Y-%m-%d").date()
            today = date.today()
            if dob > today:
                errors["dateOfBirth"] = "Date of birth cannot be in the future."
            elif (today - dob).days > 130 * 365:
                errors["dateOfBirth"] = "Please enter a valid date of birth."
        except ValueError:
            errors["dateOfBirth"] = "Enter a valid date of birth (YYYY-MM-DD)."

    if gender not in ALLOWED_GENDERS:
        errors["gender"] = "Please select a valid gender option."

    if not email:
        errors["email"] = "Email address is required."
    elif not is_valid_email(email):
        errors["email"] = "Enter a valid email address."

    if not str(payload.get("mobile") or "").strip():
        errors["mobile"] = "Mobile number is required."
    elif not is_valid_phone(phone):
        errors["mobile"] = "Enter a valid 10 to 15 digit mobile number."

    if not address:
        errors["address"] = "Address is required."
    elif len(address) < 5:
        errors["address"] = "Please enter a complete residential address."

    if not password:
        errors["password"] = "Password is required."
    elif (
        len(password) < 8
        or len(password) > 128
        or not re.search(r"[A-Z]", password)
        or not re.search(r"[a-z]", password)
        or not re.search(r"\d", password)
    ):
        errors["password"] = (
            "Password must be 8-128 characters with uppercase, lowercase, and a number."
        )

    if not confirm_password:
        errors["confirmPassword"] = "Please confirm your password."
    elif password != confirm_password:
        errors["confirmPassword"] = "Passwords do not match."

    return errors, {
        "fullName": full_name,
        "dateOfBirth": dob_str,
        "gender": gender,
        "email": email,
        "phone": phone,
        "address": address,
        "password": password,
    }


def validate_patient_management_payload(payload: dict[str, Any]) -> tuple[dict[str, str], dict[str, Any]]:
    """Validate fields submitted from the Patient Management modal."""
    errors: dict[str, str] = {}
    full_name = re.sub(r"\s+", " ", str(payload.get("fullName") or "").strip())
    dob_str = str(payload.get("dateOfBirth") or "").strip()
    gender = str(payload.get("gender") or "").strip()
    email = normalize_email(payload.get("email"))
    phone = normalize_phone(payload.get("phone"))
    address = str(payload.get("address") or "").strip()

    if not full_name or not is_valid_full_name(full_name):
        errors["fullName"] = "Enter a valid full name (at least 2 letters)."

    if not dob_str:
        errors["dateOfBirth"] = "Date of birth is required."
    else:
        try:
            dob = datetime.strptime(dob_str, "%Y-%m-%d").date()
            if dob > date.today():
                errors["dateOfBirth"] = "Date of birth cannot be in the future."
        except ValueError:
            errors["dateOfBirth"] = "Enter a valid date of birth (YYYY-MM-DD)."

    if gender not in ALLOWED_GENDERS:
        errors["gender"] = "Please select a valid gender option."

    if not email or not is_valid_email(email):
        errors["email"] = "Enter a valid email address."

    if not str(payload.get("phone") or "").strip() or not is_valid_phone(phone):
        errors["phone"] = "Enter a valid 10 to 15 digit phone number."

    if not address or len(address) < 5:
        errors["address"] = "Please enter a complete address."

    return errors, {
        "fullName": full_name,
        "dateOfBirth": dob_str,
        "gender": gender,
        "email": email,
        "phone": phone,
        "address": address,
    }


def generate_patient_id(cursor) -> str:
    """Generate a unique PAT-YYYY-XXXXXX identifier against the Patients table."""
    year = date.today().year
    for _ in range(10):
        candidate = f"PAT-{year}-{100000 + secrets.randbelow(900000)}"
        cursor.execute("SELECT 1 FROM Patients WHERE Patient_ID = %s LIMIT 1", (candidate,))
        if cursor.fetchone() is None:
            return candidate
    raise RuntimeError("Unable to allocate a unique Patient ID.")


def next_prefixed_id(cursor, table: str, id_col: str, prefix: str, start_num: int, pad: int = 0) -> str:
    """Generate next sequential prefixed ID for Doctors, Departments, Appointments, Bills, Payments."""
    cursor.execute(f"SELECT {id_col} FROM {table}")
    max_num = start_num - 1
    for (val,) in cursor.fetchall():
        match = re.search(r"(\d+)$", str(val or ""))
        if match:
            num = int(match.group(1))
            if num > max_num:
                max_num = num
    nxt = max_num + 1
    suffix = str(nxt).zfill(pad) if pad else str(nxt)
    return f"{prefix}{suffix}"


def sanitize_user_record(row: dict[str, Any]) -> dict[str, Any]:
    """Return user & patient metadata without exposing Password_Hash."""
    created_at = row.get("Created_At")
    dob = row.get("Date_Of_Birth")
    return {
        "User_ID": row["User_ID"],
        "Patient_ID": row.get("Patient_ID"),
        "Full_Name": row["Full_Name"],
        "Email": row["Email"],
        "Phone": row["Phone"],
        "Role": row["Role"],
        "Date_Of_Birth": dob.isoformat() if hasattr(dob, "isoformat") else dob,
        "Gender": row.get("Gender"),
        "Address": row.get("Address"),
        "Created_At": created_at.isoformat() if hasattr(created_at, "isoformat") else created_at,
    }


def format_patient_row(row: dict[str, Any]) -> dict[str, Any]:
    """Normalize a Patients + optional Users join row for Patient Management."""
    dob = row.get("Date_Of_Birth")
    created_at = row.get("Created_At")
    dob_iso = dob.isoformat() if hasattr(dob, "isoformat") else dob
    return {
        "patientId": row["Patient_ID"],
        "userId": row.get("User_ID"),
        "fullName": row["Full_Name"],
        "name": row["Full_Name"],
        "dateOfBirth": dob_iso,
        "age": calculate_age(dob),
        "gender": row["Gender"],
        "email": row["Email"],
        "phone": row["Phone"],
        "address": row["Address"],
        "registrationDate": created_at.isoformat() if hasattr(created_at, "isoformat") else created_at,
    }


def recalculate_bill_status_sql(cursor, bill_id: str) -> None:
    """Recalculate Bill Payment_Status from Payments inside an active transaction."""
    cursor.execute("SELECT Amount FROM Bills WHERE Bill_ID = %s LIMIT 1", (bill_id,))
    bill_row = cursor.fetchone()
    if not bill_row:
        return
    bill_amount = float(bill_row[0] if isinstance(bill_row, tuple) else bill_row["Amount"])

    cursor.execute(
        "SELECT COALESCE(SUM(Payment_Amount), 0) FROM Payments WHERE Bill_ID = %s",
        (bill_id,),
    )
    paid_row = cursor.fetchone()
    total_paid = float(paid_row[0] if isinstance(paid_row, tuple) else next(iter(paid_row.values())))

    if total_paid >= bill_amount:
        new_status = "Paid"
    elif total_paid > 0:
        new_status = "Partial"
    else:
        new_status = "Pending"

    cursor.execute("UPDATE Bills SET Payment_Status = %s WHERE Bill_ID = %s", (new_status, bill_id))


def register_routes(app: Flask) -> None:
    """Bind static frontend pages, runtime config, auth endpoints, and HMS CRUD APIs."""

    @app.get("/")
    def serve_index():
        return send_from_directory(BASE_DIR, "index.html")

    @app.get("/runtime-config.js")
    def runtime_config():
        js = (
            'window.HMS_RUNTIME_CONFIG = { mode: "api", useFlaskApi: true };\n'
        )
        return Response(js, mimetype="application/javascript", headers={"Cache-Control": "no-store"})

    @app.get("/<path:page>")
    def serve_pages(page: str):
        if page in {
            "index.html",
            "style.css",
            "script.js",
            "register.html",
            "login.html",
            "dashboard.html",
        }:
            return send_from_directory(BASE_DIR, page)
        return jsonify({"ok": False, "message": "Not found."}), 404

    @app.get("/api/health")
    def health():
        return jsonify({"ok": True, "service": "CareWell HMS Flask API"})

    # ------------------------------------------------------------------------
    # Auth Endpoints (Patient Registration & Login)
    # ------------------------------------------------------------------------
    @app.get("/api/auth/next-patient-id")
    def next_patient_id():
        conn = None
        try:
            conn = get_db_connection()
            cursor = conn.cursor()
            patient_id = generate_patient_id(cursor)
            return jsonify({"ok": True, "patientId": patient_id})
        except MySQLError:
            return jsonify({"ok": False, "message": "Database connection error."}), 500
        finally:
            if conn and conn.is_connected():
                conn.close()

    @app.post("/api/auth/register")
    def register():
        payload = request.get_json(silent=True) or {}
        field_errors, cleaned = validate_registration_payload(payload)
        if field_errors:
            return (
                jsonify(
                    {
                        "ok": False,
                        "message": "Please correct the highlighted fields.",
                        "fieldErrors": field_errors,
                    }
                ),
                400,
            )

        password_hash = generate_password_hash(cleaned["password"], method="pbkdf2:sha256:600000")

        conn = None
        try:
            conn = get_db_connection()
            conn.start_transaction()
            cursor = conn.cursor(dictionary=True)

            cursor.execute(
                """
                SELECT 1 FROM Users WHERE LOWER(Email) = %s
                UNION
                SELECT 1 FROM Patients WHERE LOWER(Email) = %s
                LIMIT 1
                """,
                (cleaned["email"], cleaned["email"]),
            )
            if cursor.fetchone():
                conn.rollback()
                return (
                    jsonify(
                        {
                            "ok": False,
                            "message": "An account with this email address is already registered.",
                            "fieldErrors": {
                                "email": "This email address is already registered. Please sign in."
                            },
                        }
                    ),
                    409,
                )

            requested_patient_id = str(payload.get("patientId") or "").strip()
            patient_id = requested_patient_id
            if not re.match(r"^PAT-\d{4}-\d{6}$", patient_id):
                patient_id = generate_patient_id(cursor)
            else:
                cursor.execute(
                    "SELECT 1 FROM Patients WHERE Patient_ID = %s LIMIT 1", (patient_id,)
                )
                if cursor.fetchone():
                    patient_id = generate_patient_id(cursor)

            cursor.execute(
                """
                INSERT INTO Users (Full_Name, Email, Phone, Password_Hash, Role)
                VALUES (%s, %s, %s, %s, %s)
                """,
                (
                    cleaned["fullName"],
                    cleaned["email"],
                    cleaned["phone"],
                    password_hash,
                    "patient",
                ),
            )
            user_id = cursor.lastrowid

            cursor.execute(
                """
                INSERT INTO Patients (
                    Patient_ID, User_ID, Full_Name, Date_Of_Birth, Gender, Email, Phone, Address
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    patient_id,
                    user_id,
                    cleaned["fullName"],
                    cleaned["dateOfBirth"],
                    cleaned["gender"],
                    cleaned["email"],
                    cleaned["phone"],
                    cleaned["address"],
                ),
            )

            cursor.execute(
                """
                SELECT u.User_ID, u.Full_Name, u.Email, u.Phone, u.Role, u.Created_At,
                       p.Patient_ID, p.Date_Of_Birth, p.Gender, p.Address
                FROM Users u
                INNER JOIN Patients p ON p.User_ID = u.User_ID
                WHERE u.User_ID = %s
                """,
                (user_id,),
            )
            created_row = cursor.fetchone()
            conn.commit()

            return (
                jsonify(
                    {
                        "ok": True,
                        "message": f"Registration successful! Your Patient ID is {patient_id}.",
                        "data": sanitize_user_record(created_row),
                    }
                ),
                201,
            )
        except mysql.connector.IntegrityError:
            if conn:
                conn.rollback()
            return (
                jsonify(
                    {
                        "ok": False,
                        "message": "An account with this email address is already registered.",
                        "fieldErrors": {"email": "This email address is already registered."},
                    }
                ),
                409,
            )
        except MySQLError:
            if conn:
                conn.rollback()
            return jsonify({"ok": False, "message": "Unable to complete registration right now."}), 500
        finally:
            if conn and conn.is_connected():
                conn.close()

    @app.post("/api/auth/login")
    def login():
        payload = request.get_json(silent=True) or {}
        identifier_raw = str(payload.get("identifier") or "").strip()
        password = str(payload.get("password") or "")

        field_errors: dict[str, str] = {}
        if not identifier_raw:
            field_errors["identifier"] = "Email address or mobile number is required."
        if not password:
            field_errors["password"] = "Password is required."

        if field_errors:
            return (
                jsonify(
                    {
                        "ok": False,
                        "message": "Please enter both your email/mobile number and password.",
                        "fieldErrors": field_errors,
                    }
                ),
                400,
            )

        is_email = "@" in identifier_raw
        normalized_email = normalize_email(identifier_raw)
        normalized_phone = normalize_phone(identifier_raw)

        if is_email and not is_valid_email(normalized_email):
            return (
                jsonify(
                    {
                        "ok": False,
                        "message": "Please enter a valid email address.",
                        "fieldErrors": {"identifier": "Enter a valid email address."},
                    }
                ),
                400,
            )
        if not is_email and not is_valid_phone(normalized_phone):
            return (
                jsonify(
                    {
                        "ok": False,
                        "message": "Please enter a valid email address or mobile number.",
                        "fieldErrors": {
                            "identifier": "Enter a valid email address or 10-15 digit mobile number."
                        },
                    }
                ),
                400,
            )

        conn = None
        try:
            conn = get_db_connection()
            cursor = conn.cursor(dictionary=True)

            if is_email:
                cursor.execute(
                    """
                    SELECT u.User_ID, u.Full_Name, u.Email, u.Phone, u.Password_Hash, u.Role, u.Created_At,
                           p.Patient_ID, p.Date_Of_Birth, p.Gender, p.Address
                    FROM Users u
                    LEFT JOIN Patients p ON p.User_ID = u.User_ID
                    WHERE LOWER(u.Email) = %s
                    LIMIT 1
                    """,
                    (normalized_email,),
                )
                candidates = cursor.fetchall()
            else:
                phone_digits = normalized_phone.lstrip("+")
                cursor.execute(
                    """
                    SELECT u.User_ID, u.Full_Name, u.Email, u.Phone, u.Password_Hash, u.Role, u.Created_At,
                           p.Patient_ID, p.Date_Of_Birth, p.Gender, p.Address
                    FROM Users u
                    LEFT JOIN Patients p ON p.User_ID = u.User_ID
                    WHERE u.Phone = %s OR REPLACE(u.Phone, '+', '') = %s
                    """,
                    (normalized_phone, phone_digits),
                )
                candidates = cursor.fetchall()

            matched = next(
                (row for row in candidates if check_password_hash(row["Password_Hash"], password)),
                None,
            )
            if not matched:
                return (
                    jsonify(
                        {
                            "ok": False,
                            "message": "Invalid email/mobile number or password.",
                        }
                    ),
                    401,
                )

            sanitized = sanitize_user_record(matched)
            session["user"] = sanitized
            return jsonify(
                {
                    "ok": True,
                    "message": f"Welcome back, {sanitized['Full_Name']}!",
                    "data": sanitized,
                }
            )
        except MySQLError:
            return jsonify({"ok": False, "message": "Unable to sign in right now."}), 500
        finally:
            if conn and conn.is_connected():
                conn.close()

    @app.post("/api/auth/logout")
    def logout():
        session.pop("user", None)
        return jsonify({"ok": True, "message": "Signed out successfully."})

    @app.get("/api/auth/me")
    def me():
        user = session.get("user")
        if not user:
            return jsonify({"ok": False, "message": "Authentication required."}), 401
        return jsonify({"ok": True, "data": user})

    @app.post("/api/auth/forgot-password")
    def forgot_password():
        payload = request.get_json(silent=True) or {}
        email = normalize_email(payload.get("email"))
        if not is_valid_email(email):
            return (
                jsonify(
                    {
                        "ok": False,
                        "message": "Please enter a valid email address.",
                        "fieldErrors": {"email": "Enter a valid email address."},
                    }
                ),
                400,
            )
        return jsonify(
            {
                "ok": True,
                "message": (
                    f"If an account exists for {email}, password reset instructions have been prepared."
                ),
            }
        )

    # ------------------------------------------------------------------------
    # HMS Dashboard Aggregate & Reset Endpoints
    # ------------------------------------------------------------------------
    @app.get("/api/hms/state")
    def get_hms_state():
        conn = None
        try:
            conn = get_db_connection()
            cursor = conn.cursor(dictionary=True)

            cursor.execute(
                "SELECT Department_ID, Department_Name, Description FROM Departments ORDER BY Department_ID ASC"
            )
            departments = [
                {
                    "departmentId": r["Department_ID"],
                    "name": r["Department_Name"],
                    "description": r["Description"],
                }
                for r in cursor.fetchall()
            ]

            cursor.execute(
                """
                SELECT d.Doctor_ID, d.Doctor_Name, d.Specialization, dept.Department_Name
                FROM Doctors d
                INNER JOIN Departments dept ON dept.Department_ID = d.Department_ID
                ORDER BY d.Doctor_ID ASC
                """
            )
            doctors = [
                {
                    "doctorId": r["Doctor_ID"],
                    "name": r["Doctor_Name"],
                    "specialization": r["Specialization"],
                    "department": r["Department_Name"],
                }
                for r in cursor.fetchall()
            ]

            cursor.execute(
                """
                SELECT p.Patient_ID, p.User_ID,
                       COALESCE(u.Full_Name, p.Full_Name) AS Full_Name,
                       p.Date_Of_Birth, p.Gender,
                       COALESCE(u.Email, p.Email) AS Email,
                       COALESCE(u.Phone, p.Phone) AS Phone,
                       p.Address, p.Created_At
                FROM Patients p
                LEFT JOIN Users u ON u.User_ID = p.User_ID
                ORDER BY p.Created_At DESC
                """
            )
            patients = [format_patient_row(r) for r in cursor.fetchall()]

            cursor.execute(
                """
                SELECT Appointment_ID, Patient_ID, Doctor_ID, Appointment_Date, Status
                FROM Appointments
                ORDER BY Created_At DESC
                """
            )
            appointments = [
                {
                    "appointmentId": r["Appointment_ID"],
                    "patientId": r["Patient_ID"],
                    "doctorId": r["Doctor_ID"],
                    "date": r["Appointment_Date"].isoformat()
                    if hasattr(r["Appointment_Date"], "isoformat")
                    else r["Appointment_Date"],
                    "status": r["Status"],
                }
                for r in cursor.fetchall()
            ]

            cursor.execute(
                """
                SELECT Bill_ID, Patient_ID, Amount, Bill_Date, Payment_Status
                FROM Bills
                ORDER BY Created_At DESC
                """
            )
            bills = [
                {
                    "billId": r["Bill_ID"],
                    "patientId": r["Patient_ID"],
                    "amount": float(r["Amount"]),
                    "billDate": r["Bill_Date"].isoformat()
                    if hasattr(r["Bill_Date"], "isoformat")
                    else r["Bill_Date"],
                    "paymentStatus": r["Payment_Status"],
                }
                for r in cursor.fetchall()
            ]

            cursor.execute(
                """
                SELECT Payment_ID, Bill_ID, Payment_Amount, Payment_Date
                FROM Payments
                ORDER BY Created_At DESC
                """
            )
            payments = [
                {
                    "paymentId": r["Payment_ID"],
                    "billId": r["Bill_ID"],
                    "amount": float(r["Payment_Amount"]),
                    "paymentDate": r["Payment_Date"].isoformat()
                    if hasattr(r["Payment_Date"], "isoformat")
                    else r["Payment_Date"],
                }
                for r in cursor.fetchall()
            ]

            return jsonify(
                {
                    "ok": True,
                    "data": {
                        "departments": departments,
                        "doctors": doctors,
                        "patients": patients,
                        "appointments": appointments,
                        "bills": bills,
                        "payments": payments,
                    },
                }
            )
        except MySQLError:
            return jsonify({"ok": False, "message": "Unable to load hospital state from MySQL."}), 500
        finally:
            if conn and conn.is_connected():
                conn.close()

    @app.post("/api/hms/reset")
    def reset_hms_reference_data():
        conn = None
        try:
            conn = get_db_connection()
            conn.start_transaction()
            cursor = conn.cursor()
            cursor.execute("DELETE FROM Payments")
            cursor.execute("DELETE FROM Bills")
            cursor.execute("DELETE FROM Appointments")
            cursor.executemany(
                "INSERT IGNORE INTO Departments (Department_ID, Department_Name, Description) VALUES (%s, %s, %s)",
                DEFAULT_DEPARTMENTS,
            )
            cursor.executemany(
                "INSERT IGNORE INTO Doctors (Doctor_ID, Doctor_Name, Specialization, Department_ID) VALUES (%s, %s, %s, %s)",
                DEFAULT_DOCTORS,
            )
            conn.commit()
            return jsonify({"ok": True, "message": "Non-patient reference records reset."})
        except MySQLError:
            if conn:
                conn.rollback()
            return jsonify({"ok": False, "message": "Unable to reset hospital data."}), 500
        finally:
            if conn and conn.is_connected():
                conn.close()

    # ------------------------------------------------------------------------
    # Patient Management CRUD Endpoints
    # ------------------------------------------------------------------------
    @app.get("/api/patients")
    def list_patients():
        query = str(request.args.get("q") or "").strip().lower()
        gender = str(request.args.get("gender") or "").strip()

        conn = None
        try:
            conn = get_db_connection()
            cursor = conn.cursor(dictionary=True)

            sql = """
                SELECT p.Patient_ID,
                       p.User_ID,
                       COALESCE(u.Full_Name, p.Full_Name) AS Full_Name,
                       p.Date_Of_Birth,
                       p.Gender,
                       COALESCE(u.Email, p.Email) AS Email,
                       COALESCE(u.Phone, p.Phone) AS Phone,
                       p.Address,
                       p.Created_At
                FROM Patients p
                LEFT JOIN Users u ON u.User_ID = p.User_ID
                WHERE 1=1
            """
            params: list[Any] = []
            if gender:
                sql += " AND p.Gender = %s"
                params.append(gender)
            if query:
                like_term = f"%{query}%"
                sql += """
                    AND (
                        LOWER(p.Patient_ID) LIKE %s
                        OR LOWER(COALESCE(u.Full_Name, p.Full_Name)) LIKE %s
                        OR LOWER(COALESCE(u.Email, p.Email)) LIKE %s
                        OR COALESCE(u.Phone, p.Phone) LIKE %s
                    )
                """
                params.extend([like_term, like_term, like_term, like_term])

            sql += " ORDER BY p.Created_At DESC"
            cursor.execute(sql, tuple(params))
            rows = [format_patient_row(row) for row in cursor.fetchall()]
            return jsonify({"ok": True, "data": rows})
        except MySQLError:
            return jsonify({"ok": False, "message": "Unable to load patients from database."}), 500
        finally:
            if conn and conn.is_connected():
                conn.close()

    @app.post("/api/patients")
    def create_patient():
        payload = request.get_json(silent=True) or {}
        field_errors, cleaned = validate_patient_management_payload(payload)
        if field_errors:
            return (
                jsonify(
                    {
                        "ok": False,
                        "message": next(iter(field_errors.values())),
                        "fieldErrors": field_errors,
                    }
                ),
                400,
            )

        conn = None
        try:
            conn = get_db_connection()
            conn.start_transaction()
            cursor = conn.cursor(dictionary=True)

            cursor.execute(
                """
                SELECT 1 FROM Users WHERE LOWER(Email) = %s
                UNION
                SELECT 1 FROM Patients WHERE LOWER(Email) = %s
                LIMIT 1
                """,
                (cleaned["email"], cleaned["email"]),
            )
            if cursor.fetchone():
                conn.rollback()
                return (
                    jsonify(
                        {
                            "ok": False,
                            "message": "A patient with this email address already exists.",
                        }
                    ),
                    409,
                )

            requested_id = str(payload.get("patientId") or "").strip()
            patient_id = requested_id
            if not re.match(r"^PAT-\d{4}-\d{6}$", patient_id):
                patient_id = generate_patient_id(cursor)
            else:
                cursor.execute(
                    "SELECT 1 FROM Patients WHERE Patient_ID = %s LIMIT 1", (patient_id,)
                )
                if cursor.fetchone():
                    patient_id = generate_patient_id(cursor)

            cursor.execute(
                """
                INSERT INTO Patients (
                    Patient_ID, User_ID, Full_Name, Date_Of_Birth, Gender, Email, Phone, Address
                )
                VALUES (%s, NULL, %s, %s, %s, %s, %s, %s)
                """,
                (
                    patient_id,
                    cleaned["fullName"],
                    cleaned["dateOfBirth"],
                    cleaned["gender"],
                    cleaned["email"],
                    cleaned["phone"],
                    cleaned["address"],
                ),
            )
            cursor.execute(
                """
                SELECT Patient_ID, User_ID, Full_Name, Date_Of_Birth, Gender, Email, Phone, Address, Created_At
                FROM Patients
                WHERE Patient_ID = %s
                """,
                (patient_id,),
            )
            created_row = cursor.fetchone()
            conn.commit()
            return jsonify({"ok": True, "data": format_patient_row(created_row)}), 201
        except MySQLError:
            if conn:
                conn.rollback()
            return jsonify({"ok": False, "message": "Unable to add patient record."}), 500
        finally:
            if conn and conn.is_connected():
                conn.close()

    @app.put("/api/patients/<patient_id>")
    def update_patient(patient_id: str):
        payload = request.get_json(silent=True) or {}
        field_errors, cleaned = validate_patient_management_payload(payload)
        if field_errors:
            return (
                jsonify(
                    {
                        "ok": False,
                        "message": next(iter(field_errors.values())),
                        "fieldErrors": field_errors,
                    }
                ),
                400,
            )

        conn = None
        try:
            conn = get_db_connection()
            conn.start_transaction()
            cursor = conn.cursor(dictionary=True)

            cursor.execute(
                "SELECT Patient_ID, User_ID FROM Patients WHERE Patient_ID = %s LIMIT 1",
                (patient_id,),
            )
            existing = cursor.fetchone()
            if not existing:
                conn.rollback()
                return jsonify({"ok": False, "message": "Patient record not found."}), 404

            user_id = existing.get("User_ID")
            cursor.execute(
                "SELECT User_ID FROM Users WHERE LOWER(Email) = %s LIMIT 1",
                (cleaned["email"],),
            )
            conflict_user = cursor.fetchone()
            if conflict_user and conflict_user["User_ID"] != user_id:
                conn.rollback()
                return (
                    jsonify(
                        {
                            "ok": False,
                            "message": "Another account already uses this email address.",
                        }
                    ),
                    409,
                )

            cursor.execute(
                "SELECT Patient_ID FROM Patients WHERE LOWER(Email) = %s LIMIT 1",
                (cleaned["email"],),
            )
            conflict_patient = cursor.fetchone()
            if conflict_patient and conflict_patient["Patient_ID"] != patient_id:
                conn.rollback()
                return (
                    jsonify(
                        {
                            "ok": False,
                            "message": "Another patient already uses this email address.",
                        }
                    ),
                    409,
                )

            cursor.execute(
                """
                UPDATE Patients
                SET Full_Name = %s, Date_Of_Birth = %s, Gender = %s, Email = %s, Phone = %s, Address = %s
                WHERE Patient_ID = %s
                """,
                (
                    cleaned["fullName"],
                    cleaned["dateOfBirth"],
                    cleaned["gender"],
                    cleaned["email"],
                    cleaned["phone"],
                    cleaned["address"],
                    patient_id,
                ),
            )
            if user_id is not None:
                cursor.execute(
                    """
                    UPDATE Users
                    SET Full_Name = %s, Email = %s, Phone = %s
                    WHERE User_ID = %s
                    """,
                    (cleaned["fullName"], cleaned["email"], cleaned["phone"], user_id),
                )

            cursor.execute(
                """
                SELECT p.Patient_ID, p.User_ID,
                       COALESCE(u.Full_Name, p.Full_Name) AS Full_Name,
                       p.Date_Of_Birth, p.Gender,
                       COALESCE(u.Email, p.Email) AS Email,
                       COALESCE(u.Phone, p.Phone) AS Phone,
                       p.Address, p.Created_At
                FROM Patients p
                LEFT JOIN Users u ON u.User_ID = p.User_ID
                WHERE p.Patient_ID = %s
                """,
                (patient_id,),
            )
            updated_row = cursor.fetchone()
            conn.commit()
            return jsonify({"ok": True, "data": format_patient_row(updated_row)})
        except MySQLError:
            if conn:
                conn.rollback()
            return jsonify({"ok": False, "message": "Unable to update patient record."}), 500
        finally:
            if conn and conn.is_connected():
                conn.close()

    @app.delete("/api/patients/<patient_id>")
    def delete_patient(patient_id: str):
        conn = None
        try:
            conn = get_db_connection()
            conn.start_transaction()
            cursor = conn.cursor(dictionary=True)

            cursor.execute(
                "SELECT Patient_ID, User_ID FROM Patients WHERE Patient_ID = %s LIMIT 1",
                (patient_id,),
            )
            existing = cursor.fetchone()
            if not existing:
                conn.rollback()
                return jsonify({"ok": False, "message": "Patient record not found."}), 404

            cursor.execute("DELETE FROM Patients WHERE Patient_ID = %s", (patient_id,))
            if existing.get("User_ID") is not None:
                cursor.execute(
                    "DELETE FROM Users WHERE User_ID = %s AND Role = 'patient'",
                    (existing["User_ID"],),
                )

            conn.commit()
            return jsonify({"ok": True, "message": "Patient record deleted."})
        except MySQLError:
            if conn:
                conn.rollback()
            return jsonify({"ok": False, "message": "Unable to delete patient record."}), 500
        finally:
            if conn and conn.is_connected():
                conn.close()

    # ------------------------------------------------------------------------
    # Departments CRUD
    # ------------------------------------------------------------------------
    @app.post("/api/departments")
    def create_department():
        payload = request.get_json(silent=True) or {}
        name = str(payload.get("name") or "").strip()
        description = str(payload.get("description") or "").strip()
        if not name or not description:
            return jsonify({"ok": False, "message": "Department name and description are required."}), 400

        conn = None
        try:
            conn = get_db_connection()
            cursor = conn.cursor()
            dept_id = str(payload.get("departmentId") or "").strip() or next_prefixed_id(
                cursor, "Departments", "Department_ID", "DEPT-", 1, pad=2
            )
            cursor.execute(
                "INSERT INTO Departments (Department_ID, Department_Name, Description) VALUES (%s, %s, %s)",
                (dept_id, name, description),
            )
            conn.commit()
            return jsonify(
                {"ok": True, "data": {"departmentId": dept_id, "name": name, "description": description}}
            ), 201
        except mysql.connector.IntegrityError:
            return jsonify({"ok": False, "message": "A department with this name or ID already exists."}), 409
        except MySQLError:
            return jsonify({"ok": False, "message": "Unable to create department."}), 500
        finally:
            if conn and conn.is_connected():
                conn.close()

    @app.put("/api/departments/<dept_id>")
    def update_department(dept_id: str):
        payload = request.get_json(silent=True) or {}
        name = str(payload.get("name") or "").strip()
        description = str(payload.get("description") or "").strip()
        if not name or not description:
            return jsonify({"ok": False, "message": "Department name and description are required."}), 400

        conn = None
        try:
            conn = get_db_connection()
            cursor = conn.cursor()
            cursor.execute(
                "UPDATE Departments SET Department_Name = %s, Description = %s WHERE Department_ID = %s",
                (name, description, dept_id),
            )
            if cursor.rowcount == 0:
                return jsonify({"ok": False, "message": "Department not found."}), 404
            conn.commit()
            return jsonify(
                {"ok": True, "data": {"departmentId": dept_id, "name": name, "description": description}}
            )
        except mysql.connector.IntegrityError:
            return jsonify({"ok": False, "message": "A department with this name already exists."}), 409
        except MySQLError:
            return jsonify({"ok": False, "message": "Unable to update department."}), 500
        finally:
            if conn and conn.is_connected():
                conn.close()

    @app.delete("/api/departments/<dept_id>")
    def delete_department(dept_id: str):
        conn = None
        try:
            conn = get_db_connection()
            cursor = conn.cursor()
            cursor.execute("DELETE FROM Departments WHERE Department_ID = %s", (dept_id,))
            if cursor.rowcount == 0:
                return jsonify({"ok": False, "message": "Department not found."}), 404
            conn.commit()
            return jsonify({"ok": True})
        except mysql.connector.IntegrityError:
            return jsonify(
                {
                    "ok": False,
                    "message": "Reassign or remove doctors in this department before deleting it.",
                }
            ), 409
        except MySQLError:
            return jsonify({"ok": False, "message": "Unable to delete department."}), 500
        finally:
            if conn and conn.is_connected():
                conn.close()

    # ------------------------------------------------------------------------
    # Doctors CRUD
    # ------------------------------------------------------------------------
    @app.post("/api/doctors")
    def create_doctor():
        payload = request.get_json(silent=True) or {}
        name = str(payload.get("name") or "").strip()
        specialization = str(payload.get("specialization") or "").strip()
        department_name = str(payload.get("department") or "").strip()
        if not name or not specialization or not department_name:
            return jsonify({"ok": False, "message": "Doctor name, specialization, and department are required."}), 400

        conn = None
        try:
            conn = get_db_connection()
            cursor = conn.cursor()
            cursor.execute(
                "SELECT Department_ID FROM Departments WHERE Department_Name = %s LIMIT 1",
                (department_name,),
            )
            dept_row = cursor.fetchone()
            if not dept_row:
                return jsonify({"ok": False, "message": "Selected department does not exist."}), 400
            dept_id = dept_row[0]

            doc_id = str(payload.get("doctorId") or "").strip() or next_prefixed_id(
                cursor, "Doctors", "Doctor_ID", "DOC-", 201
            )
            cursor.execute(
                "INSERT INTO Doctors (Doctor_ID, Doctor_Name, Specialization, Department_ID) VALUES (%s, %s, %s, %s)",
                (doc_id, name, specialization, dept_id),
            )
            conn.commit()
            return jsonify(
                {
                    "ok": True,
                    "data": {
                        "doctorId": doc_id,
                        "name": name,
                        "specialization": specialization,
                        "department": department_name,
                    },
                }
            ), 201
        except MySQLError:
            return jsonify({"ok": False, "message": "Unable to add doctor."}), 500
        finally:
            if conn and conn.is_connected():
                conn.close()

    @app.put("/api/doctors/<doctor_id>")
    def update_doctor(doctor_id: str):
        payload = request.get_json(silent=True) or {}
        name = str(payload.get("name") or "").strip()
        specialization = str(payload.get("specialization") or "").strip()
        department_name = str(payload.get("department") or "").strip()
        if not name or not specialization or not department_name:
            return jsonify({"ok": False, "message": "Doctor name, specialization, and department are required."}), 400

        conn = None
        try:
            conn = get_db_connection()
            cursor = conn.cursor()
            cursor.execute(
                "SELECT Department_ID FROM Departments WHERE Department_Name = %s LIMIT 1",
                (department_name,),
            )
            dept_row = cursor.fetchone()
            if not dept_row:
                return jsonify({"ok": False, "message": "Selected department does not exist."}), 400
            dept_id = dept_row[0]

            cursor.execute(
                "UPDATE Doctors SET Doctor_Name = %s, Specialization = %s, Department_ID = %s WHERE Doctor_ID = %s",
                (name, specialization, dept_id, doctor_id),
            )
            if cursor.rowcount == 0:
                return jsonify({"ok": False, "message": "Doctor not found."}), 404
            conn.commit()
            return jsonify(
                {
                    "ok": True,
                    "data": {
                        "doctorId": doctor_id,
                        "name": name,
                        "specialization": specialization,
                        "department": department_name,
                    },
                }
            )
        except MySQLError:
            return jsonify({"ok": False, "message": "Unable to update doctor."}), 500
        finally:
            if conn and conn.is_connected():
                conn.close()

    @app.delete("/api/doctors/<doctor_id>")
    def delete_doctor(doctor_id: str):
        conn = None
        try:
            conn = get_db_connection()
            cursor = conn.cursor()
            cursor.execute("DELETE FROM Doctors WHERE Doctor_ID = %s", (doctor_id,))
            if cursor.rowcount == 0:
                return jsonify({"ok": False, "message": "Doctor not found."}), 404
            conn.commit()
            return jsonify({"ok": True})
        except mysql.connector.IntegrityError:
            return jsonify(
                {
                    "ok": False,
                    "message": "Cannot delete doctor with existing appointments.",
                }
            ), 409
        except MySQLError:
            return jsonify({"ok": False, "message": "Unable to delete doctor."}), 500
        finally:
            if conn and conn.is_connected():
                conn.close()

    # ------------------------------------------------------------------------
    # Appointments CRUD
    # ------------------------------------------------------------------------
    @app.post("/api/appointments")
    def create_appointment():
        payload = request.get_json(silent=True) or {}
        patient_id = str(payload.get("patientId") or "").strip()
        doctor_id = str(payload.get("doctorId") or "").strip()
        apt_date = str(payload.get("date") or "").strip()
        status = str(payload.get("status") or "Scheduled").strip()
        if not patient_id or not doctor_id or not apt_date or status not in ALLOWED_APPOINTMENT_STATUSES:
            return jsonify({"ok": False, "message": "Valid patient, doctor, date, and status are required."}), 400

        conn = None
        try:
            conn = get_db_connection()
            cursor = conn.cursor()
            apt_id = str(payload.get("appointmentId") or "").strip() or next_prefixed_id(
                cursor, "Appointments", "Appointment_ID", "APT-", 3001
            )
            cursor.execute(
                """
                INSERT INTO Appointments (Appointment_ID, Patient_ID, Doctor_ID, Appointment_Date, Status)
                VALUES (%s, %s, %s, %s, %s)
                """,
                (apt_id, patient_id, doctor_id, apt_date, status),
            )
            conn.commit()
            return jsonify(
                {
                    "ok": True,
                    "data": {
                        "appointmentId": apt_id,
                        "patientId": patient_id,
                        "doctorId": doctor_id,
                        "date": apt_date,
                        "status": status,
                    },
                }
            ), 201
        except MySQLError:
            return jsonify({"ok": False, "message": "Unable to schedule appointment."}), 500
        finally:
            if conn and conn.is_connected():
                conn.close()

    @app.put("/api/appointments/<apt_id>")
    def update_appointment(apt_id: str):
        payload = request.get_json(silent=True) or {}
        patient_id = str(payload.get("patientId") or "").strip()
        doctor_id = str(payload.get("doctorId") or "").strip()
        apt_date = str(payload.get("date") or "").strip()
        status = str(payload.get("status") or "Scheduled").strip()
        if not patient_id or not doctor_id or not apt_date or status not in ALLOWED_APPOINTMENT_STATUSES:
            return jsonify({"ok": False, "message": "Valid patient, doctor, date, and status are required."}), 400

        conn = None
        try:
            conn = get_db_connection()
            cursor = conn.cursor()
            cursor.execute(
                """
                UPDATE Appointments
                SET Patient_ID = %s, Doctor_ID = %s, Appointment_Date = %s, Status = %s
                WHERE Appointment_ID = %s
                """,
                (patient_id, doctor_id, apt_date, status, apt_id),
            )
            if cursor.rowcount == 0:
                return jsonify({"ok": False, "message": "Appointment not found."}), 404
            conn.commit()
            return jsonify(
                {
                    "ok": True,
                    "data": {
                        "appointmentId": apt_id,
                        "patientId": patient_id,
                        "doctorId": doctor_id,
                        "date": apt_date,
                        "status": status,
                    },
                }
            )
        except MySQLError:
            return jsonify({"ok": False, "message": "Unable to update appointment."}), 500
        finally:
            if conn and conn.is_connected():
                conn.close()

    @app.delete("/api/appointments/<apt_id>")
    def delete_appointment(apt_id: str):
        conn = None
        try:
            conn = get_db_connection()
            cursor = conn.cursor()
            cursor.execute("DELETE FROM Appointments WHERE Appointment_ID = %s", (apt_id,))
            if cursor.rowcount == 0:
                return jsonify({"ok": False, "message": "Appointment not found."}), 404
            conn.commit()
            return jsonify({"ok": True})
        except MySQLError:
            return jsonify({"ok": False, "message": "Unable to delete appointment."}), 500
        finally:
            if conn and conn.is_connected():
                conn.close()

    # ------------------------------------------------------------------------
    # Billing CRUD
    # ------------------------------------------------------------------------
    @app.post("/api/bills")
    def create_bill():
        payload = request.get_json(silent=True) or {}
        patient_id = str(payload.get("patientId") or "").strip()
        bill_date = str(payload.get("billDate") or "").strip()
        payment_status = str(payload.get("paymentStatus") or "Pending").strip()
        try:
            amount = float(payload.get("amount") or 0)
        except (TypeError, ValueError):
            amount = 0

        if not patient_id or amount <= 0 or not bill_date or payment_status not in ALLOWED_BILL_STATUSES:
            return jsonify({"ok": False, "message": "Valid patient, positive amount, date, and status are required."}), 400

        conn = None
        try:
            conn = get_db_connection()
            cursor = conn.cursor()
            bill_id = str(payload.get("billId") or "").strip() or next_prefixed_id(
                cursor, "Bills", "Bill_ID", "BILL-", 4001
            )
            cursor.execute(
                """
                INSERT INTO Bills (Bill_ID, Patient_ID, Amount, Bill_Date, Payment_Status)
                VALUES (%s, %s, %s, %s, %s)
                """,
                (bill_id, patient_id, amount, bill_date, payment_status),
            )
            conn.commit()
            return jsonify(
                {
                    "ok": True,
                    "data": {
                        "billId": bill_id,
                        "patientId": patient_id,
                        "amount": amount,
                        "billDate": bill_date,
                        "paymentStatus": payment_status,
                    },
                }
            ), 201
        except MySQLError:
            return jsonify({"ok": False, "message": "Unable to create bill."}), 500
        finally:
            if conn and conn.is_connected():
                conn.close()

    @app.put("/api/bills/<bill_id>")
    def update_bill(bill_id: str):
        payload = request.get_json(silent=True) or {}
        patient_id = str(payload.get("patientId") or "").strip()
        bill_date = str(payload.get("billDate") or "").strip()
        payment_status = str(payload.get("paymentStatus") or "Pending").strip()
        try:
            amount = float(payload.get("amount") or 0)
        except (TypeError, ValueError):
            amount = 0

        if not patient_id or amount <= 0 or not bill_date or payment_status not in ALLOWED_BILL_STATUSES:
            return jsonify({"ok": False, "message": "Valid patient, positive amount, date, and status are required."}), 400

        conn = None
        try:
            conn = get_db_connection()
            cursor = conn.cursor()
            cursor.execute(
                """
                UPDATE Bills
                SET Patient_ID = %s, Amount = %s, Bill_Date = %s, Payment_Status = %s
                WHERE Bill_ID = %s
                """,
                (patient_id, amount, bill_date, payment_status, bill_id),
            )
            if cursor.rowcount == 0:
                return jsonify({"ok": False, "message": "Bill not found."}), 404
            conn.commit()
            return jsonify(
                {
                    "ok": True,
                    "data": {
                        "billId": bill_id,
                        "patientId": patient_id,
                        "amount": amount,
                        "billDate": bill_date,
                        "paymentStatus": payment_status,
                    },
                }
            )
        except MySQLError:
            return jsonify({"ok": False, "message": "Unable to update bill."}), 500
        finally:
            if conn and conn.is_connected():
                conn.close()

    @app.delete("/api/bills/<bill_id>")
    def delete_bill(bill_id: str):
        conn = None
        try:
            conn = get_db_connection()
            cursor = conn.cursor()
            cursor.execute("DELETE FROM Bills WHERE Bill_ID = %s", (bill_id,))
            if cursor.rowcount == 0:
                return jsonify({"ok": False, "message": "Bill not found."}), 404
            conn.commit()
            return jsonify({"ok": True})
        except MySQLError:
            return jsonify({"ok": False, "message": "Unable to delete bill."}), 500
        finally:
            if conn and conn.is_connected():
                conn.close()

    # ------------------------------------------------------------------------
    # Payments CRUD (Auto-reconciles Bill Payment_Status)
    # ------------------------------------------------------------------------
    @app.post("/api/payments")
    def create_payment():
        payload = request.get_json(silent=True) or {}
        bill_id = str(payload.get("billId") or "").strip()
        payment_date = str(payload.get("paymentDate") or "").strip()
        try:
            amount = float(payload.get("amount") or 0)
        except (TypeError, ValueError):
            amount = 0

        if not bill_id or amount <= 0 or not payment_date:
            return jsonify({"ok": False, "message": "Valid bill, positive payment amount, and date are required."}), 400

        conn = None
        try:
            conn = get_db_connection()
            conn.start_transaction()
            cursor = conn.cursor()
            pay_id = str(payload.get("paymentId") or "").strip() or next_prefixed_id(
                cursor, "Payments", "Payment_ID", "PAY-", 5001
            )
            cursor.execute(
                """
                INSERT INTO Payments (Payment_ID, Bill_ID, Payment_Amount, Payment_Date)
                VALUES (%s, %s, %s, %s)
                """,
                (pay_id, bill_id, amount, payment_date),
            )
            recalculate_bill_status_sql(cursor, bill_id)
            conn.commit()
            return jsonify(
                {
                    "ok": True,
                    "data": {
                        "paymentId": pay_id,
                        "billId": bill_id,
                        "amount": amount,
                        "paymentDate": payment_date,
                    },
                }
            ), 201
        except MySQLError:
            if conn:
                conn.rollback()
            return jsonify({"ok": False, "message": "Unable to record payment."}), 500
        finally:
            if conn and conn.is_connected():
                conn.close()

    @app.put("/api/payments/<payment_id>")
    def update_payment(payment_id: str):
        payload = request.get_json(silent=True) or {}
        bill_id = str(payload.get("billId") or "").strip()
        payment_date = str(payload.get("paymentDate") or "").strip()
        try:
            amount = float(payload.get("amount") or 0)
        except (TypeError, ValueError):
            amount = 0

        if not bill_id or amount <= 0 or not payment_date:
            return jsonify({"ok": False, "message": "Valid bill, positive payment amount, and date are required."}), 400

        conn = None
        try:
            conn = get_db_connection()
            conn.start_transaction()
            cursor = conn.cursor()
            cursor.execute("SELECT Bill_ID FROM Payments WHERE Payment_ID = %s LIMIT 1", (payment_id,))
            old_row = cursor.fetchone()
            if not old_row:
                conn.rollback()
                return jsonify({"ok": False, "message": "Payment not found."}), 404
            prev_bill_id = old_row[0]

            cursor.execute(
                """
                UPDATE Payments
                SET Bill_ID = %s, Payment_Amount = %s, Payment_Date = %s
                WHERE Payment_ID = %s
                """,
                (bill_id, amount, payment_date, payment_id),
            )
            if prev_bill_id != bill_id:
                recalculate_bill_status_sql(cursor, prev_bill_id)
            recalculate_bill_status_sql(cursor, bill_id)
            conn.commit()
            return jsonify(
                {
                    "ok": True,
                    "data": {
                        "paymentId": payment_id,
                        "billId": bill_id,
                        "amount": amount,
                        "paymentDate": payment_date,
                    },
                }
            )
        except MySQLError:
            if conn:
                conn.rollback()
            return jsonify({"ok": False, "message": "Unable to update payment."}), 500
        finally:
            if conn and conn.is_connected():
                conn.close()

    @app.delete("/api/payments/<payment_id>")
    def delete_payment(payment_id: str):
        conn = None
        try:
            conn = get_db_connection()
            conn.start_transaction()
            cursor = conn.cursor()
            cursor.execute("SELECT Bill_ID FROM Payments WHERE Payment_ID = %s LIMIT 1", (payment_id,))
            row = cursor.fetchone()
            if not row:
                conn.rollback()
                return jsonify({"ok": False, "message": "Payment not found."}), 404
            bill_id = row[0]

            cursor.execute("DELETE FROM Payments WHERE Payment_ID = %s", (payment_id,))
            recalculate_bill_status_sql(cursor, bill_id)
            conn.commit()
            return jsonify({"ok": True})
        except MySQLError:
            if conn:
                conn.rollback()
            return jsonify({"ok": False, "message": "Unable to delete payment."}), 500
        finally:
            if conn and conn.is_connected():
                conn.close()


application = create_app()


if __name__ == "__main__":
    os.environ.setdefault("FLASK_ENV", "development")
    dev_app = create_app()
    dev_app.run(
        host=os.environ.get("FLASK_HOST", "127.0.0.1"),
        port=int(os.environ.get("FLASK_PORT", os.environ.get("PORT", "5000"))),
        debug=os.environ.get("FLASK_ENV") == "development",
    )
