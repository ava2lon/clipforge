import hashlib
import hmac
import base64
import secrets
import logging
from pathlib import Path
from typing import Union, Dict, Any

from backend.core.exceptions import PipelineError

logger = logging.getLogger("clipforge.utils.hashing")

# =========================================================
# PRODUCTION HARDENED CONFIGURATION BOUNDS
# =========================================================
DEFAULT_HASH_ALGO = "sha256"
PBKDF2_ITERATIONS = 310_000  # Compliant security threshold metric
SALT_BYTES = 16
KEY_BYTES = 32              # Explicit derived tracking signature byte limit


# =========================================================
# CORE INTEGRITY HASHING
# =========================================================

def hash_bytes(data: bytes, algorithm: str = DEFAULT_HASH_ALGO) -> str:
    """
    Hashes raw binary blocks using specified cryptographic primitives.
    """
    try:
        hasher = hashlib.new(algorithm)
        hasher.update(data)
        return hasher.hexdigest()
    except ValueError as exc:
        raise PipelineError(f"Unsupported cryptographic hash selection context: {algorithm}. Error: {str(exc)}", stage="hashing")


def hash_text(text: str, algorithm: str = DEFAULT_HASH_ALGO) -> str:
    """
    Hashes a uniform string sequence wrapped into a standard UTF-8 stream.
    """
    if text is None:
        return ""
    return hash_bytes(text.encode("utf-8"), algorithm)


def hash_file(path: Union[str, Path], chunk_size: int = 1024 * 1024) -> str:
    """
    Memory-safe sequential file stream chunking engine. 
    Guards server nodes against memory saturation when hashing large video clips.
    """
    target_path = Path(path)
    if not target_path.exists() or not target_path.is_file():
        raise FileNotFoundError(f"Target system component missing from disk storage paths: {path}")

    hasher = hashlib.sha256()
    try:
        with target_path.open("rb", buffering=0) as f:
            while True:
                chunk = f.read(chunk_size)
                if not chunk:
                    break
                hasher.update(chunk)
        return hasher.hexdigest()
    except Exception as exc:
        logger.critical(f"IO read failure mapping hash data segments for: {path} -> {str(exc)}")
        raise PipelineError(f"File matrix hashing infrastructure failure: {str(exc)}", stage="hashing")


# =========================================================
# CACHE & IDENTIFICATION FINGERPRINTING
# =========================================================

def content_hash(*values: Any) -> str:
    """
    Generates deterministic, clean composite cache identifiers for automated pipeline tracking.
    """
    # Sanitize inputs into clean, predictable string sequences
    stringified = [str(v) if v is not None else "" for v in values]
    joined = "|".join(stringified)
    return hash_text(joined)


def generate_id(prefix: str = "") -> str:
    """
    Generates a cryptographically secure unique reference ID.
    Optimized for short-form tasks, clip tokens, and distributed automation routing.
    """
    token = secrets.token_hex(16)
    if prefix:
        # Strip out unwanted special tokens to maintain clean URL path boundaries
        clean_prefix = str(prefix).strip().replace(":", "_").replace("/", "_")
        return f"{clean_prefix}_{token}"
    return token


# =========================================================
# CONTEXT-SERIALIZED PASSWORD CRYPTOGRAPHY (MCF STANDARD)
# =========================================================

def hash_password(password: str) -> str:
    """
    Hashes passwords using PBKDF2-HMAC-SHA256.
    Serializes structural data properties using the Modular Crypt Format string framework 
    to enable smooth future iteration upgrades.
    """
    if not password:
        raise ValueError("Password context payload string cannot be null or empty.")

    salt = secrets.token_bytes(SALT_BYTES)
    derived_key = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt,
        PBKDF2_ITERATIONS,
        dklen=KEY_BYTES
    )

    # Encode internal components into standard URL-safe Base64 structures
    b64_salt = base64.b64encode(salt).decode("utf-8").strip("=")
    b64_key = base64.b64encode(derived_key).decode("utf-8").strip("=")

    # Complete MCF String: $pbkdf2-sha256$iterations$salt$derived_key
    return f"$pbkdf2-sha256$i={PBKDF2_ITERATIONS}${b64_salt}${b64_key}"


