# PharmaChoice, a case study

A website for ordering medicines in India. Customers, pharmacies, delivery riders and administrators each get their own dashboard on one site, with one sign-in.

> A portfolio project. Medicines, pharmacies and payments are invented, and simulated services are labelled on the screen.

| Customer: the quotation | Customer: the delivery | Rider |
|---|---|---|
| <img src="images/customer-quotation.png" alt="A quotation with the price, the fees and the total" width="240"> | <img src="images/customer-tracking.png" alt="The delivery code and the distance of the rider" width="240"> | <img src="images/rider-delivery.png" alt="The next step of a delivery, and what the rider earns" width="240"> |

**Pharmacy: a request that it holds alone for 15 minutes**

<img src="images/pharmacy-quotation.png" alt="A request with the medicine, the stock and the quotation" width="720">

**Administrator: the overview**

<img src="images/admin-overview.png" alt="Numbers of customers, orders and money, and a chart of requests" width="720">

## The problem

A customer does not know which pharmacy nearby has a medicine, and what it costs today. A pharmacy must check the prescription before it sells. A rider should not pay for goods with their own money. So an order is not a simple shopping cart: it is a request, a quotation, a payment and a handover, between people who do not know each other.

## How an order works

```mermaid
flowchart LR
  A[Customer sends a request] --> B{One pharmacy or nearby?}
  B -->|One| C[That pharmacy is asked]
  B -->|Nearby| D[Everyone within 3, then 5, then 8 km is asked]
  D --> E[The first to accept holds it alone]
  C --> F[Quotation]
  E --> F
  F -->|Rejected or too late| D
  F -->|Accepted| G[Online payment, confirmed by a signed message]
  G --> H[The nearest rider who accepts gets the order]
  H --> I[Rider scans the pharmacy's QR code]
  I --> J[Customer gives the delivery code]
```

## What was difficult

- **Two pharmacies press "Accept" at the same moment.** The database decides, with a locked row and a unique index, so one wins even with several servers. A test lets many pharmacies accept together.
- **Money must be right when messages are not.** A payment message can arrive twice, late, or while the customer cancels. Only a signed message or a check with the gateway makes an order paid. Tests repeat these cases.
- **Nothing private on the live connection.** Pages hear only that something changed, and ask the API again with their own rights. The API works out who may hear each message at that moment.
- **Prescriptions are health data.** Only the customer and the pharmacy that holds the request can open them, each opening is logged, and administrators see only how many there are.
- **Honest simulation.** Payment, texts and push messages have one interface with a labelled simulator. In production the API refuses to start with a simulator, unless it is marked as a demonstration.

## Built with

```mermaid
flowchart TB
  W[React website, one build for four roles] -->|REST and Socket.IO| P[Caddy web server, https]
  P --> API[Node.js API: Express and TypeScript]
  API --> M[(MySQL 8)]
  API --> R[(Redis: limits, positions, job queue)]
  API --> X[Payment, files, email, push, texts: each behind an interface]
```

React 19, Vite, TypeScript, Tailwind CSS, TanStack Query, React Hook Form, Zod, Node.js, Express 5, Socket.IO, MySQL 8, Redis, BullMQ, Docker, Vitest and Playwright.

## In numbers

- 192 documented API endpoints, each tested with every wrong role and with another person's data
- 463 automated tests, 23 of them in a real browser
- Every page checked on four screen sizes, from a small phone to a laptop, with automatic accessibility checks

## What is not real

No real medicines, money, texts or push messages. Google Maps, Firebase, Amazon S3, a mail service and Cashfree are prepared, but were not tried with real keys. A real text message service still has to be added. See [Before real customers](deployment.md#before-real-customers).

## Make it yours

| Change | Where |
|---|---|
| Colours and fonts | `frontend/src/theme/theme.css` |
| Name and icons | `frontend/index.html`, `frontend/public/`, and the texts with "PharmaChoice" |
| Fees, commission, distances and waiting times | On the website, as an administrator, under **Fees** and **Settings** |
| Another payment, SMS, email or file service | One new file in `backend/src/services/integrations/` |
| City | The table `service_areas`, and the pharmacies that register |

Start with the [setup guide](setup-guide.md) to run it, [the API](api.md), [testing and security](testing-and-security.md) and [how to put it online](deployment.md).
