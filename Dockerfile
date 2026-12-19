FROM node:22-slim AS web
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend ./
COPY shared ../shared
RUN npm run build

FROM python:3.11-slim
WORKDIR /app
COPY backend/requirements.txt backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt
COPY backend backend
COPY shared shared
COPY --from=web /app/frontend/dist frontend/dist
COPY frontend/public/templates frontend/public/templates
ENV ASTRAX_RESOURCES=/app ASTRAX_DATA=/tmp/astrax
EXPOSE 7860
CMD ["python", "backend/server.py", "--host", "0.0.0.0", "--port", "7860"]
