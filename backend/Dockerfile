# Production Dockerfile for the Booking API.
#
# Alpine instead of Debian slim: the slim image carries ~45 HIGH CVEs in essential Debian
# packages (util-linux, ncurses, systemd libs, perl-base, ...) that Debian has no fix for and
# that cannot be removed. Dependencies install into a virtualenv in a build stage; the runtime
# stage gets only that virtualenv and the app, without pip, curl or a compiler.

FROM python:3.15-alpine AS build

ENV PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# Compilers only matter if a dependency has no musllinux wheel for this Python version.
RUN apk add --no-cache build-base libffi-dev

RUN python -m venv /opt/venv
ENV PATH=/opt/venv/bin:$PATH

WORKDIR /src
COPY pyproject.toml README.md ./
# pyproject finds no app* package here, so this installs the dependencies only.
RUN pip install --upgrade pip && \
    pip install . && \
    pip uninstall -y production-readiness-booking-api && \
    pip check && \
    pip list && \
    pip uninstall -y pip


FROM python:3.15-alpine AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH=/opt/venv/bin:$PATH

# - apk upgrade: Alpine fixes published after the base image was built.
# - libstdc++: C++ runtime for grpcio (OTLP exporter) when it was built from source.
# - Remove the base image's own pip: nothing installs packages at runtime.
# - Non-privileged user, same uid/gid as before (the Helm chart runs as 10001).
RUN apk upgrade --no-cache && \
    apk add --no-cache libstdc++ && \
    python -m pip uninstall -y pip && \
    addgroup -g 10001 appgroup && \
    adduser -u 10001 -G appgroup -s /sbin/nologin -D -H appuser

COPY --from=build /opt/venv /opt/venv

WORKDIR /app
COPY --chown=appuser:appgroup alembic.ini ./
COPY --chown=appuser:appgroup alembic ./alembic
COPY --chown=appuser:appgroup app ./app

USER 10001

EXPOSE 8000

# No curl in the image: Python's urllib does the same check.
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
    CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health/live', timeout=2)"]

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
