"""WSGI entrypoint for Railway / Gunicorn deployment."""

from backend.app import create_app

app = create_app()