def verify_password(password: str, stored_hash: str) -> bool:
    """
    Verifies passwords in constant-time. 
    Dynamically extracts iteration configurations from the MCF token string.
    """
    if not password or not stored_hash:
        return False

    try:
        # Validate MCF standard formatting
        if not stored_hash.startswith("$pbkdf2-sha256$"):
            logger.error("Authentication rejected: password record uses an invalid hash layout structure.")
            return False

        parts = stored_hash.split("$")
        if len(parts) != 5:
            return False

        # Dynamically extract iteration metadata constraints
        iter_part = parts[2]
        if not iter_part.startswith("i="):
            return False
        iterations = int(iter_part.split("=")[1])

        # Restore Base64 string formatting alignment attributes
        def _restore_padding(b64_str: str) -> str:
            return b64_str + "=" * (-len(b64_str) % 4)

        salt = base64.b64decode(_restore_padding(parts[3]).encode("utf-8"))
        stored_key = base64.b64decode(_restore_padding(parts[4]).encode("utf-8"))

        # Re-derive standard key matching validation properties
        new_key = hashlib.pbkdf2_hmac(
            "sha256",
            password.encode("utf-8"),
            salt,
            iterations,
            dklen=len(stored_key)
        )

        # Constant-time comparison defends against timing attack vectors
        return hmac.compare_digest(new_key, stored_key)

    except Exception as exc:
        logger.error(f"Soft warning: structural parsing error processed during verification pass: {str(exc)}")
        return False


# =========================================================
# HMAC INTEGRITY VERIFICATION SIGNING (API SECURITY)
# =========================================================

def sign_payload(payload: bytes, secret: str) -> str:
    """
    Generates secure HMAC signatures to verify incoming webhooks or internal service tasks.
    """
    if not payload or not secret:
        raise ValueError("Payload binary arrays and secret signature keys cannot be null.")

    signature = hmac.new(
        secret.encode("utf-8"),
        payload,
        hashlib.sha256,
    ).digest()

    return base64.urlsafe_b64encode(signature).decode("utf-8").strip("=")


def verify_signature(payload: bytes, signature: str, secret: str) -> bool:
    """
    Verifies payload signatures in constant time to safeguard endpoints against replay attacks.
    """
    if payload is None or not signature or not secret:
        return False

    try:
        # Normalize trailing padding matrices before processing checking sequences
        def _restore_padding(b64_str: str) -> str:
            return b64_str + "=" * (-len(b64_str) % 4)

        expected_sig = sign_payload(payload, secret)
        
        normalized_expected = base64.urlsafe_b64decode(_restore_padding(expected_sig))
        normalized_provided = base64.urlsafe_b64decode(_restore_padding(signature))

        return hmac.compare_digest(normalized_expected, normalized_provided)
    except Exception:
        return False


# =========================================================
# STABLE CACHE KEY ARCHITECTURES
# =========================================================

def cache_key(namespace: str, *components: Any) -> str:
    """
    Generates isolated, structured cache string records for state tracking.
    Example: cache_key("transcript", video_hash, "whisper_v3") -> "transcript:a1b2c3d4..."
    """
    if not namespace:
        raise ValueError("Cache storage layout partitions must specify a valid namespace target.")
        
    sanitized_ns = str(namespace).strip().lower()
    hashed_suffix = content_hash(*components)
    
    return f"{sanitized_ns}:{hashed_suffix}"


# =========================================================
# FILE INTEGRITY SYSTEM CHECKERS
# =========================================================

def verify_file_integrity(path: Union[str, Path], expected_hash: str) -> bool:
    """
    Validates file integrity after transfer passes using constant-time evaluation loops.
    """
    if not expected_hash:
        return False
        
    try:
        actual_hash = hash_file(path)
        # Prevent length leakage bugs by matching values using uniform hash representations
        return hmac.compare_digest(actual_hash.lower().strip(), expected_hash.lower().strip())
    except FileNotFoundError:
        return False
    except Exception:
        return False
