
1. Start the Backend (Terminal 1)

cd /Users/sharathreddy/Downloads/Projects/vidhaan_ai/backend
source .venv/bin/activate
uvicorn app.main:app --reload --port 8000


2. Start the Frontend (Terminal 2)

cd /Users/sharathreddy/Downloads/Projects/vidhaan_ai/frontend
source ../backend/.venv/bin/activate
npm run dev
