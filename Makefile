.PHONY: db-up db-down api web test lint

db-up:
	docker compose up -d db

db-down:
	docker compose down

api:
	cd backend && uvicorn app.main:app --reload --port 8000

web:
	cd frontend && npm run dev

test:
	cd backend && pytest -q
	cd frontend && npm test

lint:
	cd backend && ruff check . && black --check .
	cd frontend && npm run lint && npm run format:check && npm run typecheck
