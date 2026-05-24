# ==============================================================================
# BASE BUILD BOUNDARY (STABLE DEBIAN LINUX RUNTIME ENVIRONMENT)
# ==============================================================================
FROM python:3.11-slim-bookworm

# Enforce system configurations and python hardware engine flags
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PORT=7860 \
    HOST=0.0.0.0 \
    NVIDIA_VISIBLE_DEVICES=all \
    NVIDIA_DRIVER_CAPABILITIES=compute,utility

WORKDIR /app

# ==============================================================================
# PROVISION OPERATING SYSTEM DEPENDENCIES & PRIMITIVES
# ==============================================================================
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    curl \
    git \
    bash \
    libgomp1 \
    libglib2.0-0 \
    libsm6 \
    libxext6 \
    libxrender1 \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/* \
    && rm -rf /tmp/*

# ==============================================================================
# PROVISION RUNTIME STORAGE PARTITIONS (ORDERED FOR LAYER CACHING)
# ==============================================================================
# Setup mount frames early so storage paths persist across code changes
RUN mkdir -p \
    /tmp/clipforge/audio \
    /tmp/clipforge/video \
    /tmp/clipforge/clips \
    /tmp/clipforge/renders \
    /tmp/clipforge/temp \
    /tmp/clipforge/cache

# Decouple processing directories from the image layer to prevent storage overhead
VOLUME ["/tmp/clipforge/video", "/tmp/clipforge/renders", "/tmp/clipforge/cache"]

# ==============================================================================
# PIP DEPENDENCY INGESTION LAYER
# ==============================================================================
# Ingest requirements separately so package layers cache independently of code changes
COPY requirements.txt .

RUN pip install --upgrade pip setuptools wheel && \
    pip install -r requirements.txt

# ==============================================================================
# APPLICATION CODEBASE INGESTION LAYER
# ==============================================================================
# Copy application files after dependencies to speed up subsequent builds
COPY . .

# Sanitize start scripts across different platform types
RUN chmod +x /app/start.sh

# ==============================================================================
# SERVICE DIAGNOSTIC VALIDATION BUILD STEP
# ==============================================================================
RUN echo "==== SYSTEM HARDWARE VERIFICATION ====" && \
    ffmpeg -version | head -n 1 && \
    python3 -c "import os; print('Target Workspace Ready:', os.getcwd())"

# ==============================================================================
# NETWORKING BOUNDARY EXPOSURE
# ==============================================================================
EXPOSE 7860

# ==============================================================================
# CONTAINER STARTUP APPLICATION LAUNCH
# ==============================================================================
CMD ["/app/start.sh"]
