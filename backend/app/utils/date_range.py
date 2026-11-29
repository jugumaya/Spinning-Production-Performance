"""Shared query-parameter date-range validation helper for analytics and export endpoints."""

from datetime import date
from typing import Optional
from fastapi import HTTPException, status


def validate_date_range(start_date: Optional[date], end_date: Optional[date]) -> None:
    """Validate that start_date is not after end_date when both bounds are provided."""
    # Reject inverted date ranges early with HTTP 422 before running aggregate queries.
    if start_date is not None and end_date is not None and start_date > end_date:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="start_date cannot be later than end_date.",
        )
