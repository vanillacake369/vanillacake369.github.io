SHELL := /bin/sh
NPM := npm
NPX := npx
ASTRO_HOST ?= 127.0.0.1
ASTRO_PORT ?= 4321
TAILSCALE_HTTPS_PORT ?= 443

.DEFAULT_GOAL := help

.PHONY: help install ci-install dev dev-tailscale serve-tailscale _tailscale-run tailscale-status tailscale-reset sync build preview test test-watch coverage lint lint-fix dates dates-apply images check ci outdated update audit clean doctor

help: ## Show available make targets.
	@awk 'BEGIN {FS = ":.*## "; printf "Usage: make <target>\n\nTargets:\n"} /^[a-zA-Z0-9_-]+:.*## / {printf "  %-14s %s\n", $$1, $$2}' $(MAKEFILE_LIST)

install: ## Install dependencies using package-lock compatible resolution.
	$(NPM) install

ci-install: ## Install dependencies exactly from package-lock.json.
	$(NPM) ci

dev: ## Start the Astro development server.
	$(NPM) run dev

dev-tailscale: ## Start Astro dev behind tailnet-only Tailscale Serve; Ctrl-C cleans both.
	@$(MAKE) _tailscale-run ASTRO_COMMAND='$(NPX) astro dev --host $(ASTRO_HOST) --port $(ASTRO_PORT) --allowed-hosts "$$$$TAILSCALE_DNS_NAME"'

serve-tailscale: build ## Build and preview the site behind tailnet-only Tailscale Serve; Ctrl-C cleans both.
	@$(MAKE) _tailscale-run ASTRO_COMMAND='$(NPX) astro preview --host $(ASTRO_HOST) --port $(ASTRO_PORT) --allowed-hosts "$$$$TAILSCALE_DNS_NAME"'

_tailscale-run:
	@set -eu; \
	command -v tailscale >/dev/null; \
	command -v node >/dev/null; \
	TAILSCALE_STATUS=$$(tailscale status --json); \
	TAILSCALE_DNS_NAME=$$(printf '%s' "$$TAILSCALE_STATUS" | node -e 'let s = ""; process.stdin.on("data", d => s += d); process.stdin.on("end", () => { const status = JSON.parse(s); if (status.BackendState !== "Running") { console.error("Tailscale is not running."); process.exit(1); } if (!status.CurrentTailnet || !status.CurrentTailnet.MagicDNSEnabled) { console.error("Tailscale MagicDNS is not enabled."); process.exit(1); } const dnsName = status.Self && status.Self.DNSName ? status.Self.DNSName.replace(/\.$$/, "") : ""; if (!dnsName) { console.error("Tailscale DNS name is unavailable."); process.exit(1); } console.log(dnsName); });'); \
	if [ "$(ASTRO_HOST)" != "127.0.0.1" ] && [ "$(ASTRO_HOST)" != "localhost" ]; then \
		echo "Refusing to expose Astro directly on $(ASTRO_HOST). Use ASTRO_HOST=127.0.0.1 so only Tailscale Serve accepts remote traffic."; \
		exit 1; \
	fi; \
	cleanup() { \
		status=$$?; \
		trap - INT TERM EXIT; \
		printf '\nStopping Tailscale Serve and Astro...\n'; \
		tailscale serve reset >/dev/null 2>&1 || true; \
		if [ -n "$${ASTRO_PID:-}" ]; then \
			kill "$$ASTRO_PID" >/dev/null 2>&1 || true; \
			wait "$$ASTRO_PID" >/dev/null 2>&1 || true; \
		fi; \
		exit "$$status"; \
	}; \
	trap cleanup INT TERM EXIT; \
	tailscale serve reset >/dev/null 2>&1 || true; \
	$(ASTRO_COMMAND) & \
	ASTRO_PID=$$!; \
	sleep 2; \
	tailscale serve --bg --https=$(TAILSCALE_HTTPS_PORT) $(ASTRO_PORT); \
	URL="https://$$TAILSCALE_DNS_NAME"; \
	if [ "$(TAILSCALE_HTTPS_PORT)" != "443" ]; then URL="$$URL:$(TAILSCALE_HTTPS_PORT)"; fi; \
	printf '\nTailscale URL: %s\n' "$$URL"; \
	printf 'Local backend: http://$(ASTRO_HOST):$(ASTRO_PORT)\n'; \
	tailscale serve status; \
	wait "$$ASTRO_PID"

tailscale-status: ## Show current Tailscale Serve status.
	tailscale serve status

tailscale-reset: ## Remove current Tailscale Serve configuration for this node.
	tailscale serve reset

sync: ## Generate Astro content/type metadata.
	$(NPX) astro sync

build: ## Build the production site and Pagefind index.
	$(NPM) run build

preview: ## Preview the production build locally.
	$(NPM) run preview

test: ## Run unit tests once.
	$(NPM) test

test-watch: ## Run unit tests in watch mode.
	$(NPM) run test:watch

coverage: ## Run unit tests with coverage.
	$(NPM) run test:coverage

lint: ## Check Markdown/content conventions.
	$(NPM) run lint:md

lint-fix: ## Fix supported Markdown/content convention issues.
	$(NPM) run lint:md:fix

dates: ## Check date prefixes for content files.
	$(NPM) run prefix-dates

dates-apply: ## Apply date prefixes to content files.
	$(NPM) run prefix-dates:apply

images: ## Optimize image assets.
	$(NPM) run optimize-images

check: ## Run the same local validation sequence as CI after dependencies are installed.
	$(NPX) astro sync
	$(NPM) run lint:md
	$(NPM) run prefix-dates
	$(NPM) test
	$(NPM) run build

ci: ## Reproduce the GitHub Actions CI job locally.
	$(NPM) ci
	$(MAKE) check

outdated: ## Show dependency versions that can be updated.
	-$(NPM) outdated

update: ## Update dependencies within package.json semver ranges.
	$(NPM) update

audit: ## Run npm security audit.
	$(NPM) audit

clean: ## Remove generated Astro build artifacts.
	rm -rf dist .astro

doctor: ## Print local tool versions.
	@node --version
	@$(NPM) --version
	@$(NPX) astro --version
