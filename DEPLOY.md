# Putting Paynote on the VPS

You need Docker with Compose, and a web server for HTTPS (Caddy or nginx). HTTPS is required: phones refuse offline mode, the camera and PIN hashing without it.

```
git clone -b pos https://github.com/Quantikz/paynote-store.git /opt/paynote
cd /opt/paynote
cp .env.example .env
sed -i "s/^DB_PASSWORD=.*/DB_PASSWORD=$(openssl rand -hex 24)/" .env
chmod 600 .env
docker compose up -d --build
curl http://127.0.0.1:8090/api/health      # {"ok":true,"app":"paynote"}
```

Database tables are created on the first start and updated on every later start.

Caddy (gets the certificate by itself):

```
paynote.site, www.paynote.site {
    reverse_proxy 127.0.0.1:8090
}
```

nginx, inside your HTTPS `server` block:

```
client_max_body_size 60m;
location / {
    proxy_pass http://127.0.0.1:8090;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto https;
}
```

Then point the DNS A records of `paynote.site` and `www.paynote.site` at the VPS. Keep the same address people use now (`www.paynote.site`): shops saved on a device belong to that exact address.

| Job | Command |
|---|---|
| Update | `git pull && docker compose up -d --build` |
| See problems | `docker compose logs -f app` |
| Owner lost the password and the recovery code | `docker compose exec app npm run reset-password -- owner@example.com` |
| Backups | `./backups`, one a day, kept 14 days. Copy them to another machine too. |
| Restore | `docker compose stop app && docker compose exec -T db pg_restore -U paynote -d paynote --clean --if-exists < backups/FILE.dump && docker compose start app` |
