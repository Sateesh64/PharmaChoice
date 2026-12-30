# Putting PharmaChoice online

One server runs everything: the website, the API, MySQL and Redis. Docker starts them, and the web server (Caddy) gets the https certificate by itself. Only the web server can be reached from outside.

This setup was tried on 22 December 2026 on a local machine at `https://localhost`: a new installation, all 23 browser tests, a restart, a backup and putting it back. It has not run on a rented server yet, so the certificate of a real domain is the one step that is untested.

Only want to show the project for free? See [showcase.md](showcase.md).

## Where to host it

Prices are without tax, as listed in December 2026.

| Option | Price a month | Good | Not so good |
|---|---|---|---|
| **Amazon Lightsail, Mumbai, 2 GB** (recommended for a demonstration) | [$12](https://aws.amazon.com/lightsail/pricing) | In India, fixed price, two processors. The same account can hold the files in Amazon S3 later | You look after updates and backups yourself |
| DigitalOcean, Bangalore, 2 GB | [$12, or $18 with two processors](https://digitalocean.com/pricing/droplets) | In India, simple to use, daily backups for 30% more | The same, and one processor for the same price |
| Oracle Cloud Always Free | [Free: 2 processors, 12 GB](https://docs.oracle.com/en-us/iaas/Content/FreeTier/resourceref.htm) | No cost | Oracle may take back a server that is hardly used, which a portfolio site is. It has ARM processors, which were not tested |
| Railway | [From $5, about $10 or more in use](https://modelence.com/compare/railway-pricing) | No server to look after | Needs a different setup from the one here, and the price follows the use |

PharmaChoice used about 700 MB of memory when idle, so 2 GB is enough for a demonstration. Take 4 GB ($24 at both) when real customers use it, and think about a managed database then.

## Accounts you need

| Account | For | Needed |
|---|---|---|
| Amazon Web Services (or another host) | The server. Asks for a payment card | Yes |
| A domain, for example at [Namecheap](https://www.namecheap.com/domains/registration/cctld/in): `.in` for about $10 in the first year, then $12 | The address, and https | Yes |
| Google Cloud, with billing switched on | Real maps. [70,000 map views a month are free](https://developers.google.com/maps/billing-and-pricing/pricing-india?hl=en) for accounts in India | Optional |
| Firebase (belongs to Google Cloud) | Real push messages | Optional |
| Cashfree, sandbox | Test payments on Cashfree's own page | Optional |
| A mail service with SMTP | Real emails | Optional |
| An SMS service, with DLT registration | Real codes by text | Only for real customers |

Every optional part has a labelled test version until you connect it.

## Install it

1. **Make the server.** Choose Ubuntu 24.04 LTS and 2 GB of memory. Allow ports 22, 80 and 443 in the firewall of the host, and nothing else. On Lightsail, also attach a static IP address, so that it stays the same.
2. **Point the domain to it.** Add an `A` record with the server's IP address. Go on when `ping your-domain.example` shows that address.
3. **Install Docker** with the [official steps for Ubuntu](https://docs.docker.com/engine/install/ubuntu/). `docker compose version` must work afterwards.
4. **Copy the project to the server** and open its folder, for example from your computer:

   ```sh
   scp pharmachoice-phase-12.zip ubuntu@your-domain.example:
   ssh ubuntu@your-domain.example
   sudo apt-get install -y unzip && unzip pharmachoice-phase-12.zip && cd pharmachoice
   ```

5. **Make the settings.** This writes `deploy/.env` with new random secrets. Copy that file to a safe place.

   ```sh
   sh deploy/setup.sh your-domain.example
   ```

6. **Start everything.** The first time takes some minutes. It builds the website, starts MySQL, creates the tables and then starts the API.

   ```sh
   cd deploy
   docker compose up -d --build
   docker compose ps
   ```

   `api`, `mysql` and `redis` must be `healthy`, and `migrate` has ended with 0. Then open `https://your-domain.example/status`.

7. **Add the demo accounts.** The password is shown once.

   ```sh
   docker compose exec api node dist/database/accounts.cli.js demo
   ```

If Docker answers "permission denied", put `sudo` before the commands.

## Showing the demonstration

- Give the password only to people you invite. They all use the same accounts, and anyone who has the password can change it.
- Administrators need a code after the password. Texts are simulated, so read it in the log: `docker compose logs api | grep "code is"`. New visitors cannot register for the same reason.
- The demo pharmacies are open from 8 am to 10 pm, India time, and deliver only in Hyderabad. Change the hours under **Business** if you show it at night.
- To start again with an empty database, run these lines. **They delete every order and account.** The certificate stays, because only a few new ones are allowed each week.

  ```sh
  docker compose down
  docker volume rm pharmachoice-live_mysql-data pharmachoice-live_redis-data pharmachoice-live_files
  docker compose up -d
  docker compose exec api node dist/database/accounts.cli.js demo
  ```

## Look after it

All commands run in the `deploy` folder.

| Task | Command |
|---|---|
| See what happens | `docker compose logs -f api` |
| Check that it works | Open `/health`. It answers 503 when MySQL or Redis is down. A free uptime service can watch it for you |
| Change a setting | Edit `deploy/.env`, then `docker compose up -d --build`. Settings that start with `VITE_` become part of the website, so the build is needed |
| Back up | `sh backup.sh`. It keeps 14 days |
| Put a backup back | `sh restore.sh backups/2026-12-22-020000`. It asks before it replaces anything |
| Update MySQL, Redis and the web server | `docker compose pull mysql redis && docker compose build --pull && docker compose up -d` |

To back up every night at 2, add this line with `crontab -e`, and copy the folder to another place, such as Amazon S3:

```
0 2 * * * cd /home/ubuntu/pharmachoice/deploy && sh backup.sh >> backups/backup.log 2>&1
```

Keep `deploy/.env` with the backups, but not in the same place. Without `DATA_ENCRYPTION_KEY`, saved bank numbers cannot be read, and without `QR_SECRETS`, printed pharmacy codes stop working.

### Install a new version

1. Run `sh backup.sh`.
2. Copy the new files over the old ones. `deploy/.env` and `deploy/backups` are not part of a delivery, so they stay.
3. Run `docker compose up -d --build`.

New database changes run before the new API starts. If one fails, the API does not start, and `docker compose logs migrate` says why. There is no automatic way back for a database change: install the earlier version and put the backup back.

## Connect the real services

Set the values in `deploy/.env`, then run `docker compose up -d --build`.

| Service | Settings | How |
|---|---|---|
| Google Maps | `VITE_GOOGLE_MAPS_KEY` | [Setup guide, Connect Google Maps](setup-guide.md#connect-google-maps) |
| Cashfree sandbox | `PAYMENT_PROVIDER=cashfree` and the two keys | [Setup guide, Try real sandbox payments](setup-guide.md#try-real-sandbox-payments). The webhook address is `https://your-domain.example/webhooks/payments/cashfree` |
| Email | `EMAIL_PROVIDER=smtp` and `SMTP_*` | [Setup guide, Send real email](setup-guide.md#send-real-email) |
| Push messages | `PUSH_PROVIDER=fcm`, `FCM_*` and `VITE_FIREBASE_*` | [Setup guide, Send real push messages](setup-guide.md#send-real-push-messages) |
| Amazon S3 | `STORAGE_PROVIDER=s3`, `S3_*`, the two AWS keys and `VITE_FILE_ORIGIN` | [Setup guide, Connect Amazon S3](setup-guide.md#connect-amazon-s3). Allow `https://your-domain.example` in the bucket's CORS rules |

Files are not moved when you change to S3, so decide before people upload prescriptions.

## Before real customers

`DEMO_MODE=true` is only for a demonstration. With `false`, the API refuses to start until texts, email, payments, files and push messages are real. Still missing for that:

1. **A text message service.** Only the simulator exists. A provider needs one new file beside `backend/src/services/integrations/sms/mock.ts`, and an account of yours to test it. In India the business must first register for [DLT](https://developer.exotel.com/docs/sms-support/dlt-entity-registration). That needs business papers such as a GST certificate, costs about ₹5,900 plus tax, and takes one to two weeks.
2. **A Cashfree account for real payments,** with checked business papers, and advice about holding money for pharmacies.
3. **Real data.** Replace the invented medicines, fees and taxes. Create your administrator with `docker compose exec api node dist/database/accounts.cli.js admin`, and never create the demo accounts there.
4. **Checks by professionals:** a lawyer for selling medicines online and the privacy notice, a pharmacist for the prescription rules, and an independent security test.
