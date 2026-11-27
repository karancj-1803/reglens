import os
import sys
from pathlib import Path

# The API tests drive roles through the X-Role header; test_auth.py switches enforcement back on.
os.environ.setdefault("AUTH_REQUIRED", "0")

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from models import Base


@pytest.fixture()
def db():
    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine)
    session = sessionmaker(bind=engine, expire_on_commit=False)()
    yield session
    session.close()
