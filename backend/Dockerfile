FROM python:3.11-slim-bookworm

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PORT=7860 \
    HOST=0.0.0.0

WORKDIR /app

# =========================================================
# SYSTEM DEPENDENCIES
# =========================================================

RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    curl \
    git \
    bash \
    libglib2.0-0 \
    libsm6 \
    libxext6 \
    libxrender1 \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/*

# =========================================================
# PYTHON DEPENDENCIES
# =========================================================

COPY requirements.txt .

RUN pip install --upgrade pip setuptools wheel && \
    pip install --no-cache-dir -r requirements.txt

# =========================================================
# APPLICATION FILES
# =========================================================

COPY . .

# =========================================================
# STARTUP SCRIPT
# =========================================================

COPY start.sh /app/start.sh

RUN chmod +x /app/start.sh

# =========================================================
# RUNTIME DIRECTORIES
# =========================================================

RUN mkdir -p \
    /tmp/clipforge/audio \
    /tmp/clipforge/video \
    /tmp/clipforge/clips \
    /tmp/clipforge/renders \
    /tmp/clipforge/temp \
    /tmp/clipforge/cache

# =========================================================
# DEBUG VALIDATION
# =========================================================

RUN echo "==== /app contents ====" && ls -la /app

# =========================================================
# NETWORK
# =========================================================

EXPOSE 7860

# =========================================================
# START APPLICATION
# =========================================================

CMD ["/app/start.sh"]
