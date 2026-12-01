.PHONY: build cli web run test docker test-docker demo test-demo

build:
	go build -o bin/memento-redact ./cmd/server

cli:
	go build -o bin/memento-redact-cli ./cmd/cli

web:
	cd web && npm ci && npm run build

run: build web
	bin/memento-redact

test:
	go test ./...
	cd web && npm test && npm run build

docker:
	docker build -t memento-redact:local .

test-docker:
	docker compose -f docker-compose.test.yml run --rm backend-test
	docker compose -f docker-compose.test.yml run --rm frontend-test

# Runs cmd/demo's test as WebAssembly in Node. Go's runner there fits arguments and environment into about 12 KB,
# and CI runners set far more variables than that, so the test gets only what go needs.
test-demo:
	env -i PATH="$$(go env GOROOT)/lib/wasm:$$PATH" HOME="$$HOME" GOCACHE="$$(go env GOCACHE)" GOMODCACHE="$$(go env GOMODCACHE)" \
		GOOS=js GOARCH=wasm go test ./cmd/demo

# The GitHub Pages demo: the redaction compiled to WebAssembly, the UI without a server. Output: web/demo-dist.
demo:
	mkdir -p web/src/wasm
	cp "$$(go env GOROOT)/lib/wasm/wasm_exec.js" web/src/wasm/
	GOOS=js GOARCH=wasm go build -trimpath -ldflags="-s -w" -o web/src/wasm/memento.wasm ./cmd/demo
	cd web && npm ci && npm run build -- --mode demo --base ./ --outDir demo-dist
