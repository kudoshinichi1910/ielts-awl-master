#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -f "data/awl.db" ]; then
  echo "Seeding AWL & IELTS database..."
  .venv/bin/python scripts/seed_data.py
fi

echo "Starting AWL Mastery — IELTS 7.0 Command Center at http://127.0.0.1:8088"
exec .venv/bin/uvicorn backend.main:app --host 127.0.0.1 --port 8088
