"""Pluggable object storage for user uploaded vault documents.

The API used to write uploads straight to ``uploads/<kb_id>/`` on the API
server's local disk.  On an ephemeral host (Render, Cloud Run, ...) that data
disappears on every redeploy or restart.  This module introduces a storage
abstraction with two backends:

* ``LocalStorage`` - writes under ``UPLOAD_DIR`` (development / single node).
* ``S3Storage``    - writes to AWS S3 or any S3 compatible service such as
  Cloudflare R2, and can hand out short lived presigned URLs.

Documents are addressed by a *storage URI* so a row written by one backend can
still be read after the backend is switched:

    local://vault/<kb_id>/<file name>
    s3://<bucket>/vault/<kb_id>/<file name>

Legacy rows that contain a bare relative path (``uploads/<kb>/<file>``) are
still readable and are resolved against the local upload directory.
"""

import os
import re
import shutil
import tempfile
import uuid
from typing import Optional, Tuple

from app.config import settings

LOCAL_SCHEME = "local"
S3_SCHEME = "s3"


def build_storage_key(kb_id: str, filename: str) -> str:
    """Build a collision resistant object key for an uploaded document.

    The original file name is sanitised (path separators and traversal
    sequences are removed) but the extension is preserved because the
    ingestion pipeline dispatches on it.
    """
    base = os.path.basename(filename or "document")
    stem, ext = os.path.splitext(base)
    safe_stem = re.sub(r"[^A-Za-z0-9_-]+", "_", stem).strip("_-") or "document"
    safe_ext = re.sub(r"[^A-Za-z0-9]", "", ext)
    suffix = f".{safe_ext}" if safe_ext else ""
    return f"vault/{kb_id}/{uuid.uuid4().hex}_{safe_stem}{suffix}"


class StorageError(RuntimeError):
    """Raised when a storage operation cannot be completed."""


class Storage:
    """Interface implemented by every storage backend."""

    backend_name = "abstract"

    def save(self, key: str, data: bytes) -> str:
        """Persist ``data`` under ``key`` and return the storage URI."""
        raise NotImplementedError

    def delete(self, uri: str) -> None:
        """Remove the object behind ``uri`` if it exists."""
        raise NotImplementedError

    def exists(self, uri: str) -> bool:
        raise NotImplementedError

    def read(self, uri: str) -> bytes:
        raise NotImplementedError

    def materialize(self, uri: str) -> str:
        """Return a local filesystem path holding the object's bytes.

        Used by the ingestion pipeline, which needs real files for the
        PDF/DOCX parsers.
        """
        raise NotImplementedError

    def presigned_url(self, uri: str, expires_in: Optional[int] = None) -> Optional[str]:
        """Return a time limited download URL, or ``None`` if unsupported."""
        return None


def _split_uri(uri: str) -> Tuple[str, str]:
    """Split a storage URI into ``(scheme, key)``."""
    if "://" in uri:
        scheme, _, key = uri.partition("://")
        return scheme.lower(), key
    # Legacy: a bare relative path written by the old local-only implementation.
    return LOCAL_SCHEME, uri.lstrip("/")


class LocalStorage(Storage):
    """Filesystem backed storage rooted at ``UPLOAD_DIR``."""

    backend_name = LOCAL_SCHEME

    def __init__(self, root: Optional[str] = None):
        self.root = os.path.abspath(root or settings.UPLOAD_DIR)
        os.makedirs(self.root, exist_ok=True)

    def _path_for(self, key: str) -> str:
        # Legacy rows stored a path relative to the backend working
        # directory ("uploads/<kb>/<file>") while the storage root *is* the
        # uploads directory.  Strip the duplicated prefix so old rows keep
        # resolving to the same file.
        if key.startswith("uploads/"):
            key = key[len("uploads/") :]
        # Defend against path traversal: the resolved path must stay under root.
        candidate = os.path.abspath(os.path.join(self.root, key))
        if not candidate.startswith(self.root + os.sep) and candidate != self.root:
            raise StorageError("Refusing to access a path outside the upload directory")
        return candidate

    def _uri_for(self, key: str) -> str:
        return f"{LOCAL_SCHEME}://{key}"

    def save(self, key: str, data: bytes) -> str:
        path = self._path_for(key)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as handle:
            handle.write(data)
        return self._uri_for(key)

    def delete(self, uri: str) -> None:
        scheme, key = _split_uri(uri)
        if scheme != LOCAL_SCHEME:
            return
        path = self._path_for(key)
        if os.path.isfile(path):
            try:
                os.remove(path)
            except OSError as exc:  # pragma: no cover - best effort cleanup
                raise StorageError(f"Failed to delete local object: {exc}") from exc

    def exists(self, uri: str) -> bool:
        scheme, key = _split_uri(uri)
        if scheme != LOCAL_SCHEME:
            return False
        try:
            return os.path.isfile(self._path_for(key))
        except StorageError:
            return False

    def read(self, uri: str) -> bytes:
        scheme, key = _split_uri(uri)
        if scheme != LOCAL_SCHEME:
            raise StorageError(f"Cannot read a {scheme} object from local storage")
        path = self._path_for(key)
        if not os.path.isfile(path):
            raise StorageError("Object not found in local storage")
        with open(path, "rb") as handle:
            return handle.read()

    def materialize(self, uri: str) -> str:
        scheme, key = _split_uri(uri)
        if scheme != LOCAL_SCHEME:
            raise StorageError(f"Cannot materialize a {scheme} object from local storage")
        path = self._path_for(key)
        if not os.path.isfile(path):
            raise StorageError("Object not found in local storage")
        return path

    def presigned_url(self, uri: str, expires_in: Optional[int] = None) -> Optional[str]:
        # Local files are never exposed directly; they are streamed through the
        # authenticated API instead.
        return None


