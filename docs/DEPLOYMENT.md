# Deployment

The files in `infrastructure/docker` have not been built or run yet. Try them on a test machine first.

## Docker Compose

```powershell
Copy-Item infrastructure/docker/.env.example infrastructure/docker/.env
```

Set `POSTGRES_PASSWORD`, `JWT_SECRET` and `WEB_ORIGIN`, then:

```powershell
docker compose -f infrastructure/docker/docker-compose.yml up -d --build
```

This starts PostgreSQL, applies migrations, then the API and an nginx that serves the web app on port 8080 and forwards `/api`, `/socket.io` and `/health`.

Create the first super admin (run once):

```powershell
docker compose -f infrastructure/docker/docker-compose.yml run --rm -e SUPER_ADMIN_EMAIL=you@example.com -e SUPER_ADMIN_PASSWORD=change-me-12-chars api node_modules/.bin/tsx scripts/create-super-admin.ts
```

## Before going live

- Put HTTPS in front (the refresh cookie is `Secure` in production). If another proxy sits before nginx, forward the client address so rate limits apply per visitor.
- Add an email provider; without it nobody can reset a password.
- Keep secrets outside the repository.
- Set up backups and test a restore.
- Watch `/health` with an uptime monitor.

## Backup and restore

```powershell
docker compose -f infrastructure/docker/docker-compose.yml exec db pg_dump -U messmate -Fc -f /tmp/messmate.dump messmate
```

```powershell
docker compose -f infrastructure/docker/docker-compose.yml cp db:/tmp/messmate.dump ./messmate.dump
```

Restore into an empty database with `pg_restore -U messmate -d messmate`. Keep copies off the server.

## Updating

Pull the new code and run the `up -d --build` command again; the `migrate` service applies new migrations before the API starts. Back up first.
