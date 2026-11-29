"""Root Backend Entry Point
EuroBangla IT - Spinning Production Performance Monitoring, Analysis & Exception Detection System

Architectural Role:
- Convenience launcher at the repository root so developers or cloud runners can start
  FastAPI directly via `uvicorn backend:app --reload --port 8000` without nested module paths.
- Delegates all routing, middleware, and lifespan setup to `backend/app/main.py`.
"""
import sys
import os

# Ensure the repository root directory is on Python's module search path (`sys.path`)
# so `backend.app.*` absolute imports resolve reliably regardless of the caller's CWD.
current_dir = os.path.dirname(os.path.abspath(__file__))
if current_dir not in sys.path:
    sys.path.insert(0, current_dir)

# Re-export the configured FastAPI `app` instance for ASGI servers (Uvicorn/Gunicorn).
from backend.app.main import app

if __name__ == "__main__":
    import uvicorn
    # Launch local development server with auto-reload enabled on port 8000.
    uvicorn.run("backend.app.main:app", host="127.0.0.1", port=8000, reload=True)
