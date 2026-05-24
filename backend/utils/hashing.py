import hashlib
import hmac
import base64
import secrets
from pathlib import Path
from typing import Union


# =========================================================
# CONSTANTS
# =========================================================

DEFAULT_HASH_ALGO = "sha256"
PBKDF2_ITERATIONS = 310_000  # OWASP 2025 recommendation
SALT_BYTES = 16


# =========================================================
# CORE HASHING
# =========================================================

def hash_bytes(data: bytes, algorithm: str = DEFAULT_HASH_ALGO) -> str:
    """
    Hash raw bytes.
    """
    hasher = hashlib.new(algorithm)
    hasher.update(data)
    return hasher.hexdigest()


def hash_text(text: str, algorithm: str = DEFAULT_HASH_ALGO) -> str:
    """
    Hash UTF-8 string.
    """
    return hash_bytes(text.encode("utf-8"), algorithm)


def hash_file(path: Union[str, Path], chunk_size: int = 1024 * 1024) -> str:
    """
    Memory-safe large file hashing.
    """

    path = Path(path)

    if not path.exists():
        raise FileNotFoundError(f"File not found: {path}")

    hasher = hashlib.sha256()

    with path.open("rb") as f:
        while True:
            chunk = f.read(chunk_size)
            if not chunk:
                break
            hasher.update(chunk)

    return hasher.hexdigest()


# =========================================================
# CONTENT FINGERPRINTING
# =========================================================

def content_hash(*values: str) -> str:
    """
    Deterministic hash for caching keys.
    Example:
        content_hash(url, start, end, format)
    """

    joined = "|".join(values)
    return hash_text(joined)


def generate_id(prefix: str = "") -> str:
    """
    Secure unique identifier.
    Used for:
        job_id
        clip_id
        upload_id
    """

    token = secrets.token_hex(16)

    if prefix:
        return f"{prefix}_{token}"

    return token


# =========================================================
# PASSWORD HASHING (PBKDF2)
# =========================================================

def hash_password(password: str) -> str:
    """
    Secure password hashing using PBKDF2-HMAC-SHA256.
    """

    salt = secrets.token_bytes(SALT_BYTES)

    key = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt,
        PBKDF2_ITERATIONS,
    )

    encoded = base64.b64encode(salt + key).decode("utf-8")

    return encoded


def verify_password(password: str, stored_hash: str) -> bool:
    """
    Constant-time password verification.
    """

    decoded = base64.b64decode(stored_hash.encode("utf-8"))

    salt = decoded[:SALT_BYTES]
    stored_key = decoded[SALT_BYTES:]

    new_key = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt,
        PBKDF2_ITERATIONS,
    )

    return hmac.compare_digest(new_key, stored_key)


# =========================================================
# HMAC SIGNING (API SECURITY)
# =========================================================

def sign_payload(payload: bytes, secret: str) -> str:
    """
    Create HMAC signature.
    Used for:
        webhook verification
        internal service auth
    """

    signature = hmac.new(
        secret.encode("utf-8"),
        payload,
        hashlib.sha256,
    ).digest()

    return base64.urlsafe_b64encode(signature).decode("utf-8")


def verify_signature(payload: bytes, signature: str, secret: str) -> bool:
    """
    Verify signed payload.
    """

    expected = sign_payload(payload, secret)

    return hmac.compare_digest(expected, signature)


# =========================================================
# CACHE KEY GENERATION
# =========================================================

def cache_key(namespace: str, *components: str) -> str:
    """
    Stable cache key generator.
    Example:
        cache_key("transcript", video_hash, model)
    """

    base = ":".join([namespace, *components])
    return hash_text(base)


# =========================================================
# FILE INTEGRITY CHECK
# =========================================================

def verify_file_integrity(path: Union[str, Path], expected_hash: str) -> bool:
    """
    Validates file integrity after upload/download.
    """

    actual_hash = hash_file(path)

    return hmac.compare_digest(actual
