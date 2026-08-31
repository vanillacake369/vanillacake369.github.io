set shell := ["sh", "-c"]

default:
    @just --list

# Start Astro dev behind tailnet-only Tailscale Serve; Ctrl-C cleans both.
dev-tailscale:
    just _tailscale-run 'npx astro dev --host ${ASTRO_HOST:-127.0.0.1} --port ${ASTRO_PORT:-4321} --allowed-hosts "$TAILSCALE_DNS_NAME"'

# Build and preview the site behind tailnet-only Tailscale Serve; Ctrl-C cleans both.
serve-tailscale:
    npm run build
    just _tailscale-run 'npx astro preview --host ${ASTRO_HOST:-127.0.0.1} --port ${ASTRO_PORT:-4321} --allowed-hosts "$TAILSCALE_DNS_NAME"'

_tailscale-run astro_command:
    #!/usr/bin/env sh
    set -eu
    ASTRO_HOST="${ASTRO_HOST:-127.0.0.1}"
    ASTRO_PORT="${ASTRO_PORT:-4321}"
    TAILSCALE_HTTPS_PORT="${TAILSCALE_HTTPS_PORT:-443}"
    command -v tailscale >/dev/null
    command -v node >/dev/null
    TAILSCALE_STATUS="$(tailscale status --json)"
    TAILSCALE_DNS_NAME="$(printf '%s' "$TAILSCALE_STATUS" | node -e 'let s = ""; process.stdin.on("data", d => s += d); process.stdin.on("end", () => { const status = JSON.parse(s); if (status.BackendState !== "Running") { console.error("Tailscale is not running."); process.exit(1); } if (!status.CurrentTailnet || !status.CurrentTailnet.MagicDNSEnabled) { console.error("Tailscale MagicDNS is not enabled."); process.exit(1); } const dnsName = status.Self && status.Self.DNSName ? status.Self.DNSName.replace(/\.$$/, "") : ""; if (!dnsName) { console.error("Tailscale DNS name is unavailable."); process.exit(1); } console.log(dnsName); });')"
    export ASTRO_HOST ASTRO_PORT TAILSCALE_HTTPS_PORT TAILSCALE_DNS_NAME
    if [ "$ASTRO_HOST" != "127.0.0.1" ] && [ "$ASTRO_HOST" != "localhost" ]; then
        echo "Refusing to expose Astro directly on $ASTRO_HOST. Use ASTRO_HOST=127.0.0.1 so only Tailscale Serve accepts remote traffic."
        exit 1
    fi
    cleanup() {
        status=$?
        trap - INT TERM EXIT
        printf '\nStopping Tailscale Serve and Astro...\n'
        tailscale serve reset >/dev/null 2>&1 || true
        if [ -n "${ASTRO_PID:-}" ]; then
            kill "$ASTRO_PID" >/dev/null 2>&1 || true
            wait "$ASTRO_PID" >/dev/null 2>&1 || true
        fi
        exit "$status"
    }
    trap cleanup INT TERM EXIT
    tailscale serve reset >/dev/null 2>&1 || true
    {{ astro_command }} &
    ASTRO_PID=$!
    sleep 2
    tailscale serve --bg --https="$TAILSCALE_HTTPS_PORT" "$ASTRO_PORT"
    URL="https://$TAILSCALE_DNS_NAME"
    if [ "$TAILSCALE_HTTPS_PORT" != "443" ]; then URL="$URL:$TAILSCALE_HTTPS_PORT"; fi
    printf '\nTailscale URL: %s\n' "$URL"
    printf 'Local backend: http://%s:%s\n' "$ASTRO_HOST" "$ASTRO_PORT"
    tailscale serve status
    wait "$ASTRO_PID"

# Show current Tailscale Serve status.
tailscale-status:
    tailscale serve status

# Remove current Tailscale Serve configuration for this node.
tailscale-reset:
    tailscale serve reset

# Run the same local validation sequence as CI after dependencies are installed.
check:
    npx astro sync
    npm run lint:md
    npm run prefix-dates
    npm test
    npm run build

# Reproduce the GitHub Actions CI job locally.
ci:
    npm ci
    just check
