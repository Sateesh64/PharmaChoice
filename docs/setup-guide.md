# PharmaChoice setup guide

A medicine ordering and delivery platform: one website with customer, pharmacy, rider and admin dashboards, one API and one MySQL database.

**Built so far:** project setup (Phase 2), accounts (Phase 3), the customer module (Phase 4), the pharmacy module (Phase 5), the reservation engine (Phase 6), the payment module (Phase 7), the rider module (Phase 8), the administrator module (Phase 9), the live features (Phase 10), tests and security (Phase 11), and deployment and documentation (Phase 12). A pharmacy registers with its licence and documents, and an administrator approves it. It keeps its stock, accepts or declines requests, checks prescriptions and sends quotations. The customer answers a quotation, and approves or refuses each substitute. A request to nearby pharmacies goes to every open one within 3 km, then 5 and 8 km, and the first to accept holds it alone. After accepting the quotation, the customer pays online. The pharmacy then packs the order and makes the bill. Cancelled orders are refunded, and an administrator handles refunds, payouts, fees and commission. A rider registers with documents, goes online, and is offered paid orders nearby. The rider scans the pharmacy's QR code, collects the package, and finishes the delivery with the customer's code. The customer follows the rider on the way. Administrators see every order, manage customers, medicines, complaints, reviews and settings, and make reports. Customers rate their orders, and everyone can send a complaint. Every page shows changes at once. People have an inbox, can get messages on their device, and the customer can write to the pharmacy and the rider. Every endpoint on the API page works. A free demo is live at https://pharmachoice.onrender.com.

| Read | For |
|---|---|
| This page | Running it on your computer, and trying each part |
| [README](../README.md) | A short overview with the live link |
| [Deployment](deployment.md) | Hosting options, installing it on a server, backups and updates |
| [API](api.md) | Every endpoint with its role, input, reply and errors |
| [Testing and security](testing-and-security.md) | What is protected, and how it is tested |
| [Case study](portfolio.md) | A short presentation for your portfolio, with pictures |

**Not real yet:**

| Part | Now |
|---|---|
| Texts | Simulated. Nothing is sent, and each code is written in the API log |
| Emails | Simulated in the same way. A real mail service is ready to switch on, and was tested with a stand-in |
| Prescription storage | A private folder on your computer, `backend/storage`. Amazon S3 is ready to switch on |
| Map | A labelled test version with a few demo places. Google Maps starts when you add a key |
| Messages on a device | Test mode: they appear only while the website is open in a tab behind another one, and say `[Test]`. Firebase is ready to switch on, and has not been tried with a real project. Live updates, the inbox and chat are real |
| Payment | A simulator, labelled TEST MODE. No money moves. The Cashfree sandbox is ready to switch on, and has not been tried with real keys |
| Payouts to pharmacies and riders | Recorded only. An administrator makes the transfer at the bank and enters its reference |
| Following the rider | Works with the real position of the rider's phone. Without a Google Maps key it is shown in words, and the arrival time is a rough estimate |
| Rider's position | Sent only while the rider's page is open and the screen is on. A browser cannot do it in the background, but an app could |
| Medicines and pharmacies | Demo data. Do not use it for real treatment |

## Start it on your computer

