"""Tests for the storage abstraction (local disk and S3/R2)."""

import os

import pytest

from app.storage import (
    LocalStorage,
    StorageError,
    build_storage_key,
    cleanup_temp_file,
)


@pytest.fixture()
def storage(tmp_path):
    return LocalStorage(str(tmp_path))


def test_build_storage_key_is_namespaced_and_unique():
    key_a = build_storage_key("kb-1", "notice.txt")
    key_b = build_storage_key("kb-1", "notice.txt")
    assert key_a != key_b
    assert key_a.startswith("vault/kb-1/")
    assert key_a.endswith("notice.txt")


def test_build_storage_key_strips_path_separators():
    key = build_storage_key("kb-1", "../../etc/passwd")
    assert ".." not in key
    assert "/" not in key.split("vault/kb-1/")[1]


def test_build_storage_key_keeps_the_extension():
    # The ingestion pipeline dispatches on the file extension.
    assert build_storage_key("kb-1", "notice.txt").endswith(".txt")
    assert build_storage_key("kb-1", "notice.PDF").endswith(".PDF")
    assert build_storage_key("kb-1", "notice.docx").endswith(".docx")


def test_save_read_and_delete(storage):
    uri = storage.save("vault/kb/doc.txt", b"hello world")
    assert uri.startswith("local://")
    assert storage.exists(uri) is True
    assert storage.read(uri) == b"hello world"

    storage.delete(uri)
    assert storage.exists(uri) is False


def test_materialize_returns_a_real_path(storage):
    uri = storage.save("vault/kb/doc.txt", b"materialize me")
    path = storage.materialize(uri)
    try:
        assert os.path.isfile(path)
        with open(path, "rb") as handle:
            assert handle.read() == b"materialize me"
    finally:
        cleanup_temp_file(path)

    assert not os.path.exists(path)


def test_materialize_missing_object_raises(storage):
    with pytest.raises(StorageError):
        storage.materialize("local://vault/kb/missing.txt")


def test_local_storage_refuses_path_traversal(storage):
    with pytest.raises(StorageError):
        storage.read("local://../../secret.txt")


def test_local_storage_never_returns_presigned_urls(storage):
    uri = storage.save("vault/kb/doc.txt", b"data")
    assert storage.presigned_url(uri) is None


def test_cleanup_temp_file_is_safe_for_missing_paths():
    cleanup_temp_file(None)
    cleanup_temp_file("C:/definitely/not/here.txt")


def test_legacy_bare_paths_are_readable(storage, tmp_path):
    """Rows written by the old local-only implementation used bare paths.

    The old code stored ``uploads/<kb>/<file>`` relative to the backend
    directory; the storage root *is* the uploads directory, so the duplicated
    ``uploads/`` prefix is stripped when resolving the path.
    """
    legacy_dir = tmp_path / "kb-1"
    legacy_dir.mkdir(parents=True)
    legacy_file = legacy_dir / "legacy.txt"
    legacy_file.write_text("legacy content", encoding="utf-8")

    # The storage root is tmp_path, so the legacy path resolves to
    # <root>/kb-1/legacy.txt.
    assert storage.exists("uploads/kb-1/legacy.txt") is True
    assert storage.read("uploads/kb-1/legacy.txt") == b"legacy content"
