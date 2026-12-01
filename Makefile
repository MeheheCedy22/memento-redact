.PHONY: build cli web run test docker test-docker demo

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

# The GitHub Pages demo: the redaction compiled to WebAssembly, the UI without a server. Output: web/demo-dist.
demo:
	mkdir -p web/src/wasm
	cp "$$(go env GOROOT)/lib/wasm/wasm_exec.js" web/src/wasm/
	GOOS=js GOARCH=wasm go build -trimpath -ldflags="-s -w" -o web/src/wasm/memento.wasm ./cmd/demo
	cd web && npm ci && npm run build -- --mode demo --base ./ --outDir demo-dist
