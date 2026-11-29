"""Authoritative FastAPI Application Proxy
EuroBangla IT - Spinning Production Performance Monitoring, Analysis & Exception Detection System

Architectural Role:
- Secondary ASGI entry point inside `backend/` allowing commands like
  `uvicorn backend.backend:app --reload --port 8000` to work seamlessly.
- Inserts the repository root into `sys.path` and re-exports `backend.app.main:app`.
"""
import sys
import os

# Add the parent project root so `backend.app.*` imports succeed when invoked from `backend/`.
root_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if root_dir not in sys.path:
    sys.path.insert(0, root_dir)

# Re-export the FastAPI application instance configured in `backend/app/main.py`.
from backend.app.main import app

if __name__ == "__main__":
    import uvicorn
    # Start Uvicorn locally on port 8000 when executed directly as a script.
    uvicorn.run("backend.app.main:app", host="127.0.0.1", port=8000, reload=True)
