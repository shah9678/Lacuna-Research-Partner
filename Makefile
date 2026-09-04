# Common tasks. `make help` lists them.
#
# Everything runs from the repo root so there is one place to look, rather than
# a README that says "cd backend" four times.

BACKEND := backend
FRONTEND := frontend
PY := $(BACKEND)/.venv/bin/python
PIP := $(BACKEND)/.venv/bin/pip

.PHONY: help install install-backend install-frontend setup-airtable seed \
        dev-backend dev-frontend test lint fmt check build clean

help:  ## Show this help
	@grep -E '^[a-z-]+:.*?## .*$$' $(MAKEFILE_LIST) | \
		awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-18s\033[0m %s\n", $$1, $$2}'

install: install-backend install-frontend  ## Install everything

install-backend:  ## Create the venv and install Python dependencies
	python3 -m venv $(BACKEND)/.venv
	$(PIP) install --upgrade pip
	$(PIP) install -r $(BACKEND)/requirements.txt

install-frontend:  ## Install node dependencies
	cd $(FRONTEND) && npm install

setup-airtable:  ## Create or patch the Airtable tables (idempotent)
	cd $(BACKEND) && .venv/bin/python setup_airtable.py

seed:  ## Create the demo account
	cd $(BACKEND) && .venv/bin/python seed.py

dev-backend:  ## Run the API with reload on :8000
	cd $(BACKEND) && .venv/bin/uvicorn app.main:app --reload

dev-frontend:  ## Run the web app on :5173
	cd $(FRONTEND) && npm run dev

test:  ## Run the backend test suite
	cd $(BACKEND) && .venv/bin/python -m pytest

lint:  ## Lint the backend
	cd $(BACKEND) && .venv/bin/ruff check .

fmt:  ## Autofix what the linter can fix
	cd $(BACKEND) && .venv/bin/ruff check --fix .

check: lint test build  ## Everything CI would run

build:  ## Production build of the frontend
	cd $(FRONTEND) && npm run build

clean:  ## Remove build artifacts and caches
	find . -name '__pycache__' -type d -not -path './$(FRONTEND)/node_modules/*' -exec rm -rf {} + 2>/dev/null || true
	rm -rf $(BACKEND)/.pytest_cache $(BACKEND)/.ruff_cache $(FRONTEND)/dist
	find . -name '.DS_Store' -delete 2>/dev/null || true
