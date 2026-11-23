# Docker development environment

An **optional** way to run Blueprint in a container. It is not required for local development or
ordinary use: `npm install` plus `blueprint serve` (or `npx @simonteague6/blueprint`) works without
Docker, and Docker is not an end-user distribution channel.

## Prerequisites

- Docker Engine or Docker Desktop with Compose v2 (`docker compose version`).
- No host Node.js installation is needed.

## Start

From the repository root:

```sh
docker compose up --build
```

This builds the backend and UI in a multi-stage image, starts the backend with
`blueprint serve --foreground`, and prints its logs in the foreground. Stop it with `Ctrl-C`
(`docker compose stop` also sends SIGTERM, which the backend handles cleanly).

Open <http://127.0.0.1:4321>. The container listens on `0.0.0.0` so Docker can forward the published
port, but Compose publishes only to `127.0.0.1` on the host: the app is never reachable from your
LAN. The CLI accepts `0.0.0.0` only as the container wildcard, warns when it binds that address, and
rejects every other non-loopback host. If port 4321 is taken, choose another host port:

```sh
BLUEPRINT_HOST_PORT=4322 docker compose up --build
```

The first build downloads the Node base image and npm packages, so it takes a few minutes. Later
starts are fast until the source changes; rebuild with the same command after editing code.

## Data

Everything persistent lives in the named volume `blueprint-data`, mounted at `/data` and passed to
the backend as `--data-dir /data`. The dataset is `/data/blueprint.db` (plus SQLite WAL/SHM files
while it runs). The container filesystem is disposable: `docker compose down` and image rebuilds do
not touch the volume.

To confirm the database is on the volume while the container runs:

```sh
docker compose exec blueprint ls -l /data
```

Compose prefixes the volume with the project name (for example `blueprint_blueprint-data`); find it
with `docker volume ls`.

## Stop and remove

```sh
docker compose stop       # graceful SIGTERM, keeps the data volume
docker compose down       # removes the container and network, keeps the data volume
docker compose down -v    # removes the container, network, and the data volume
```

`down -v` is the only command that deletes the dataset. Back up anything you want to keep first.

## Relationship to a local `blueprint serve --foreground`

Docker is a convenience wrapper around the same foreground mode:

```sh
node dist/cli.js serve --foreground --data-dir /data --host 0.0.0.0
```

`--foreground` keeps the backend attached to the terminal and responds to SIGTERM. `--host 0.0.0.0`
is needed only inside a container; without it the backend binds `127.0.0.1` and Docker could not
forward the published port. The CLI accepts that one wildcard value, warns when used, and rejects
other non-loopback hosts. Outside Docker, the default stays loopback-only.

The container runs the built UI and production dependencies; it does not use the Vite development
server. The Docker volume is its own dataset and is not shared with the host's normal data directory.

## Smoke test

The optional container test builds the image, starts it on a free loopback port, checks
`/api/status`, the SPA, and `blueprint.db` in the mounted volume, then verifies a clean SIGTERM
shutdown:

```sh
npm run test:docker
```

It requires Docker and is deliberately not part of `npm test`.
