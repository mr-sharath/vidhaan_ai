"""
Durable file storage abstraction for Custom Knowledge Base Vaults.
Uses Google Cloud Storage when GCS_BUCKET_NAME is configured, and falls back
transparently to local `uploads/<kb_id>/<filename>` for local development.
"""
import os
import tempfile
from contextlib import contextmanager
from typing import Iterator, Optional
from app.config import settings

GCS_PREFIX = "gs://"
_gcs_client = None


def _get_gcs_client():
    global _gcs_client
    if _gcs_client is None:
        from google.cloud import storage
        _gcs_client = storage.Client()
    return _gcs_client


def _parse_gcs_uri(uri: str) -> tuple[str, str]:
    without_prefix = uri[len(GCS_PREFIX):]
    bucket_name, _, blob_name = without_prefix.partition("/")
    return bucket_name, blob_name


def is_gcs_path(file_path: str) -> bool:
    return bool(file_path and file_path.startswith(GCS_PREFIX))


def save_kb_file(kb_id: str, safe_filename: str, content: bytes) -> str:
    """
    Persists uploaded vault file bytes to GCS (if GCS_BUCKET_NAME is set)
    or local disk under uploads/<kb_id>/<safe_filename>.
    Returns the stored path/URI string.
    """
    bucket_name = (settings.GCS_BUCKET_NAME or "").strip()
    if bucket_name:
        client = _get_gcs_client()
        bucket = client.bucket(bucket_name)
        blob_name = f"vaults/{kb_id}/{safe_filename}"
        blob = bucket.blob(blob_name)
        blob.upload_from_string(content)
        return f"{GCS_PREFIX}{bucket_name}/{blob_name}"

    backend_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    upload_dir = os.path.join(backend_dir, "uploads", kb_id)
    os.makedirs(upload_dir, exist_ok=True)
    file_path = os.path.join(upload_dir, safe_filename)
    with open(file_path, "wb") as f:
        f.write(content)
    return file_path


def read_kb_file_bytes(file_path: str) -> Optional[bytes]:
    """Reads raw bytes from GCS or local disk. Returns None if not found."""
    if is_gcs_path(file_path):
        bucket_name, blob_name = _parse_gcs_uri(file_path)
        client = _get_gcs_client()
        blob = client.bucket(bucket_name).blob(blob_name)
        if not blob.exists():
            return None
        return blob.download_as_bytes()

    if not os.path.exists(file_path):
        return None
    with open(file_path, "rb") as f:
        return f.read()


def delete_kb_file(file_path: str) -> None:
    """Deletes a file from GCS or local disk if it exists."""
    if not file_path:
        return
    try:
        if is_gcs_path(file_path):
            bucket_name, blob_name = _parse_gcs_uri(file_path)
            client = _get_gcs_client()
            blob = client.bucket(bucket_name).blob(blob_name)
            if blob.exists():
                blob.delete()
        elif os.path.exists(file_path):
            os.remove(file_path)
    except Exception as e:
        print(f"Warning: failed to delete stored file '{file_path}': {e}")


@contextmanager
def open_kb_file_for_processing(file_path: str, filename: str) -> Iterator[str]:
    """
    Yields a readable local filesystem path for ingestion (downloads GCS object
    to a temporary file and cleans it up afterward, or yields local path directly).
    """
    if not is_gcs_path(file_path):
        if not os.path.exists(file_path):
            raise FileNotFoundError(f"File not found on disk at: {file_path}")
        yield file_path
        return

    data = read_kb_file_bytes(file_path)
    if data is None:
        raise FileNotFoundError(f"File not found in GCS at: {file_path}")

    ext = os.path.splitext(filename)[1] or ".bin"
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix=ext)
    try:
        tmp.write(data)
        tmp.close()
        yield tmp.name
    finally:
        if os.path.exists(tmp.name):
            try:
                os.remove(tmp.name)
            except Exception:
                pass
