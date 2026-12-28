#!/usr/bin/env bash
# The gate of VS Code on the server, with a pretend Nexus and a pretend VS Code: nobody goes in
# without a pass, each one goes where Nexus says, and VS Code never sees the cookie of the browser.
# Needs the image of deploy/server/gate: NEXUS_GATE_IMAGE is its name.
set -euo pipefail
IMAGE=${NEXUS_GATE_IMAGE:-nexus-gate}
NAME=nexus-gate-test-$$
TESTS=com.docker.compose.project=nexus-tests
trap 'docker rm --force "$NAME" "$NAME-both" >/dev/null 2>&1; docker network rm "$NAME" >/dev/null 2>&1' EXIT
fail() { echo "FAILED: $1"; docker logs "$NAME" 2>&1 | tail -20; exit 1; }

docker network create --label "$TESTS" "$NAME" >/dev/null
docker run --detach --interactive --name "$NAME-both" --label "$TESTS" --network "$NAME" --network-alias both \
  python:3.12-slim python -c '
import http.server, socket, threading
class Nexus(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        good = "__Host-nexus-editor=good" in (self.headers.get("Cookie") or "")
        self.send_response(204 if good else 401)
        self.send_header("X-Nexus-Way", socket.gethostbyname(socket.gethostname()) + ":8080")
        self.send_header("X-Nexus-Cookie", "inside=1")
        self.send_header("Content-Length", "0")
        self.end_headers()
    def do_POST(self):
        self.rfile.read(int(self.headers["Content-Length"]))
        self.send_response(303)
        self.send_header("Location", "/?folder=/x")
        self.send_header("Content-Length", "0")
        self.end_headers()
class Code(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        is_line = self.headers.get("Upgrade") == "websocket"
        said = "|".join(str(self.headers.get(k)) for k in ("Host", "Cookie", "X-Forwarded-Proto"))
        self.send_response(101 if is_line else 200)
        if is_line: self.send_header("Upgrade", "websocket"); self.send_header("Connection", "Upgrade")
        else: self.send_header("Content-Length", str(len(said)))
        self.end_headers()
        if not is_line: self.wfile.write(said.encode())
threading.Thread(target=http.server.ThreadingHTTPServer(("", 8000), Nexus).serve_forever).start()
http.server.ThreadingHTTPServer(("", 8080), Code).serve_forever()' >/dev/null
docker run --detach --name "$NAME" --label "$TESTS" --network "$NAME" --publish 127.0.0.1::8080 \
  --read-only --tmpfs /tmp:mode=1777 --tmpfs /etc/nginx/conf.d:mode=1777 --cap-drop ALL \
  --security-opt no-new-privileges:true --env NEXUS_GATE_API=both:8000 \
  --env NEXUS_PORTAL_URL=https://nexus.test --env NEXUS_EDITOR_HOST=code.test "$IMAGE" >/dev/null
GATE=http://$(docker port "$NAME" 8080)
for _ in $(seq 60); do
  [ "$(curl -s -o /dev/null -m 2 -w '%{http_code}' "$GATE/" || true)" != 403 ] || break
  sleep 0.5
done
[ "$(curl -s -o /dev/null -w '%{http_code}' "$GATE/")" = 403 ] || fail "it opens without a pass"
[ "$(curl -s -o /dev/null -w '%{http_code}' "$GATE/_way")" = 404 ] || fail "anybody can ask where VS Code is"
PASS='Cookie: __Host-nexus-editor=good; other=2'
SAID=$(curl -s -H "$PASS" "$GATE/file?a=b")
[ "$SAID" = "code.test|inside=1|https" ] || fail "VS Code hears another thing: $SAID"
curl -s -D - -o /dev/null -H "$PASS" "$GATE/" | tr -d '\r' >"/tmp/$NAME"
grep -q "frame-ancestors 'self' https://nexus.test" "/tmp/$NAME" || fail "any page could show it"
! grep -qi '^x-nexus-' "/tmp/$NAME" || fail "the browser is told where VS Code is"
rm "/tmp/$NAME"
LINE=$(curl -s -o /dev/null -m 2 --http1.1 -w '%{http_code}' -H "$PASS" -H 'Connection: Upgrade' \
  -H 'Upgrade: websocket' "$GATE/" || true)
[ "$LINE" = 101 ] || fail "the two-way line does not open: $LINE"
[ "$(curl -s -o /dev/null -w '%{http_code}' -d ticket=1 "$GATE/enter?to=/")" = 303 ] || fail "nobody can enter"
echo "The gate takes each one to their own VS Code, and closes to the others."
