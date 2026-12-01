import os
import sys
from pathlib import Path

# The API tests drive roles through the X-Role header; test_auth.py switches enforcement back on.
os.environ.setdefault("AUTH_REQUIRED", "0")
# Keep unit tests isolated from .env's DATABASE_URL and SUPABASE_URL unless explicitly set.
os.environ["DATABASE_URL"] = os.getenv("TEST_DATABASE_URL") or "sqlite://"
os.environ["SUPABASE_URL"] = os.getenv("TEST_SUPABASE_URL") or ""

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import pytest
from sqlalchemy.orm import sessionmaker

from models import Base, create_db_engine


@pytest.fixture()
def db():
    url = os.getenv("TEST_DATABASE_URL") or "sqlite://"
    engine = create_db_engine(url)
    Base.metadata.create_all(engine)
    session = sessionmaker(bind=engine, expire_on_commit=False)()
    yield session
    session.close()
    if not url.startswith("sqlite"):
        Base.metadata.drop_all(engine)
