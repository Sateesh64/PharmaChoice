# The free public showcase

One container holds the website, the API, MySQL and Redis, with invented data inside. It fits the free plan of [Render](https://render.com/docs/free) (512 MB of memory, no payment card). It is for showing the project, never for real customers. For those, follow [deployment.md](deployment.md).

## Put it online

1. Push the project to a GitHub repository.
2. Sign in on Render with the same GitHub account.
3. Open `https://render.com/deploy?repo=https://github.com/YOUR-NAME/YOUR-REPOSITORY`. For a private repository, Render first asks for access to it.
4. Check that the plan says **Free**, and approve. Render reads `render.yaml`, so there is nothing to fill in. The first build takes several minutes.
5. The address is shown at the top of the service, such as `https://pharmachoice.onrender.com`.

After that, each push to GitHub puts the new version online by itself.

## What visitors see

- **Sign in** has one button for each role, without an account.
- Codes appear on the page, because no text or email is sent.
- The rider "rides" by itself, so nobody needs to be in Hyderabad.
- Without a second device for the camera, the rider can choose a screenshot of the pharmacy's code.
- To see two roles at the same time, open the second one in a private window.

## What to know

- After 15 minutes without visitors, Render lets the website sleep. The next visitor waits about a minute.
- **Each start begins with the same data.** Orders, accounts and files of visitors are gone after a sleep, a restart or a new version. To clean up at once, choose **Manual Deploy**, **Restart service** on Render.
- All visitors share the demo accounts, and their password is public. The API refuses to change the password, name or contacts of these accounts, to suspend them, or to change the papers of the demo pharmacies and riders. It also hides the network addresses of visitors.
- A visitor who is the administrator can still change settings and write announcements. That lasts until the next start.
- The API refuses to start as a showcase when a real text, email, push or payment service is connected.

## Try it on your computer

```sh
docker build -f deploy/showcase/Dockerfile -t pharmachoice-showcase .
docker run --rm -p 10000:10000 --memory 512m pharmachoice-showcase
```

Open http://localhost:10000 with Chrome or Firefox.

`SITE=https://your-address.onrender.com node showcase.check.mjs` in the folder `e2e` takes a whole order through the site with four browsers.

## Files

| File | Purpose |
|---|---|
| `render.yaml` | Tells Render what to build, on the free plan |
| `deploy/showcase/Dockerfile` | Builds the container |
| `deploy/showcase/prepare.sh` | Makes the database, demo accounts and four finished orders while the container is built |
| `deploy/showcase/start.sh` | Starts the four parts, and stops the container when one fails |
| `deploy/showcase/my.cnf`, `Caddyfile` | MySQL with little memory, and the web server |
| `backend/src/config/showcase.ts`, `backend/src/services/showcase.service.ts` | Rules that protect the shared accounts (`SHOWCASE_MODE=true`) |
| `backend/src/database/showcase.cli.ts` | Takes the invented orders through the API |
| `frontend/src/services/showcase.ts`, `ShowcaseBar.tsx`, `ShowcaseRoles.tsx` | The bar, the role buttons and the invented ride (`VITE_SHOWCASE=true`) |
