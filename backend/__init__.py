"""Backend package.

Keep package initialization side-effect free so imports such as
``backend.app.core.config`` work for Alembic without starting the ASGI app.
The repository root ``backend.py`` remains the convenience ``backend:app``
entry point.
"""

__all__: list[str] = []
