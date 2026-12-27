FROM node:24-bookworm-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv && rm -rf /var/lib/apt/lists/*
COPY requirements.txt package.json ./
RUN python3 -m venv /venv && /venv/bin/pip install --no-cache-dir -r requirements.txt && npm install --omit=dev --ignore-scripts
COPY apps apps
COPY packages packages
COPY twiggy_genie_v1 twiggy_genie_v1
ENV NODE_ENV=production GENIE_SDK=1
CMD ["/bin/sh","-c","exec /venv/bin/uvicorn apps.api:app --host 0.0.0.0 --port ${PORT:-8000}"]
