### Stage 1: build the frontend static assets
FROM node:22-alpine AS frontend-build
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

### Stage 2: Python runtime serving the API and the built frontend
FROM python:3.15-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends sqlite3 \
    && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir uv

WORKDIR /app/backend
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

COPY backend/ ./
# Manual operator scripts (scripts/reset_password.py), run via docker compose exec.
COPY scripts/ /app/scripts/
# app/main.py looks for the SPA at <repo>/frontend/dist, i.e. /app/frontend/dist.
COPY --from=frontend-build /src/frontend/dist /app/frontend/dist

COPY docker-entrypoint.sh /app/docker-entrypoint.sh
RUN chmod +x /app/docker-entrypoint.sh

ENV PATH="/app/backend/.venv/bin:${PATH}"
EXPOSE 8000
ENTRYPOINT ["/app/docker-entrypoint.sh"]
