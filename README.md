# PharmaChoice

A website for ordering medicines online and getting them delivered. Customers, pharmacies, delivery riders and admins all use the same site, each with their own dashboard.

## 🔗 Live demo

**https://pharmachoice.onrender.com**

Open **Sign in** and choose a role: Customer, Pharmacy, Rider or Administrator. You don't need an account. The first visit can take about a minute, because the free server sleeps when nobody is using it.

![PharmaChoice on a computer and a phone](docs/images/cover.png)

## Who uses it

| Role | What they do |
|---|---|
| **Customer** | Finds medicines, sends a request, approves the price, pays and follows the delivery |
| **Pharmacy** | Checks the prescription, sends the price, and packs the order |
| **Rider** | Collects paid orders and delivers them |
| **Administrator** | Approves pharmacies and riders, and manages orders, money and settings |

Everyone signs in on the same page and sees only their own dashboard.

## How an order works

1. **Customer** sends a medicine list, with a prescription if one is needed, to one pharmacy or to all nearby.
2. **Pharmacy** accepts the request. If several are asked, the first to accept gets it.
3. **Pharmacy** checks the prescription and sends a quotation with the price of each medicine.
4. **Customer** accepts the quotation and pays online.
5. **Pharmacy** packs the order and makes the bill.
6. **Rider** nearby accepts the delivery and goes to the pharmacy.
7. **Rider** scans the pharmacy's QR code and collects the package.
8. **Customer** follows the rider, and gives them a delivery code at the door.
9. **Rider** enters the code, and the order is delivered.
10. **Administrator** pays the pharmacy and the rider their share, and records it.

## Features

### Customer

- Search medicines by name or category
- Upload a prescription and save several addresses
- Choose one pharmacy, or ask all nearby pharmacies
- See the full price before paying, and accept or refuse each substitute
- Pay online, see past payments and follow refunds
- Follow the rider, and chat with the pharmacy and the rider
- Order again, cancel, rate an order or ask for help

![Customer: approve the price, pay, and see the confirmation](docs/images/role-customer.png)

### Pharmacy

- Register with a licence and documents, and start after approval
- Receive requests and accept or decline them within a time limit
- View the prescription and record the pharmacist's check
- Send quotations and suggest substitutes
- Manage stock, batches and expiry dates
- Pack orders, make bills and show the QR code to riders
- See payouts and sales reports

![Pharmacy: the dashboard and a quotation](docs/images/role-pharmacy.png)

### Rider

- Register with identity and vehicle documents, and start after approval
- Go online or offline
- Get delivery offers nearby, with the earning shown first
- Open directions in Google Maps
- Scan the pharmacy's QR code to collect the order
- Finish the delivery with the customer's code
- See earnings. Riders never pay for medicines themselves

![Rider: accept, collect and hand over an order](docs/images/role-rider.png)

### Administrator

- See the whole platform on one overview page
- Approve or suspend pharmacies and riders, and check their documents
- Manage customers, orders, deliveries and medicines
- Manage payments, refunds, payouts, fees and commission
- Answer complaints, hide unsuitable reviews and send announcements
- Make reports and download them for a spreadsheet
- Change settings, invite administrators and see a log of every change

![Administrator: reports](docs/images/role-admin.png)

### For everyone

- Pages update live, without reloading
- Notifications inside the website
- Works on phones, tablets and computers

## Security

- Each role can open only its own pages and data
- Passwords are stored safely, and sign-in codes expire after 5 minutes
- Prescriptions are private: only the customer and the pharmacy handling the order can open them
- An order counts as paid only after the payment is verified on the server
- Medicines that need a prescription cannot be ordered without one

## About the demo

The medicines and pharmacies are samples, and payments, texts and emails run in test mode. Google Maps, Cashfree, Firebase, Amazon S3 and email can be connected with your own keys.

## Built with

- **Frontend:** React, TypeScript, Vite, Tailwind CSS, TanStack Query
- **Backend:** Node.js, Express, TypeScript, Socket.IO, BullMQ
- **Database:** MySQL, Redis
- **Testing and hosting:** Vitest, Playwright, Docker, Render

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
- [Case study](docs/portfolio.md)
- [API](docs/api.md)
- [Testing and security](docs/testing-and-security.md)
- [Deployment](docs/deployment.md)
