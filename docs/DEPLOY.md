# Deploying Platinum

What production needs that the code cannot set by itself. Each step here is done by hand by a founder, in the Vercel or Supabase dashboard. Nothing in this file is a secret: values live only in those dashboards.

## Authentication settings

(see 3.2)

## Monitoring

### Health

`GET /api/health` needs no sign-in. It answers:

```json
{ "ok": true, "database": true, "settings": { "database": true, "ai": true, "google": true, "email": true, "text": false }, "commit": "abc1234" }
```

- `database` is whether the server reached the database just now, read with the public key under row level security, so it sees no row. Two seconds at most.
- `settings` says, by group, whether each part is configured. It never names a setting and never shows a value.
- `commit` is the deployed commit's first seven characters, or `null`.
- The status is 200 when the database answered and 503 when it did not. One address may ask 60 times in five minutes.

To watch it, point any uptime checker (Better Stack, UptimeRobot, a Vercel cron that alerts, or a simple scheduled `curl -f`) at `https://<your domain>/api/health` once a minute, and alert on anything but a 200. `curl -f` fails on a 503, so a plain shell check is enough:

```sh
curl -fsS https://<your domain>/api/health > /dev/null || echo "Platinum is not answering"
```

### Logs and errors

Platinum sends no data to an error-tracking service. Every server function writes one line per failure to the platform's own logs, with the route, and the request id (sent back to the browser as `x-request-id`). To keep logs longer than Vercel's default or to be alerted on errors, choose one, by hand:

- **Vercel Log Drains** (Project → Settings → Log Drains, on a plan that has them): send function logs to a log service you already use. Choose "Functions" as the source. Check the service's own data terms first, and what the lines hold at the time you turn it on.
- **An error tracker** (Sentry or similar) would need its SDK in the server and the browser, which is a new dependency. That is a decision for the founders, not done here.

Either way, the request id ties a failed request to the server's line.
