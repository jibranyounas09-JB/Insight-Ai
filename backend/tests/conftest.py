"""Shared fixtures for all test modules."""
import sys
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient

# Ensure the backend root is on sys.path so bare imports like
# ``from services.data_service import ...`` resolve correctly.
_backend_root = str(Path(__file__).resolve().parent.parent)
if _backend_root not in sys.path:
    sys.path.insert(0, _backend_root)

from main import app  # noqa: E402
from core import otp_store, otp_verified_store  # noqa: E402


@pytest.fixture
async def test_client():
    """Async HTTP client wired to the FastAPI app under test."""
    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://test",
    ) as client:
        yield client


@pytest.fixture(autouse=True)
def _clean_otp_stores():
    """Reset in-memory OTP stores before every test to avoid cross-pollution."""
    otp_store.clear()
    otp_verified_store.clear()
    yield
    otp_store.clear()
    otp_verified_store.clear()
