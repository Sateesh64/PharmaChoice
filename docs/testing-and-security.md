# Testing and security

What protects PharmaChoice, which test proves it, and what still needs a real service or a person. On 22 December 2026 all of them passed in a clean copy: 365 backend, 75 website and 23 browser tests.

## The tests

| Tests | What they check | Run |
|---|---|---|
| Unit | Money, quotations, codes, contacts, distances, settings and signatures, without a database | `npm run test:unit -w backend` |
| Integration and API | Every module through its real endpoints, with real MySQL and Redis | `npm run test -w backend` |
| Security | Every endpoint of the API document: without sign-in, with each wrong role, with another person's IDs, with wrong input | `npx vitest run tests/integration/security.test.ts` in `backend` |
| Simultaneous actions | Different people who act on the same order at the same moment | `npx vitest run tests/integration/simultaneous.test.ts` in `backend` |
| Website | Pages and forms with a pretended API | `npm run test -w frontend` |
| Browser | A whole order in four windows, every page on four screen sizes, accessibility, and access by changed addresses | `npm run test:browser` |

The security tests read `backend/openapi.yaml`. A new endpoint is therefore tested as soon as it is described, and one that is not described makes the tests fail. The browser tests read the page addresses from the code, so a new page is tested too.

## Your security list

| Requirement | How it works | Proven by |
|---|---|---|
| Secure password hashing | bcrypt with cost 12. Production refuses a lower cost | `auth.test.ts`, `env.test.ts` |
| JWT authentication, expiry and refresh | Signed access token for 15 minutes. The refresh token changes on every use, and an old one closes the session | `auth.test.ts` |
| Role-based access | Checked once for each area of the API, against the database, on every request | `security.test.ts`: every endpoint with every wrong role |
| Unauthorized access to orders | Each query asks for the owner too. Somebody else's order answers "not found" | `security.test.ts`: every endpoint with the IDs of another person. The content of all tables stays the same |
| OTP expiry and limits | 5 minutes, 5 tries, 30 seconds between codes, 5 codes an hour for a contact | `auth.test.ts` |
| Protection of sign-in | 5 wrong passwords lock an account for 15 minutes. 50 tries stop an address, also when each is for another account | `auth.test.ts` |
| Request validation | Every body, filter and ID has a strict schema. Unknown fields are refused | `security.test.ts`: thousands of wrong values, none breaks the API |
| SQL injection | Values are always sent as parameters | The same test sends SQL in every field, filter and ID |
| CORS and secure headers | Only the website's address may call the API. The website allows no foreign scripts and cannot be put in a frame | `app.test.ts`, `3-access.spec.ts` |
| Secure uploads, type and size | Private links for a few minutes. The size and the first bytes of the file are checked, not only its name | `customer.test.ts`, `pharmacy.test.ts` |
| Access to prescriptions | Only the customer and the pharmacy that holds the request. Each opening is logged. Administrators cannot open them | `pharmacy.test.ts`, `admin.test.ts` |
| QR codes | Signed text without IDs. Checked: the pharmacy, rider, status, payment, distance and expiry | `rider.test.ts` |
| Payment webhooks | The signature covers the raw message. A repeated message counts once | `payment.test.ts` |
| Audit log | Decisions, prescription openings, refunds, payouts, settings | `admin.test.ts` |
| Secrets | Only in `.env`. Log lines hide them, and production refuses simulated services and addresses without https | `env.test.ts` |
| Limits for sensitive actions | 300 requests a minute for each person, 3,000 for an address, and lower ones for codes, uploads, chat and invitations | `app.test.ts` and each module |

## What this phase found and fixed

- Text with half an emoji made four administrator endpoints answer with a server error. It is now cleaned before it is saved.
- People behind one address, as in an office, shared one request limit. Each signed-in person now has their own.
- The website sent no rules for the browser about foreign scripts. `npm run headers -w frontend` now prints them for the web server.
- Production accepted addresses without https. It now refuses to start, unless it is a demonstration.
- An administrator could call the complaint list that is meant for customers, pharmacies and riders. It was always empty, and is now refused.
- The API document was wrong about who may open a pharmacy's page, how signing out works, and what an error with fields looks like.
- Six kinds of buttons on administrator pages had a name for screen readers that differed from the visible words.
- With the keyboard, a field could be hidden behind the menu at the bottom.
- The first download of the website became a quarter smaller, because sign-in pages load only when needed.

## What the tests cannot show

- Google Maps, Firebase, Amazon S3, a real mail service and Cashfree have not been tried with real keys. The browser rules for them follow [Google's guide](https://developers.google.com/maps/documentation/javascript/content-security-policy) and need one check with your keys.
- Real phones: camera, position and notifications were tested in Chrome on a computer.
- Automatic accessibility checks find only a part of all problems. A person who uses a screen reader should try the main steps.
- Before real customers use it, let somebody independent test the security, and a lawyer read the privacy notice and the rules for selling medicines online.
