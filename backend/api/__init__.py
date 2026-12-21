"""Hace que `flask --app api.app` funcione desde backend/."""

from .app import app, create_app  # noqa: F401
