# CareWell Hospital Management System &mdash; Patient Registration and Login

A responsive **white and light-blue** Patient Registration and Login system built with modular HTML, CSS, and JavaScript sample functionality, alongside a ready-to-wire **MySQL schema** and **Python Flask API** starter.

## Project Structure

- `index.html` &mdash; Hospital landing page and portal entry points
- `register.html` &mdash; Patient Registration page (auto-generated Patient ID, personal details, validation, password strength meter)
- `login.html` &mdash; Patient Login page (Email or Mobile Number login, Forgot Password modal, Create Account link)
- `dashboard.html` &mdash; Authenticated Patient Portal profile summary
- `assets/css/styles.css` &mdash; Responsive white &amp; light-blue hospital theme
- `assets/js/config.js` &mdash; Mode toggle (`"local"` JavaScript sample store vs. `"api"` Flask backend)
- `assets/js/crypto.js` &mdash; Salted PBKDF2-SHA256 / iterated SHA-256 hashing for local JS sample mode (no plain text password storage)
- `assets/js/validation.js` &mdash; Shared validation rules (required fields, email format, mobile number format, DOB, password match)
- `assets/js/storage.js` &mdash; `localStorage` data access mirroring the `Users` and `Patients` tables
- `assets/js/auth-service.js` &mdash; Auth service supporting both local JS mode and Flask REST API mode
- `database/schema.sql` &mdash; MySQL DDL for `Users` (`User_ID`, `Full_Name`, `Email`, `Phone`, `Password_Hash`, `Role`, `Created_At`) and `Patients`
- `backend/app.py` &mdash; Python Flask API starter using `mysql-connector-python` and `werkzeug.security` password hashing

## Running Immediately (JavaScript Sample Mode)

Open `index.html`, `register.html`, or `login.html` directly in a web browser, or serve the folder over HTTP:

```bash
python -m http.server 8000
```

Then visit `http://127.0.0.1:8000/register.html`.

> **Security Note:** Even in local JavaScript sample mode, passwords are never stored in plain text (`Password_Hash` stores a salted PBKDF2-SHA256 or iterated SHA-256 digest). For production deployments, always switch to server-side authentication (`backend/app.py`) over HTTPS.

## Switching to Python Flask + MySQL

1. Create the MySQL schema:
   ```bash
   mysql -u root -p < database/schema.sql
   ```
2. Install backend dependencies and configure environment variables:
   ```bash
   cd backend
   pip install -r requirements.txt
   copy .env.example .env
   ```
   Edit `backend/.env` with your MySQL credentials and a strong random `FLASK_SECRET_KEY`.
3. Update `assets/js/config.js` so `mode` is `"api"`.
4. Start the Flask server from the project root:
   ```bash
   python backend/app.py
   ```
