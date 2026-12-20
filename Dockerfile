FROM python:3.12-slim

ARG GIT_SHA=dev

ENV GIT_SHA=${GIT_SHA} \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    MEMORY_GRAPH_HOST=0.0.0.0 \
    MEMORY_GRAPH_PORT=8788 \
    MEMORY_GRAPH_DIR=/data/knowledge \
    MEMORY_GRAPH_WEB_DIR=/app/web

RUN groupadd --gid 1000 app \
    && useradd --uid 1000 --gid 1000 --home-dir /app --shell /usr/sbin/nologin app

WORKDIR /app

COPY --chown=1000:1000 memory_graph/ ./memory_graph/
COPY --chown=1000:1000 web/ ./web/

USER 1000:1000

EXPOSE 8788

HEALTHCHECK --interval=15s --timeout=5s --start-period=5s --retries=3 \
    CMD ["python3", "-c", "import os, urllib.request; port = os.environ.get('MEMORY_GRAPH_PORT', '8788'); urllib.request.urlopen(f'http://127.0.0.1:{port}/api/health', timeout=3).read()"]

ENTRYPOINT ["python3", "-m", "memory_graph"]