You need [Node.js 24 LTS](https://nodejs.org) (22.12 or later also works) and [Docker Desktop](https://www.docker.com/products/docker-desktop/).

1. Install the packages.

   ```sh
   npm install
   ```

2. Create the settings files. This fills in random passwords and secrets for your computer.

   ```sh
   npm run setup
   ```

3. Start MySQL and Redis, then create the tables and the demo data.

   ```sh
   npm run services:up
   npm run db:migrate
   npm run db:seed
   ```

4. Create the demo accounts: a customer, three pharmacies, two riders and two administrators. The password is shown once, so copy it.

   ```sh
   npm run accounts:demo
   ```

5. Start the API and the website together.

   ```sh
   npm run dev
   ```

| Open | What you see |
|---|---|
| http://localhost:5173 | The website. System status is at `/status` |
| http://localhost:4000/health | The health check |
| http://localhost:4000/docs | The API reference (Swagger) |

**Moving from an earlier version:** copy your three `.env` files into the new folder, then run:

```sh
npm install
npm run setup
npm run db:migrate
npm run db:seed
npm run accounts:demo
```

Setup adds the new settings and leaves yours as they are. The last command adds the demo pharmacies, fills their empty stock, and does not change accounts you already have. Phase 12 changes nothing for your computer. Phase 11 added no migration, and two settings with safe defaults. Phase 10 added one migration and settings for email and push messages, all switched to test mode. Phase 9 added one migration and two settings, which `db:seed` adds without changing yours. Phase 8 added the setting `QR_SECRETS` and the demo account `rider2@example.com`. Pharmacies that were approved earlier get their QR code when they open **Rider code**. If you already had demo accounts, the new one gets its own password, which is shown once.

## Try signing in

1. Open http://localhost:5173 and create an account with any 10-digit mobile number that starts with 6 to 9.
2. Find the code in the window where `npm run dev` is running. The line starts with `TEST MODE`.
3. Sign in as `customer@example.com`, then open `/admin/dashboard`. The website refuses, and so does the API.
4. Sign in as `admin@example.com`. After the password, an administrator also needs a code.

`npm run accounts:admin` creates the first real administrator. Later ones are invited under **Administrators**. Nobody can register as one.

## Try the customer module

1. Sign in as `customer@example.com`, or create an account.
2. Search for `demofen` and add it. Search for `glucodem`, which needs a prescription, and add that too.
3. Open **List**. Add an address and choose one of the demo places. Your own location works only if you are in Hyderabad.
4. Add any JPG, PNG or PDF as the prescription. Do not use a real one while testing.
5. Choose a pharmacy, or nearby pharmacies, and send the request.
6. Open **Orders** to see it, view the prescription, order again, or cancel.
7. Open **Account** to confirm your email. The code is in the API log.

## Try the pharmacy module

Use two browsers, or one normal and one private window. Do not use real licences or prescriptions while testing.

**Answer a request**

1. As `customer@example.com`, send a request with `demofen` and `glucodem` to **Ameerpet Demo Chemists**. Allow substitutes.
2. As `pharmacy@example.com`, open **Requests** and then the request. The customer's name is hidden until you press **Accept and check it**.
3. View the prescription and record the check. Without it, the quotation cannot be sent.
4. Fill in the quotation. Offer Paracalm as a substitute for Demofen. Save it to see the total, then send it.
5. As the customer, open the order. Take or leave the substitute, and the total changes. Then accept or reject.

**Register a pharmacy**

1. Create an account as a pharmacy. Open **Business**, save the details, add each document that is marked as needed, and send it for approval.
2. As `admin@example.com`, open **Pharmacies**. View and approve each document, then approve the pharmacy.
3. Back in the pharmacy, press **Take new requests** on the home page, and add medicines under **Stock**.

## How quotations are protected

- Only one pharmacy can hold a request. A lock and a unique index in the database decide, also when several press at the same moment.
- Only the pharmacy that holds the request can open its prescription and send a quotation. When it gives the request back or runs out of time, it loses that access.
- The name of a requested medicine comes from the request. Another medicine is possible only as a substitute with the same contents, strength and form, if the customer allowed it, and never for a medicine that needs a prescription. The customer decides about each one.
- A medicine that needs a prescription is quoted only after a pharmacist has checked every prescription and approved one. The name and registration number are recorded.
- A price above the MRP is refused. Fees, tax and totals are worked out on the server with whole paise.
- The customer accepts the exact total on the screen. If the pharmacy changed it a moment before, the answer is refused and the new total is shown.
- A sent quotation is never edited. A change makes a new version, twice at most, and the old ones are kept.
- Time limits are checked whenever someone opens or answers a request, and every 15 seconds by the background worker. An administrator changes the limits under **Settings**.
- A change of licence, address or documents needs a new approval. Suspending a pharmacy stops it at once.
- Stock is a help for the pharmacist. A quotation does not reduce it. The payment does.

## Try the nearby search

Use two browsers and one private window. The demo pharmacies `pharmacy@example.com`, `pharmacy2@example.com` and `pharmacy3@example.com` have the same password as the other demo accounts. If you created the demo accounts with an earlier version, choose **Forgot password** once for the last two. The code is in the API log.

1. As the customer, send a request to **Nearby pharmacies** with an address in Banjara Hills. The page says how many pharmacies have it.
2. Sign in as two of the pharmacies and open the request in both. Press **Accept and check it** in both. One gets it, and the other reads that it was too late.
3. In the first one, press **I cannot supply this order**. The customer reads the reason, and the request is back in the inbox of the other pharmacy.
4. To see the search go further, do nothing for 5 minutes. For a faster test, sign in as the administrator and set **Wait before looking further** to 1 minute under **Settings**.

Only pharmacies that are open now are asked. New demo pharmacies are open all day. Those from an earlier version are open from 08:00 to 22:00, which you can change under **Business**.

## Try payments

Use one browser for the customer, one for the pharmacy, and a private window for the administrator.

1. As the customer, accept a quotation and press **Pay**. The simulated payment page opens.
2. Choose **Let the payment fail**. You return to PharmaChoice and can try again. Then choose **Pay successfully**.
3. **Pay, but lose the message to PharmaChoice** shows that a payment is still found when the gateway's message never arrives.
4. As `pharmacy@example.com`, open the order under **Requests**, **Paid**. Start preparing, check the batches, make the bill, and press **Packed and ready**. The customer can now open the bill too.
5. Cancel another paid order as the customer, or press **I cannot supply this order** as the pharmacy. The refund arrives within about a minute, under **Account**, **Payments and refunds**.
6. As the pharmacy, open **Payouts** and add a bank account. Use invented numbers.
7. As `admin@example.com`, open **Payments** and ask for a refund of a part. Approving it needs the second administrator, `admin2@example.com`.
8. Under **Fees**, change the delivery fees or the commission. Under **Pharmacies**, one pharmacy can get its own commission.

A pharmacy can be paid only some days after the delivery, so it appears under **Payouts**, **To pay** later. A rider appears there at once. For a real second administrator, use **Administrators**, **Invite an administrator**.

## How payments are protected

- The amount comes from the accepted quotation on the server. The browser never sends it.
- Coming back from the payment page proves nothing. An order becomes paid only through a signed message from the gateway, or when the API asks the gateway itself.
- The signature is checked on the raw message. A false one gets the answer 401 and changes nothing.
- Every message and every transaction number is stored once, with a unique index in the database. The same message sent ten times has the effect of one.
- One order has one open payment. Every attempt is recorded with the gateway's reference. Card and account details are never stored.
- If the amount or currency is different, the order does not become paid. The problem is written in the log and kept with the message.
- If money arrives after the order was closed, all of it is returned automatically.
- A background job asks the gateway about payments without news, so nothing depends on one message arriving.
- A cancelled order is refunded in full without a decision. For any other refund, nobody can approve their own request. Every step is kept with the time and the person.
- Bills are numbered without gaps for each pharmacy and financial year, and cannot be changed.
- What a pharmacy earns is recorded at the payment, with the commission of that moment. A later refund that the pharmacy must bear is taken from its next payout.
- Bank account numbers are stored encrypted. Only administrators see them in full, and every look is recorded.
- Fees, taxes, commission and the holding time are in the database. New values never change old orders.

## Try a delivery

You need a camera and location for this. A browser gives them only to `localhost` or to an https address, so a phone needs an https address for the website, and a laptop with a camera works directly.

1. As `rider@example.com`, press **Go online** and allow the location. The rider must be near the pharmacy. The demo pharmacies are in Hyderabad, so set the position in Chrome: press F12, open the menu with three dots, **More tools**, **Sensors**, choose **Other**, and enter `17.4376` and `78.4484` for Ameerpet Demo Chemists.
2. As the customer, order from **Ameerpet Demo Chemists** and pay. Within a few seconds the rider sees the offer, the earning and the area. The address stays hidden.
3. Accept it, press **Start riding**, then **I am at the pharmacy**.
4. As the pharmacy, pack the order. Open **Rider code** and print the code, or show it on another screen. The rider presses **Scan the code**.
5. As the pharmacy, compare the photo and press **I gave the package**. The rider confirms it and starts riding. The customer now sees the rider and a delivery code.
6. The rider enters the customer's code. A wrong one is refused, and after 5 wrong ones only an administrator can finish the delivery.
7. As `admin@example.com`, open **Payouts** to pay the rider, and **Deliveries** to see the orders without a rider and every scanned code.

**No camera?** As the administrator, open **Deliveries**, **With a rider**, and press **Confirm the pharmacy**. It asks for a reason and is recorded.

**Register a rider:** create an account as a rider, fill in **Papers**, add each document that is needed (invented ones while testing) and send it. The administrator checks it under **Riders**. Only a rider who registered this way has a photo that the pharmacy can compare.

## How deliveries work

- The search for a rider starts only when the payment is verified. Three riders within 2 km are asked for 30 seconds, then within 4 and 7 km. The best are chosen by distance, rating, how often they accept, and how long they have waited.
- The first to accept gets the order. A lock and a unique index in MySQL decide. A test lets 12 riders accept at the same moment.
- If nobody accepts, the administrator sees the order in red and can choose a rider. The search goes on meanwhile.
- The rider can give up an order until the package is handed over. Then another rider is looked for.
- When a delivery fails, the rider brings the package back and the pharmacy confirms it. The customer can ask for a refund. The stock is not changed, because the pharmacist must decide if the medicines can be sold again.
- The rider earns a part of the delivery fee, 80% in the demo data. You can change it under **Fees**. For a failed delivery the rider gets all of it, or less if you change **Pay for a failed delivery** under **Settings**.
- A customer can cancel a paid order until a rider accepts it. Under **Settings** you can move this to the rider's arrival at the pharmacy, or to the handover. After that, only an administrator can cancel.
- Distances, times and the way riders are chosen are under **Settings**. Other limits are in `backend/src/config/riderPolicy.ts`.

## How deliveries are protected

- The QR code contains a random number and a signature. It says nothing about the pharmacy or an order.
- The API checks every scan: signature, expiry date, pharmacy, rider, payment, status and distance. The website decides nothing. Every scan is recorded, also a refused one.
- A code works for 180 days. The pharmacy or an administrator can replace it, and the old one stops at once.
- The package is collected only after the scan and the pharmacy's own confirmation.
- The delivery code is stored encrypted. Only the customer can see it.
- A rider never sees the medicines or a prescription, and sees the customer's name, address and number only while carrying the package. The customer sees the rider's first name and vehicle, and the number only on the way.
- Positions are taken only while the rider is online. A history is kept only during a delivery and is deleted after 30 days. Impossible jumps are refused.
- A person can still falsify the position of a phone. The scan at the counter and the customer's code are what counts.
- Documents are private. Of licence and identity numbers, only the last 4 characters are saved.

## Try live updates and chat

Use two or more browsers, or private windows, so that each person has their own sign-in. Do not reload a page.

1. Open **Requests** as `pharmacy@example.com`. As `customer@example.com`, send a request for `demofen` to nearby pharmacies. It appears at the pharmacy within a second or two.
2. Accept it. The customer sees it at once, and the bell in the header counts one more notification.
3. As the customer, open the order and press **Message the pharmacy**. Write something or add a photo. The pharmacy reads it at once, and the customer sees "read".
4. Go on until a rider has the order. The customer then sees the rider move, and can press **Message your rider**.
5. Open **Notifications** with the bell and turn on **Messages on this device**. Then open another tab in front, and let the pharmacy or the rider do the next step. A message marked `[Test]` appears.
6. As `admin@example.com`, open **Announcements** and write to all riders.
7. Sign in as the customer in another browser, and there sign out the first one under **Account**. The first one closes at once.

## How live updates work

- A change and the note about it are saved together in MySQL. If the API stops in between, nothing is lost or sent twice: the notes that wait are handled after the start.
- An open page only learns that something is new, such as "this order changed". It then asks the API, which checks every right again.
- Without a live connection, the pages look for changes every 5 to 30 seconds, as before. After it returns, they load what they missed.
- Several API servers share the messages through Redis.
- Pages of a rider must stay open and visible to send the position. That did not change.
- Notifications are kept for 90 days. The limits are in `backend/src/config/notificationPolicy.ts`.

## How live updates and messages are protected

- The live connection needs the same sign-in as the API, and only from your own website. It ends when the sign-in is closed, the account is suspended, or after 15 minutes at most. The page then opens it again with a new token.
- Browsers can only listen. The server decides who hears each message, from who holds the order at that moment. There are no rooms that somebody could join.
- The customer sees the rider's position during the delivery, and the pharmacy only until the package is collected.
- Notifications, push messages and their emails never name a medicine, a delivery code or a reason that somebody typed.
- Only the customer and the pharmacy or rider that holds the order can read their chat. A new pharmacy or rider does not see what was written before. Administrators cannot open chats.
- After the order ends, the chat can be read but not used. Chat photos are private files, like prescriptions.
- A push message belongs to a sign-in and stops when it ends.

## Try the administrator pages

Sign in as `admin@example.com`. The code is in the API log.

1. **Overview** shows what waits for a decision, and the numbers of the last 30 days.
2. **Orders** finds any order by its number, a name or a mobile number. One order shows its pharmacies, quotations, payments, riders and every step. **Take it back** frees an order from a pharmacy that does not answer.
3. **Settings** changes times, distances and limits, and asks for a reason. Try **Pay for a failed delivery** and **A customer can cancel a paid order**.
4. As the customer, open a delivered order. Rate it, and press **Get help**. Add a photo and send it.
5. As the administrator, open **Complaints**. Give it to somebody, write a note that only administrators see, answer, and resolve it. The customer reads the answer under **Account**, **Help**, and can answer for 7 days.
6. **Reviews** hides a review that names a person or is not true. It then no longer counts in the average.
7. **Medicines** adds a medicine with a picture, and has the categories in a second tab.
8. **Reports** shows orders, money, pharmacies, riders and refunds by day, week or month, and saves them for a spreadsheet. A pharmacy has its own **Reports**.
9. **Administrators** invites a colleague. The link is in the API log, works once and for 48 hours.
10. **Customers** suspends an account, which signs it out at once. **Log** shows who did all this.

## How administration is protected

- Every administrator route checks the role in one place, before anything else. Tests ask the pages for reading as other roles and are refused.
- Every change is written in the log with the person, the time, the old and new value and the reason. The website and the API cannot change or delete an entry.
- Opening one customer or one order is recorded too, and so is downloading a report.
- Administrators cannot open prescriptions. They only see how many there are.
- Nobody can suspend their own account. A pharmacy or rider is suspended under **Pharmacies** or **Riders** first, so that their orders go to others.
- Inviting an administrator needs the password. The link in the email is signed, works once and is not stored.
- Each setting has limits. A value outside them is refused, also when it comes straight to the API.
- Schedule H and H1 medicines always need a prescription, and Schedule X and narcotics can never be ordered. An administrator cannot switch this off.
- A review is possible only for a delivered order, once and within 30 days. It is shown without a name, and only administrators read what is written about a rider.
- The person who complains sees the answers of "PharmaChoice", not the name of the administrator, and never the internal notes.
- In a report, text that a spreadsheet could take for a formula is made harmless.

**How the platform's revenue is counted:** commission, delivery and platform fees, less what riders earn and the refunds that the platform bears, without tax. It counts an order on the day it was delivered or returned. Reports say so when they include test payments. They help you to run the business and do not replace the books of an accountant.

## Try real sandbox payments

A sandbox works like the real gateway, with test cards and without money. Nobody has run this part against Cashfree yet: it was tested with a stand-in that follows their documentation. So test it before you rely on it.

1. Create a free account at [cashfree.com](https://www.cashfree.com). The sandbox needs no business documents.
2. In the Merchant Dashboard choose **Switch to Test**. A yellow bar appears. Then open **Developers**, **API Keys**, and create a key.
3. In `backend/.env`, set these lines and start the API again. Never put the secret key in the website, in Git or in a chat.

   ```sh
   PAYMENT_PROVIDER=cashfree
   CASHFREE_MODE=sandbox
   CASHFREE_APP_ID=your App ID
   CASHFREE_SECRET_KEY=your Secret Key
   ```

4. Pay for an order. Test UPI addresses are `testsuccess@gocash` and `testfailure@gocash`. The [Cashfree test data](https://www.cashfree.com/docs/payments/online/resources/sandbox-environment) also lists test cards.

This works on `localhost`, because the API asks Cashfree when you return to the website. To test signed messages too, Cashfree must reach your API through a public https address:

1. Set `PUBLIC_API_ORIGIN` to that address.
2. In the dashboard, under **Payment Gateway**, **Developers**, **Webhooks**, add `https://your-address/webhooks/payments/cashfree` in Test mode, with the events for successful, failed and dropped payments and for refunds.

Payments made with the simulator stay test payments. Finish or cancel them before you switch, because each payment can be checked only by the gateway that made it.

Real money needs more than this: an approved Cashfree account, a public https website, `CASHFREE_MODE=production`, and advice from an accountant about invoices, GST and holding money for pharmacies.

## How the nearby search works

- Asked are pharmacies that are approved, with a valid licence, open now, taking requests, in the customer's district and without too many unanswered requests. Those within 3 km come first. After 5 minutes the next distance is added.
- If everyone who was asked declines, the search goes further at once.
- The first to accept wins. The row of the request is locked in MySQL, and a unique index refuses a second reservation. A test lets 8 pharmacies press twice at the same moment, five times over.
- When the pharmacy gives the request back, runs out of time, or the customer rejects its quotation, the reservation closes with its reason and the others are asked again. Nothing is deleted.
- A pharmacy that said no is not asked again in the same search. One that ran out of time is asked again only when nobody else is left.
- After 5 reservations without an order, or when nobody is left, the customer decides: ask again, choose a pharmacy or cancel. The same happens when an accepted quotation is not paid in time.
- All distances, times and maximums are under **Settings**.
- The background worker uses BullMQ and Redis. MySQL alone decides what is still to do, so nothing is lost if Redis is emptied or the worker stops. It also deletes uploads that were never used after 48 hours, and old codes and sign-ins.

## How requests are protected

- Names, strengths and prescription rules come from the catalogue on the server. Changing them in the browser has no effect.
- A medicine that needs a prescription cannot be sent without one. Medicines that may not be sold online are refused, also when someone types the name.
- A prescription is used for one request only. Its type is checked from the file itself, not from its name.
- Files are private. A viewing link works for 2 minutes, and each opening of a prescription is recorded.
- Pressing **Send** twice creates one request.
- Request numbers are random, and an item that belongs to someone else is reported as not found.
- Only approved pharmacies with a valid licence, in the customer's district and within the search distance, can be chosen. The distances are under **Settings**.
- Closing an account removes the name, contacts and addresses. Orders already sent are kept, because pharmacies must keep those records.

## Send real email

Any mail service with SMTP works. In `backend/.env`, set these lines with the values of your service and start the API again:

```sh
EMAIL_PROVIDER=smtp
SMTP_HOST=smtp.your-service.example
SMTP_PORT=587
SMTP_USER=your user name
SMTP_PASSWORD=your password
EMAIL_FROM=PharmaChoice <no-reply@your-domain.example>
```

For port 465 also set `SMTP_SECURE=true`. The connection must be encrypted, or nothing is sent. Use a sender address that your service allows, and set up SPF and DKIM for your domain as the service describes, so that emails do not end up as spam. This was tested with a stand-in mail server, not with a real service.

## Send real push messages

They use Firebase Cloud Messaging, which is free. Nobody has run this part against a real project yet, so test it before you rely on it.

1. Create a project in the [Firebase console](https://console.firebase.google.com) and add a web app under **Project settings**, **General**.
2. In `frontend/.env`, set `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_SENDER_ID` and `VITE_FIREBASE_APP_ID` from the page of that app. These are not secret.
3. Under **Cloud Messaging**, **Web Push certificates**, generate a key pair. Put it in `VITE_FIREBASE_VAPID_KEY`.
4. Under **Service accounts**, generate a new private key. From the downloaded file, set `FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL` and `FCM_PRIVATE_KEY` in `backend/.env`, and `PUSH_PROVIDER=fcm`. This key is secret: keep it out of the website, Git and chats, and delete the file.
5. Start both again, sign in, and turn on **Messages on this device** under the bell.

Browsers allow push messages only on `https` addresses and on `localhost`. On an iPhone or iPad, a person first has to add the website to the Home Screen. The website explains this.

Firebase describes the steps for [web apps](https://firebase.google.com/docs/cloud-messaging/web/get-started).

## Connect Amazon S3

1. Create a private bucket with all public access blocked.
2. Allow the website to upload, in the bucket's CORS settings: origin = your website address, method = `PUT`, header = `content-type`.
3. In `backend/.env`, set `STORAGE_PROVIDER=s3`, `S3_BUCKET` and `S3_REGION`. Set `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` too, unless the server has its own AWS role. It needs to read, write and delete objects in this bucket only.
4. Add a lifecycle rule that deletes objects under `uploads/` after 1 day. These are uploads nobody finished.

This was tested with a local stand-in for S3, not with Amazon itself.

## Connect Google Maps

Create a key for the Maps JavaScript API, allow it only on your website address, and set `VITE_GOOGLE_MAPS_KEY` in `frontend/.env`. This part has not been tested with a real key.

## How accounts are protected

- Passwords are stored as bcrypt hashes. Codes, refresh tokens and reset tokens are never stored in readable form.
- A code lasts 5 minutes and allows 5 attempts. Five wrong passwords lock password sign-in for 15 minutes.
- The access token lasts 15 minutes and stays in the page's memory. The refresh token is in a cookie that scripts cannot read, and it changes on every use. If an old one is used again, that session is closed.
- Every API request checks the account, its role and its session in the database, so a suspension or sign-out works at once.
- Limits and times are in `backend/src/config/authPolicy.ts`.
- Each person can make 300 requests a minute, and everybody behind one address 3,000 together.
- In production the API refuses to start with simulated texts, emails, push messages or file storage, unless `DEMO_MODE=true`.
- Registration confirms the mobile number. The email is confirmed on the Account page, and receives codes only after that.
- Replacing a confirmed contact needs the password. The old contact is told, and other devices are signed out.

## Test it

MySQL and Redis must be running.

```sh
npm test            # backend and website tests
npm run test:browser  # a whole order and every page, in a real browser
npm run typecheck
npm run lint
npm run build
```

Backend tests use a separate database, `pharmachoice_test`, and empty it each time. Your development data is not touched.

The browser tests need a browser once: `npm run browser -w e2e` downloads one, or set `E2E_BROWSER=chrome` to use the Chrome on your computer. They start their own API and website on ports 4100 and 5183, and use the same test database, so do not run them together with `npm test`. If one fails, `npx playwright show-report .report` in `e2e` shows the details.

What is protected, how each point is tested, and what still needs real keys is in [Testing and security](testing-and-security.md).

To see a failure handled, run `docker compose stop redis` and open http://localhost:5173/status. Redis changes to "Not reachable" within 15 seconds. `docker compose start redis` brings it back.

To try the API in Postman, import `postman/PharmaChoice.postman_collection.json`. Sign in first, then run the **Customer** folder from top to bottom. The **Pharmacy**, **Nearby pharmacies**, **Payments** and **Deliveries** folders sign in by themselves and need only the `password` variable. For the **Admin** folders, sign in as the administrator first. Run **Payments** before **Admin: money**, and **Deliveries** before **Admin: riders**. **Deliveries** also needs the administrator, because Postman has no camera for the QR code. **Notifications and chat**, **Reviews, complaints and reports** and then **Admin: platform** come after **Deliveries**.

## If something goes wrong

| Problem | Fix |
|---|---|
| `Settings are missing or wrong` | The message names the setting. Correct it in `backend/.env` |
| `Settings are missing or wrong` after an update | Run `npm run setup` to add the new settings |
| `port is already allocated` | Change `MYSQL_PORT` or `REDIS_PORT` in `.env`, and match it in `backend/.env` |
| `Access denied for user` | The two passwords differ, or were changed after MySQL first started. To start again with an empty database, run `docker compose down -v`. This deletes all local data |
| `GATEWAY_UNAVAILABLE` when paying | With Cashfree: check the two keys and that `CASHFREE_MODE` fits them. The API log names the reason |
| `DATA_ENCRYPTION_KEY` was lost or changed | Saved bank account numbers cannot be read any more. The pharmacies must enter them again, so keep a safe copy of this key |
| The rider gets no offers | The rider must be online and within 7 km of the pharmacy, and the order must be paid. See **Deliveries** as the administrator |
| The browser refuses the camera or location | Allow it for this website in the browser's settings. Without https it works only on `localhost` |
| `QR_SECRETS` was lost or changed | Printed codes stop working. Each pharmacy makes and prints a new one |
| No pharmacy is found, although there was one before | The demo pharmacies are open from 8 am to 10 pm, India time. Change the hours under **Business** |
| Pages change only after some seconds | There is no live connection. Check that `CORS_ORIGINS` in `backend/.env` contains the address in your browser. Behind a proxy, let it pass WebSocket connections |
| `EMAIL_PROVIDER` or `SMTP_HOST` is reported at the start | See **Send real email** |
| No pharmacies are listed | Run `npm run db:seed` and `npm run accounts:demo`, and use an address in Hyderabad district |
| `was edited after it ran` | Restore the migration file and put your change in a new one |

## Database changes

Never edit a migration that has run. Add the next numbered file, such as `backend/migrations/0009_add_something.sql`, and run `npm run db:migrate`.

## Files

| Path | Purpose |
|---|---|
| `docker-compose.yml`, `docker/mysql/` | MySQL 8.4 and Redis for development, and the test database |
| `scripts/setup.mjs` | Creates the settings files |
| `postman/` | Postman requests |
| `backend/openapi.yaml` | The full API design |
| `backend/migrations/`, `backend/seeds/` | The 52 tables, and demo starting data |
| `backend/src/server.ts` | Starts the API and stops it cleanly |
| `backend/src/app.ts` | Builds the API: security headers, allowed origins, limits, routes, errors |
| `backend/src/config/` | Checked settings, log, connections, and the limits for sign-in, files, requests and pharmacies |
| `backend/src/database/` | Migration tool, and the commands that create accounts, demo pharmacies and demo riders |
| `backend/src/services/integrations/` | One interface and one simulated version for texts, email, push messages, file storage and payment, and the real versions for SMTP email, Firebase, Amazon S3 and Cashfree |
| `backend/src/services/event.service.ts`, `event.messages.ts`, `repositories/event.repository.ts` | What happens after a change: who hears of it, and in which words |
| `backend/src/jobs/dispatcher.ts` | Handles new events at once, and sends push messages and emails |
| `backend/src/sockets/server.ts` | The live connection: sign-in, who hears what, several servers |
| `backend/src/services/notification.service.ts`, `chat.service.ts` | Inbox, devices, announcements and chat |
| `backend/src/validators/` | Rules for what each request may contain |
| `backend/src/routes/`, `controllers/`, `services/`, `repositories/` | One file per module in each layer. SQL belongs only in repositories |
| `backend/src/services/business.service.ts`, `approval.service.ts` | Registration and documents of a pharmacy, and what an administrator decides |
| `backend/src/services/inventory.service.ts` | Stock, prices, batches and proposed medicines |
| `backend/src/services/reservation.service.ts` | Accepting, declining, giving back, time limits and prescription checks |
| `backend/src/services/search.service.ts` | Which nearby pharmacies are asked, and when the search goes further |
| `backend/src/jobs/worker.ts`, `services/cleanup.service.ts` | The background worker and its timetable |
| `backend/src/services/quotation.service.ts`, `utils/quotationMath.ts` | Quotations, substitutes, totals and the customer's answer |
| `backend/src/services/payment.service.ts` | Opening payments, signed messages, asking the gateway, and the one place where an order becomes paid |
| `backend/src/services/refund.service.ts` | Asking for, deciding about and sending refunds |
| `backend/src/services/order.service.ts`, `utils/billPdf.ts` | Stock, packing, the bill, and cancelling a paid order |
| `backend/src/services/settlement.service.ts`, `utils/settlementMath.ts` | What pharmacies earn, payouts and bank accounts |
| `backend/src/services/rider.service.ts`, `riderApproval.service.ts` | Registration of a rider, going online, and what an administrator decides |
| `backend/src/services/assignment.service.ts`, `assignment.view.ts`, `utils/riderScore.ts` | Looking for a rider, offers, accepting, giving up, and what a rider may see |
| `backend/src/services/location.service.ts`, `position.service.ts`, `utils/geo.ts` | Positions in Redis, the history, and following a rider |
| `backend/src/services/qr.service.ts`, `utils/qrToken.ts` | The codes of pharmacies, and every check of a scan |
| `backend/src/services/delivery.service.ts` | The steps from the pharmacy to the customer, the delivery code, returns, and the steps of an administrator |
| `backend/src/config/riderPolicy.ts` | Documents, vehicles and limits for riders |
| `backend/src/services/feeRule.service.ts` | Delivery fees and commission |
| `backend/src/services/monitor.service.ts` | Every order for administrators, documents that wait, and freeing an order |
| `backend/src/services/people.service.ts` | Customers, suspending accounts, and inviting administrators |
| `backend/src/services/complaint.service.ts`, `review.service.ts`, `config/supportPolicy.ts` | Complaints, reviews and their limits |
| `backend/src/services/report.service.ts`, `utils/csv.ts` | Numbers for the overview, reports and spreadsheets |
| `backend/src/services/settings.service.ts`, `config/settingsPolicy.ts` | Settings, with the name and limits of each |
| `backend/src/services/catalogue.service.ts`, `audit.service.ts` | Medicines and categories, and the log |
| `backend/src/services/integrations/payment/` | The payment interface, signatures, the simulator and Cashfree |
| `backend/src/services/pharmacyRequest.service.ts` | What a pharmacy may see of a request |
| `backend/src/middlewares/` | Sign-in and role checks, request log, rate limit, input checks, error replies |
| `backend/src/types/` | Shared types |
| `backend/src/utils/` | Money, transactions, contacts, tokens, reply format, error type |
| `backend/tests/` | Unit and integration tests. `security.test.ts` checks every endpoint of the API document |
| `e2e/` | Browser tests, with their own API and website |
| `deploy/` | Everything for a server: images, web server, settings, backups. Start with `docs/deployment.md` |
| `scripts/apiDocs.mjs` | Writes `docs/api.md` from `backend/openapi.yaml`. Run `npm run docs:api` after a change |
| `docs/testing-and-security.md` | What is protected, and how it is tested |
| `frontend/securityHeaders.ts` | What the browser may load. `npm run headers -w frontend` prints it for the web server |
| `frontend/src/App.tsx`, `main.tsx`, `routes/` | Website entry and page addresses |
| `frontend/src/context/AuthContext.tsx` | Who is signed in, across reloads and tabs |
| `frontend/src/services/socket.ts`, `context/LiveContext.tsx` | The live connection, and which pages load again after each message |
| `frontend/src/services/push.ts`, `public/notifications-sw.js` | Messages on a device, and what shows them while the website is closed |
| `frontend/src/components/chat/`, `components/notifications/` | The chat, the bell, and short messages on the screen |
| `frontend/public/manifest.webmanifest`, `icon-*.png` | Lets people add the website to their Home Screen |
| `frontend/src/routes/guards.tsx`, `*Area.tsx` | Role checks, and the pages of each role |
| `frontend/src/layouts/` | Menu for customers and riders, at the bottom on a phone and in the header on a computer. Side menu for pharmacies and admins |
| `frontend/src/pages/` | Home, sign-in, account, and the pages of customers, pharmacies, riders and administrators |
| `frontend/src/context/RequestDraftContext.tsx` | The list of medicines before it is sent |
| `frontend/src/context/RiderWorkContext.tsx`, `hooks/useSharePosition.ts`, `hooks/useAwakeScreen.ts` | The rider's work, sending the position, and keeping the screen on |
| `frontend/src/components/rider/` | Registration form, offers, camera scanner and the delivery code |
| `frontend/src/components/customer/DeliveryTracking.tsx`, `components/map/LiveMap.tsx` | Following the rider |
| `frontend/src/components/documents/` | Documents of pharmacies and riders |
| `frontend/src/components/forms/` | Text fields, lists, file button and the code step |
| `frontend/src/components/customer/` | Address form, place picker, medicine search, prescription and pharmacy dialogs |
| `frontend/src/components/pharmacy/` | Business form, stock dialogs, prescription check, quotation form, packing, bill and the rider at the counter |
| `frontend/src/components/finance/`, `components/admin/` | Payments, refunds, settlements, and the dialogs of administrators |
| `frontend/src/components/reports/` | The chart and the table of a report |
| `frontend/src/components/support/`, `pages/support/` | Complaints, for every role |
| `frontend/src/services/management.service.ts`, `support.service.ts` | Requests of the administrator pages, and complaints |
| `frontend/src/services/finance.service.ts`, `paymentPage.ts` | Payment requests, and opening the payment page |
| `frontend/src/components/modals/`, `notifications/` | Dialogs, confirmations and short messages |
| `frontend/src/components/common/` | Button, card, notices, loading, empty and error states. `Brand.tsx` is the logo, `Icon.tsx` holds all drawings, `MedicineArt.tsx` the picture on the home page |
| `frontend/src/assets/fonts/` | The Figtree font with its licence |
| `frontend/src/services/` | API client, which renews the access token, and the requests |
| `frontend/src/theme/theme.css` | Colours and fonts. Change these for another brand |
| `frontend/src/types/` | API types |
