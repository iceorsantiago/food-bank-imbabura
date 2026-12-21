FROM python:3.12-slim
WORKDIR /srv
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY api ./api
COPY etl ./etl
EXPOSE 8000
CMD ["flask", "--app", "api.app", "run", "--host", "0.0.0.0", "-p", "8000"]
