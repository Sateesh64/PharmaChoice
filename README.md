# PharmaChoice

A website for ordering medicines online and getting them delivered. Customers, pharmacies, delivery riders and admins all use the same site, each with their own dashboard.

## 🔗 Live demo

**https://pharmachoice.onrender.com**

Open **Sign in** and choose a role: Customer, Pharmacy, Rider or Administrator. You don't need an account. The first visit can take about a minute, because the free server sleeps when nobody is using it.

![PharmaChoice on a computer and a phone](docs/images/cover.png)

## How it works

1. The customer sends a medicine list, with a prescription if one is needed.
2. A pharmacy checks it and sends a price.
3. The customer accepts the price and pays online.
4. A rider collects the order by scanning the pharmacy's QR code.
5. The customer gives the rider a code, and the order is delivered.

The demo uses sample medicines and test payments.

## Built with

- **Frontend:** React, TypeScript, Vite, Tailwind CSS
- **Backend:** Node.js, Express, TypeScript, Socket.IO
- **Database:** MySQL, Redis

## Run it on your computer

You need [Node.js 24](https://nodejs.org) and [Docker Desktop](https://www.docker.com/products/docker-desktop/), with Docker running.

```sh
git clone https://github.com/Sateesh64/PharmaChoice.git
cd PharmaChoice
npm install
npm run setup
npm run services:up
npm run db:migrate
npm run db:seed
npm run accounts:demo
npm run dev
```

Then open http://localhost:5173. The `accounts:demo` step shows the demo password once, so copy it.

## More details

- [Setup guide](docs/setup-guide.md)
- [API](docs/api.md)
- [Testing and security](docs/testing-and-security.md)
- [Deployment](docs/deployment.md)
