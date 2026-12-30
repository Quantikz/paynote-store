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

## Password emails

1. In Resend, open **Domains**, add `paynote.site` and copy the records it shows into the domain's DNS. Wait until it says verified. Keep click tracking off, so reset links are not rewritten.
2. Open **API Keys** and create one with **Sending access** only.
3. Put it in `.env` as `RESEND_API_KEY`, then run `docker compose up -d`.
4. `curl http://127.0.0.1:8090/api/health` now says `"email":true`. Use **Forgot password?** in the app to test it. If nothing arrives, `docker compose logs app` shows Resend's reason.

## Domain

Point the DNS A records of `paynote.site` and `www.paynote.site` at the VPS. Keep the same address people use now (`www.paynote.site`): shops saved on a device belong to that exact address.

| Job | Command |
|---|---|
| Update | `git pull && docker compose up -d --build` |
| See problems | `docker compose logs -f app` |
| Owner cannot open their email any more (check who is asking first) | `docker compose exec app npm run reset-password -- owner@example.com` |
| Backups | `./backups`, one a day, kept 14 days. Copy them to another machine too. |
| Restore | `docker compose stop app && docker compose exec -T db pg_restore -U paynote -d paynote --clean --if-exists < backups/FILE.dump && docker compose start app` |

## Admin page

It lists every shop, sends password reset links and blocks or unblocks a shop. It stays closed until you say who may open it.

1. Create a normal Paynote account with your own email and confirm it.
2. Add a DNS record: type `A`, name `admin`, value the server's IP address.
3. Add this to the Caddyfile, then reload Caddy. It makes the HTTPS certificate by itself.

   ```
   admin.paynote.site {
       reverse_proxy 127.0.0.1:8090
   }
   ```
4. Put these in `.env`, then run `docker compose up -d`:

   ```
   ADMIN_EMAIL=you@example.com
   ADMIN_URL=https://admin.paynote.site
   ```

Every login needs the account password and a code sent to that email. Several admins go in `ADMIN_EMAIL` with commas between them. Once `ADMIN_URL` is set, `/admin` on the main site sends you there and the admin API answers nowhere else.

## Subscriptions

Each shop pays monthly through Paystack. It stays off, and every shop free, until a Paystack key is set.

1. Put the key in `.env`, then run `docker compose up -d`. Start with the test key (`sk_test_`) and Paystack's test card, then change to the live one (`sk_live_`).

   ```
   PAYSTACK_SECRET_KEY=sk_live_...
   ```
2. `SUBSCRIPTION_PRICE` (5000) and `TRIAL_DAYS` (14) can be changed the same way.

No webhook is needed, so a Paystack account that already serves another site keeps its own webhook. Paynote asks Paystack about each payment itself. Shops that already exist get the full free days from the moment the key is first set. After the due date a shop can sell for 3 more days, then its till waits for payment. Nothing is deleted. In the admin page you can give a shop free days.
