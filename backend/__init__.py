"""EuroBangla IT Spinning Production Backend Package.

Exposes the FastAPI `app` instance at package level for `uvicorn backend:app`.
"""
import os
import sys

pkg_dir = os.path.dirname(os.path.abspath(__file__))
if pkg_dir not in sys.path:
    sys.path.insert(0, pkg_dir)

from .backend import app

__all__ = ["app"]
