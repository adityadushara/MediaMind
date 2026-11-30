import threading
import time
from collections import deque
from typing import Annotated

from fastapi import Depends, HTTPException

from app.core.security import AuthenticatedUser, get_current_user


# Per-process, per-account sliding windows. Limits are generous enough for
# ordinary use and small enough that one account cannot drain provider quota.
LIMITS: dict[str, tuple[int, int]] = {
    "ai": (30, 300),
    "capture": (40, 600),
    "upload": (60, 600),
}
MAX_TRACKED_ACCOUNTS = 5000

_windows: dict[tuple[str, str], deque[float]] = {}
_lock = threading.Lock()


def allow(bucket: str, user_id: str, *, now: float | None = None) -> bool:
    limit, window = LIMITS[bucket]
    moment = now if now is not None else time.monotonic()
    key = (bucket, user_id)
    with _lock:
        events = _windows.setdefault(key, deque())
        cutoff = moment - window
        while events and events[0] <= cutoff:
            events.popleft()
        if len(events) >= limit:
            return False
        events.append(moment)
        if len(_windows) > MAX_TRACKED_ACCOUNTS:
            for stale in [name for name, values in _windows.items() if not values or values[-1] <= cutoff][:1000]:
                _windows.pop(stale, None)
    return True


def reset() -> None:
    with _lock:
        _windows.clear()


def rate_limit(bucket: str):
    def dependency(current_user: Annotated[AuthenticatedUser, Depends(get_current_user)]) -> None:
        if not allow(bucket, current_user.id):
            raise HTTPException(429, "Too many requests. Try again in a few minutes.")

    return Depends(dependency)
