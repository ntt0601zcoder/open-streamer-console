/**
 * The server's example config (cmd/openstreamer/openstreamer.example.yaml),
 * shortened, with its templates section and its minter user turned on and
 * four streams, as GET /api/v1/config would serve it: masked, hashes shown.
 */
export const HASH_OPS = 'pbkdf2-sha256$600000$AAECAwQFBgcICQoLDA0ODw$5KhOTK8U508UE3VAmwEwDQoXn1tpQp28FGZ3rIs2g6I';
export const HASH_OTHER = 'pbkdf2-sha256$600000$EBESExQVFhcYGRobHB0eHw$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

export const EXAMPLE_CONFIG = `# An example config for openstreamer.
version: 1

# A change in this section is not applied while the server runs.
server:
  http:
    listen: ":8080"
  api:
    listen: "127.0.0.1:8081"
    cors:
      origins: [http://127.0.0.1:8090]
      headers: [Authorization, If-Match, If-None-Match, Content-Type]  # xxxxx
  log:
    level: info   # debug, info, warn, error

# The API's users.
users:
  - name: ops
    role: editor
    password: "${HASH_OPS}"
  - name: grafana
    role: viewer
    password: "${HASH_OTHER}"
  # A backend that hands play tokens to viewers, for these streams only.
  - name: minter
    role: token
    streams: [cam1, "lobby"]
    password: "${HASH_OTHER}"

sessions:
  token_secret: "xxxxx"

templates:
  - name: cams
    prefixes: [cams]
    publish_auth: true
    max_streams: 50
    inputs:
      - url: publish://
    outputs:
      hls: true
      dash: true
      play_auth: true
      srt_passphrase: "xxxxx"

streams:
  - name: cam1
    inputs:
      - url: rtsp://xxxxx@camera.example/stream1
    outputs:
      hls: true
  - name: studio
    inputs:
      - url: publish://
    outputs:
      hls: true
  - name: lobby
    template: cams
    outputs:
      hls: true
  - name: cam4
    inputs:
      - url: rtsp://camera.example/stream4
    outputs:
      rtmp: true
`;
