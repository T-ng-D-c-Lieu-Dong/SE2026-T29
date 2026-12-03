# Multi-stage / production-ready Dockerfile for Booking API
FROM python:3.15-slim AS base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

# Create a non-privileged user to run the application
RUN groupadd --gid 10001 appgroup && \
    useradd --uid 10001 --gid appgroup --shell /bin/false --no-create-home appuser

# Install system dependencies if required (e.g. curl for health check)
RUN apt-get update && \
    apt-get install -y --no-install-recommends curl && \
    rm -rf /var/lib/apt/lists/*

# Copy dependency definitions; requirements.txt pins every package with its hashes
COPY pyproject.toml README.md requirements.txt ./

# Install the pinned, hash-checked dependencies. The project itself adds no dependency, and
# pip check fails the build if the pins no longer satisfy the ranges in pyproject.toml.
RUN pip install --upgrade pip && \
    pip install --require-hashes -r requirements.txt && \
    pip install --no-deps . && \
    pip check

# Copy application and migration code
COPY alembic.ini ./
COPY alembic ./alembic
COPY app ./app

# Change ownership to non-root user
RUN chown -R appuser:appgroup /app

USER appuser

EXPOSE 8000

HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
    CMD curl -f http://localhost:8000/health/live || exit 1

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
