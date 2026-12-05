# Build from the repository root:  docker build -f backend/Dockerfile -t tw-sentinel .
FROM node:22-alpine
WORKDIR /app
COPY backend/package*.json backend/
RUN cd backend && npm ci --omit=dev && npm cache clean --force
COPY backend backend
COPY dashboard dashboard
COPY legacy legacy
ENV NODE_ENV=production PORT=3000 DATA_DIR=/data
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "backend/src/index.js"]
