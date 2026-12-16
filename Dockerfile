FROM node:20-slim AS frontend-build

WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
# vite.config.js writes the build to ../backend/static.
RUN npm run build


FROM python:3.12-slim

# System zone files, so TZ from compose sets the clock zone for the app and
# the gunicorn logs.
RUN apt-get update \
    && apt-get install -y --no-install-recommends tzdata \
    && rm -rf /var/lib/apt/lists/*
ENV TZ=America/Chicago

WORKDIR /app

COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/ .
COPY --from=frontend-build /build/backend/static ./static
RUN mkdir -p /data /work

ENV PORT=8000
ENV LOG_LEVEL=INFO
# Pollock reads a work-order dump file, not a live database. Both compose
# files bind-mount the host folder that holds the dumps at /data (read-only).
# With LOAD_DUMP unset the newest /data/PLL*.sql is used (app.py, find_dump);
# set LOAD_DUMP=/data/<file> to pin one.
# The dump is parsed once into a SQLite cache in WORK_DIR and reused while it
# is newer than the dump. Compose mounts a host folder there so the cache
# outlives the container; without a mount it is rebuilt on every recreate.
ENV WORK_DIR=/work
EXPOSE 8000

# The first boot on a new dump parses it before the worker answers (about half
# a minute for the Aug 26 dump). The timeout is long so gunicorn never kills
# the worker mid-parse and boot-loops.
# One sync worker, as in the Maintenance Dashboard images: the views are
# pure-Python CPU work over one SQLite connection.
CMD ["gunicorn", "main:app", "--bind", "0.0.0.0:8000", "--workers", "1", "--timeout", "600"]