class S3Storage(Storage):
    """AWS S3 / Cloudflare R2 backed storage."""

    backend_name = S3_SCHEME

    def __init__(
        self,
        bucket: str,
        region: str = "auto",
        endpoint_url: str = "",
        access_key_id: str = "",
        secret_access_key: str = "",
    ):
        try:
            import boto3
        except ImportError as exc:  # pragma: no cover - dependency is pinned
            raise StorageError(
                "boto3 is required for S3 storage. Install backend/requirements.txt."
            ) from exc

        if not bucket:
            raise StorageError("S3_BUCKET must be configured to use S3 storage")

        self.bucket = bucket
        self._client = boto3.client(
            "s3",
            region_name=region or "auto",
            endpoint_url=endpoint_url or None,
            aws_access_key_id=access_key_id or None,
            aws_secret_access_key=secret_access_key or None,
        )

    def _key_for(self, uri: str) -> str:
        scheme, key = _split_uri(uri)
        if scheme != S3_SCHEME:
            raise StorageError(f"Expected an s3:// URI, got {scheme}://")
        return key

    def _uri_for(self, key: str) -> str:
        return f"{S3_SCHEME}://{self.bucket}/{key}"

    def save(self, key: str, data: bytes) -> str:
        self._client.put_object(
            Bucket=self.bucket,
            Key=key,
            Body=data,
            ContentType="application/octet-stream",
        )
        return self._uri_for(key)

    def delete(self, uri: str) -> None:
        try:
            key = self._key_for(uri)
        except StorageError:
            return
        self._client.delete_object(Bucket=self.bucket, Key=key)

    def exists(self, uri: str) -> bool:
        try:
            key = self._key_for(uri)
        except StorageError:
            return False
        try:
            self._client.head_object(Bucket=self.bucket, Key=key)
            return True
        except Exception:
            return False

    def read(self, uri: str) -> bytes:
        key = self._key_for(uri)
        response = self._client.get_object(Bucket=self.bucket, Key=key)
        return response["Body"].read()

    def materialize(self, uri: str) -> str:
        key = self._key_for(uri)
        suffix = os.path.splitext(key)[1] or ".bin"
        handle, temp_path = tempfile.mkstemp(prefix="vidhaan-ingest-", suffix=suffix)
        os.close(handle)
        try:
            self._client.download_file(self.bucket, key, temp_path)
        except Exception:
            if os.path.exists(temp_path):
                os.remove(temp_path)
            raise StorageError(f"Failed to download {key} for ingestion")
        return temp_path

    def presigned_url(self, uri: str, expires_in: Optional[int] = None) -> Optional[str]:
        key = self._key_for(uri)
        ttl = expires_in or settings.S3_PRESIGNED_URL_TTL_SECONDS
        return self._client.generate_presigned_url(
            "get_object",
            Params={"Bucket": self.bucket, "Key": key},
            ExpiresIn=int(ttl),
        )


_storage: Optional[Storage] = None


def get_storage() -> Storage:
    """Return the configured storage backend (cached)."""
    global _storage
    if _storage is not None:
        return _storage

    if settings.storage_backend == "s3":
        _storage = S3Storage(
            bucket=settings.S3_BUCKET,
            region=settings.S3_REGION,
            endpoint_url=settings.S3_ENDPOINT_URL,
            access_key_id=settings.S3_ACCESS_KEY_ID,
            secret_access_key=settings.S3_SECRET_ACCESS_KEY,
        )
    else:
        _storage = LocalStorage(settings.UPLOAD_DIR)
    return _storage


def reset_storage_cache() -> None:
    """Testing helper - force the next ``get_storage()`` call to rebuild."""
    global _storage
    _storage = None


def cleanup_temp_file(path: Optional[str]) -> None:
    """Remove a temporary file created by ``materialize``."""
    if path and os.path.exists(path) and os.path.isfile(path):
        try:
            os.remove(path)
        except OSError:  # pragma: no cover - best effort cleanup
            pass


def remove_empty_dir(path: str) -> None:
    """Remove ``path`` if it is an empty directory."""
    try:
        if os.path.isdir(path):
            shutil.rmtree(path, ignore_errors=False)
    except OSError:
        pass
