FROM python:3.13-slim

RUN pip install --no-cache-dir zeroconf==0.150.0

COPY responder.py /app/responder.py

# -u: unbuffered, so the "open http://..." line shows up in `docker compose logs`
CMD ["python", "-u", "/app/responder.py"]
