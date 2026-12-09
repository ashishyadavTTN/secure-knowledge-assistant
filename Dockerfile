# Node runs the TypeScript sources directly (built-in type stripping), so there is no build step.
# A glibc image is used because the ONNX runtime ships glibc binaries.
FROM node:24.14.1-bookworm-slim

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY src ./src
COPY scripts ./scripts
COPY eval ./eval
COPY data/documents ./data/documents

# Fetch the models at build time, so `docker compose up` does not download anything.
RUN node --disable-warning=ExperimentalWarning scripts/downloadModels.ts

# The key and audit database lives on a volume at /app/db, owned by the unprivileged user.
RUN mkdir -p /app/db && chown -R node:node /app/db /app/data
ENV SKA_DB_PATH=/app/db/ska.sqlite
USER node

EXPOSE 8000
CMD ["node", "--disable-warning=ExperimentalWarning", "src/api/main.ts", "--host", "0.0.0.0", "--port", "8000"]
