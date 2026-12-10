# Pollock Dial mockup. The page is built beforehand (backend/static).
FROM python:3.12-slim
ENV TZ=America/Chicago PYTHONUNBUFFERED=1
RUN pip install --no-cache-dir "flask>=3,<4"
WORKDIR /app/backend
COPY backend/ ./
ENV HOST=0.0.0.0 PORT=8000 WORK_DIR=/work
EXPOSE 8000
CMD ["python", "app.py"]
