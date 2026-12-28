# PharmaChoice API

<!-- Made by `npm run docs:api` from backend/openapi.yaml. Change that file, not this one. -->

192 endpoints. The same reference, to read and try, is at `/docs` of a running API, except on a server for real customers. `postman/PharmaChoice.postman_collection.json` has ready requests.

- Addresses start with `/api/v1`, except `/health` and `/webhooks`.
- Send the access token as `Authorization: Bearer <token>`. It lasts 15 minutes, and `POST /auth/refresh` gives a new one.
- A success is `{ "success": true, "data": ..., "meta": { "requestId": ... } }`. Long lists have `meta.nextCursor`: send it as `cursor` to get the next page.
- An error is `{ "success": false, "error": { "code": ..., "message": ..., "fields": [...] }, "meta": ... }`. `fields` names the wrong fields of a form.
- Every endpoint can also answer 429 `RATE_LIMITED`. Every endpoint that needs a sign-in can answer 401 `NOT_SIGNED_IN`, and 403 `WRONG_ROLE` for another role.
- Money is text with two decimals in rupees, such as `"143.10"`. Times are in UTC.

## Overview

### System

| Endpoint | Purpose | Role |
|---|---|---|
| [`GET /health`](#get-health) | Check that the API can reach MySQL and Redis | public |
| [`GET /health/live`](#get-healthlive) | Check that the API process is running | public |

### Authentication

| Endpoint | Purpose | Role |
|---|---|---|
| [`POST /auth/register`](#post-authregister) | Create a customer, pharmacy or rider account and send a code | public |
| [`POST /auth/otp/request`](#post-authotprequest) | Send a code to sign in or reset a password | public |
| [`POST /auth/otp/verify`](#post-authotpverify) | Check a code; opens a session, or returns a reset token | public |
| [`POST /auth/login`](#post-authlogin) | Sign in with a password; admins then need a code | public |
| [`POST /auth/password/reset`](#post-authpasswordreset) | Set a new password with a reset token and close all sessions | public |
| [`POST /auth/refresh`](#post-authrefresh) | Swap the refresh cookie for a new pair | cookie |
| [`POST /auth/logout`](#post-authlogout) | End this session | cookie |
| [`GET /auth/sessions`](#get-authsessions) | List signed-in devices | any |
| [`DELETE /auth/sessions/{sessionId}`](#delete-authsessionssessionid) | Sign out one device | any |
| [`POST /auth/admin-invite`](#post-authadmin-invite) | Accept an invitation as an administrator | public |

### Account

| Endpoint | Purpose | Role |
|---|---|---|
| [`GET /me`](#get-me) | Current user, roles and dashboard path | any |
| [`PATCH /me`](#patch-me) | Update name | any |
| [`DELETE /me`](#delete-me) | Close and anonymise the account | any |
| [`POST /me/contact-change`](#post-mecontact-change) | Confirm an email, or send a code to a new email or mobile number | any |
| [`POST /me/contact-change/confirm`](#post-mecontact-changeconfirm) | Confirm the new contact | any |
| [`PUT /me/password`](#put-mepassword) | Set or change the password | any |
| [`PUT /me/push-token`](#put-mepush-token) | Get messages on this device | any |
| [`DELETE /me/push-token`](#delete-mepush-token) | No more messages on this device | any |

### Files

| Endpoint | Purpose | Role |
|---|---|---|
| [`POST /files`](#post-files) | Step 1 of 3: get a signed upload link | any |
| [`POST /files/{fileId}/complete`](#post-filesfileidcomplete) | Step 3 of 3: check the real type and size of the upload | any |
| [`GET /files/{fileId}/link`](#get-filesfileidlink) | Get a viewing link that works for 2 minutes | any |

### Customer addresses

| Endpoint | Purpose | Role |
|---|---|---|
| [`GET /customer/addresses`](#get-customeraddresses) | List saved addresses | customer |
| [`POST /customer/addresses`](#post-customeraddresses) | Add an address | customer |
| [`PATCH /customer/addresses/{addressId}`](#patch-customeraddressesaddressid) | Edit an address | customer |
| [`DELETE /customer/addresses/{addressId}`](#delete-customeraddressesaddressid) | Archive an address | customer |

### Medicine catalogue

| Endpoint | Purpose | Role |
|---|---|---|
| [`GET /medicines`](#get-medicines) | Search by brand or generic name | public |
| [`GET /medicines/suggestions`](#get-medicinessuggestions) | Fast suggestions while typing | public |
| [`GET /medicines/{medicineId}`](#get-medicinesmedicineid) | Medicine details and prescription rule | public |
| [`GET /medicines/{medicineId}/alternatives`](#get-medicinesmedicineidalternatives) | Same generic, strength and form | public |
| [`GET /medicine-categories`](#get-medicine-categories) | Category tree | public |
| [`GET /pharmacies`](#get-pharmacies) | Eligible pharmacies near an address | customer |
| [`GET /pharmacies/{pharmacyId}`](#get-pharmaciespharmacyid) | Pharmacy profile and reviews | customer |
| [`GET /service-areas`](#get-service-areas) | Places and districts we deliver to | public |
| [`GET /medicines/{medicineId}/image`](#get-medicinesmedicineidimage) | Picture of a medicine | public |

### Medicine requests

| Endpoint | Purpose | Role |
|---|---|---|
| [`POST /customer/requests`](#post-customerrequests) | Submit a request; needs an Idempotency-Key header | customer |
| [`GET /customer/requests`](#get-customerrequests) | Order history | customer |
| [`GET /customer/requests/{requestId}`](#get-customerrequestsrequestid) | Full order with timeline | customer |
| [`POST /customer/requests/{requestId}/prescriptions`](#post-customerrequestsrequestidprescriptions) | Add a prescription | customer |
| [`POST /customer/requests/{requestId}/change-pharmacy`](#post-customerrequestsrequestidchange-pharmacy) | After a decline or no match, ask another pharmacy or switch to nearby | customer |
| [`POST /customer/requests/{requestId}/cancel`](#post-customerrequestsrequestidcancel) | Cancel before collection | customer |
| [`POST /customer/requests/{requestId}/reorder`](#post-customerrequestsrequestidreorder) | Copy the items into a new draft; prescriptions are not reused | customer |
| [`GET /customer/requests/{requestId}/tracking`](#get-customerrequestsrequestidtracking) | Follow the rider | customer |
| [`GET /customer/requests/{requestId}/delivery-code`](#get-customerrequestsrequestiddelivery-code) | Code for the rider at the door | customer |
| [`GET /customer/requests/{requestId}/bill`](#get-customerrequestsrequestidbill) | Download link for the bill | customer |
| [`POST /customer/requests/{requestId}/reviews`](#post-customerrequestsrequestidreviews) | Rate the pharmacy or rider | customer |

### Quotations for the customer

| Endpoint | Purpose | Role |
|---|---|---|
| [`GET /customer/requests/{requestId}/quotations`](#get-customerrequestsrequestidquotations) | Every quotation, newest first | customer |
| [`POST /customer/quotations/{quotationId}/substitutions/{itemId}`](#post-customerquotationsquotationidsubstitutionsitemid) | Approve or reject one alternative; totals are recalculated | customer |
| [`POST /customer/quotations/{quotationId}/accept`](#post-customerquotationsquotationidaccept) | Accept; every alternative must be decided first | customer |
| [`POST /customer/quotations/{quotationId}/reject`](#post-customerquotationsquotationidreject) | Reject and reopen the request | customer |

### Payments and refunds

| Endpoint | Purpose | Role |
|---|---|---|
| [`POST /customer/requests/{requestId}/payments`](#post-customerrequestsrequestidpayments) | Open a payment for the accepted total | customer |
| [`GET /customer/payments`](#get-customerpayments) | Transaction history | customer |
| [`GET /customer/payments/{paymentId}`](#get-customerpaymentspaymentid) | One payment, as verified by the server | customer |
| [`POST /customer/requests/{requestId}/refund-requests`](#post-customerrequestsrequestidrefund-requests) | Ask for a refund | customer |
| [`GET /customer/refunds`](#get-customerrefunds) | Refund tracking | customer |
| [`POST /webhooks/payments/{provider}`](#post-webhookspaymentsprovider) | Signed message from the payment gateway | signature |
| [`POST /customer/payments/{paymentId}/check`](#post-customerpaymentspaymentidcheck) | Ask the gateway about a payment | customer |

### Pharmacy registration

| Endpoint | Purpose | Role |
|---|---|---|
| [`GET /pharmacy/profile`](#get-pharmacyprofile) | Business profile and approval status | pharmacy |
| [`PUT /pharmacy/profile`](#put-pharmacyprofile) | Save business details; licence changes need new approval | pharmacy |
| [`GET /pharmacy/documents`](#get-pharmacydocuments) | Uploaded documents | pharmacy |
| [`POST /pharmacy/documents`](#post-pharmacydocuments) | Add a document | pharmacy |
| [`POST /pharmacy/submit`](#post-pharmacysubmit) | Send for admin approval | pharmacy |
| [`PUT /pharmacy/accepting-requests`](#put-pharmacyaccepting-requests) | Open or pause the pharmacy | pharmacy |
| [`PUT /pharmacy/payout-account`](#put-pharmacypayout-account) | Add or replace the bank account | pharmacy |

### Pharmacy inventory

| Endpoint | Purpose | Role |
|---|---|---|
| [`GET /pharmacy/inventory`](#get-pharmacyinventory) | Search stock | pharmacy |
| [`POST /pharmacy/inventory`](#post-pharmacyinventory) | Add a catalogue medicine | pharmacy |
| [`PATCH /pharmacy/inventory/{itemId}`](#patch-pharmacyinventoryitemid) | Update price or availability | pharmacy |
| [`DELETE /pharmacy/inventory/{itemId}`](#delete-pharmacyinventoryitemid) | Archive an item | pharmacy |
| [`PUT /pharmacy/inventory/{itemId}/batches`](#put-pharmacyinventoryitemidbatches) | Add or correct a batch | pharmacy |
| [`POST /pharmacy/medicines`](#post-pharmacymedicines) | Propose a medicine missing from the catalogue | pharmacy |

### Pharmacy requests and reservations

| Endpoint | Purpose | Role |
|---|---|---|
| [`GET /pharmacy/dashboard`](#get-pharmacydashboard) | Counts for each dashboard tile | pharmacy |
| [`GET /pharmacy/requests`](#get-pharmacyrequests) | Requests by tab | pharmacy |
| [`GET /pharmacy/requests/{requestId}`](#get-pharmacyrequestsrequestid) | Details; customer identity and prescription appear only while reserved | pharmacy |
| [`POST /pharmacy/requests/{requestId}/reserve`](#post-pharmacyrequestsrequestidreserve) | Accept; the first valid call wins | pharmacy |
| [`POST /pharmacy/requests/{requestId}/decline`](#post-pharmacyrequestsrequestiddecline) | Decline before reserving | pharmacy |
| [`POST /pharmacy/reservations/{reservationId}/start-review`](#post-pharmacyreservationsreservationidstart-review) | Show the customer that review has begun | pharmacy |
| [`POST /pharmacy/reservations/{reservationId}/release`](#post-pharmacyreservationsreservationidrelease) | Cannot fulfil; reopens the request | pharmacy |
| [`POST /pharmacy/reservations/{reservationId}/prescriptions/{prescriptionId}/review`](#post-pharmacyreservationsreservationidprescriptionsprescriptionidreview) | Pharmacist approves or rejects a prescription | pharmacy |

### Pharmacy quotations

| Endpoint | Purpose | Role |
|---|---|---|
| [`POST /pharmacy/reservations/{reservationId}/quotations`](#post-pharmacyreservationsreservationidquotations) | Start a draft quotation | pharmacy |
| [`PUT /pharmacy/quotations/{quotationId}`](#put-pharmacyquotationsquotationid) | Edit a draft | pharmacy |
| [`POST /pharmacy/quotations/{quotationId}/submit`](#post-pharmacyquotationsquotationidsubmit) | Send to the customer | pharmacy |
| [`POST /pharmacy/quotations/{quotationId}/revise`](#post-pharmacyquotationsquotationidrevise) | Replace a submitted quotation before the customer decides | pharmacy |
| [`GET /pharmacy/quotations`](#get-pharmacyquotations) | Quotation history | pharmacy |

### Pharmacy order processing

| Endpoint | Purpose | Role |
|---|---|---|
| [`POST /pharmacy/orders/{requestId}/prepare`](#post-pharmacyordersrequestidprepare) | Start preparing a paid order | pharmacy |
| [`POST /pharmacy/orders/{requestId}/bill`](#post-pharmacyordersrequestidbill) | Make the bill | pharmacy |
| [`GET /pharmacy/orders/{requestId}/bill`](#get-pharmacyordersrequestidbill) | Download link for the bill | pharmacy |
| [`POST /pharmacy/orders/{requestId}/ready`](#post-pharmacyordersrequestidready) | Packed and ready for the rider | pharmacy |
| [`GET /pharmacy/orders/{requestId}/rider`](#get-pharmacyordersrequestidrider) | Who collects the order | pharmacy |
| [`POST /pharmacy/orders/{requestId}/handover`](#post-pharmacyordersrequestidhandover) | Confirm the handover | pharmacy |
| [`POST /pharmacy/orders/{requestId}/cannot-fulfil`](#post-pharmacyordersrequestidcannot-fulfil) | A paid order cannot be supplied | pharmacy |
| [`GET /pharmacy/qr`](#get-pharmacyqr) | My code for riders | pharmacy |
| [`POST /pharmacy/qr/reissue`](#post-pharmacyqrreissue) | Make a new code | pharmacy |
| [`GET /pharmacy/settlements`](#get-pharmacysettlements) | What each order earned | pharmacy |
| [`GET /pharmacy/reports/{report}`](#get-pharmacyreportsreport) | Reports | pharmacy |
| [`GET /pharmacy/payouts`](#get-pharmacypayouts) | Totals and bank accounts | pharmacy |
| [`POST /pharmacy/orders/{requestId}/returned`](#post-pharmacyordersrequestidreturned) | The package is back | pharmacy |

### Rider registration and availability

| Endpoint | Purpose | Role |
|---|---|---|
| [`GET /rider/profile`](#get-riderprofile) | My registration | rider |
| [`PUT /rider/profile`](#put-riderprofile) | Save my registration | rider |
| [`GET /rider/documents`](#get-riderdocuments) | My documents | rider |
| [`POST /rider/documents`](#post-riderdocuments) | Add or replace a document | rider |
| [`POST /rider/submit`](#post-ridersubmit) | Send for approval | rider |
| [`PUT /rider/payout-account`](#put-riderpayout-account) | Save the bank account for payouts | rider |
| [`PUT /rider/availability`](#put-rideravailability) | Go online or offline | rider |
| [`POST /rider/locations`](#post-riderlocations) | Send positions | rider |

### Rider assignments and delivery

| Endpoint | Purpose | Role |
|---|---|---|
| [`GET /rider/dashboard`](#get-riderdashboard) | Home page of the rider | rider |
| [`GET /rider/offers`](#get-rideroffers) | Orders offered to me | rider |
| [`POST /rider/offers/{assignmentId}/accept`](#post-rideroffersassignmentidaccept) | Accept an offer | rider |
| [`POST /rider/offers/{assignmentId}/reject`](#post-rideroffersassignmentidreject) | Reject an offer | rider |
| [`GET /rider/deliveries`](#get-riderdeliveries) | My deliveries | rider |
| [`GET /rider/deliveries/{assignmentId}`](#get-riderdeliveriesassignmentid) | One delivery | rider |
| [`POST /rider/deliveries/{assignmentId}/start`](#post-riderdeliveriesassignmentidstart) | Ride to the pharmacy | rider |
| [`POST /rider/deliveries/{assignmentId}/arrive`](#post-riderdeliveriesassignmentidarrive) | Reached the pharmacy | rider |
| [`POST /rider/deliveries/{assignmentId}/scan`](#post-riderdeliveriesassignmentidscan) | Check the pharmacy's QR code | rider |
| [`POST /rider/deliveries/{assignmentId}/collect`](#post-riderdeliveriesassignmentidcollect) | I have the package | rider |
| [`POST /rider/deliveries/{assignmentId}/depart`](#post-riderdeliveriesassignmentiddepart) | Ride to the customer | rider |
| [`POST /rider/deliveries/{assignmentId}/near`](#post-riderdeliveriesassignmentidnear) | Nearly there | rider |
| [`POST /rider/deliveries/{assignmentId}/deliver`](#post-riderdeliveriesassignmentiddeliver) | Finish with the delivery code | rider |
| [`POST /rider/deliveries/{assignmentId}/fail`](#post-riderdeliveriesassignmentidfail) | Could not deliver | rider |
| [`POST /rider/deliveries/{assignmentId}/release`](#post-riderdeliveriesassignmentidrelease) | Give up a delivery | rider |
| [`GET /rider/earnings`](#get-riderearnings) | What I earned | rider |
| [`GET /rider/settlements`](#get-ridersettlements) | Payment history of the rider | rider |

### Notifications, chat and support

| Endpoint | Purpose | Role |
|---|---|---|
| [`GET /notifications`](#get-notifications) | My notifications | any |
| [`POST /notifications/read`](#post-notificationsread) | Mark as read | any |
| [`GET /requests/{requestId}/messages/{channel}`](#get-requestsrequestidmessageschannel) | Read a chat | any |
| [`POST /requests/{requestId}/messages/{channel}`](#post-requestsrequestidmessageschannel) | Write a message | any |
| [`GET /complaints`](#get-complaints) | My complaints | customer, pharmacy, rider |
| [`POST /complaints`](#post-complaints) | Raise a complaint | customer, pharmacy, rider |
| [`GET /complaints/{complaintId}`](#get-complaintscomplaintid) | One complaint with its messages | customer, pharmacy, rider, admin |
| [`POST /complaints/{complaintId}/messages`](#post-complaintscomplaintidmessages) | Reply | customer, pharmacy, rider, admin |
| [`GET /notifications/count`](#get-notificationscount) | How many are new | any |
| [`POST /requests/{requestId}/messages/{channel}/read`](#post-requestsrequestidmessageschannelread) | Mark a chat as read | any |

### Admin people and verification

| Endpoint | Purpose | Role |
|---|---|---|
| [`GET /admin/dashboard`](#get-admindashboard) | Overview | admin |
| [`GET /admin/customers`](#get-admincustomers) | Search customers | admin |
| [`GET /admin/customers/{userId}`](#get-admincustomersuserid) | Customer with order history | admin |
| [`PATCH /admin/users/{userId}/status`](#patch-adminusersuseridstatus) | Suspend or reactivate any account | admin |
| [`GET /admin/pharmacies`](#get-adminpharmacies) | Search or filter by approval status | admin |
| [`GET /admin/pharmacies/{pharmacyId}`](#get-adminpharmaciespharmacyid) | Profile, documents and performance | admin |
| [`POST /admin/pharmacies/{pharmacyId}/decision`](#post-adminpharmaciespharmacyiddecision) | Approve, reject or suspend; approval issues the QR | admin |
| [`POST /admin/pharmacies/{pharmacyId}/qr`](#post-adminpharmaciespharmacyidqr) | Replace the code of a pharmacy | admin |
| [`GET /admin/pharmacies/{pharmacyId}/qr`](#get-adminpharmaciespharmacyidqr) | Codes of a pharmacy | admin |
| [`GET /admin/riders`](#get-adminriders) | Riders | admin |
| [`GET /admin/riders/{riderId}`](#get-adminridersriderid) | One rider | admin |
| [`PATCH /admin/riders/{riderId}`](#patch-adminridersriderid) | Change how many deliveries at the same time | admin |
| [`POST /admin/riders/{riderId}/decision`](#post-adminridersrideriddecision) | Approve, reject, suspend or restore a rider | admin |
| [`GET /admin/riders/live`](#get-adminriderslive) | Where riders with a delivery are | admin |
| [`GET /admin/documents`](#get-admindocuments) | Documents waiting for review | admin |
| [`POST /admin/documents/{owner}/{documentId}/review`](#post-admindocumentsownerdocumentidreview) | Approve or reject one document | admin |
| [`GET /admin/riders/{riderId}/payout-accounts`](#get-adminridersrideridpayout-accounts) | Bank accounts of a rider | admin |
| [`POST /admin/riders/{riderId}/payout-accounts/decision`](#post-adminridersrideridpayout-accountsdecision) | Approve or refuse a new bank account | admin |

### Admin orders

| Endpoint | Purpose | Role |
|---|---|---|
| [`GET /admin/requests`](#get-adminrequests) | All requests with filters | admin |
| [`GET /admin/requests/{requestId}`](#get-adminrequestsrequestid) | Everything about one order | admin |
| [`POST /admin/requests/{requestId}/release-reservation`](#post-adminrequestsrequestidrelease-reservation) | Take a request away from a pharmacy that does not answer | admin |
| [`POST /admin/requests/{requestId}/assign-rider`](#post-adminrequestsrequestidassign-rider) | Give an order to a rider | admin |
| [`POST /admin/requests/{requestId}/verify-pharmacy`](#post-adminrequestsrequestidverify-pharmacy) | Confirm the pharmacy without a scan | admin |
| [`POST /admin/requests/{requestId}/complete-delivery`](#post-adminrequestsrequestidcomplete-delivery) | Finish a delivery without the code | admin |
| [`POST /admin/requests/{requestId}/cancel`](#post-adminrequestsrequestidcancel) | Cancel an order | admin |
| [`GET /admin/qr-scans`](#get-adminqr-scans) | Scanned codes | admin |
| [`GET /admin/deliveries`](#get-admindeliveries) | Orders that need a rider, and orders with one | admin |
| [`POST /admin/requests/{requestId}/confirm-return`](#post-adminrequestsrequestidconfirm-return) | The package is back at the pharmacy | admin |

### Admin finance

| Endpoint | Purpose | Role |
|---|---|---|
| [`GET /admin/payments`](#get-adminpayments) | All payments | admin |
| [`POST /admin/payments/{paymentId}/recheck`](#post-adminpaymentspaymentidrecheck) | Ask the gateway about a payment | admin |
| [`GET /admin/refunds`](#get-adminrefunds) | All refunds | admin |
| [`POST /admin/refunds`](#post-adminrefunds) | Ask for a refund | admin |
| [`POST /admin/refunds/{refundId}/decision`](#post-adminrefundsrefundiddecision) | Approve or refuse a refund | admin |
| [`GET /admin/settlements`](#get-adminsettlements) | What is owed to pharmacies and riders | admin |
| [`GET /admin/delivery-fee-rules`](#get-admindelivery-fee-rules) | Delivery fees, now and before | admin |
| [`POST /admin/delivery-fee-rules`](#post-admindelivery-fee-rules) | Change the delivery fees | admin |
| [`GET /admin/commission-rules`](#get-admincommission-rules) | Commission, now and before | admin |
| [`POST /admin/commission-rules`](#post-admincommission-rules) | Change the commission | admin |
| [`GET /admin/reports/{report}`](#get-adminreportsreport) | Reports | admin |
| [`POST /admin/settlements/mark-paid`](#post-adminsettlementsmark-paid) | Record a bank transfer | admin |
| [`GET /admin/pharmacies/{pharmacyId}/payout-accounts`](#get-adminpharmaciespharmacyidpayout-accounts) | Bank accounts of a pharmacy | admin |
| [`POST /admin/pharmacies/{pharmacyId}/payout-accounts/decision`](#post-adminpharmaciespharmacyidpayout-accountsdecision) | Approve or refuse a new bank account | admin |

### Admin catalogue and system

| Endpoint | Purpose | Role |
|---|---|---|
| [`GET /admin/medicines`](#get-adminmedicines) | Catalogue, including proposals | admin |
| [`POST /admin/medicines`](#post-adminmedicines) | Add a medicine | admin |
| [`PATCH /admin/medicines/{medicineId}`](#patch-adminmedicinesmedicineid) | Change, approve or archive a medicine | admin |
| [`POST /admin/medicine-categories`](#post-adminmedicine-categories) | Add a category | admin |
| [`GET /admin/medicine-categories`](#get-adminmedicine-categories) | All categories | admin |
| [`PATCH /admin/medicine-categories/{categoryId}`](#patch-adminmedicine-categoriescategoryid) | Rename, order or hide a category | admin |
| [`GET /admin/complaints`](#get-admincomplaints) | Complaint queue | admin |
| [`PATCH /admin/complaints/{complaintId}`](#patch-admincomplaintscomplaintid) | Assign, prioritise or resolve | admin |
| [`GET /admin/reviews`](#get-adminreviews) | All reviews | admin |
| [`PATCH /admin/reviews/{reviewId}`](#patch-adminreviewsreviewid) | Hide or show a review | admin |
| [`POST /admin/notifications`](#post-adminnotifications) | Send an announcement | admin |
| [`GET /admin/notifications`](#get-adminnotifications) | Sent announcements | admin |
| [`GET /admin/settings`](#get-adminsettings) | System configuration | admin |
| [`PATCH /admin/settings/{key}`](#patch-adminsettingskey) | Change one setting | admin |
| [`GET /admin/audit-logs`](#get-adminaudit-logs) | Who did what | admin |
| [`POST /admin/admins`](#post-adminadmins) | Invite another administrator | admin |
| [`GET /admin/admins`](#get-adminadmins) | Administrators | admin |
| [`DELETE /admin/admins/{userId}/invitation`](#delete-adminadminsuseridinvitation) | Withdraw an invitation | admin |

## Details

### System in detail

#### `GET /health`

Check that the API can reach MySQL and Redis.

Access: Nobody needs to sign in.

**Role:** Nobody needs to sign in

Reply 200: Everything is reachable (application/json)

| Error | Codes |
|---|---|
| 503 | MySQL or Redis is unreachable; checks says which |

#### `GET /health/live`

Check that the API process is running.

Access: Nobody needs to sign in.

**Role:** Nobody needs to sign in

Reply 200: Running (application/json)

### Authentication in detail

#### `POST /auth/register`

Create a customer, pharmacy or rider account and send a code.

Access: public. The account opens after the code is checked. Repeating the request for an unconfirmed number replaces the earlier details and sends a new code.

**Role:** Nobody needs to sign in

Request:

```json
{
  "fullName": "Asha Rao",
  "email": "asha@example.com",
  "phone": "9876543210",
  "password": "green bicycle 42",
  "role": "customer",
  "acceptedPrivacyVersion": "2026-12-draft"
}
```

Reply 201:

```json
{
  "success": true,
  "data": {
    "challengeId": "01JFQ9A6Y3M4N5P6Q7R8S9T0VW",
    "sentTo": "+91 ••••••3210",
    "expiresInSeconds": 300,
    "resendAfterSeconds": 30,
    "isTest": true
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 409 | CONTACT_IN_USE |
| 429 | OTP_LIMIT, RATE_LIMITED |
| 502 | CODE_NOT_SENT |
| 503 | SERVICE_UNAVAILABLE |

#### `POST /auth/otp/request`

Send a code to sign in or reset a password.

Access: public. The reply is the same whether or not an account exists. Codes go only to a confirmed number or email. An administrator can reset a password by email only and cannot sign in with a code alone.

**Role:** Nobody needs to sign in

Request:

```json
{
  "destination": "asha@example.com",
  "purpose": "login"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "challengeId": "01JFQ9A6Y3M4N5P6Q7R8S9T0VW",
    "sentTo": "+91 ••••••3210",
    "expiresInSeconds": 300,
    "resendAfterSeconds": 30,
    "isTest": true
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 429 | OTP_LIMIT, RATE_LIMITED |
| 502 | CODE_NOT_SENT |
| 503 | SERVICE_UNAVAILABLE |

#### `POST /auth/otp/verify`

Check a code; opens a session, or returns a reset token.

Access: public. Send the challengeId from the request that sent the code. A code lasts 5 minutes and allows 5 attempts. Opening a session also sets the refresh cookie.

**Role:** Nobody needs to sign in

Request:

```json
{
  "challengeId": "01JFQ9A6Y3M4N5P6Q7R8S9T0VW",
  "code": "482913"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "accessToken": "eyJ…",
    "expiresInSeconds": 900,
    "user": {
      "id": "01JFQ8Z6Y3M4N5P6Q7R8S9T0VW",
      "fullName": "Asha Rao",
      "email": "asha@example.com",
      "emailVerified": false,
      "phone": "+919876543210",
      "phoneVerified": true,
      "hasPassword": true,
      "roles": [
        "customer"
      ],
      "status": "active",
      "createdAt": "2026-12-22T10:30:00.000Z"
    },
    "dashboardPath": "/customer/dashboard"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | OTP_INVALID, VALIDATION_FAILED |
| 403 | ACCOUNT_SUSPENDED |
| 410 | OTP_EXPIRED |
| 429 | RATE_LIMITED |
| 503 | SERVICE_UNAVAILABLE |

#### `POST /auth/login`

Sign in with a password; admins then need a code.

Access: public. Five wrong passwords lock password sign-in for 15 minutes. Signing in with a code clears the lock.

**Role:** Nobody needs to sign in

Request:

```json
{
  "identifier": "asha@example.com",
  "password": "green bicycle 42"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "accessToken": "eyJ…",
    "expiresInSeconds": 900,
    "user": {
      "id": "01JFQ8Z6Y3M4N5P6Q7R8S9T0VW",
      "fullName": "Asha Rao",
      "email": "asha@example.com",
      "emailVerified": false,
      "phone": "+919876543210",
      "phoneVerified": true,
      "hasPassword": true,
      "roles": [
        "customer"
      ],
      "status": "active",
      "createdAt": "2026-12-22T10:30:00.000Z"
    },
    "dashboardPath": "/customer/dashboard"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

Reply 202:

```json
{
  "success": true,
  "data": {
    "challengeId": "01JFQ9A6Y3M4N5P6Q7R8S9T0VW",
    "sentTo": "+91 ••••••3210",
    "expiresInSeconds": 300,
    "resendAfterSeconds": 30,
    "isTest": true
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | BAD_CREDENTIALS |
| 403 | ACCOUNT_SUSPENDED, NOT_VERIFIED |
| 423 | ACCOUNT_LOCKED |
| 429 | OTP_LIMIT, RATE_LIMITED |
| 502 | CODE_NOT_SENT |
| 503 | SERVICE_UNAVAILABLE |

#### `POST /auth/password/reset`

Set a new password with a reset token and close all sessions.

Access: public, with the reset token from /auth/otp/verify. The token works once and for 10 minutes. Every session is closed.

**Role:** Nobody needs to sign in

Request:

```json
{
  "resetToken": "eyJ…",
  "newPassword": "yellow bicycle 43"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "ok": true
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 410 | TOKEN_EXPIRED |
| 429 | RATE_LIMITED |

#### `POST /auth/refresh`

Swap the refresh cookie for a new pair.

Access: the refresh cookie, from the website only. The cookie is replaced each time. Reusing an old one closes that session on every tab.

**Role:** The refresh cookie, from the website only

Reply 200:

```json
{
  "success": true,
  "data": {
    "accessToken": "eyJ…",
    "expiresInSeconds": 900,
    "user": {
      "id": "01JFQ8Z6Y3M4N5P6Q7R8S9T0VW",
      "fullName": "Asha Rao",
      "email": "asha@example.com",
      "emailVerified": false,
      "phone": "+919876543210",
      "phoneVerified": true,
      "hasPassword": true,
      "roles": [
        "customer"
      ],
      "status": "active",
      "createdAt": "2026-12-22T10:30:00.000Z"
    },
    "dashboardPath": "/customer/dashboard"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 401 | SESSION_REVOKED |
| 403 | WRONG_ORIGIN |
| 429 | RATE_LIMITED |

#### `POST /auth/logout`

End this session.

Access: the refresh cookie, from the website only.

**Role:** The refresh cookie, from the website only

Reply 200:

```json
{
  "success": true,
  "data": {
    "ok": true
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 403 | WRONG_ORIGIN |
| 429 | RATE_LIMITED |

#### `GET /auth/sessions`

List signed-in devices.

Access: any signed-in user.

**Role:** Signed in, every role

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01JFQ9B6Y3M4N5P6Q7R8S9T0VW",
      "userAgent": "Mozilla/5.0",
      "ipAddress": "203.0.113.7",
      "createdAt": "2026-12-22T10:30:00.000Z",
      "lastActiveAt": "2026-12-22T11:05:00.000Z",
      "isCurrent": true
    }
  ],
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 401 | NOT_SIGNED_IN |
| 403 | ACCOUNT_SUSPENDED |
| 429 | RATE_LIMITED |

#### `DELETE /auth/sessions/{sessionId}`

Sign out one device.

Access: any signed-in user, for their own sessions.

**Role:** Signed in, every role

| Parameter | In | Needed | Value |
|---|---|---|---|
| `sessionId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": {
    "ok": true
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 401 | NOT_SIGNED_IN |
| 403 | ACCOUNT_SUSPENDED |
| 404 | NOT_FOUND |
| 429 | RATE_LIMITED |

#### `POST /auth/admin-invite`

Accept an invitation as an administrator.

Access: the token from the invitation email. It works once, for 48 hours. The first sign-in confirms the mobile number with a code.

**Role:** Nobody needs to sign in

Request:

```json
{
  "token": "the text after # in the link",
  "newPassword": "a-long-new-password"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "ok": true
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 410 | TOKEN_EXPIRED |
| 429 | RATE_LIMITED |

### Account in detail

#### `GET /me`

Current user, roles and dashboard path.

Access: any signed-in user.

**Role:** Signed in, every role

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01JFQ8Z6Y3M4N5P6Q7R8S9T0VW",
    "fullName": "Asha Rao",
    "email": "asha@example.com",
    "emailVerified": false,
    "phone": "+919876543210",
    "phoneVerified": true,
    "hasPassword": true,
    "roles": [
      "customer"
    ],
    "status": "active",
    "createdAt": "2026-12-22T10:30:00.000Z",
    "dashboardPath": "/customer/dashboard"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 401 | NOT_SIGNED_IN |
| 403 | ACCOUNT_SUSPENDED |
| 429 | RATE_LIMITED |

#### `PATCH /me`

Update name.

Access: any signed-in account.

**Role:** Signed in, every role

Request:

```json
{
  "fullName": "Asha Rao"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF073WPM3VY29VKAP8DAAFV",
    "fullName": "Asha Rao",
    "email": "asha@example.com",
    "emailVerified": false,
    "phone": "+919876543210",
    "phoneVerified": true,
    "hasPassword": true,
    "roles": [
      "customer"
    ],
    "status": "active",
    "createdAt": "2026-12-22T13:49:23.223Z"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | ACCOUNT_SUSPENDED |
| 429 | RATE_LIMITED |

#### `DELETE /me`

Close and anonymise the account.

Access: customers. Removes the name, contacts and saved addresses. Orders and prescriptions already sent are kept without them. Other roles contact support.

**Role:** Signed in, every role

Request:

```json
{
  "currentPassword": "green bicycle 42"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "ok": true
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | WRONG_PASSWORD, VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | CONTACT_SUPPORT, ACCOUNT_SUSPENDED |
| 409 | ACTIVE_ORDERS |
| 429 | RATE_LIMITED |
| 503 | SERVICE_UNAVAILABLE |

#### `POST /me/contact-change`

Confirm an email, or send a code to a new email or mobile number.

Access: any signed-in account. Send either email or phone. Replacing a contact that is already confirmed also needs currentPassword.

**Role:** Signed in, every role

Request:

```json
{
  "email": "asha@example.com"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "challengeId": "01MAF074H4CAK80B0FYEQCTC2V",
    "sentTo": "a•••@example.com",
    "expiresInSeconds": 300,
    "resendAfterSeconds": 30,
    "isTest": true
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED, WRONG_PASSWORD |
| 401 | NOT_SIGNED_IN |
| 403 | ACCOUNT_SUSPENDED |
| 409 | CONTACT_IN_USE |
| 429 | OTP_LIMIT, RATE_LIMITED |
| 502 | CODE_NOT_SENT |
| 503 | SERVICE_UNAVAILABLE |

#### `POST /me/contact-change/confirm`

Confirm the new contact.

Access: the account that asked for the code. When a confirmed contact is replaced, the old one is told and every other device is signed out.

**Role:** Signed in, every role

Request:

```json
{
  "challengeId": "01MAF074H4CAK80B0FYEQCTC2V",
  "code": "482913"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF073WPM3VY29VKAP8DAAFV",
    "fullName": "Asha Rao",
    "email": "asha@example.com",
    "emailVerified": true,
    "phone": "+919876543210",
    "phoneVerified": true,
    "hasPassword": true,
    "roles": [
      "customer"
    ],
    "status": "active",
    "createdAt": "2026-12-22T13:49:23.223Z"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | OTP_INVALID, VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | ACCOUNT_SUSPENDED |
| 409 | CONTACT_IN_USE |
| 410 | OTP_EXPIRED |
| 429 | RATE_LIMITED |

#### `PUT /me/password`

Set or change the password.

Access: any signed-in user. Other devices are signed out. currentPassword is needed only when the account has a password.

**Role:** Signed in, every role

Request:

```json
{
  "currentPassword": "green bicycle 42",
  "newPassword": "purple bicycle 44"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "ok": true
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | WRONG_PASSWORD, VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | ACCOUNT_SUSPENDED |
| 429 | RATE_LIMITED |
| 503 | SERVICE_UNAVAILABLE |

#### `PUT /me/push-token`

Get messages on this device.

Access: every role. Belongs to the sign-in that is used, and ends with it. With PUSH_PROVIDER=mock nothing is sent, and isTest is true.

**Role:** Signed in, every role

Request:

```json
{
  "token": "test-5b1b7f0e-0f2f-4a51-9f0e-6d3f0c1f2a3b"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "isTest": true
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

#### `DELETE /me/push-token`

No more messages on this device.

Access: every role.

**Role:** Signed in, every role

Reply 200:

```json
{
  "success": true,
  "data": {
    "stopped": true
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

### Files in detail

#### `POST /files`

Step 1 of 3: get a signed upload link.

Access: any signed-in account. Step 2 is to send the file itself to uploadUrl with PUT and the same Content-Type. The link lasts 10 minutes and accepts only this size and type. Step 3 is POST /files/{fileId}/complete. Later phases add more purposes.

**Role:** Signed in, every role

Request:

```json
{
  "purpose": "prescription",
  "mimeType": "image/png",
  "sizeBytes": 3969
}
```

Reply 201:

```json
{
  "success": true,
  "data": {
    "fileId": "01MAF0756X4JZTWQ85XY65ACC7",
    "uploadUrl": "https://storage.example.com/uploads/01JFQ8Z6Y3M4N5P6Q7R8S9T0VW?signature=…",
    "expiresInSeconds": 600
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | ACCOUNT_SUSPENDED |
| 429 | RATE_LIMITED |

#### `POST /files/{fileId}/complete`

Step 3 of 3: check the real type and size of the upload.

Access: the account that started the upload. The file is moved out of reach of the upload link before it is checked.

**Role:** Signed in, every role

| Parameter | In | Needed | Value |
|---|---|---|---|
| `fileId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF0756X4JZTWQ85XY65ACC7",
    "mimeType": "image/png",
    "sizeBytes": 3969,
    "status": "ready"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | ACCOUNT_SUSPENDED |
| 404 | NOT_FOUND |
| 409 | NOT_UPLOADED |
| 422 | FILE_REJECTED |
| 429 | RATE_LIMITED |

#### `GET /files/{fileId}/link`

Get a viewing link that works for 2 minutes.

Access: the account that uploaded the file, the pharmacy that holds the order now, and for documents of a pharmacy an administrator. Opening a prescription or a business document is recorded in the audit log. A bill can be opened by its customer and by the pharmacy that made it.

**Role:** Signed in, every role

| Parameter | In | Needed | Value |
|---|---|---|---|
| `fileId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": {
    "url": "https://storage.example.com/files/01JFQ8Z6Y3M4N5P6Q7R8S9T0VW?signature=…",
    "expiresInSeconds": 120
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | ACCOUNT_SUSPENDED |
| 404 | NOT_FOUND |
| 429 | RATE_LIMITED |

### Customer addresses in detail

#### `GET /customer/addresses`

List saved addresses.

Access: customer. The default address comes first.

**Role:** customer

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01MAF0755SKFKVXK0P7KEEYMWH",
      "label": "home",
      "contactName": "Asha Rao",
      "contactPhone": "+919876543210",
      "line1": "8-2-120, Road 12",
      "city": "Hyderabad",
      "district": "Hyderabad",
      "state": "Telangana",
      "pincode": "500034",
      "latitude": 17.4156,
      "longitude": 78.4347,
      "isDefault": true,
      "landmark": "City park"
    }
  ],
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 429 | RATE_LIMITED |

#### `POST /customer/addresses`

Add an address.

Access: customer. The place must be inside a service area. The first address becomes the default.

**Role:** customer

Request:

```json
{
  "label": "home",
  "contactName": "Asha Rao",
  "contactPhone": "9876543210",
  "line1": "8-2-120, Road 12",
  "landmark": "City park",
  "city": "Hyderabad",
  "district": "Hyderabad",
  "state": "Telangana",
  "pincode": "500034",
  "latitude": 17.4156,
  "longitude": 78.4347
}
```

Reply 201:

```json
{
  "success": true,
  "data": {
    "id": "01MAF0755SKFKVXK0P7KEEYMWH",
    "label": "home",
    "contactName": "Asha Rao",
    "contactPhone": "+919876543210",
    "line1": "8-2-120, Road 12",
    "city": "Hyderabad",
    "district": "Hyderabad",
    "state": "Telangana",
    "pincode": "500034",
    "latitude": 17.4156,
    "longitude": 78.4347,
    "isDefault": true,
    "landmark": "City park"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 409 | TOO_MANY_ADDRESSES |
| 422 | OUTSIDE_SERVICE_AREA |
| 429 | RATE_LIMITED |

#### `PATCH /customer/addresses/{addressId}`

Edit an address.

Access: the customer who saved it. Send only what changes. An empty line2 or landmark clears it. Orders already sent keep the old address.

**Role:** customer

| Parameter | In | Needed | Value |
|---|---|---|---|
| `addressId` | path | yes | string |

Request:

```json
{
  "landmark": "",
  "label": "office"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF0755SKFKVXK0P7KEEYMWH",
    "label": "office",
    "contactName": "Asha Rao",
    "contactPhone": "+919876543210",
    "line1": "8-2-120, Road 12",
    "city": "Hyderabad",
    "district": "Hyderabad",
    "state": "Telangana",
    "pincode": "500034",
    "latitude": 17.4156,
    "longitude": 78.4347,
    "isDefault": true
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 404 | NOT_FOUND |
| 422 | OUTSIDE_SERVICE_AREA |
| 429 | RATE_LIMITED |

#### `DELETE /customer/addresses/{addressId}`

Archive an address.

Access: the customer who saved it. Orders already sent keep their copy.

**Role:** customer

| Parameter | In | Needed | Value |
|---|---|---|---|
| `addressId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": {
    "ok": true
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 404 | NOT_FOUND |
| 429 | RATE_LIMITED |

### Medicine catalogue in detail

#### `GET /medicines`

Search by brand or generic name.

Access: public. Finds brand and generic names, also by the beginning of a word.

**Role:** Nobody needs to sign in

| Parameter | In | Needed | Value |
|---|---|---|---|
| `q` | query | no | string |
| `category` | query | no | string |
| `form` | query | no | string |
| `cursor` | query | no | integer, from 0, to 1000, default 0 |
| `limit` | query | no | integer, from 1, to 50, default 20 |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01DEM0MED00000000000000005",
      "categorySlug": "diabetes",
      "brandName": "Glucodem",
      "genericName": "Metformin",
      "manufacturer": "Demo Pharma B",
      "dosageForm": "tablet",
      "strength": "500 mg",
      "packSize": "strip of 10",
      "drugSchedule": "H",
      "prescriptionRule": "required",
      "listedNearby": true
    }
  ],
  "meta": {
    "requestId": "req_7f3a",
    "nextCursor": "1"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 429 | RATE_LIMITED |

#### `GET /medicines/suggestions`

Fast suggestions while typing.

Access: public. At most 8 suggestions while someone types.

**Role:** Nobody needs to sign in

| Parameter | In | Needed | Value |
|---|---|---|---|
| `q` | query | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01DEM0MED00000000000000001",
      "brandName": "Demofen",
      "label": "Demofen 500 mg tablet",
      "genericName": "Paracetamol"
    },
    {
      "id": "01DEM0MED00000000000000008",
      "brandName": "Demofen Junior",
      "label": "Demofen Junior 250 mg/5 ml syrup",
      "genericName": "Paracetamol"
    }
  ],
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 429 | RATE_LIMITED |

#### `GET /medicines/{medicineId}`

Medicine details and prescription rule.

Access: public.

**Role:** Nobody needs to sign in

| Parameter | In | Needed | Value |
|---|---|---|---|
| `medicineId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01DEM0MED00000000000000001",
    "categorySlug": "pain-and-fever",
    "brandName": "Demofen",
    "genericName": "Paracetamol",
    "manufacturer": "Demo Pharma A",
    "dosageForm": "tablet",
    "strength": "500 mg",
    "packSize": "strip of 10",
    "drugSchedule": "none",
    "prescriptionRule": "not_required",
    "listedNearby": true
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 404 | NOT_FOUND |
| 429 | RATE_LIMITED |

#### `GET /medicines/{medicineId}/alternatives`

Same generic, strength and form.

Access: public. The same contents, strength and form from other makers. This is information, not a substitution: a customer must approve any substitute.

**Role:** Nobody needs to sign in

| Parameter | In | Needed | Value |
|---|---|---|---|
| `medicineId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01DEM0MED00000000000000002",
      "categorySlug": "pain-and-fever",
      "brandName": "Paracalm",
      "genericName": "Paracetamol",
      "manufacturer": "Demo Pharma B",
      "dosageForm": "tablet",
      "strength": "500 mg",
      "packSize": "strip of 15",
      "drugSchedule": "none",
      "prescriptionRule": "not_required",
      "listedNearby": true
    }
  ],
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 404 | NOT_FOUND |
| 429 | RATE_LIMITED |

#### `GET /medicine-categories`

Category tree.

Access: public.

**Role:** Nobody needs to sign in

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": 1,
      "slug": "pain-and-fever",
      "name": "Pain and fever",
      "sortOrder": 1,
      "isActive": true
    },
    {
      "id": 2,
      "slug": "cold-and-allergy",
      "name": "Cold and allergy",
      "sortOrder": 2,
      "isActive": true
    }
  ],
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 429 | RATE_LIMITED |

#### `GET /pharmacies`

Eligible pharmacies near an address.

Access: customer. Approved pharmacies that take requests now, in the same district and within the search distance, nearest first. listedItems is returned when medicineIds is sent: how many of them the pharmacy lists. It does not promise stock.

**Role:** customer

| Parameter | In | Needed | Value |
|---|---|---|---|
| `addressId` | query | yes | string |
| `q` | query | no | string |
| `medicineIds` | query | no | string |
| `cursor` | query | no | integer, from 0, to 1000, default 0 |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01MAEZZ9JE0D0R6KMSA3W62G5E",
      "name": "Panjagutta Demo Medicals",
      "area": "Panjagutta",
      "distanceMeters": 1999,
      "isOpen": true,
      "ratingAverage": 0,
      "ratingCount": 0,
      "listedItems": 2
    },
    {
      "id": "01MAEZZ9ATK784ZH1KZ71A0N4F",
      "name": "Ameerpet Demo Chemists",
      "area": "Ameerpet",
      "distanceMeters": 2831,
      "isOpen": true,
      "ratingAverage": 0,
      "ratingCount": 0,
      "listedItems": 2
    }
  ],
  "meta": {
    "requestId": "req_7f3a",
    "nextCursor": null
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 422 | OUTSIDE_SERVICE_AREA |
| 429 | RATE_LIMITED |

#### `GET /pharmacies/{pharmacyId}`

Pharmacy profile and reviews.

Access: customer. Only an approved pharmacy. The licence numbers and the pharmacist are shown so that a customer can check them.

**Role:** customer

| Parameter | In | Needed | Value |
|---|---|---|---|
| `pharmacyId` | path | yes | ULID |

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAEZZ9ATK784ZH1KZ71A0N4F",
    "name": "Ameerpet Demo Chemists",
    "address": "Demo Road, Ameerpet, Hyderabad 500016",
    "licenceNumbers": [
      "DEMO-20-1"
    ],
    "pharmacistName": "Demo Pharmacist",
    "openingHours": {
      "fri": [
        [
          "08:00",
          "22:00"
        ]
      ],
      "mon": [
        [
          "08:00",
          "22:00"
        ]
      ],
      "sat": [
        [
          "08:00",
          "22:00"
        ]
      ],
      "sun": [
        [
          "08:00",
          "22:00"
        ]
      ],
      "thu": [
        [
          "08:00",
          "22:00"
        ]
      ],
      "tue": [
        [
          "08:00",
          "22:00"
        ]
      ],
      "wed": [
        [
          "08:00",
          "22:00"
        ]
      ]
    },
    "isOpen": true,
    "ratingAverage": 4.67,
    "ratingCount": 3,
    "reviews": [
      {
        "subject": "pharmacy",
        "rating": 5,
        "comment": "Packed well",
        "createdAt": "2026-12-22T16:24:18.943Z"
      },
      {
        "subject": "pharmacy",
        "rating": 5,
        "comment": "Packed well",
        "createdAt": "2026-12-22T16:24:06.882Z"
      },
      {
        "subject": "pharmacy",
        "rating": 4,
        "comment": "Fast answer and careful packing",
        "createdAt": "2026-12-22T16:13:05.306Z"
      }
    ]
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 404 | NOT_FOUND |
| 429 | RATE_LIMITED |

#### `GET /service-areas`

Places and districts we deliver to.

Access: public.

**Role:** Nobody needs to sign in

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "name": "Hyderabad",
      "state": "Telangana",
      "districts": [
        "Hyderabad",
        "Medchal-Malkajgiri",
        "Rangareddy",
        "Sangareddy"
      ],
      "latitude": 17.385,
      "longitude": 78.4867,
      "radiusKm": 25
    }
  ],
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 429 | RATE_LIMITED |

#### `GET /medicines/{medicineId}/image`

Picture of a medicine.

Access: public. Sends the browser to a link that works for a short time.

**Role:** Nobody needs to sign in

| Parameter | In | Needed | Value |
|---|---|---|---|
| `medicineId` | path | yes | ULID |

Reply 302: The address of the picture is in the Location header

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 404 | NOT_FOUND |
| 429 | RATE_LIMITED |

### Medicine requests in detail

#### `POST /customer/requests`

Submit a request; needs an Idempotency-Key header.

Access: customer. Send a new Idempotency-Key for each request; sending the same key again returns the same request with status 200. Names, strengths and prescription rules come from the catalogue, not from the caller. In selected mode only that pharmacy is asked. In nearby mode the open, eligible pharmacies in the nearest distance step are asked at once. The status is then finding_pharmacy, or no_pharmacy_found when there is nobody to ask.

**Role:** customer

| Parameter | In | Needed | Value |
|---|---|---|---|
| `Idempotency-Key` | header | yes | string |

Request:

```json
{
  "selectionMode": "selected",
  "pharmacyId": "01MAEZZ9JE0D0R6KMSA3W62G5E",
  "addressId": "01MAF0755SKFKVXK0P7KEEYMWH",
  "items": [
    {
      "medicineId": "01DEM0MED00000000000000005",
      "medicineName": "Glucodem",
      "quantity": 2,
      "unit": "strip"
    },
    {
      "medicineName": "Cotton wool",
      "quantity": 1,
      "unit": "pack",
      "allowSubstitute": true
    }
  ],
  "prescriptions": [
    {
      "fileId": "01MAF0756X4JZTWQ85XY65ACC7",
      "patientName": "Asha Rao",
      "issuedOn": "2026-12-20"
    }
  ],
  "instructions": "Please call before you come"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF0758BY7DAPQGABNQAVPBG",
    "requestNumber": "PC-261222-HQFND",
    "selectionMode": "selected",
    "status": "submitted",
    "statusLabel": "Request sent",
    "preparationStatus": "not_started",
    "items": [
      {
        "id": "1",
        "medicineId": "01DEM0MED00000000000000005",
        "medicineName": "Glucodem",
        "strength": "500 mg",
        "dosageForm": "tablet",
        "quantity": 2,
        "unit": "strip of 10",
        "allowSubstitute": false
      },
      {
        "id": "2",
        "medicineName": "Cotton wool",
        "quantity": 1,
        "unit": "pack",
        "allowSubstitute": true
      }
    ],
    "createdAt": "2026-12-22T13:49:24.626Z",
    "instructions": "Please call before you come",
    "delivery": {
      "address": "8-2-120, Road 12, Hyderabad, Telangana 500034",
      "contactName": "Asha Rao",
      "contactPhone": "+919876543210"
    },
    "pharmacy": {
      "id": "01MAEZZ9JE0D0R6KMSA3W62G5E",
      "name": "Panjagutta Demo Medicals",
      "area": "Panjagutta"
    },
    "prescriptions": [
      {
        "fileId": "01MAF0756X4JZTWQ85XY65ACC7",
        "mimeType": "image/png",
        "patientName": "Asha Rao",
        "prescriberName": null,
        "issuedOn": "2026-12-20"
      }
    ],
    "timeline": [
      {
        "status": "submitted",
        "label": "Request sent",
        "at": "2026-12-22T13:49:24.628Z"
      }
    ],
    "canCancel": true,
    "canChangePharmacy": false,
    "canAddPrescription": true,
    "canRequestRefund": false,
    "reviews": [],
    "canReview": []
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

Reply 201:

```json
{
  "success": true,
  "data": {
    "id": "01MAF0758BY7DAPQGABNQAVPBG",
    "requestNumber": "PC-261222-HQFND",
    "selectionMode": "selected",
    "status": "submitted",
    "statusLabel": "Request sent",
    "preparationStatus": "not_started",
    "items": [
      {
        "id": "1",
        "medicineId": "01DEM0MED00000000000000005",
        "medicineName": "Glucodem",
        "strength": "500 mg",
        "dosageForm": "tablet",
        "quantity": 2,
        "unit": "strip of 10",
        "allowSubstitute": false
      },
      {
        "id": "2",
        "medicineName": "Cotton wool",
        "quantity": 1,
        "unit": "pack",
        "allowSubstitute": true
      }
    ],
    "createdAt": "2026-12-22T13:49:24.626Z",
    "instructions": "Please call before you come",
    "delivery": {
      "address": "8-2-120, Road 12, Hyderabad, Telangana 500034",
      "contactName": "Asha Rao",
      "contactPhone": "+919876543210"
    },
    "pharmacy": {
      "id": "01MAEZZ9JE0D0R6KMSA3W62G5E",
      "name": "Panjagutta Demo Medicals",
      "area": "Panjagutta"
    },
    "prescriptions": [
      {
        "fileId": "01MAF0756X4JZTWQ85XY65ACC7",
        "mimeType": "image/png",
        "patientName": "Asha Rao",
        "prescriberName": null,
        "issuedOn": "2026-12-20"
      }
    ],
    "timeline": [
      {
        "status": "submitted",
        "label": "Request sent",
        "at": "2026-12-22T13:49:24.628Z"
      }
    ],
    "canCancel": true,
    "canChangePharmacy": false,
    "canAddPrescription": true,
    "canRequestRefund": false,
    "reviews": [],
    "canReview": []
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 404 | NOT_FOUND |
| 409 | PHARMACY_NOT_ACCEPTING |
| 422 | PRESCRIPTION_REQUIRED, MEDICINE_NOT_ORDERABLE, FILE_NOT_USABLE, OUTSIDE_SERVICE_AREA |
| 429 | RATE_LIMITED |

#### `GET /customer/requests`

Order history.

Access: customer. Newest first. status is active or finished.

**Role:** customer

| Parameter | In | Needed | Value |
|---|---|---|---|
| `status` | query | no | active, finished |
| `cursor` | query | no | string |
| `limit` | query | no | integer, from 1, to 50, default 20 |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01MAF0758BY7DAPQGABNQAVPBG",
      "requestNumber": "PC-261222-HQFND",
      "selectionMode": "selected",
      "status": "submitted",
      "statusLabel": "Request sent",
      "preparationStatus": "not_started",
      "items": [
        {
          "id": "1",
          "medicineId": "01DEM0MED00000000000000005",
          "medicineName": "Glucodem",
          "strength": "500 mg",
          "dosageForm": "tablet",
          "quantity": 2,
          "unit": "strip of 10",
          "allowSubstitute": false
        },
        {
          "id": "2",
          "medicineName": "Cotton wool",
          "quantity": 1,
          "unit": "pack",
          "allowSubstitute": true
        }
      ],
      "createdAt": "2026-12-22T13:49:24.626Z"
    }
  ],
  "meta": {
    "requestId": "req_7f3a",
    "nextCursor": null
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 429 | RATE_LIMITED |

#### `GET /customer/requests/{requestId}`

Full order with timeline.

Access: the customer who sent it.

**Role:** customer

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF1VE0CT8770RWPMA89STQ8",
    "requestNumber": "PC-261222-GKCAM",
    "selectionMode": "selected",
    "status": "quotation_pending_approval",
    "statusLabel": "Quotation ready for you",
    "preparationStatus": "not_started",
    "items": [
      {
        "id": "1",
        "medicineId": "01DEM0MED00000000000000001",
        "medicineName": "Demofen",
        "strength": "500 mg",
        "dosageForm": "tablet",
        "quantity": 2,
        "unit": "strip of 10",
        "allowSubstitute": true
      },
      {
        "id": "2",
        "medicineId": "01DEM0MED00000000000000005",
        "medicineName": "Glucodem",
        "strength": "500 mg",
        "dosageForm": "tablet",
        "quantity": 1,
        "unit": "strip of 10",
        "allowSubstitute": false
      }
    ],
    "createdAt": "2026-12-22T14:17:57.525Z",
    "instructions": "Please call before you come",
    "delivery": {
      "address": "Road 12, Banjara Hills, Hyderabad, Telangana 500034",
      "contactName": "Asha Rao",
      "contactPhone": "+919876543210",
      "addressId": "01MAF1VDK85028WW8R794DJG21"
    },
    "pharmacy": {
      "id": "01MAF1VDM2ZFRV2QETZMWEXDY1",
      "name": "Ameerpet Demo Chemists",
      "area": "Ameerpet"
    },
    "quotation": {
      "id": "01MAF1VE6T92Q938P4Z1JQ2EFD",
      "requestId": "01MAF1VE0CT8770RWPMA89STQ8",
      "requestNumber": "PC-261222-GKCAM",
      "pharmacyName": "Ameerpet Demo Chemists",
      "version": 2,
      "status": "submitted",
      "items": [
        {
          "id": "1",
          "requestItemId": "1",
          "lineType": "substitute",
          "requestedName": "Demofen",
          "requestedQuantity": 2,
          "medicineId": "01DEM0MED00000000000000002",
          "medicineName": "Paracalm",
          "strength": "500 mg",
          "quantity": 2,
          "unit": "strip of 15",
          "mrp": "40.00",
          "unitPrice": "28.00",
          "taxPercent": 5,
          "lineTotal": "56.00",
          "substitutionReason": "Demofen is out of stock",
          "customerDecision": "pending"
        },
        {
          "id": "2",
          "requestItemId": "2",
          "lineType": "requested",
          "requestedName": "Glucodem",
          "requestedQuantity": 1,
          "medicineId": "01DEM0MED00000000000000005",
          "medicineName": "Glucodem",
          "strength": "500 mg",
          "quantity": 1,
          "unit": "strip of 10",
          "mrp": "60.00",
          "unitPrice": "55.00",
          "taxPercent": 5,
          "lineTotal": "55.00",
          "customerDecision": "not_needed"
        }
      ],
      "medicineTotal": "111.00",
      "discount": "5.00",
      "deliveryFee": "40.00",
      "platformFee": "5.00",
      "serviceTax": "8.10",
      "grandTotal": "159.10",
      "revisionReason": "Lower price",
      "submittedAt": "2026-12-22T14:17:57.732Z",
      "validUntil": "2026-12-22T14:47:57.732Z"
    },
    "answerBefore": "2026-12-22T14:47:57.733Z",
    "prescriptions": [
      {
        "fileId": "01MAF1VDZJZAZ7CET3JK5GGNTZ",
        "mimeType": "image/png",
        "patientName": "Asha Rao",
        "prescriberName": "Dr Mehta",
        "issuedOn": "2026-12-20"
      }
    ],
    "timeline": [
      {
        "status": "submitted",
        "label": "Request sent",
        "at": "2026-12-22T14:17:57.528Z"
      },
      {
        "status": "pharmacy_reserved",
        "label": "A pharmacy accepted",
        "at": "2026-12-22T14:17:57.580Z"
      },
      {
        "status": "pharmacy_reviewing",
        "label": "The pharmacy is checking your request",
        "at": "2026-12-22T14:17:57.599Z"
      },
      {
        "status": "quotation_pending_approval",
        "label": "Quotation ready for you",
        "at": "2026-12-22T14:17:57.692Z"
      }
    ],
    "canCancel": true,
    "canAddPrescription": false,
    "canChangePharmacy": false,
    "canRequestRefund": false,
    "reviews": [],
    "canReview": []
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 404 | NOT_FOUND |
| 429 | RATE_LIMITED |

#### `POST /customer/requests/{requestId}/prescriptions`

Add a prescription.

Access: the customer who sent it, until a pharmacy starts its check.

**Role:** customer

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | string |

Request:

```json
{
  "fileId": "01MAF0757P6W6K9QBN5H8BYGRC",
  "patientName": "Asha Rao"
}
```

Reply 201:

```json
{
  "success": true,
  "data": {
    "id": "01MAF0758BY7DAPQGABNQAVPBG",
    "requestNumber": "PC-261222-HQFND",
    "selectionMode": "selected",
    "status": "submitted",
    "statusLabel": "Request sent",
    "preparationStatus": "not_started",
    "items": [
      {
        "id": "1",
        "medicineId": "01DEM0MED00000000000000005",
        "medicineName": "Glucodem",
        "strength": "500 mg",
        "dosageForm": "tablet",
        "quantity": 2,
        "unit": "strip of 10",
        "allowSubstitute": false
      },
      {
        "id": "2",
        "medicineName": "Cotton wool",
        "quantity": 1,
        "unit": "pack",
        "allowSubstitute": true
      }
    ],
    "createdAt": "2026-12-22T13:49:24.626Z",
    "instructions": "Please call before you come",
    "delivery": {
      "address": "8-2-120, Road 12, Hyderabad, Telangana 500034",
      "contactName": "Asha Rao",
      "contactPhone": "+919876543210"
    },
    "pharmacy": {
      "id": "01MAEZZ9JE0D0R6KMSA3W62G5E",
      "name": "Panjagutta Demo Medicals",
      "area": "Panjagutta"
    },
    "prescriptions": [
      {
        "fileId": "01MAF0756X4JZTWQ85XY65ACC7",
        "mimeType": "image/png",
        "patientName": "Asha Rao",
        "prescriberName": null,
        "issuedOn": "2026-12-20"
      },
      {
        "fileId": "01MAF0757P6W6K9QBN5H8BYGRC",
        "mimeType": "image/png",
        "patientName": "Asha Rao",
        "prescriberName": null,
        "issuedOn": null
      }
    ],
    "timeline": [
      {
        "status": "submitted",
        "label": "Request sent",
        "at": "2026-12-22T13:49:24.628Z"
      }
    ],
    "canCancel": true,
    "canChangePharmacy": false,
    "canAddPrescription": true,
    "canRequestRefund": false,
    "reviews": [],
    "canReview": []
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS, TOO_MANY_PRESCRIPTIONS |
| 422 | FILE_NOT_USABLE |
| 429 | RATE_LIMITED |

#### `POST /customer/requests/{requestId}/change-pharmacy`

After a decline or no match, ask another pharmacy or switch to nearby.

Access: the customer who sent it, after no pharmacy was found or the chosen one declined. A pharmacy that just declined is not asked again, but repeating a search that found nobody asks everyone again.

**Role:** customer

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | string |

Request:

```json
{
  "selectionMode": "nearby"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF0758BY7DAPQGABNQAVPBG",
    "requestNumber": "PC-261222-HQFND",
    "selectionMode": "selected",
    "status": "submitted",
    "statusLabel": "Request sent",
    "preparationStatus": "not_started",
    "items": [
      {
        "id": "1",
        "medicineId": "01DEM0MED00000000000000005",
        "medicineName": "Glucodem",
        "strength": "500 mg",
        "dosageForm": "tablet",
        "quantity": 2,
        "unit": "strip of 10",
        "allowSubstitute": false
      },
      {
        "id": "2",
        "medicineName": "Cotton wool",
        "quantity": 1,
        "unit": "pack",
        "allowSubstitute": true
      }
    ],
    "createdAt": "2026-12-22T13:49:24.626Z",
    "instructions": "Please call before you come",
    "delivery": {
      "address": "8-2-120, Road 12, Hyderabad, Telangana 500034",
      "contactName": "Asha Rao",
      "contactPhone": "+919876543210"
    },
    "pharmacy": {
      "id": "01MAEZZ9JE0D0R6KMSA3W62G5E",
      "name": "Panjagutta Demo Medicals",
      "area": "Panjagutta"
    },
    "prescriptions": [
      {
        "fileId": "01MAF0756X4JZTWQ85XY65ACC7",
        "mimeType": "image/png",
        "patientName": "Asha Rao",
        "prescriberName": null,
        "issuedOn": "2026-12-20"
      },
      {
        "fileId": "01MAF0757P6W6K9QBN5H8BYGRC",
        "mimeType": "image/png",
        "patientName": "Asha Rao",
        "prescriberName": null,
        "issuedOn": null
      }
    ],
    "timeline": [
      {
        "status": "submitted",
        "label": "Request sent",
        "at": "2026-12-22T13:49:24.628Z"
      }
    ],
    "canCancel": true,
    "canChangePharmacy": false,
    "canAddPrescription": true,
    "canRequestRefund": false,
    "reviews": [],
    "canReview": []
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS, PHARMACY_NOT_ACCEPTING |
| 429 | RATE_LIMITED |

#### `POST /customer/requests/{requestId}/cancel`

Cancel before collection.

Access: the customer who sent it, until a rider has it. A pharmacy that holds the request is released. A paid order is refunded in full.

**Role:** customer

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | string |

Request:

```json
{
  "reason": "Found it at home"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF0758BY7DAPQGABNQAVPBG",
    "requestNumber": "PC-261222-HQFND",
    "selectionMode": "selected",
    "status": "cancelled",
    "statusLabel": "Cancelled",
    "preparationStatus": "not_started",
    "items": [
      {
        "id": "1",
        "medicineId": "01DEM0MED00000000000000005",
        "medicineName": "Glucodem",
        "strength": "500 mg",
        "dosageForm": "tablet",
        "quantity": 2,
        "unit": "strip of 10",
        "allowSubstitute": false
      },
      {
        "id": "2",
        "medicineName": "Cotton wool",
        "quantity": 1,
        "unit": "pack",
        "allowSubstitute": true
      }
    ],
    "createdAt": "2026-12-22T13:49:24.626Z",
    "instructions": "Please call before you come",
    "delivery": {
      "address": "8-2-120, Road 12, Hyderabad, Telangana 500034",
      "contactName": "Asha Rao",
      "contactPhone": "+919876543210"
    },
    "pharmacy": {
      "id": "01MAEZZ9JE0D0R6KMSA3W62G5E",
      "name": "Panjagutta Demo Medicals",
      "area": "Panjagutta"
    },
    "prescriptions": [
      {
        "fileId": "01MAF0756X4JZTWQ85XY65ACC7",
        "mimeType": "image/png",
        "patientName": "Asha Rao",
        "prescriberName": null,
        "issuedOn": "2026-12-20"
      },
      {
        "fileId": "01MAF0757P6W6K9QBN5H8BYGRC",
        "mimeType": "image/png",
        "patientName": "Asha Rao",
        "prescriberName": null,
        "issuedOn": null
      }
    ],
    "timeline": [
      {
        "status": "submitted",
        "label": "Request sent",
        "at": "2026-12-22T13:49:24.628Z"
      },
      {
        "status": "cancelled",
        "label": "Cancelled",
        "at": "2026-12-22T13:49:24.681Z"
      }
    ],
    "cancellationReason": "Found it at home",
    "canCancel": false,
    "canChangePharmacy": false,
    "canAddPrescription": false,
    "canRequestRefund": false,
    "reviews": [],
    "canReview": []
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 404 | NOT_FOUND |
| 409 | TOO_LATE_TO_CANCEL |
| 429 | RATE_LIMITED |

#### `POST /customer/requests/{requestId}/reorder`

Copy the items into a new draft; prescriptions are not reused.

Access: the customer who sent it. Returns the items for a new list and creates nothing. Prescriptions are not copied.

**Role:** customer

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": {
    "items": [
      {
        "medicineId": "01DEM0MED00000000000000005",
        "medicineName": "Glucodem",
        "strength": "500 mg",
        "dosageForm": "tablet",
        "quantity": 2,
        "unit": "strip of 10",
        "allowSubstitute": false,
        "prescriptionRule": "required"
      },
      {
        "medicineName": "Cotton wool",
        "quantity": 1,
        "unit": "pack",
        "allowSubstitute": true,
        "prescriptionRule": "not_required"
      }
    ],
    "skippedNames": [],
    "prescriptionNeeded": true
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 404 | NOT_FOUND |
| 429 | RATE_LIMITED |

#### `GET /customer/requests/{requestId}/tracking`

Follow the rider.

Access: the customer of the order, from the moment a rider has it until the delivery.

**Role:** customer

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": {
    "requestId": "01MAF6YNW5JY5TV1R7MFCY4AXS",
    "status": "rider_to_customer",
    "rider": {
      "name": "Demo",
      "vehicleType": "motorcycle",
      "vehicleNumber": "TS00DE0001",
      "phone": "+919000000003"
    },
    "pharmacy": {
      "name": "Ameerpet Demo Chemists",
      "latitude": 17.4375,
      "longitude": 78.4483
    },
    "destination": {
      "latitude": 17.43,
      "longitude": 78.44
    },
    "headingTo": "customer",
    "position": {
      "latitude": 17.4376,
      "longitude": 78.4484,
      "recordedAt": "2026-12-22T15:47:07.514Z",
      "isStale": false
    },
    "etaMinutes": 6
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | NOT_TRACKABLE |
| 429 | RATE_LIMITED |

#### `GET /customer/requests/{requestId}/delivery-code`

Code for the rider at the door.

Access: the customer of the order, while the package is on its way. A code that ran out is replaced here. Wrong tries are not given back.

**Role:** customer

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": {
    "code": "482913",
    "expiresAt": "2026-12-22T21:47:07.466Z",
    "isLocked": false
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS |
| 429 | RATE_LIMITED |

#### `GET /customer/requests/{requestId}/bill`

Download link for the bill.

Access: the customer of the order. The link works for a short time.

**Role:** customer

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": {
    "url": "http://localhost:4000/dev-storage/…",
    "expiresInSeconds": 120
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 429 | RATE_LIMITED |

#### `POST /customer/requests/{requestId}/reviews`

Rate the pharmacy or rider.

Access: the customer of the order, once for each, within 30 days after the delivery. Only administrators read the review of a rider.

**Role:** customer

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | string |

Request:

```json
{
  "subject": "pharmacy",
  "rating": 5,
  "comment": "Packed well"
}
```

Reply 201:

```json
{
  "success": true,
  "data": {
    "subject": "pharmacy",
    "rating": 5,
    "comment": "Packed well",
    "createdAt": "2026-12-22T16:24:18.943Z"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | ALREADY_REVIEWED, WRONG_STATUS |
| 429 | RATE_LIMITED |

### Quotations for the customer in detail

#### `GET /customer/requests/{requestId}/quotations`

Every quotation, newest first.

Access: the customer who sent the request. Drafts are not shown.

**Role:** customer

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01MAF1VE6T92Q938P4Z1JQ2EFD",
      "requestId": "01MAF1VE0CT8770RWPMA89STQ8",
      "requestNumber": "PC-261222-GKCAM",
      "pharmacyName": "Ameerpet Demo Chemists",
      "version": 2,
      "status": "submitted",
      "items": [
        {
          "id": "1",
          "requestItemId": "1",
          "lineType": "substitute",
          "requestedName": "Demofen",
          "requestedQuantity": 2,
          "medicineId": "01DEM0MED00000000000000002",
          "medicineName": "Paracalm",
          "strength": "500 mg",
          "quantity": 2,
          "unit": "strip of 15",
          "mrp": "40.00",
          "unitPrice": "28.00",
          "taxPercent": 5,
          "lineTotal": "56.00",
          "substitutionReason": "Demofen is out of stock",
          "customerDecision": "pending"
        },
        {
          "id": "2",
          "requestItemId": "2",
          "lineType": "requested",
          "requestedName": "Glucodem",
          "requestedQuantity": 1,
          "medicineId": "01DEM0MED00000000000000005",
          "medicineName": "Glucodem",
          "strength": "500 mg",
          "quantity": 1,
          "unit": "strip of 10",
          "mrp": "60.00",
          "unitPrice": "55.00",
          "taxPercent": 5,
          "lineTotal": "55.00",
          "customerDecision": "not_needed"
        }
      ],
      "medicineTotal": "111.00",
      "discount": "5.00",
      "deliveryFee": "40.00",
      "platformFee": "5.00",
      "serviceTax": "8.10",
      "grandTotal": "159.10",
      "revisionReason": "Lower price",
      "submittedAt": "2026-12-22T14:17:57.732Z",
      "validUntil": "2026-12-22T14:47:57.732Z"
    },
    {
      "id": "01MAF1VE43AN10M7AJ6Y5QXK9V",
      "requestId": "01MAF1VE0CT8770RWPMA89STQ8",
      "requestNumber": "PC-261222-GKCAM",
      "pharmacyName": "Ameerpet Demo Chemists",
      "version": 1,
      "status": "superseded",
      "items": [
        {
          "id": "1",
          "requestItemId": "1",
          "lineType": "substitute",
          "requestedName": "Demofen",
          "requestedQuantity": 2,
          "medicineId": "01DEM0MED00000000000000002",
          "medicineName": "Paracalm",
          "strength": "500 mg",
          "quantity": 2,
          "unit": "strip of 15",
          "mrp": "40.00",
          "unitPrice": "30.00",
          "taxPercent": 5,
          "lineTotal": "60.00",
          "substitutionReason": "Demofen is out of stock",
          "customerDecision": "pending"
        },
        {
          "id": "2",
          "requestItemId": "2",
          "lineType": "requested",
          "requestedName": "Glucodem",
          "requestedQuantity": 1,
          "medicineId": "01DEM0MED00000000000000005",
          "medicineName": "Glucodem",
          "strength": "500 mg",
          "quantity": 1,
          "unit": "strip of 10",
          "mrp": "60.00",
          "unitPrice": "55.00",
          "taxPercent": 5,
          "lineTotal": "55.00",
          "customerDecision": "not_needed"
        }
      ],
      "medicineTotal": "115.00",
      "discount": "5.00",
      "deliveryFee": "40.00",
      "platformFee": "5.00",
      "serviceTax": "8.10",
      "grandTotal": "163.10",
      "notes": "Take after food",
      "submittedAt": "2026-12-22T14:17:57.689Z",
      "validUntil": "2026-12-22T14:47:57.689Z"
    }
  ],
  "meta": {
    "requestId": "req_7f3a",
    "nextCursor": null
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 404 | NOT_FOUND |
| 429 | RATE_LIMITED |

#### `POST /customer/quotations/{quotationId}/substitutions/{itemId}`

Approve or reject one alternative; totals are recalculated.

Access: the customer who sent the request. The answer can change until the quotation is accepted.

**Role:** customer

| Parameter | In | Needed | Value |
|---|---|---|---|
| `quotationId` | path | yes | string |
| `itemId` | path | yes | string |

Request:

```json
{
  "decision": "approved"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF1VE6T92Q938P4Z1JQ2EFD",
    "requestId": "01MAF1VE0CT8770RWPMA89STQ8",
    "requestNumber": "PC-261222-GKCAM",
    "pharmacyName": "Ameerpet Demo Chemists",
    "version": 2,
    "status": "submitted",
    "items": [
      {
        "id": "1",
        "requestItemId": "1",
        "lineType": "substitute",
        "requestedName": "Demofen",
        "requestedQuantity": 2,
        "medicineId": "01DEM0MED00000000000000002",
        "medicineName": "Paracalm",
        "strength": "500 mg",
        "quantity": 2,
        "unit": "strip of 15",
        "mrp": "40.00",
        "unitPrice": "28.00",
        "taxPercent": 5,
        "lineTotal": "56.00",
        "substitutionReason": "Demofen is out of stock",
        "customerDecision": "approved"
      },
      {
        "id": "2",
        "requestItemId": "2",
        "lineType": "requested",
        "requestedName": "Glucodem",
        "requestedQuantity": 1,
        "medicineId": "01DEM0MED00000000000000005",
        "medicineName": "Glucodem",
        "strength": "500 mg",
        "quantity": 1,
        "unit": "strip of 10",
        "mrp": "60.00",
        "unitPrice": "55.00",
        "taxPercent": 5,
        "lineTotal": "55.00",
        "customerDecision": "not_needed"
      }
    ],
    "medicineTotal": "111.00",
    "discount": "5.00",
    "deliveryFee": "40.00",
    "platformFee": "5.00",
    "serviceTax": "8.10",
    "grandTotal": "159.10",
    "revisionReason": "Lower price",
    "submittedAt": "2026-12-22T14:17:57.732Z",
    "validUntil": "2026-12-22T14:47:57.732Z"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 404 | NOT_FOUND |
| 409 | QUOTATION_NOT_OPEN |
| 410 | QUOTATION_EXPIRED |
| 429 | RATE_LIMITED |

#### `POST /customer/quotations/{quotationId}/accept`

Accept; every alternative must be decided first.

Access: the customer who sent the request. expectedTotal is the total on the screen. Repeating the call changes nothing. Payment comes with Phase 7.

**Role:** customer

| Parameter | In | Needed | Value |
|---|---|---|---|
| `quotationId` | path | yes | string |

Request:

```json
{
  "expectedTotal": "159.10"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF1VE6T92Q938P4Z1JQ2EFD",
    "requestId": "01MAF1VE0CT8770RWPMA89STQ8",
    "requestNumber": "PC-261222-GKCAM",
    "pharmacyName": "Ameerpet Demo Chemists",
    "version": 2,
    "status": "accepted",
    "items": [
      {
        "id": "1",
        "requestItemId": "1",
        "lineType": "substitute",
        "requestedName": "Demofen",
        "requestedQuantity": 2,
        "medicineId": "01DEM0MED00000000000000002",
        "medicineName": "Paracalm",
        "strength": "500 mg",
        "quantity": 2,
        "unit": "strip of 15",
        "mrp": "40.00",
        "unitPrice": "28.00",
        "taxPercent": 5,
        "lineTotal": "56.00",
        "substitutionReason": "Demofen is out of stock",
        "customerDecision": "approved"
      },
      {
        "id": "2",
        "requestItemId": "2",
        "lineType": "requested",
        "requestedName": "Glucodem",
        "requestedQuantity": 1,
        "medicineId": "01DEM0MED00000000000000005",
        "medicineName": "Glucodem",
        "strength": "500 mg",
        "quantity": 1,
        "unit": "strip of 10",
        "mrp": "60.00",
        "unitPrice": "55.00",
        "taxPercent": 5,
        "lineTotal": "55.00",
        "customerDecision": "not_needed"
      }
    ],
    "medicineTotal": "111.00",
    "discount": "5.00",
    "deliveryFee": "40.00",
    "platformFee": "5.00",
    "serviceTax": "8.10",
    "grandTotal": "159.10",
    "revisionReason": "Lower price",
    "submittedAt": "2026-12-22T14:17:57.732Z",
    "validUntil": "2026-12-22T14:47:57.732Z"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 404 | NOT_FOUND |
| 409 | QUOTATION_NOT_OPEN, TOTAL_CHANGED |
| 410 | QUOTATION_EXPIRED |
| 422 | SUBSTITUTIONS_PENDING, NOTHING_AVAILABLE |
| 429 | RATE_LIMITED |

#### `POST /customer/quotations/{quotationId}/reject`

Reject and reopen the request.

Access: the customer who sent the request.

**Role:** customer

| Parameter | In | Needed | Value |
|---|---|---|---|
| `quotationId` | path | yes | string |

Request:

```json
{
  "reason": "Too expensive"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF1VEDTGW5C0AMSR6NZA2VA",
    "requestNumber": "PC-261222-V4VRD",
    "selectionMode": "selected",
    "status": "pharmacy_declined",
    "statusLabel": "Choose a pharmacy again",
    "preparationStatus": "not_started",
    "items": [
      {
        "id": "1",
        "medicineId": "01DEM0MED00000000000000001",
        "medicineName": "Demofen",
        "strength": "500 mg",
        "dosageForm": "tablet",
        "quantity": 2,
        "unit": "strip of 10",
        "allowSubstitute": true
      },
      {
        "id": "2",
        "medicineId": "01DEM0MED00000000000000005",
        "medicineName": "Glucodem",
        "strength": "500 mg",
        "dosageForm": "tablet",
        "quantity": 1,
        "unit": "strip of 10",
        "allowSubstitute": false
      }
    ],
    "createdAt": "2026-12-22T14:17:57.952Z",
    "instructions": "Please call before you come",
    "delivery": {
      "address": "Road 12, Banjara Hills, Hyderabad, Telangana 500034",
      "contactName": "Asha Rao",
      "contactPhone": "+919876543210",
      "addressId": "01MAF1VDK85028WW8R794DJG21"
    },
    "pharmacy": {
      "id": "01MAF1VDM2ZFRV2QETZMWEXDY1",
      "name": "Ameerpet Demo Chemists",
      "area": "Ameerpet"
    },
    "statusNote": "The quotation was rejected: Too expensive",
    "prescriptions": [
      {
        "fileId": "01MAF1VED6NJM1GBT865AEHV68",
        "mimeType": "image/png",
        "patientName": "Asha Rao",
        "prescriberName": "Dr Mehta",
        "issuedOn": "2026-12-20"
      }
    ],
    "timeline": [
      {
        "status": "submitted",
        "label": "Request sent",
        "at": "2026-12-22T14:17:57.953Z"
      },
      {
        "status": "pharmacy_reserved",
        "label": "A pharmacy accepted",
        "at": "2026-12-22T14:17:57.977Z"
      },
      {
        "status": "pharmacy_reviewing",
        "label": "The pharmacy is checking your request",
        "at": "2026-12-22T14:17:57.991Z"
      },
      {
        "status": "quotation_pending_approval",
        "label": "Quotation ready for you",
        "at": "2026-12-22T14:17:58.033Z"
      },
      {
        "status": "pharmacy_declined",
        "label": "Choose a pharmacy again",
        "at": "2026-12-22T14:17:58.053Z"
      }
    ],
    "canCancel": true,
    "canAddPrescription": true,
    "canChangePharmacy": true,
    "canRequestRefund": false,
    "reviews": [],
    "canReview": []
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 404 | NOT_FOUND |
| 409 | QUOTATION_NOT_OPEN |
| 410 | QUOTATION_EXPIRED |
| 429 | RATE_LIMITED |

### Payments and refunds in detail

#### `POST /customer/requests/{requestId}/payments`

Open a payment for the accepted total.

Access: the customer of the order. The amount is the accepted total, saved on the server. An order has one open payment at a time, so repeating this returns the same one.

**Role:** customer

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | string |

Reply 201:

```json
{
  "success": true,
  "data": {
    "paymentId": "01MAF4PCVWZFEVP797CGR5C0KP",
    "provider": "mock",
    "isTest": true,
    "amount": "143.10",
    "providerSession": "http://localhost:4000/dev-gateway/…",
    "expiresAt": "2026-12-22T15:22:38.183Z"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | ALREADY_PAID, WRONG_STATUS |
| 410 | PAYMENT_WINDOW_CLOSED |
| 429 | RATE_LIMITED |
| 502 | GATEWAY_UNAVAILABLE |

#### `GET /customer/payments`

Transaction history.

Access: customer. Own payments only, newest first.

**Role:** customer

| Parameter | In | Needed | Value |
|---|---|---|---|
| `cursor` | query | no | string |
| `limit` | query | no | integer, from 1, to 50, default 20 |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01MAF4PCVWZFEVP797CGR5C0KP",
      "requestId": "01MAF4PCND0W2RQ9NCSTGWFZHJ",
      "requestNumber": "PC-261222-8D8W3",
      "amount": "143.10",
      "currency": "INR",
      "status": "captured",
      "isTest": true,
      "createdAt": "2026-12-22T15:07:38.236Z",
      "capturedAt": "2026-12-22T15:07:38.351Z",
      "attempts": [
        {
          "reference": "test_pay_b7U7i_KL23V_zxWR",
          "amount": "143.10",
          "status": "failed",
          "createdAt": "2026-12-22T15:07:38.285Z",
          "method": "test",
          "errorMessage": "The simulated bank declined the payment"
        },
        {
          "reference": "test_pay_C7dkfR6ss_1mGkyq",
          "amount": "143.10",
          "status": "succeeded",
          "createdAt": "2026-12-22T15:07:38.350Z",
          "method": "test"
        }
      ]
    }
  ],
  "meta": {
    "requestId": "req_7f3a",
    "nextCursor": null
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

#### `GET /customer/payments/{paymentId}`

One payment, as verified by the server.

Access: the customer who pays.

**Role:** customer

| Parameter | In | Needed | Value |
|---|---|---|---|
| `paymentId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF4PCVWZFEVP797CGR5C0KP",
    "requestId": "01MAF4PCND0W2RQ9NCSTGWFZHJ",
    "requestNumber": "PC-261222-8D8W3",
    "amount": "143.10",
    "currency": "INR",
    "status": "captured",
    "isTest": true,
    "createdAt": "2026-12-22T15:07:38.236Z",
    "capturedAt": "2026-12-22T15:07:38.351Z",
    "attempts": [
      {
        "reference": "test_pay_b7U7i_KL23V_zxWR",
        "amount": "143.10",
        "status": "failed",
        "createdAt": "2026-12-22T15:07:38.285Z",
        "method": "test",
        "errorMessage": "The simulated bank declined the payment"
      },
      {
        "reference": "test_pay_C7dkfR6ss_1mGkyq",
        "amount": "143.10",
        "status": "succeeded",
        "createdAt": "2026-12-22T15:07:38.350Z",
        "method": "test"
      }
    ]
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 429 | RATE_LIMITED |

#### `POST /customer/requests/{requestId}/refund-requests`

Ask for a refund.

Access: the customer of the order, after the delivery. An administrator decides. Before the delivery, cancel the order instead. The amount is worked out from the chosen medicines. Without itemIds, it covers all of them.

**Role:** customer

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | string |

Request:

```json
{
  "reason": "One strip was open",
  "itemIds": [
    "1"
  ]
}
```

Reply 201:

```json
{
  "success": true,
  "data": {
    "id": "01MAF4PDC79JEM3ZZE6H1G4X7Y",
    "paymentId": "01MAF4PCVWZFEVP797CGR5C0KP",
    "requestId": "01MAF4PCND0W2RQ9NCSTGWFZHJ",
    "requestNumber": "PC-261222-8D8W3",
    "amount": "90.00",
    "status": "requested",
    "isTest": true,
    "reason": "One strip was open",
    "createdAt": "2026-12-22T15:07:38.759Z"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS, REFUND_IN_PROGRESS |
| 422 | REFUND_TOO_LARGE |
| 429 | RATE_LIMITED |

#### `GET /customer/refunds`

Refund tracking.

Access: customer. Own refunds only, newest first.

**Role:** customer

| Parameter | In | Needed | Value |
|---|---|---|---|
| `cursor` | query | no | string |
| `limit` | query | no | integer, from 1, to 50, default 20 |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01MAF4PDC79JEM3ZZE6H1G4X7Y",
      "paymentId": "01MAF4PCVWZFEVP797CGR5C0KP",
      "requestId": "01MAF4PCND0W2RQ9NCSTGWFZHJ",
      "requestNumber": "PC-261222-8D8W3",
      "amount": "143.10",
      "status": "approved",
      "isTest": true,
      "reason": "Only a test",
      "createdAt": "2026-12-22T15:07:38.759Z"
    }
  ],
  "meta": {
    "requestId": "req_7f3a",
    "nextCursor": null
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

#### `POST /webhooks/payments/{provider}`

Signed message from the payment gateway.

Access: the gateway. This address is outside /api/v1: the full address is /webhooks/payments/{provider}. The signature is checked on the raw body. A repeated message is accepted and changes nothing. The body is defined by the gateway.

**Role:** A signed message of the payment gateway

| Parameter | In | Needed | Value |
|---|---|---|---|
| `provider` | path | yes | string |

Request:

```json
{}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "ok": true
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 401 | INVALID_SIGNATURE |
| 404 | NOT_FOUND |

#### `POST /customer/payments/{paymentId}/check`

Ask the gateway about a payment.

Access: the customer who pays. For the page that the customer returns to. The API asks the gateway and never trusts the browser. At most 10 times a minute.

**Role:** customer

| Parameter | In | Needed | Value |
|---|---|---|---|
| `paymentId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF4PCVWZFEVP797CGR5C0KP",
    "requestId": "01MAF4PCND0W2RQ9NCSTGWFZHJ",
    "requestNumber": "PC-261222-8D8W3",
    "amount": "143.10",
    "currency": "INR",
    "status": "captured",
    "isTest": true,
    "createdAt": "2026-12-22T15:07:38.236Z",
    "capturedAt": "2026-12-22T15:07:38.351Z",
    "attempts": [
      {
        "reference": "test_pay_b7U7i_KL23V_zxWR",
        "amount": "143.10",
        "status": "failed",
        "createdAt": "2026-12-22T15:07:38.285Z",
        "method": "test",
        "errorMessage": "The simulated bank declined the payment"
      },
      {
        "reference": "test_pay_C7dkfR6ss_1mGkyq",
        "amount": "143.10",
        "status": "succeeded",
        "createdAt": "2026-12-22T15:07:38.350Z",
        "method": "test"
      }
    ]
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 429 | RATE_LIMITED |

### Pharmacy registration in detail

#### `GET /pharmacy/profile`

Business profile and approval status.

Access: a pharmacy, for its own business.

**Role:** pharmacy

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF1VDM2ZFRV2QETZMWEXDY1",
    "name": "Ameerpet Demo Chemists",
    "ownerName": "Ravi Kumar",
    "contactPhone": "+919876500001",
    "contactEmail": "shop@example.com",
    "gstin": "36ABCDE1234F1Z5",
    "licenceNumber20": "TS/HYD/20-1001",
    "licenceExpiresOn": "2028-12-31",
    "pharmacistName": "Meena Iyer",
    "pharmacistRegistration": "TS-12345",
    "line1": "Shop 4, Main Road",
    "line2": "Ameerpet",
    "city": "Hyderabad",
    "district": "Hyderabad",
    "state": "Telangana",
    "pincode": "500016",
    "latitude": 17.4375,
    "longitude": 78.4483,
    "openingHours": {
      "fri": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ],
      "mon": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ],
      "sat": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ],
      "sun": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ],
      "thu": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ],
      "tue": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ],
      "wed": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ]
    },
    "isAcceptingRequests": true,
    "verificationStatus": "approved",
    "isLicenceCurrent": true,
    "requiredDocuments": [
      "drug_licence_20",
      "pharmacist_registration",
      "gst_certificate"
    ]
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 404 | NO_PROFILE |
| 429 | RATE_LIMITED |

#### `PUT /pharmacy/profile`

Save business details; licence changes need new approval.

Access: a pharmacy, for its own business. Phone, email and opening hours can change at any time. Any other change after sending or approval sets the status back to draft and stops new requests.

**Role:** pharmacy

Request:

```json
{
  "name": "Ameerpet Demo Chemists",
  "ownerName": "Ravi Kumar",
  "contactPhone": "9876500001",
  "contactEmail": "shop@example.com",
  "gstin": "36ABCDE1234F1Z5",
  "licenceNumber20": "TS/HYD/20-1001",
  "licenceExpiresOn": "2028-12-31",
  "pharmacistName": "Meena Iyer",
  "pharmacistRegistration": "TS-12345",
  "line1": "Shop 4, Main Road",
  "line2": "Ameerpet",
  "city": "Hyderabad",
  "district": "Hyderabad",
  "state": "Telangana",
  "pincode": "500016",
  "latitude": 17.4375,
  "longitude": 78.4483,
  "openingHours": {
    "mon": [
      [
        "00:00",
        "12:00"
      ],
      [
        "12:00",
        "00:00"
      ]
    ],
    "tue": [
      [
        "00:00",
        "12:00"
      ],
      [
        "12:00",
        "00:00"
      ]
    ],
    "wed": [
      [
        "00:00",
        "12:00"
      ],
      [
        "12:00",
        "00:00"
      ]
    ],
    "thu": [
      [
        "00:00",
        "12:00"
      ],
      [
        "12:00",
        "00:00"
      ]
    ],
    "fri": [
      [
        "00:00",
        "12:00"
      ],
      [
        "12:00",
        "00:00"
      ]
    ],
    "sat": [
      [
        "00:00",
        "12:00"
      ],
      [
        "12:00",
        "00:00"
      ]
    ],
    "sun": [
      [
        "00:00",
        "12:00"
      ],
      [
        "12:00",
        "00:00"
      ]
    ]
  }
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF1VDM2ZFRV2QETZMWEXDY1",
    "name": "Ameerpet Demo Chemists",
    "ownerName": "Ravi Kumar",
    "contactPhone": "+919876500001",
    "contactEmail": "shop@example.com",
    "gstin": "36ABCDE1234F1Z5",
    "licenceNumber20": "TS/HYD/20-1001",
    "licenceExpiresOn": "2028-12-31",
    "pharmacistName": "Meena Iyer",
    "pharmacistRegistration": "TS-12345",
    "line1": "Shop 4, Main Road",
    "line2": "Ameerpet",
    "city": "Hyderabad",
    "district": "Hyderabad",
    "state": "Telangana",
    "pincode": "500016",
    "latitude": 17.4375,
    "longitude": 78.4483,
    "openingHours": {
      "fri": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ],
      "mon": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ],
      "sat": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ],
      "sun": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ],
      "thu": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ],
      "tue": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ],
      "wed": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ]
    },
    "isAcceptingRequests": false,
    "verificationStatus": "draft",
    "isLicenceCurrent": true,
    "requiredDocuments": [
      "drug_licence_20",
      "pharmacist_registration",
      "gst_certificate"
    ]
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED, PHARMACY_SUSPENDED |
| 409 | LICENCE_IN_USE |
| 422 | OUTSIDE_SERVICE_AREA |
| 429 | RATE_LIMITED |

#### `GET /pharmacy/documents`

Uploaded documents.

Access: a pharmacy, for its own business.

**Role:** pharmacy

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01MAF1VDPY9AKYXFDQW5JP2CBD",
      "documentType": "drug_licence_20",
      "status": "pending",
      "isExpired": false,
      "documentNumber": "TS/HYD/20-1001",
      "expiresOn": "2028-12-31"
    },
    {
      "id": "01MAF1VDNTS40FKKDVB2PSK8DN",
      "documentType": "pharmacist_registration",
      "status": "pending",
      "isExpired": false,
      "documentNumber": "TS/HYD/20-1001",
      "expiresOn": "2028-12-31"
    },
    {
      "id": "01MAF1VDME3WQANK2R1E8X2H8Z",
      "documentType": "gst_certificate",
      "status": "pending",
      "isExpired": false,
      "documentNumber": "TS/HYD/20-1001",
      "expiresOn": "2028-12-31"
    }
  ],
  "meta": {
    "requestId": "req_7f3a",
    "nextCursor": null
  }
}
```

| Error | Codes |
|---|---|
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 404 | NO_PROFILE |
| 429 | RATE_LIMITED |

#### `POST /pharmacy/documents`

Add a document.

Access: a pharmacy, for its own business. Upload the file first with purpose pharmacy_document. A document of the same type is replaced and kept as history. After sending or approval, a new document needs a new approval.

**Role:** pharmacy

Request:

```json
{
  "documentType": "drug_licence_20",
  "fileId": "01MAF1VDPY9AKYXFDQW5JP2CBD",
  "documentNumber": "TS/HYD/20-1001",
  "expiresOn": "2028-12-31"
}
```

Reply 201:

```json
{
  "success": true,
  "data": {
    "id": "01MAF1VDPY9AKYXFDQW5JP2CBD",
    "documentType": "drug_licence_20",
    "status": "pending",
    "isExpired": false,
    "documentNumber": "TS/HYD/20-1001",
    "expiresOn": "2028-12-31"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED, PHARMACY_SUSPENDED |
| 404 | NO_PROFILE |
| 422 | FILE_NOT_USABLE |
| 429 | RATE_LIMITED |

#### `POST /pharmacy/submit`

Send for admin approval.

Access: a pharmacy, for its own business. The error lists each missing document in fields.

**Role:** pharmacy

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF1VDM2ZFRV2QETZMWEXDY1",
    "name": "Ameerpet Demo Chemists",
    "ownerName": "Ravi Kumar",
    "contactPhone": "+919876500001",
    "contactEmail": "shop@example.com",
    "gstin": "36ABCDE1234F1Z5",
    "licenceNumber20": "TS/HYD/20-1001",
    "licenceExpiresOn": "2028-12-31",
    "pharmacistName": "Meena Iyer",
    "pharmacistRegistration": "TS-12345",
    "line1": "Shop 4, Main Road",
    "line2": "Ameerpet",
    "city": "Hyderabad",
    "district": "Hyderabad",
    "state": "Telangana",
    "pincode": "500016",
    "latitude": 17.4375,
    "longitude": 78.4483,
    "openingHours": {
      "fri": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ],
      "mon": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ],
      "sat": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ],
      "sun": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ],
      "thu": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ],
      "tue": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ],
      "wed": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ]
    },
    "isAcceptingRequests": false,
    "verificationStatus": "submitted",
    "isLicenceCurrent": true,
    "requiredDocuments": [
      "drug_licence_20",
      "pharmacist_registration",
      "gst_certificate"
    ]
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 404 | NO_PROFILE |
| 409 | DOCUMENTS_MISSING, LICENCE_EXPIRED, WRONG_STATUS |
| 429 | RATE_LIMITED |

#### `PUT /pharmacy/accepting-requests`

Open or pause the pharmacy.

Access: a pharmacy, for its own business. Only an approved pharmacy can start.

**Role:** pharmacy

Request:

```json
{
  "accepting": true
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF1VDM2ZFRV2QETZMWEXDY1",
    "name": "Ameerpet Demo Chemists",
    "ownerName": "Ravi Kumar",
    "contactPhone": "+919876500001",
    "contactEmail": "shop@example.com",
    "gstin": "36ABCDE1234F1Z5",
    "licenceNumber20": "TS/HYD/20-1001",
    "licenceExpiresOn": "2028-12-31",
    "pharmacistName": "Meena Iyer",
    "pharmacistRegistration": "TS-12345",
    "line1": "Shop 4, Main Road",
    "line2": "Ameerpet",
    "city": "Hyderabad",
    "district": "Hyderabad",
    "state": "Telangana",
    "pincode": "500016",
    "latitude": 17.4375,
    "longitude": 78.4483,
    "openingHours": {
      "fri": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ],
      "mon": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ],
      "sat": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ],
      "sun": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ],
      "thu": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ],
      "tue": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ],
      "wed": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ]
    },
    "isAcceptingRequests": true,
    "verificationStatus": "approved",
    "isLicenceCurrent": true,
    "requiredDocuments": [
      "drug_licence_20",
      "pharmacist_registration",
      "gst_certificate"
    ]
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED, NOT_APPROVED |
| 404 | NO_PROFILE |
| 429 | RATE_LIMITED |

#### `PUT /pharmacy/payout-account`

Add or replace the bank account.

Access: pharmacy. The number is stored encrypted. A new account waits for an administrator, and the owner gets a text. Returns all accounts.

**Role:** pharmacy

Request:

```json
{
  "accountHolder": "Demo Chemists",
  "accountNumber": "123456789012",
  "ifsc": "HDFC0001234"
}
```

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "accountHolder": "Demo Chemists",
      "accountLast4": "9012",
      "ifsc": "HDFC0001234",
      "status": "pending",
      "createdAt": "2026-12-22T15:07:38.726Z"
    },
    {
      "accountHolder": "Demo Chemists",
      "accountLast4": "9012",
      "ifsc": "HDFC0001234",
      "status": "active",
      "createdAt": "2026-12-22T15:05:36.960Z"
    }
  ],
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

### Pharmacy inventory in detail

#### `GET /pharmacy/inventory`

Search stock.

Access: a pharmacy, for its own business. Expiring means within 60 days, or expired.

**Role:** pharmacy

| Parameter | In | Needed | Value |
|---|---|---|---|
| `q` | query | no | string |
| `category` | query | no | string |
| `filter` | query | no | low, expiring, unavailable |
| `cursor` | query | no | string |
| `limit` | query | no | integer, from 1, to 50, default 20 |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01MAF1VDWPTJSA8JBJF36CVMK6",
      "medicine": {
        "id": "01DEM0MED00000000000000001",
        "categorySlug": "pain-and-fever",
        "brandName": "Demofen",
        "genericName": "Paracetamol",
        "manufacturer": "Demo Pharma A",
        "dosageForm": "tablet",
        "strength": "500 mg",
        "packSize": "strip of 10",
        "drugSchedule": "none",
        "prescriptionRule": "not_required",
        "listedNearby": true
      },
      "mrp": "50.00",
      "price": "44.50",
      "taxPercent": 5,
      "stock": 65,
      "lowStockAt": 10,
      "isAvailable": true,
      "batches": [
        {
          "batchNumber": "B7",
          "expiresOn": "2027-06-30",
          "quantity": 25,
          "isExpired": false
        },
        {
          "batchNumber": "B8",
          "expiresOn": "2027-06-30",
          "quantity": 40,
          "isExpired": false
        }
      ]
    }
  ],
  "meta": {
    "requestId": "req_7f3a",
    "nextCursor": null
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 404 | NO_PROFILE |
| 429 | RATE_LIMITED |

#### `POST /pharmacy/inventory`

Add a catalogue medicine.

Access: a pharmacy, for its own business. A medicine that was removed comes back with the new prices.

**Role:** pharmacy

Request:

```json
{
  "medicineId": "01DEM0MED00000000000000001",
  "mrp": "50.00",
  "price": "45.00",
  "taxPercent": 5,
  "lowStockAt": 10,
  "batches": [
    {
      "batchNumber": "B7",
      "expiresOn": "2027-06-30",
      "quantity": 25
    }
  ]
}
```

Reply 201:

```json
{
  "success": true,
  "data": {
    "id": "01MAF1VDWPTJSA8JBJF36CVMK6",
    "medicine": {
      "id": "01DEM0MED00000000000000001",
      "categorySlug": "pain-and-fever",
      "brandName": "Demofen",
      "genericName": "Paracetamol",
      "manufacturer": "Demo Pharma A",
      "dosageForm": "tablet",
      "strength": "500 mg",
      "packSize": "strip of 10",
      "drugSchedule": "none",
      "prescriptionRule": "not_required",
      "listedNearby": true
    },
    "mrp": "50.00",
    "price": "45.00",
    "taxPercent": 5,
    "stock": 25,
    "lowStockAt": 10,
    "isAvailable": true,
    "batches": [
      {
        "batchNumber": "B7",
        "expiresOn": "2027-06-30",
        "quantity": 25,
        "isExpired": false
      }
    ]
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 404 | NO_PROFILE |
| 409 | ALREADY_LISTED |
| 422 | PRICE_ABOVE_MRP, BATCH_EXPIRED, MEDICINE_NOT_ORDERABLE |
| 429 | RATE_LIMITED |

#### `PATCH /pharmacy/inventory/{itemId}`

Update price or availability.

Access: a pharmacy, for its own business.

**Role:** pharmacy

| Parameter | In | Needed | Value |
|---|---|---|---|
| `itemId` | path | yes | string |

Request:

```json
{
  "price": "44.50"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF1VDWPTJSA8JBJF36CVMK6",
    "medicine": {
      "id": "01DEM0MED00000000000000001",
      "categorySlug": "pain-and-fever",
      "brandName": "Demofen",
      "genericName": "Paracetamol",
      "manufacturer": "Demo Pharma A",
      "dosageForm": "tablet",
      "strength": "500 mg",
      "packSize": "strip of 10",
      "drugSchedule": "none",
      "prescriptionRule": "not_required",
      "listedNearby": true
    },
    "mrp": "50.00",
    "price": "44.50",
    "taxPercent": 5,
    "stock": 25,
    "lowStockAt": 10,
    "isAvailable": true,
    "batches": [
      {
        "batchNumber": "B7",
        "expiresOn": "2027-06-30",
        "quantity": 25,
        "isExpired": false
      }
    ]
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 404 | NOT_FOUND |
| 422 | PRICE_ABOVE_MRP |
| 429 | RATE_LIMITED |

#### `DELETE /pharmacy/inventory/{itemId}`

Archive an item.

Access: a pharmacy, for its own business.

**Role:** pharmacy

| Parameter | In | Needed | Value |
|---|---|---|---|
| `itemId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": {
    "ok": true
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 404 | NOT_FOUND |
| 429 | RATE_LIMITED |

#### `PUT /pharmacy/inventory/{itemId}/batches`

Add or correct a batch.

Access: a pharmacy, for its own business. The quantity replaces the earlier count of the same batch.

**Role:** pharmacy

| Parameter | In | Needed | Value |
|---|---|---|---|
| `itemId` | path | yes | string |

Request:

```json
{
  "batchNumber": "B8",
  "expiresOn": "2027-06-30",
  "quantity": 40
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF1VDWPTJSA8JBJF36CVMK6",
    "medicine": {
      "id": "01DEM0MED00000000000000001",
      "categorySlug": "pain-and-fever",
      "brandName": "Demofen",
      "genericName": "Paracetamol",
      "manufacturer": "Demo Pharma A",
      "dosageForm": "tablet",
      "strength": "500 mg",
      "packSize": "strip of 10",
      "drugSchedule": "none",
      "prescriptionRule": "not_required",
      "listedNearby": true
    },
    "mrp": "50.00",
    "price": "44.50",
    "taxPercent": 5,
    "stock": 65,
    "lowStockAt": 10,
    "isAvailable": true,
    "batches": [
      {
        "batchNumber": "B7",
        "expiresOn": "2027-06-30",
        "quantity": 25,
        "isExpired": false
      },
      {
        "batchNumber": "B8",
        "expiresOn": "2027-06-30",
        "quantity": 40,
        "isExpired": false
      }
    ]
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 404 | NOT_FOUND |
| 422 | BATCH_EXPIRED |
| 429 | RATE_LIMITED |

#### `POST /pharmacy/medicines`

Propose a medicine missing from the catalogue.

Access: a pharmacy, for its own business. Nobody else sees it until an administrator has set its rules. At most 20 a day.

**Role:** pharmacy

Request:

```json
{
  "category": "pain-and-fever",
  "brandName": "Naprodem",
  "genericName": "Naproxen",
  "manufacturer": "Demo Pharma A",
  "dosageForm": "tablet",
  "strength": "250 mg",
  "packSize": "strip of 10"
}
```

Reply 201:

```json
{
  "success": true,
  "data": {
    "id": "01MAF1VDYE4QPYFZ8JNAZGE2Q9",
    "categorySlug": "pain-and-fever",
    "brandName": "Naprodem",
    "genericName": "Naproxen",
    "manufacturer": "Demo Pharma A",
    "dosageForm": "tablet",
    "strength": "250 mg",
    "packSize": "strip of 10",
    "drugSchedule": "none",
    "prescriptionRule": "required",
    "listedNearby": false,
    "status": "pending_review"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 404 | NO_PROFILE |
| 409 | MEDICINE_EXISTS |
| 429 | RATE_LIMITED |

### Pharmacy requests and reservations in detail

#### `GET /pharmacy/dashboard`

Counts for each dashboard tile.

Access: a pharmacy, for its own business.

**Role:** pharmacy

Reply 200:

```json
{
  "success": true,
  "data": {
    "totalRequests": 1,
    "newRequests": 0,
    "accepted": 0,
    "pendingQuotations": 0,
    "customerApproved": 1,
    "paid": 0,
    "awaitingCollection": 0,
    "completed": 0,
    "rejected": 0,
    "revenue": "0.00"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 404 | NO_PROFILE |
| 429 | RATE_LIMITED |

#### `GET /pharmacy/requests`

Requests by tab.

Access: a pharmacy, for its own business.

**Role:** pharmacy

| Parameter | In | Needed | Value |
|---|---|---|---|
| `tab` | query | no | new, working, accepted, paid, completed, closed |
| `cursor` | query | no | string |
| `limit` | query | no | integer, from 1, to 50, default 20 |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01MAF1VE0CT8770RWPMA89STQ8",
      "requestNumber": "PC-261222-GKCAM",
      "tab": "new",
      "statusLabel": "New request",
      "distanceMeters": 2831,
      "area": "Hyderabad 500034",
      "createdAt": "2026-12-22T14:17:57.525Z",
      "status": "submitted",
      "medicines": [
        {
          "medicineName": "Demofen",
          "quantity": 2
        },
        {
          "medicineName": "Glucodem",
          "quantity": 1
        }
      ]
    }
  ],
  "meta": {
    "requestId": "req_7f3a",
    "nextCursor": null
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 404 | NO_PROFILE |
| 429 | RATE_LIMITED |

#### `GET /pharmacy/requests/{requestId}`

Details; customer identity and prescription appear only while reserved.

Access: a pharmacy, for its own business. Only requests this pharmacy was asked for. The customer, notes, photos and prescriptions appear only while it holds the request.

**Role:** pharmacy

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF1VE0CT8770RWPMA89STQ8",
    "requestNumber": "PC-261222-GKCAM",
    "tab": "working",
    "statusLabel": "Waiting for the customer",
    "distanceMeters": 2831,
    "area": "Hyderabad 500034",
    "createdAt": "2026-12-22T14:17:57.525Z",
    "status": "quotation_pending_approval",
    "hasPrescription": true,
    "items": [
      {
        "id": "1",
        "medicineName": "Demofen",
        "strength": "500 mg",
        "dosageForm": "tablet",
        "genericName": "Paracetamol",
        "manufacturer": "Demo Pharma A",
        "quantity": 2,
        "unit": "strip of 10",
        "allowSubstitute": true,
        "prescriptionRule": "not_required",
        "listing": {
          "mrp": "50.00",
          "price": "44.50",
          "taxPercent": 5,
          "stock": 65,
          "isAvailable": true
        },
        "substitutes": [
          {
            "medicineId": "01DEM0MED00000000000000002",
            "medicineName": "Paracalm 500 mg",
            "manufacturer": "Demo Pharma B",
            "unit": "strip of 15",
            "listing": {
              "mrp": "40.00",
              "price": "30.00",
              "taxPercent": 5,
              "stock": 25,
              "isAvailable": true
            }
          }
        ]
      },
      {
        "id": "2",
        "medicineName": "Glucodem",
        "strength": "500 mg",
        "dosageForm": "tablet",
        "genericName": "Metformin",
        "manufacturer": "Demo Pharma B",
        "quantity": 1,
        "unit": "strip of 10",
        "allowSubstitute": false,
        "prescriptionRule": "required",
        "substitutes": []
      }
    ],
    "reservation": {
      "id": "01MAF1VE27T0BSMMRT82RB8NCJ",
      "attemptNumber": 1,
      "status": "active",
      "expiresAt": "2026-12-22T14:47:57.733Z"
    },
    "quotations": [
      {
        "id": "01MAF1VE6T92Q938P4Z1JQ2EFD",
        "requestId": "01MAF1VE0CT8770RWPMA89STQ8",
        "requestNumber": "PC-261222-GKCAM",
        "pharmacyName": "Ameerpet Demo Chemists",
        "version": 2,
        "status": "submitted",
        "items": [
          {
            "id": "1",
            "requestItemId": "1",
            "lineType": "substitute",
            "requestedName": "Demofen",
            "requestedQuantity": 2,
            "medicineId": "01DEM0MED00000000000000002",
            "medicineName": "Paracalm",
            "strength": "500 mg",
            "quantity": 2,
            "unit": "strip of 15",
            "mrp": "40.00",
            "unitPrice": "28.00",
            "taxPercent": 5,
            "lineTotal": "56.00",
            "substitutionReason": "Demofen is out of stock",
            "customerDecision": "pending"
          },
          {
            "id": "2",
            "requestItemId": "2",
            "lineType": "requested",
            "requestedName": "Glucodem",
            "requestedQuantity": 1,
            "medicineId": "01DEM0MED00000000000000005",
            "medicineName": "Glucodem",
            "strength": "500 mg",
            "quantity": 1,
            "unit": "strip of 10",
            "mrp": "60.00",
            "unitPrice": "55.00",
            "taxPercent": 5,
            "lineTotal": "55.00",
            "customerDecision": "not_needed"
          }
        ],
        "medicineTotal": "111.00",
        "discount": "5.00",
        "deliveryFee": "40.00",
        "platformFee": "5.00",
        "serviceTax": "8.10",
        "grandTotal": "159.10",
        "revisionReason": "Lower price",
        "submittedAt": "2026-12-22T14:17:57.732Z",
        "validUntil": "2026-12-22T14:47:57.732Z"
      },
      {
        "id": "01MAF1VE43AN10M7AJ6Y5QXK9V",
        "requestId": "01MAF1VE0CT8770RWPMA89STQ8",
        "requestNumber": "PC-261222-GKCAM",
        "pharmacyName": "Ameerpet Demo Chemists",
        "version": 1,
        "status": "superseded",
        "items": [
          {
            "id": "1",
            "requestItemId": "1",
            "lineType": "substitute",
            "requestedName": "Demofen",
            "requestedQuantity": 2,
            "medicineId": "01DEM0MED00000000000000002",
            "medicineName": "Paracalm",
            "strength": "500 mg",
            "quantity": 2,
            "unit": "strip of 15",
            "mrp": "40.00",
            "unitPrice": "30.00",
            "taxPercent": 5,
            "lineTotal": "60.00",
            "substitutionReason": "Demofen is out of stock",
            "customerDecision": "pending"
          },
          {
            "id": "2",
            "requestItemId": "2",
            "lineType": "requested",
            "requestedName": "Glucodem",
            "requestedQuantity": 1,
            "medicineId": "01DEM0MED00000000000000005",
            "medicineName": "Glucodem",
            "strength": "500 mg",
            "quantity": 1,
            "unit": "strip of 10",
            "mrp": "60.00",
            "unitPrice": "55.00",
            "taxPercent": 5,
            "lineTotal": "55.00",
            "customerDecision": "not_needed"
          }
        ],
        "medicineTotal": "115.00",
        "discount": "5.00",
        "deliveryFee": "40.00",
        "platformFee": "5.00",
        "serviceTax": "8.10",
        "grandTotal": "163.10",
        "notes": "Take after food",
        "submittedAt": "2026-12-22T14:17:57.689Z",
        "validUntil": "2026-12-22T14:47:57.689Z"
      }
    ],
    "customerName": "Asha Rao",
    "instructions": "Please call before you come",
    "prescriptions": [
      {
        "fileId": "01MAF1VDZJZAZ7CET3JK5GGNTZ",
        "mimeType": "image/png",
        "patientName": "Asha Rao",
        "prescriberName": "Dr Mehta",
        "issuedOn": "2026-12-20",
        "review": {
          "decision": "approved",
          "pharmacistName": "Meena Iyer",
          "pharmacistRegistration": "TS-12345",
          "reviewedAt": "2026-12-22T14:17:57.616Z"
        }
      }
    ]
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 404 | NOT_FOUND |
| 429 | RATE_LIMITED |

#### `POST /pharmacy/requests/{requestId}/reserve`

Accept; the first valid call wins.

Access: an approved pharmacy that was asked. The database lets exactly one pharmacy win. Repeating the call gives the same reservation with status 200. The others get NO_LONGER_AVAILABLE, and their copy of the request closes with a closedReason.

**Role:** pharmacy

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | string |

Reply 200: You already hold it (application/json)

Reply 201:

```json
{
  "success": true,
  "data": {
    "id": "01MAF1VE27T0BSMMRT82RB8NCJ",
    "attemptNumber": 1,
    "status": "active",
    "expiresAt": "2026-12-22T14:32:57.577Z"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED, NOT_APPROVED |
| 404 | NOT_FOUND |
| 409 | NO_LONGER_AVAILABLE |
| 429 | RATE_LIMITED, TOO_MANY_RESERVATIONS |

#### `POST /pharmacy/requests/{requestId}/decline`

Decline before reserving.

Access: a pharmacy that was asked. In selected mode the customer reads the reason. In nearby mode the others may still accept, and when the last one declines the search goes further at once.

**Role:** pharmacy

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | string |

Request:

```json
{
  "reason": "Closing early"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "ok": true
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 404 | NOT_FOUND |
| 409 | NO_LONGER_AVAILABLE |
| 429 | RATE_LIMITED |

#### `POST /pharmacy/reservations/{reservationId}/start-review`

Show the customer that review has begun.

Access: the approved pharmacy that holds the reservation now.

**Role:** pharmacy

| Parameter | In | Needed | Value |
|---|---|---|---|
| `reservationId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF1VE27T0BSMMRT82RB8NCJ",
    "attemptNumber": 1,
    "status": "active",
    "expiresAt": "2026-12-22T14:32:57.577Z"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED, NOT_APPROVED |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS |
| 410 | RESERVATION_EXPIRED |
| 429 | RATE_LIMITED |

#### `POST /pharmacy/reservations/{reservationId}/release`

Cannot fulfil; reopens the request.

Access: the pharmacy that holds it, until the order is paid. The customer reads the reason. In nearby mode other pharmacies are asked at once.

**Role:** pharmacy

| Parameter | In | Needed | Value |
|---|---|---|---|
| `reservationId` | path | yes | string |

Request:

```json
{
  "reason": "Power cut"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF1VE27T0BSMMRT82RB8NCJ",
    "attemptNumber": 1,
    "status": "released",
    "expiresAt": "2026-12-22T14:32:57.822Z",
    "closeReason": "The pharmacy cannot supply this order: Power cut"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS |
| 429 | RATE_LIMITED |

#### `POST /pharmacy/reservations/{reservationId}/prescriptions/{prescriptionId}/review`

Pharmacist approves or rejects a prescription.

Access: the approved pharmacy that holds the reservation now. The ID is the fileId of the prescription. The result is final and is recorded in the audit log.

**Role:** pharmacy

| Parameter | In | Needed | Value |
|---|---|---|---|
| `reservationId` | path | yes | string |
| `prescriptionId` | path | yes | string |

Request:

```json
{
  "decision": "approved",
  "pharmacistName": "Meena Iyer",
  "pharmacistRegistration": "TS-12345"
}
```

Reply 201:

```json
{
  "success": true,
  "data": {
    "decision": "approved",
    "pharmacistName": "Meena Iyer",
    "pharmacistRegistration": "TS-12345",
    "reviewedAt": "2026-12-22T14:17:57.618Z"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED, NOT_APPROVED |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS, ALREADY_REVIEWED |
| 410 | RESERVATION_EXPIRED |
| 429 | RATE_LIMITED |

### Pharmacy quotations in detail

#### `POST /pharmacy/reservations/{reservationId}/quotations`

Start a draft quotation.

Access: the approved pharmacy that holds the reservation now. Give exactly one line for each requested medicine. Names of requested medicines, fees, tax and totals always come from the server.

**Role:** pharmacy

| Parameter | In | Needed | Value |
|---|---|---|---|
| `reservationId` | path | yes | string |

Request:

```json
{
  "items": [
    {
      "lineType": "unavailable",
      "requestItemId": "1"
    },
    {
      "lineType": "requested",
      "requestItemId": "2",
      "quantity": 1,
      "mrp": "60.00",
      "unitPrice": "55.00",
      "taxPercent": 5
    }
  ]
}
```

Reply 201:

```json
{
  "success": true,
  "data": {
    "id": "01MAF1VE43AN10M7AJ6Y5QXK9V",
    "requestId": "01MAF1VE0CT8770RWPMA89STQ8",
    "requestNumber": "PC-261222-GKCAM",
    "pharmacyName": "Ameerpet Demo Chemists",
    "version": 1,
    "status": "draft",
    "items": [
      {
        "id": "1",
        "requestItemId": "1",
        "lineType": "unavailable",
        "requestedName": "Demofen",
        "requestedQuantity": 2,
        "medicineId": "01DEM0MED00000000000000001",
        "medicineName": "Demofen",
        "strength": "500 mg",
        "quantity": 0,
        "unit": "strip of 10",
        "mrp": "0.00",
        "unitPrice": "0.00",
        "taxPercent": 0,
        "lineTotal": "0.00",
        "customerDecision": "not_needed"
      },
      {
        "id": "2",
        "requestItemId": "2",
        "lineType": "requested",
        "requestedName": "Glucodem",
        "requestedQuantity": 1,
        "medicineId": "01DEM0MED00000000000000005",
        "medicineName": "Glucodem",
        "strength": "500 mg",
        "quantity": 1,
        "unit": "strip of 10",
        "mrp": "60.00",
        "unitPrice": "55.00",
        "taxPercent": 5,
        "lineTotal": "55.00",
        "customerDecision": "not_needed"
      }
    ],
    "medicineTotal": "55.00",
    "discount": "0.00",
    "deliveryFee": "40.00",
    "platformFee": "5.00",
    "serviceTax": "8.10",
    "grandTotal": "108.10"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED, NOT_APPROVED |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS, QUOTATION_EXISTS |
| 410 | RESERVATION_EXPIRED |
| 422 | PRICE_ABOVE_MRP, SUBSTITUTION_NOT_ALLOWED, MEDICINE_NOT_ORDERABLE |
| 429 | RATE_LIMITED |

#### `PUT /pharmacy/quotations/{quotationId}`

Edit a draft.

Access: the approved pharmacy that holds the reservation now.

**Role:** pharmacy

| Parameter | In | Needed | Value |
|---|---|---|---|
| `quotationId` | path | yes | string |

Request:

```json
{
  "items": [
    {
      "lineType": "substitute",
      "requestItemId": "1",
      "quantity": 2,
      "mrp": "40.00",
      "unitPrice": "30.00",
      "taxPercent": 5,
      "medicineId": "01DEM0MED00000000000000002",
      "substitutionReason": "Demofen is out of stock"
    },
    {
      "lineType": "requested",
      "requestItemId": "2",
      "quantity": 1,
      "mrp": "60.00",
      "unitPrice": "55.00",
      "taxPercent": 5
    }
  ],
  "discount": "5.00",
  "notes": "Take after food"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF1VE43AN10M7AJ6Y5QXK9V",
    "requestId": "01MAF1VE0CT8770RWPMA89STQ8",
    "requestNumber": "PC-261222-GKCAM",
    "pharmacyName": "Ameerpet Demo Chemists",
    "version": 1,
    "status": "draft",
    "items": [
      {
        "id": "1",
        "requestItemId": "1",
        "lineType": "substitute",
        "requestedName": "Demofen",
        "requestedQuantity": 2,
        "medicineId": "01DEM0MED00000000000000002",
        "medicineName": "Paracalm",
        "strength": "500 mg",
        "quantity": 2,
        "unit": "strip of 15",
        "mrp": "40.00",
        "unitPrice": "30.00",
        "taxPercent": 5,
        "lineTotal": "60.00",
        "substitutionReason": "Demofen is out of stock",
        "customerDecision": "pending"
      },
      {
        "id": "2",
        "requestItemId": "2",
        "lineType": "requested",
        "requestedName": "Glucodem",
        "requestedQuantity": 1,
        "medicineId": "01DEM0MED00000000000000005",
        "medicineName": "Glucodem",
        "strength": "500 mg",
        "quantity": 1,
        "unit": "strip of 10",
        "mrp": "60.00",
        "unitPrice": "55.00",
        "taxPercent": 5,
        "lineTotal": "55.00",
        "customerDecision": "not_needed"
      }
    ],
    "medicineTotal": "115.00",
    "discount": "5.00",
    "deliveryFee": "40.00",
    "platformFee": "5.00",
    "serviceTax": "8.10",
    "grandTotal": "163.10",
    "notes": "Take after food"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED, NOT_APPROVED |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS, NOT_A_DRAFT |
| 410 | RESERVATION_EXPIRED |
| 422 | PRICE_ABOVE_MRP, SUBSTITUTION_NOT_ALLOWED, MEDICINE_NOT_ORDERABLE |
| 429 | RATE_LIMITED |

#### `POST /pharmacy/quotations/{quotationId}/submit`

Send to the customer.

Access: the approved pharmacy that holds the reservation now. Starts the time the customer has to answer, and sends a text message.

**Role:** pharmacy

| Parameter | In | Needed | Value |
|---|---|---|---|
| `quotationId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF1VE43AN10M7AJ6Y5QXK9V",
    "requestId": "01MAF1VE0CT8770RWPMA89STQ8",
    "requestNumber": "PC-261222-GKCAM",
    "pharmacyName": "Ameerpet Demo Chemists",
    "version": 1,
    "status": "submitted",
    "items": [
      {
        "id": "1",
        "requestItemId": "1",
        "lineType": "substitute",
        "requestedName": "Demofen",
        "requestedQuantity": 2,
        "medicineId": "01DEM0MED00000000000000002",
        "medicineName": "Paracalm",
        "strength": "500 mg",
        "quantity": 2,
        "unit": "strip of 15",
        "mrp": "40.00",
        "unitPrice": "30.00",
        "taxPercent": 5,
        "lineTotal": "60.00",
        "substitutionReason": "Demofen is out of stock",
        "customerDecision": "pending"
      },
      {
        "id": "2",
        "requestItemId": "2",
        "lineType": "requested",
        "requestedName": "Glucodem",
        "requestedQuantity": 1,
        "medicineId": "01DEM0MED00000000000000005",
        "medicineName": "Glucodem",
        "strength": "500 mg",
        "quantity": 1,
        "unit": "strip of 10",
        "mrp": "60.00",
        "unitPrice": "55.00",
        "taxPercent": 5,
        "lineTotal": "55.00",
        "customerDecision": "not_needed"
      }
    ],
    "medicineTotal": "115.00",
    "discount": "5.00",
    "deliveryFee": "40.00",
    "platformFee": "5.00",
    "serviceTax": "8.10",
    "grandTotal": "163.10",
    "notes": "Take after food",
    "submittedAt": "2026-12-22T14:17:57.689Z",
    "validUntil": "2026-12-22T14:47:57.689Z"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED, NOT_APPROVED |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS, NOT_A_DRAFT |
| 410 | RESERVATION_EXPIRED |
| 422 | PRESCRIPTION_NOT_APPROVED, NOTHING_AVAILABLE |
| 429 | RATE_LIMITED |

#### `POST /pharmacy/quotations/{quotationId}/revise`

Replace a submitted quotation before the customer decides.

Access: the approved pharmacy that holds the reservation now. Makes and sends a new version. The old one is kept.

**Role:** pharmacy

| Parameter | In | Needed | Value |
|---|---|---|---|
| `quotationId` | path | yes | string |

Request:

```json
{
  "reason": "Lower price",
  "items": [
    {
      "lineType": "substitute",
      "requestItemId": "1",
      "quantity": 2,
      "mrp": "40.00",
      "unitPrice": "28.00",
      "taxPercent": 5,
      "medicineId": "01DEM0MED00000000000000002",
      "substitutionReason": "Demofen is out of stock"
    },
    {
      "lineType": "requested",
      "requestItemId": "2",
      "quantity": 1,
      "mrp": "60.00",
      "unitPrice": "55.00",
      "taxPercent": 5
    }
  ],
  "discount": "5.00"
}
```

Reply 201:

```json
{
  "success": true,
  "data": {
    "id": "01MAF1VE6T92Q938P4Z1JQ2EFD",
    "requestId": "01MAF1VE0CT8770RWPMA89STQ8",
    "requestNumber": "PC-261222-GKCAM",
    "pharmacyName": "Ameerpet Demo Chemists",
    "version": 2,
    "status": "submitted",
    "items": [
      {
        "id": "1",
        "requestItemId": "1",
        "lineType": "substitute",
        "requestedName": "Demofen",
        "requestedQuantity": 2,
        "medicineId": "01DEM0MED00000000000000002",
        "medicineName": "Paracalm",
        "strength": "500 mg",
        "quantity": 2,
        "unit": "strip of 15",
        "mrp": "40.00",
        "unitPrice": "28.00",
        "taxPercent": 5,
        "lineTotal": "56.00",
        "substitutionReason": "Demofen is out of stock",
        "customerDecision": "pending"
      },
      {
        "id": "2",
        "requestItemId": "2",
        "lineType": "requested",
        "requestedName": "Glucodem",
        "requestedQuantity": 1,
        "medicineId": "01DEM0MED00000000000000005",
        "medicineName": "Glucodem",
        "strength": "500 mg",
        "quantity": 1,
        "unit": "strip of 10",
        "mrp": "60.00",
        "unitPrice": "55.00",
        "taxPercent": 5,
        "lineTotal": "55.00",
        "customerDecision": "not_needed"
      }
    ],
    "medicineTotal": "111.00",
    "discount": "5.00",
    "deliveryFee": "40.00",
    "platformFee": "5.00",
    "serviceTax": "8.10",
    "grandTotal": "159.10",
    "revisionReason": "Lower price",
    "submittedAt": "2026-12-22T14:17:57.732Z",
    "validUntil": "2026-12-22T14:47:57.732Z"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED, NOT_APPROVED |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS, QUOTATION_NOT_OPEN, REVISION_LIMIT |
| 410 | RESERVATION_EXPIRED |
| 422 | PRICE_ABOVE_MRP, SUBSTITUTION_NOT_ALLOWED, MEDICINE_NOT_ORDERABLE, PRESCRIPTION_NOT_APPROVED, NOTHING_AVAILABLE |
| 429 | RATE_LIMITED |

#### `GET /pharmacy/quotations`

Quotation history.

Access: a pharmacy, for its own business.

**Role:** pharmacy

| Parameter | In | Needed | Value |
|---|---|---|---|
| `status` | query | no | draft, submitted, accepted, rejected, expired, superseded, withdrawn |
| `cursor` | query | no | string |
| `limit` | query | no | integer, from 1, to 50, default 20 |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01MAF1VE6T92Q938P4Z1JQ2EFD",
      "requestId": "01MAF1VE0CT8770RWPMA89STQ8",
      "requestNumber": "PC-261222-GKCAM",
      "pharmacyName": "Ameerpet Demo Chemists",
      "version": 2,
      "status": "accepted",
      "items": [
        {
          "id": "1",
          "requestItemId": "1",
          "lineType": "substitute",
          "requestedName": "Demofen",
          "requestedQuantity": 2,
          "medicineId": "01DEM0MED00000000000000002",
          "medicineName": "Paracalm",
          "strength": "500 mg",
          "quantity": 2,
          "unit": "strip of 15",
          "mrp": "40.00",
          "unitPrice": "28.00",
          "taxPercent": 5,
          "lineTotal": "56.00",
          "substitutionReason": "Demofen is out of stock",
          "customerDecision": "approved"
        },
        {
          "id": "2",
          "requestItemId": "2",
          "lineType": "requested",
          "requestedName": "Glucodem",
          "requestedQuantity": 1,
          "medicineId": "01DEM0MED00000000000000005",
          "medicineName": "Glucodem",
          "strength": "500 mg",
          "quantity": 1,
          "unit": "strip of 10",
          "mrp": "60.00",
          "unitPrice": "55.00",
          "taxPercent": 5,
          "lineTotal": "55.00",
          "customerDecision": "not_needed"
        }
      ],
      "medicineTotal": "111.00",
      "discount": "5.00",
      "deliveryFee": "40.00",
      "platformFee": "5.00",
      "serviceTax": "8.10",
      "grandTotal": "159.10",
      "revisionReason": "Lower price",
      "submittedAt": "2026-12-22T14:17:57.732Z",
      "validUntil": "2026-12-22T14:47:57.732Z"
    },
    {
      "id": "01MAF1VE43AN10M7AJ6Y5QXK9V",
      "requestId": "01MAF1VE0CT8770RWPMA89STQ8",
      "requestNumber": "PC-261222-GKCAM",
      "pharmacyName": "Ameerpet Demo Chemists",
      "version": 1,
      "status": "superseded",
      "items": [
        {
          "id": "1",
          "requestItemId": "1",
          "lineType": "substitute",
          "requestedName": "Demofen",
          "requestedQuantity": 2,
          "medicineId": "01DEM0MED00000000000000002",
          "medicineName": "Paracalm",
          "strength": "500 mg",
          "quantity": 2,
          "unit": "strip of 15",
          "mrp": "40.00",
          "unitPrice": "30.00",
          "taxPercent": 5,
          "lineTotal": "60.00",
          "substitutionReason": "Demofen is out of stock",
          "customerDecision": "pending"
        },
        {
          "id": "2",
          "requestItemId": "2",
          "lineType": "requested",
          "requestedName": "Glucodem",
          "requestedQuantity": 1,
          "medicineId": "01DEM0MED00000000000000005",
          "medicineName": "Glucodem",
          "strength": "500 mg",
          "quantity": 1,
          "unit": "strip of 10",
          "mrp": "60.00",
          "unitPrice": "55.00",
          "taxPercent": 5,
          "lineTotal": "55.00",
          "customerDecision": "not_needed"
        }
      ],
      "medicineTotal": "115.00",
      "discount": "5.00",
      "deliveryFee": "40.00",
      "platformFee": "5.00",
      "serviceTax": "8.10",
      "grandTotal": "163.10",
      "notes": "Take after food",
      "submittedAt": "2026-12-22T14:17:57.689Z",
      "validUntil": "2026-12-22T14:47:57.689Z"
    }
  ],
  "meta": {
    "requestId": "req_7f3a",
    "nextCursor": null
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 404 | NO_PROFILE |
| 429 | RATE_LIMITED |

### Pharmacy order processing in detail

#### `POST /pharmacy/orders/{requestId}/prepare`

Start preparing a paid order.

Access: the pharmacy that holds the order. Refused until the payment is verified.

**Role:** pharmacy

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF4PCND0W2RQ9NCSTGWFZHJ",
    "requestNumber": "PC-261222-8D8W3",
    "tab": "paid",
    "statusLabel": "Paid",
    "preparationStatus": "preparing",
    "distanceMeters": 2831,
    "area": "Hyderabad 500034",
    "createdAt": "2026-12-22T15:07:38.033Z",
    "status": "paid",
    "hasPrescription": false,
    "items": [
      {
        "id": "1",
        "medicineName": "Demofen",
        "strength": "500 mg",
        "dosageForm": "tablet",
        "genericName": "Paracetamol",
        "manufacturer": "Demo Pharma A",
        "quantity": 2,
        "unit": "strip of 10",
        "allowSubstitute": false,
        "prescriptionRule": "not_required",
        "listing": {
          "mrp": "50.00",
          "price": "45.00",
          "taxPercent": 0,
          "stock": 136,
          "isAvailable": true
        },
        "substitutes": []
      }
    ],
    "reservation": {
      "id": "01MAF4PCPKSRFXEHCQK170BMHE",
      "attemptNumber": 1,
      "status": "converted"
    },
    "quotations": [
      {
        "id": "01MAF4PCR9Z7XKSR99GH4BJ33W",
        "requestId": "01MAF4PCND0W2RQ9NCSTGWFZHJ",
        "requestNumber": "PC-261222-8D8W3",
        "pharmacyName": "Ameerpet Demo Chemists",
        "version": 1,
        "status": "accepted",
        "items": [
          {
            "id": "1",
            "requestItemId": "1",
            "lineType": "requested",
            "requestedName": "Demofen",
            "requestedQuantity": 2,
            "medicineId": "01DEM0MED00000000000000001",
            "medicineName": "Demofen",
            "strength": "500 mg",
            "quantity": 2,
            "unit": "strip of 10",
            "mrp": "50.00",
            "unitPrice": "45.00",
            "taxPercent": 5,
            "lineTotal": "90.00",
            "customerDecision": "not_needed"
          }
        ],
        "medicineTotal": "90.00",
        "discount": "0.00",
        "deliveryFee": "40.00",
        "platformFee": "5.00",
        "serviceTax": "8.10",
        "grandTotal": "143.10",
        "submittedAt": "2026-12-22T15:07:38.153Z",
        "validUntil": "2026-12-22T15:37:38.153Z"
      }
    ],
    "order": {
      "preparationStatus": "preparing",
      "isTest": true,
      "paidAt": "2026-12-22T15:07:38.351Z",
      "lines": [
        {
          "id": "1",
          "medicineName": "Demofen",
          "strength": "500 mg",
          "unit": "strip of 10",
          "quantity": 2,
          "batches": [
            {
              "batchNumber": "DEMO-1",
              "expiresOn": "2027-12-22",
              "quantity": 2
            }
          ]
        }
      ]
    },
    "customerName": "Asha Rao",
    "prescriptions": []
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS |
| 429 | RATE_LIMITED |

#### `POST /pharmacy/orders/{requestId}/bill`

Make the bill.

Access: the pharmacy that holds the order. Give the batches that are really packed. They must add up to what was paid for and not be expired. An order has one bill, which cannot be changed.

**Role:** pharmacy

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | string |

Request:

```json
{
  "lines": [
    {
      "quotationItemId": "1",
      "batchNumber": "DEMO-9",
      "expiresOn": "2027-12-31",
      "quantity": 2
    }
  ]
}
```

Reply 201:

```json
{
  "success": true,
  "data": {
    "id": "01MAF4PD4AS0V5H0R02ESK61B4",
    "billNumber": "2627-00003",
    "netTotal": "90.00",
    "createdAt": "2026-12-22T15:07:38.508Z",
    "fileId": "01MAF4PD62PAYCCV9MX2FET5RV"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS, BILL_EXISTS |
| 422 | BATCHES_WRONG |
| 429 | RATE_LIMITED |

#### `GET /pharmacy/orders/{requestId}/bill`

Download link for the bill.

Access: the pharmacy that made the bill.

**Role:** pharmacy

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": {
    "url": "http://localhost:4000/dev-storage/…",
    "expiresInSeconds": 120
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 429 | RATE_LIMITED |

#### `POST /pharmacy/orders/{requestId}/ready`

Packed and ready for the rider.

Access: the pharmacy that holds the order.

**Role:** pharmacy

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF4PCND0W2RQ9NCSTGWFZHJ",
    "requestNumber": "PC-261222-8D8W3",
    "tab": "paid",
    "statusLabel": "Paid",
    "preparationStatus": "ready",
    "distanceMeters": 2831,
    "area": "Hyderabad 500034",
    "createdAt": "2026-12-22T15:07:38.033Z",
    "status": "paid",
    "hasPrescription": false,
    "items": [
      {
        "id": "1",
        "medicineName": "Demofen",
        "strength": "500 mg",
        "dosageForm": "tablet",
        "genericName": "Paracetamol",
        "manufacturer": "Demo Pharma A",
        "quantity": 2,
        "unit": "strip of 10",
        "allowSubstitute": false,
        "prescriptionRule": "not_required",
        "listing": {
          "mrp": "50.00",
          "price": "45.00",
          "taxPercent": 0,
          "stock": 138,
          "isAvailable": true
        },
        "substitutes": []
      }
    ],
    "reservation": {
      "id": "01MAF4PCPKSRFXEHCQK170BMHE",
      "attemptNumber": 1,
      "status": "converted"
    },
    "quotations": [
      {
        "id": "01MAF4PCR9Z7XKSR99GH4BJ33W",
        "requestId": "01MAF4PCND0W2RQ9NCSTGWFZHJ",
        "requestNumber": "PC-261222-8D8W3",
        "pharmacyName": "Ameerpet Demo Chemists",
        "version": 1,
        "status": "accepted",
        "items": [
          {
            "id": "1",
            "requestItemId": "1",
            "lineType": "requested",
            "requestedName": "Demofen",
            "requestedQuantity": 2,
            "medicineId": "01DEM0MED00000000000000001",
            "medicineName": "Demofen",
            "strength": "500 mg",
            "quantity": 2,
            "unit": "strip of 10",
            "mrp": "50.00",
            "unitPrice": "45.00",
            "taxPercent": 5,
            "lineTotal": "90.00",
            "customerDecision": "not_needed"
          }
        ],
        "medicineTotal": "90.00",
        "discount": "0.00",
        "deliveryFee": "40.00",
        "platformFee": "5.00",
        "serviceTax": "8.10",
        "grandTotal": "143.10",
        "submittedAt": "2026-12-22T15:07:38.153Z",
        "validUntil": "2026-12-22T15:37:38.153Z"
      }
    ],
    "order": {
      "preparationStatus": "ready",
      "isTest": true,
      "paidAt": "2026-12-22T15:07:38.351Z",
      "lines": [
        {
          "id": "1",
          "medicineName": "Demofen",
          "strength": "500 mg",
          "unit": "strip of 10",
          "quantity": 2,
          "batches": []
        }
      ],
      "bill": {
        "id": "01MAF4PD4AS0V5H0R02ESK61B4",
        "billNumber": "2627-00003",
        "netTotal": "90.00",
        "createdAt": "2026-12-22T15:07:38.508Z",
        "fileId": "01MAF4PD62PAYCCV9MX2FET5RV"
      }
    },
    "customerName": "Asha Rao",
    "prescriptions": []
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | BILL_MISSING, WRONG_STATUS |
| 429 | RATE_LIMITED |

#### `GET /pharmacy/orders/{requestId}/rider`

Who collects the order.

Access: the pharmacy that sold it. With the photo that an administrator approved.

**Role:** pharmacy

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": {
    "name": "Demo Rider",
    "vehicleType": "motorcycle",
    "vehicleNumber": "TS00DE0001",
    "phone": "+919000000003",
    "arrivedAt": "2026-12-22T15:47:07.093Z",
    "verifiedAt": "2026-12-22T15:47:07.238Z",
    "photoUrl": "http://localhost:4000/dev-storage/…"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND, NO_RIDER_YET |
| 429 | RATE_LIMITED |

#### `POST /pharmacy/orders/{requestId}/handover`

Confirm the handover.

Access: the pharmacy that sold it, after the rider scanned its code and when the order is packed.

**Role:** pharmacy

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF6YNW5JY5TV1R7MFCY4AXS",
    "requestNumber": "PC-261222-3TQ9G",
    "tab": "paid",
    "statusLabel": "Rider checked, hand the order over",
    "preparationStatus": "ready",
    "distanceMeters": 1213,
    "area": "Hyderabad 500034",
    "createdAt": "2026-12-22T15:47:06.761Z",
    "status": "qr_verified",
    "hasPrescription": false,
    "items": [
      {
        "id": "1",
        "medicineName": "Demofen",
        "strength": "500 mg",
        "dosageForm": "tablet",
        "genericName": "Paracetamol",
        "manufacturer": "Demo Pharma A",
        "quantity": 2,
        "unit": "strip of 10",
        "allowSubstitute": false,
        "prescriptionRule": "not_required",
        "listing": {
          "mrp": "50.00",
          "price": "45.00",
          "taxPercent": 0,
          "stock": 136,
          "isAvailable": true
        },
        "substitutes": []
      }
    ],
    "reservation": {
      "id": "01MAF6YNX9K32FF09170XGCJWF",
      "attemptNumber": 1,
      "status": "converted"
    },
    "quotations": [
      {
        "id": "01MAF6YNYTRY0WPCJ44P0TXVCT",
        "requestId": "01MAF6YNW5JY5TV1R7MFCY4AXS",
        "requestNumber": "PC-261222-3TQ9G",
        "pharmacyName": "Ameerpet Demo Chemists",
        "version": 1,
        "status": "accepted",
        "items": [
          {
            "id": "1",
            "requestItemId": "1",
            "lineType": "requested",
            "requestedName": "Demofen",
            "requestedQuantity": 2,
            "medicineId": "01DEM0MED00000000000000001",
            "medicineName": "Demofen",
            "strength": "500 mg",
            "quantity": 2,
            "unit": "strip of 10",
            "mrp": "50.00",
            "unitPrice": "45.00",
            "taxPercent": 5,
            "lineTotal": "90.00",
            "customerDecision": "not_needed"
          }
        ],
        "medicineTotal": "90.00",
        "discount": "0.00",
        "deliveryFee": "40.00",
        "platformFee": "5.00",
        "serviceTax": "8.10",
        "grandTotal": "143.10",
        "submittedAt": "2026-12-22T15:47:06.868Z",
        "validUntil": "2026-12-22T16:17:06.868Z"
      }
    ],
    "order": {
      "preparationStatus": "ready",
      "isTest": true,
      "paidAt": "2026-12-22T15:47:06.955Z",
      "lines": [
        {
          "id": "1",
          "medicineName": "Demofen",
          "strength": "500 mg",
          "unit": "strip of 10",
          "quantity": 2,
          "batches": []
        }
      ],
      "bill": {
        "id": "01MAF6YPDEZPBGA0TPMFVRNTZZ",
        "billNumber": "2627-00007",
        "netTotal": "90.00",
        "createdAt": "2026-12-22T15:47:07.311Z",
        "fileId": "01MAF6YPEZFTYCFCT8E14X9H1V"
      }
    },
    "customerName": "Asha Rao",
    "prescriptions": []
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | QR_NOT_VERIFIED, NOT_PACKED |
| 429 | RATE_LIMITED |

#### `POST /pharmacy/orders/{requestId}/cannot-fulfil`

A paid order cannot be supplied.

Access: the pharmacy that holds the order, until a rider is on the way. The order is cancelled, the stock goes back, and the customer gets the full amount back.

**Role:** pharmacy

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | string |

Request:

```json
{
  "reason": "The strip was damaged"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF4PCND0W2RQ9NCSTGWFZHJ",
    "requestNumber": "PC-261222-8D8W3",
    "tab": "closed",
    "statusLabel": "Closed",
    "distanceMeters": 2831,
    "area": "Hyderabad 500034",
    "createdAt": "2026-12-22T15:07:38.033Z",
    "hasPrescription": false,
    "items": [
      {
        "id": "1",
        "medicineName": "Demofen",
        "strength": "500 mg",
        "dosageForm": "tablet",
        "genericName": "Paracetamol",
        "manufacturer": "Demo Pharma A",
        "quantity": 2,
        "unit": "strip of 10",
        "allowSubstitute": false,
        "prescriptionRule": "not_required",
        "listing": {
          "mrp": "50.00",
          "price": "45.00",
          "taxPercent": 0,
          "stock": 138,
          "isAvailable": true
        },
        "substitutes": []
      }
    ],
    "reservation": {
      "id": "01MAF4PCPKSRFXEHCQK170BMHE",
      "attemptNumber": 1,
      "status": "converted"
    },
    "quotations": [
      {
        "id": "01MAF4PCR9Z7XKSR99GH4BJ33W",
        "requestId": "01MAF4PCND0W2RQ9NCSTGWFZHJ",
        "requestNumber": "PC-261222-8D8W3",
        "pharmacyName": "Ameerpet Demo Chemists",
        "version": 1,
        "status": "accepted",
        "items": [
          {
            "id": "1",
            "requestItemId": "1",
            "lineType": "requested",
            "requestedName": "Demofen",
            "requestedQuantity": 2,
            "medicineId": "01DEM0MED00000000000000001",
            "medicineName": "Demofen",
            "strength": "500 mg",
            "quantity": 2,
            "unit": "strip of 10",
            "mrp": "50.00",
            "unitPrice": "45.00",
            "taxPercent": 5,
            "lineTotal": "90.00",
            "customerDecision": "not_needed"
          }
        ],
        "medicineTotal": "90.00",
        "discount": "0.00",
        "deliveryFee": "40.00",
        "platformFee": "5.00",
        "serviceTax": "8.10",
        "grandTotal": "143.10",
        "submittedAt": "2026-12-22T15:07:38.153Z",
        "validUntil": "2026-12-22T15:37:38.153Z"
      }
    ],
    "customerName": "Asha Rao",
    "prescriptions": []
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS |
| 429 | RATE_LIMITED |

#### `GET /pharmacy/qr`

My code for riders.

Access: an approved pharmacy. The code contains a random number and a signature, and nothing about the pharmacy or an order.

**Role:** pharmacy

Reply 200:

```json
{
  "success": true,
  "data": {
    "imageUrl": "data:image/png;base64,…",
    "issuedAt": "2026-12-22T15:42:56.672Z",
    "expiresAt": "2027-06-20T15:42:56.672Z",
    "isExpired": false
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, NOT_APPROVED |
| 404 | NO_PROFILE |
| 429 | RATE_LIMITED |

#### `POST /pharmacy/qr/reissue`

Make a new code.

Access: an approved pharmacy, at most 5 times a day. The old code stops working at once.

**Role:** pharmacy

Request:

```json
{
  "reason": "The sheet was lost"
}
```

Reply 201:

```json
{
  "success": true,
  "data": {
    "imageUrl": "data:image/png;base64,…",
    "issuedAt": "2026-12-22T15:42:56.672Z",
    "expiresAt": "2027-06-20T15:42:56.672Z",
    "isExpired": false
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, NOT_APPROVED |
| 404 | NO_PROFILE |
| 429 | RATE_LIMITED |

#### `GET /pharmacy/settlements`

What each order earned.

Access: pharmacy. Own settlements only, newest first.

**Role:** pharmacy

| Parameter | In | Needed | Value |
|---|---|---|---|
| `status` | query | no | on_hold, eligible, processing, paid, failed, cancelled |
| `cursor` | query | no | string |
| `limit` | query | no | integer, from 1, to 50, default 20 |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01MAF4PCZJT8G4S6RC4HDQPWAB",
      "requestNumber": "PC-261222-8D8W3",
      "payeeId": "01MAEZZ9ATK784ZH1KZ71A0N4F",
      "payeeName": "Ameerpet Demo Chemists",
      "payeeRole": "pharmacy",
      "kind": "pharmacy_sale",
      "grossAmount": "90.00",
      "commission": "7.20",
      "commissionTax": "1.30",
      "statutoryDeductions": "0.00",
      "netAmount": "81.50",
      "status": "on_hold",
      "isTest": true,
      "createdAt": "2026-12-22T15:07:38.355Z"
    }
  ],
  "meta": {
    "requestId": "req_7f3a",
    "nextCursor": null
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

#### `GET /pharmacy/reports/{report}`

Reports.

Access: pharmacy, only its own numbers. Counts orders on the day they were delivered or returned. With format=csv the answer is a file for a spreadsheet.

**Role:** pharmacy

| Parameter | In | Needed | Value |
|---|---|---|---|
| `report` | path | yes | orders, revenue, sales, rejections |
| `from` | query | no | First day, India time. 30 days before "to" when left out |
| `to` | query | no | Last day, India time. Today when left out. At most 366 days |
| `groupBy` | query | no | day, week, month |
| `format` | query | no | json, csv |

Reply 200:

```json
{
  "success": true,
  "data": {
    "report": "sales",
    "from": "2026-11-23",
    "to": "2026-12-22",
    "includesTestPayments": true,
    "columns": [
      {
        "key": "medicine",
        "label": "Medicine",
        "kind": "text"
      },
      {
        "key": "orders",
        "label": "Orders",
        "kind": "count"
      },
      {
        "key": "quantity",
        "label": "Quantity",
        "kind": "count"
      },
      {
        "key": "sales",
        "label": "Sales",
        "kind": "money"
      }
    ],
    "rows": [
      {
        "medicine": "Demofen 500 mg",
        "orders": 6,
        "quantity": 9,
        "sales": "405.00"
      }
    ],
    "totals": {
      "medicine": null,
      "orders": 6,
      "quantity": 9,
      "sales": "405.00"
    }
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NO_PROFILE |
| 429 | RATE_LIMITED |

#### `GET /pharmacy/payouts`

Totals and bank accounts.

Access: pharmacy. Shows only the last four digits of an account.

**Role:** pharmacy

Reply 200:

```json
{
  "success": true,
  "data": {
    "totals": {
      "onHold": "121.19",
      "eligible": "0.00",
      "paid": "31.69"
    },
    "accounts": [
      {
        "accountHolder": "Demo Chemists",
        "accountLast4": "9012",
        "ifsc": "HDFC0001234",
        "status": "active",
        "createdAt": "2026-12-22T15:05:36.960Z"
      }
    ]
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

#### `POST /pharmacy/orders/{requestId}/returned`

The package is back.

Access: the pharmacy that sold it, after a failed delivery. The stock is not changed: the pharmacist decides if the medicines can be sold again.

**Role:** pharmacy

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF6YNW5JY5TV1R7MFCY4AXS",
    "requestNumber": "PC-261222-3TQ9G",
    "tab": "completed",
    "statusLabel": "Returned to you",
    "preparationStatus": "ready",
    "distanceMeters": 1213,
    "area": "Hyderabad 500034",
    "createdAt": "2026-12-22T15:47:06.761Z",
    "status": "returned",
    "hasPrescription": false,
    "items": [
      {
        "id": "1",
        "medicineName": "Demofen",
        "strength": "500 mg",
        "dosageForm": "tablet",
        "genericName": "Paracetamol",
        "manufacturer": "Demo Pharma A",
        "quantity": 2,
        "unit": "strip of 10",
        "allowSubstitute": false,
        "prescriptionRule": "not_required",
        "listing": {
          "mrp": "50.00",
          "price": "45.00",
          "taxPercent": 0,
          "stock": 136,
          "isAvailable": true
        },
        "substitutes": []
      }
    ],
    "reservation": {
      "id": "01MAF6YNX9K32FF09170XGCJWF",
      "attemptNumber": 1,
      "status": "converted"
    },
    "quotations": [
      {
        "id": "01MAF6YNYTRY0WPCJ44P0TXVCT",
        "requestId": "01MAF6YNW5JY5TV1R7MFCY4AXS",
        "requestNumber": "PC-261222-3TQ9G",
        "pharmacyName": "Ameerpet Demo Chemists",
        "version": 1,
        "status": "accepted",
        "items": [
          {
            "id": "1",
            "requestItemId": "1",
            "lineType": "requested",
            "requestedName": "Demofen",
            "requestedQuantity": 2,
            "medicineId": "01DEM0MED00000000000000001",
            "medicineName": "Demofen",
            "strength": "500 mg",
            "quantity": 2,
            "unit": "strip of 10",
            "mrp": "50.00",
            "unitPrice": "45.00",
            "taxPercent": 5,
            "lineTotal": "90.00",
            "customerDecision": "not_needed"
          }
        ],
        "medicineTotal": "90.00",
        "discount": "0.00",
        "deliveryFee": "40.00",
        "platformFee": "5.00",
        "serviceTax": "8.10",
        "grandTotal": "143.10",
        "submittedAt": "2026-12-22T15:47:06.868Z",
        "validUntil": "2026-12-22T16:17:06.868Z"
      }
    ],
    "order": {
      "preparationStatus": "ready",
      "isTest": true,
      "paidAt": "2026-12-22T15:47:06.955Z",
      "lines": [
        {
          "id": "1",
          "medicineName": "Demofen",
          "strength": "500 mg",
          "unit": "strip of 10",
          "quantity": 2,
          "batches": []
        }
      ],
      "bill": {
        "id": "01MAF6YPDEZPBGA0TPMFVRNTZZ",
        "billNumber": "2627-00007",
        "netTotal": "90.00",
        "createdAt": "2026-12-22T15:47:07.311Z",
        "fileId": "01MAF6YPEZFTYCFCT8E14X9H1V"
      }
    },
    "customerName": "Asha Rao",
    "prescriptions": []
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS |
| 429 | RATE_LIMITED |

### Rider registration and availability in detail

#### `GET /rider/profile`

My registration.

Access: rider. NO_PROFILE until the form is saved for the first time.

**Role:** rider

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF6J9Y7B002VJWNWXYR9GB5",
    "fullName": "Ravi Kumar",
    "phone": "+919000000003",
    "email": "rider@example.com",
    "areaName": "Hyderabad",
    "address": "Demo Road, Ameerpet, Hyderabad 500016",
    "vehicleType": "motorcycle",
    "vehicleNumber": "TS00DE0001",
    "licenceLast4": "0000",
    "licenceExpiresOn": "2028-12-22",
    "maxActiveDeliveries": 1,
    "verificationStatus": "approved",
    "isLicenceCurrent": true,
    "isOnline": false,
    "offersReceived": 1,
    "offersAccepted": 0,
    "requiredDocuments": [
      "identity_proof",
      "photo",
      "driving_licence",
      "vehicle_registration",
      "vehicle_insurance"
    ]
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NO_PROFILE |
| 429 | RATE_LIMITED |

#### `PUT /rider/profile`

Save my registration.

Access: rider. A vehicle with a number plate needs a licence and its papers. Changing the vehicle or the licence needs a new check by an administrator, and is refused during a delivery.

**Role:** rider

Request:

```json
{
  "areaName": "Hyderabad",
  "address": "4-1, SR Nagar, Hyderabad 500038",
  "vehicleType": "motorcycle",
  "vehicleNumber": "TS09AB1234",
  "licenceLast4": "7788",
  "licenceExpiresOn": "2031-05-01"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF6J9Y7B002VJWNWXYR9GB5",
    "fullName": "Ravi Kumar",
    "phone": "+919000000003",
    "email": "rider@example.com",
    "areaName": "Hyderabad",
    "address": "Demo Road, Ameerpet, Hyderabad 500016",
    "vehicleType": "motorcycle",
    "vehicleNumber": "TS00DE0001",
    "licenceLast4": "0000",
    "licenceExpiresOn": "2028-12-22",
    "maxActiveDeliveries": 1,
    "verificationStatus": "approved",
    "isLicenceCurrent": true,
    "isOnline": false,
    "offersReceived": 1,
    "offersAccepted": 0,
    "requiredDocuments": [
      "identity_proof",
      "photo",
      "driving_licence",
      "vehicle_registration",
      "vehicle_insurance"
    ]
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, RIDER_SUSPENDED |
| 409 | VEHICLE_IN_USE, ACTIVE_DELIVERY |
| 422 | OUTSIDE_SERVICE_AREA |
| 429 | RATE_LIMITED |

#### `GET /rider/documents`

My documents.

Access: rider. The newest of each type.

**Role:** rider

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01JFQ8Z6Y3M4N5P6Q7R8S9T0VW",
      "documentType": "photo",
      "status": "pending",
      "isExpired": false
    }
  ],
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NO_PROFILE |
| 429 | RATE_LIMITED |

#### `POST /rider/documents`

Add or replace a document.

Access: rider. Upload the file first with purpose rider_document. The photo must be a picture. Replacing an approved document needs a new check.

**Role:** rider

Request:

```json
{
  "documentType": "photo",
  "fileId": "01JFQ8Z6Y3M4N5P6Q7R8S9T0VW"
}
```

Reply 201:

```json
{
  "success": true,
  "data": {
    "id": "01JFQ8Z6Y3M4N5P6Q7R8S9T0VW",
    "documentType": "photo",
    "status": "pending",
    "isExpired": false
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, RIDER_SUSPENDED |
| 404 | NO_PROFILE |
| 409 | ACTIVE_DELIVERY |
| 422 | FILE_NOT_USABLE |
| 429 | RATE_LIMITED |

#### `POST /rider/submit`

Send for approval.

Access: rider. Every required document must be there.

**Role:** rider

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF6J9Y7B002VJWNWXYR9GB5",
    "fullName": "Ravi Kumar",
    "phone": "+919000000003",
    "email": "rider@example.com",
    "areaName": "Hyderabad",
    "address": "Demo Road, Ameerpet, Hyderabad 500016",
    "vehicleType": "motorcycle",
    "vehicleNumber": "TS00DE0001",
    "licenceLast4": "0000",
    "licenceExpiresOn": "2028-12-22",
    "maxActiveDeliveries": 1,
    "verificationStatus": "submitted",
    "isLicenceCurrent": true,
    "isOnline": false,
    "offersReceived": 1,
    "offersAccepted": 0,
    "requiredDocuments": [
      "identity_proof",
      "photo",
      "driving_licence",
      "vehicle_registration",
      "vehicle_insurance"
    ]
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NO_PROFILE |
| 409 | DOCUMENTS_MISSING, LICENCE_EXPIRED, WRONG_STATUS |
| 429 | RATE_LIMITED |

#### `PUT /rider/payout-account`

Save the bank account for payouts.

Access: rider. An administrator checks a new account before it is used. The number is stored encrypted.

**Role:** rider

Request:

```json
{
  "accountHolder": "Ravi Kumar",
  "accountNumber": "998877665544",
  "ifsc": "HDFC0001234"
}
```

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "accountHolder": "Demo Rider",
      "accountLast4": "5544",
      "ifsc": "HDFC0001234",
      "status": "pending",
      "createdAt": "2026-12-22T15:47:07.689Z"
    }
  ],
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NO_PROFILE |
| 429 | RATE_LIMITED |

#### `PUT /rider/availability`

Go online or offline.

Access: an approved rider. Going online needs the current position. Going offline deletes it, and is refused with an order in hand.

**Role:** rider

Request:

```json
{
  "online": true,
  "latitude": 17.4376,
  "longitude": 78.4484
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF6J9Y7B002VJWNWXYR9GB5",
    "fullName": "Ravi Kumar",
    "phone": "+919000000003",
    "email": "rider@example.com",
    "areaName": "Hyderabad",
    "address": "Demo Road, Ameerpet, Hyderabad 500016",
    "vehicleType": "motorcycle",
    "vehicleNumber": "TS00DE0001",
    "licenceLast4": "0000",
    "licenceExpiresOn": "2028-12-22",
    "maxActiveDeliveries": 1,
    "verificationStatus": "approved",
    "isLicenceCurrent": true,
    "isOnline": true,
    "offersReceived": 1,
    "offersAccepted": 0,
    "requiredDocuments": [
      "identity_proof",
      "photo",
      "driving_licence",
      "vehicle_registration",
      "vehicle_insurance"
    ]
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, NOT_APPROVED |
| 404 | NO_PROFILE |
| 409 | ACTIVE_DELIVERY |
| 429 | RATE_LIMITED |

#### `POST /rider/locations`

Send positions.

Access: a rider who is online. Points that could not be sent before may be added. Impossible jumps are left out. A history is kept only during a delivery, for 30 days.

**Role:** rider

Request:

```json
{
  "points": [
    {
      "latitude": 17.4376,
      "longitude": 78.4484,
      "accuracyMeters": 8,
      "recordedAt": "2026-12-22T10:00:00Z"
    }
  ]
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "accepted": 1
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NO_PROFILE |
| 409 | RIDER_OFFLINE |
| 429 | RATE_LIMITED |

### Rider assignments and delivery in detail

#### `GET /rider/dashboard`

Home page of the rider.

Access: rider. Open offers, deliveries in hand, and totals.

**Role:** rider

Reply 200:

```json
{
  "success": true,
  "data": {
    "isOnline": true,
    "verificationStatus": "approved",
    "offers": [],
    "active": [],
    "completed": 1,
    "cancelled": 0,
    "completedToday": 1,
    "earnedToday": "32.00",
    "pendingSettlement": {
      "onHold": "0.00",
      "eligible": "32.00"
    }
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NO_PROFILE |
| 429 | RATE_LIMITED |

#### `GET /rider/offers`

Orders offered to me.

Access: rider. An offer lasts 30 seconds and names only the area of the customer.

**Role:** rider

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01MAF6YP2XEBY3Q68PPB5G08M5",
      "requestNumber": "PC-261222-3TQ9G",
      "status": "offered",
      "pharmacy": {
        "name": "Ameerpet Demo Chemists",
        "address": "Demo Road, Ameerpet, Hyderabad, 500016",
        "latitude": 17.4375,
        "longitude": 78.4483
      },
      "distanceMeters": 15,
      "dropArea": "Hyderabad 500034",
      "tripMeters": 1213,
      "earning": "32.00",
      "isPacked": false,
      "expiresAt": "2026-12-22T15:47:36.974Z",
      "createdAt": "2026-12-22T15:47:06.974Z"
    }
  ],
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NO_PROFILE |
| 429 | RATE_LIMITED |

#### `POST /rider/offers/{assignmentId}/accept`

Accept an offer.

Access: the rider who got the offer. The first one gets the order. Everyone else reads OFFER_TAKEN. Pressing twice changes nothing.

**Role:** rider

| Parameter | In | Needed | Value |
|---|---|---|---|
| `assignmentId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF6YP2XEBY3Q68PPB5G08M5",
    "requestNumber": "PC-261222-3TQ9G",
    "status": "accepted",
    "orderStatus": "rider_assigned",
    "orderStatusLabel": "Assigned to you",
    "nextStep": "start",
    "pharmacy": {
      "name": "Ameerpet Demo Chemists",
      "address": "Demo Road, Ameerpet, Hyderabad, 500016",
      "latitude": 17.4375,
      "longitude": 78.4483,
      "phone": "+919000000002"
    },
    "distanceMeters": 15,
    "dropArea": "Hyderabad 500034",
    "tripMeters": 1213,
    "earning": "32.00",
    "isPacked": false,
    "createdAt": "2026-12-22T15:47:06.974Z"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, NOT_APPROVED |
| 404 | NOT_FOUND |
| 409 | OFFER_TAKEN, RIDER_OFFLINE, AT_CAPACITY |
| 410 | OFFER_EXPIRED |
| 429 | RATE_LIMITED |

#### `POST /rider/offers/{assignmentId}/reject`

Reject an offer.

Access: the rider who got the offer. This order is not offered to the rider again. When nobody else is being asked, the search goes on at once.

**Role:** rider

| Parameter | In | Needed | Value |
|---|---|---|---|
| `assignmentId` | path | yes | string |

Request:

```json
{
  "reason": "Too far"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "ok": true
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS |
| 429 | RATE_LIMITED |

#### `GET /rider/deliveries`

My deliveries.

Access: rider. Newest first.

**Role:** rider

| Parameter | In | Needed | Value |
|---|---|---|---|
| `status` | query | no | active, completed, cancelled |
| `cursor` | query | no | string |
| `limit` | query | no | integer, from 1, to 50, default 20 |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01MAF6YP2XEBY3Q68PPB5G08M5",
      "requestNumber": "PC-261222-3TQ9G",
      "status": "completed",
      "pharmacy": {
        "name": "Ameerpet Demo Chemists",
        "address": "Demo Road, Ameerpet, Hyderabad, 500016",
        "latitude": 17.4375,
        "longitude": 78.4483
      },
      "distanceMeters": 15,
      "dropArea": "Hyderabad 500034",
      "tripMeters": 1213,
      "earning": "32.00",
      "isPacked": true,
      "collectedAt": "2026-12-22T15:47:07.465Z",
      "endedAt": "2026-12-22T15:47:07.632Z",
      "createdAt": "2026-12-22T15:47:06.974Z"
    }
  ],
  "meta": {
    "requestId": "req_7f3a",
    "nextCursor": null
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NO_PROFILE |
| 429 | RATE_LIMITED |

#### `GET /rider/deliveries/{assignmentId}`

One delivery.

Access: its rider. The address, name and phone number of the customer are included only while the package is with the rider.

**Role:** rider

| Parameter | In | Needed | Value |
|---|---|---|---|
| `assignmentId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF6YP2XEBY3Q68PPB5G08M5",
    "requestNumber": "PC-261222-3TQ9G",
    "status": "accepted",
    "orderStatus": "collected",
    "orderStatusLabel": "Collected",
    "nextStep": "depart",
    "pharmacy": {
      "name": "Ameerpet Demo Chemists",
      "address": "Demo Road, Ameerpet, Hyderabad, 500016",
      "latitude": 17.4375,
      "longitude": 78.4483,
      "phone": "+919000000002"
    },
    "distanceMeters": 15,
    "dropArea": "Hyderabad 500034",
    "tripMeters": 1213,
    "dropoff": {
      "address": "8-2-120, Road 12, Hyderabad, Telangana 500034",
      "latitude": 17.43,
      "longitude": 78.44,
      "contactName": "Asha Rao",
      "contactPhone": "+919876543210"
    },
    "earning": "32.00",
    "isPacked": true,
    "collectedAt": "2026-12-22T15:47:07.465Z",
    "createdAt": "2026-12-22T15:47:06.974Z"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 429 | RATE_LIMITED |

#### `POST /rider/deliveries/{assignmentId}/start`

Ride to the pharmacy.

Access: the rider who holds the order. The customer and the pharmacy see it.

**Role:** rider

| Parameter | In | Needed | Value |
|---|---|---|---|
| `assignmentId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF6YP2XEBY3Q68PPB5G08M5",
    "requestNumber": "PC-261222-3TQ9G",
    "status": "accepted",
    "orderStatus": "rider_to_pharmacy",
    "orderStatusLabel": "On the way to the pharmacy",
    "nextStep": "arrive",
    "pharmacy": {
      "name": "Ameerpet Demo Chemists",
      "address": "Demo Road, Ameerpet, Hyderabad, 500016",
      "latitude": 17.4375,
      "longitude": 78.4483,
      "phone": "+919000000002"
    },
    "distanceMeters": 15,
    "dropArea": "Hyderabad 500034",
    "tripMeters": 1213,
    "earning": "32.00",
    "isPacked": false,
    "createdAt": "2026-12-22T15:47:06.974Z"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS |
| 429 | RATE_LIMITED |

#### `POST /rider/deliveries/{assignmentId}/arrive`

Reached the pharmacy.

Access: the rider who holds the order. Refused when the position is too far away.

**Role:** rider

| Parameter | In | Needed | Value |
|---|---|---|---|
| `assignmentId` | path | yes | string |

Request:

```json
{
  "latitude": 17.4376,
  "longitude": 78.4484
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF6YP2XEBY3Q68PPB5G08M5",
    "requestNumber": "PC-261222-3TQ9G",
    "status": "accepted",
    "orderStatus": "rider_at_pharmacy",
    "orderStatusLabel": "At the pharmacy",
    "nextStep": "scan",
    "pharmacy": {
      "name": "Ameerpet Demo Chemists",
      "address": "Demo Road, Ameerpet, Hyderabad, 500016",
      "latitude": 17.4375,
      "longitude": 78.4483,
      "phone": "+919000000002"
    },
    "distanceMeters": 15,
    "dropArea": "Hyderabad 500034",
    "tripMeters": 1213,
    "earning": "32.00",
    "isPacked": false,
    "createdAt": "2026-12-22T15:47:06.974Z"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS |
| 422 | TOO_FAR |
| 429 | RATE_LIMITED |

#### `POST /rider/deliveries/{assignmentId}/scan`

Check the pharmacy's QR code.

Access: the rider who holds the order. The API checks the signature, the expiry date, the pharmacy, the rider, the payment, the status and the distance. Every scan is recorded, also a refused one. At most 10 a minute.

**Role:** rider

| Parameter | In | Needed | Value |
|---|---|---|---|
| `assignmentId` | path | yes | string |

Request:

```json
{
  "qrToken": "PCQR.1.…",
  "latitude": 17.4376,
  "longitude": 78.4484
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF6YP2XEBY3Q68PPB5G08M5",
    "requestNumber": "PC-261222-3TQ9G",
    "status": "accepted",
    "orderStatus": "qr_verified",
    "orderStatusLabel": "Code checked",
    "nextStep": "wait_for_handover",
    "pharmacy": {
      "name": "Ameerpet Demo Chemists",
      "address": "Demo Road, Ameerpet, Hyderabad, 500016",
      "latitude": 17.4375,
      "longitude": 78.4483,
      "phone": "+919000000002"
    },
    "distanceMeters": 15,
    "dropArea": "Hyderabad 500034",
    "tripMeters": 1213,
    "earning": "32.00",
    "isPacked": false,
    "createdAt": "2026-12-22T15:47:06.974Z"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | QR_INVALID, VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, NOT_ASSIGNED |
| 404 | NOT_FOUND |
| 409 | WRONG_PHARMACY, NOT_PAID, WRONG_STATUS |
| 410 | QR_EXPIRED |
| 422 | TOO_FAR |
| 429 | RATE_LIMITED |

#### `POST /rider/deliveries/{assignmentId}/collect`

I have the package.

Access: the rider who holds the order. After the scan and the pharmacy's handover. The customer gets the delivery code now.

**Role:** rider

| Parameter | In | Needed | Value |
|---|---|---|---|
| `assignmentId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF6YP2XEBY3Q68PPB5G08M5",
    "requestNumber": "PC-261222-3TQ9G",
    "status": "accepted",
    "orderStatus": "collected",
    "orderStatusLabel": "Collected",
    "nextStep": "depart",
    "pharmacy": {
      "name": "Ameerpet Demo Chemists",
      "address": "Demo Road, Ameerpet, Hyderabad, 500016",
      "latitude": 17.4375,
      "longitude": 78.4483,
      "phone": "+919000000002"
    },
    "distanceMeters": 15,
    "dropArea": "Hyderabad 500034",
    "tripMeters": 1213,
    "dropoff": {
      "address": "8-2-120, Road 12, Hyderabad, Telangana 500034",
      "latitude": 17.43,
      "longitude": 78.44,
      "contactName": "Asha Rao",
      "contactPhone": "+919876543210"
    },
    "earning": "32.00",
    "isPacked": true,
    "collectedAt": "2026-12-22T15:47:07.465Z",
    "createdAt": "2026-12-22T15:47:06.974Z"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | QR_NOT_VERIFIED, HANDOVER_MISSING |
| 429 | RATE_LIMITED |

#### `POST /rider/deliveries/{assignmentId}/depart`

Ride to the customer.

Access: the rider who holds the order. The customer can follow the rider.

**Role:** rider

| Parameter | In | Needed | Value |
|---|---|---|---|
| `assignmentId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF6YP2XEBY3Q68PPB5G08M5",
    "requestNumber": "PC-261222-3TQ9G",
    "status": "accepted",
    "orderStatus": "rider_to_customer",
    "orderStatusLabel": "On the way to the customer",
    "nextStep": "deliver",
    "pharmacy": {
      "name": "Ameerpet Demo Chemists",
      "address": "Demo Road, Ameerpet, Hyderabad, 500016",
      "latitude": 17.4375,
      "longitude": 78.4483,
      "phone": "+919000000002"
    },
    "distanceMeters": 15,
    "dropArea": "Hyderabad 500034",
    "tripMeters": 1213,
    "dropoff": {
      "address": "8-2-120, Road 12, Hyderabad, Telangana 500034",
      "latitude": 17.43,
      "longitude": 78.44,
      "contactName": "Asha Rao",
      "contactPhone": "+919876543210"
    },
    "earning": "32.00",
    "isPacked": true,
    "collectedAt": "2026-12-22T15:47:07.465Z",
    "createdAt": "2026-12-22T15:47:06.974Z"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS |
| 429 | RATE_LIMITED |

#### `POST /rider/deliveries/{assignmentId}/near`

Nearly there.

Access: the rider who holds the order. Normally the position does this by itself, 500 m from the customer.

**Role:** rider

| Parameter | In | Needed | Value |
|---|---|---|---|
| `assignmentId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF6YP2XEBY3Q68PPB5G08M5",
    "requestNumber": "PC-261222-3TQ9G",
    "status": "accepted",
    "orderStatus": "out_for_delivery",
    "orderStatusLabel": "Close to the customer",
    "nextStep": "deliver",
    "pharmacy": {
      "name": "Ameerpet Demo Chemists",
      "address": "Demo Road, Ameerpet, Hyderabad, 500016",
      "latitude": 17.4375,
      "longitude": 78.4483,
      "phone": "+919000000002"
    },
    "distanceMeters": 15,
    "dropArea": "Hyderabad 500034",
    "tripMeters": 1213,
    "dropoff": {
      "address": "8-2-120, Road 12, Hyderabad, Telangana 500034",
      "latitude": 17.43,
      "longitude": 78.44,
      "contactName": "Asha Rao",
      "contactPhone": "+919876543210"
    },
    "earning": "32.00",
    "isPacked": true,
    "collectedAt": "2026-12-22T15:47:07.465Z",
    "createdAt": "2026-12-22T15:47:06.974Z"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS |
| 429 | RATE_LIMITED |

#### `POST /rider/deliveries/{assignmentId}/deliver`

Finish with the delivery code.

Access: the rider who holds the order. Only the customer's code ends a delivery. 5 wrong codes lock it. The position is optional.

**Role:** rider

| Parameter | In | Needed | Value |
|---|---|---|---|
| `assignmentId` | path | yes | string |

Request:

```json
{
  "code": "482913",
  "latitude": 17.43,
  "longitude": 78.44
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF6YP2XEBY3Q68PPB5G08M5",
    "requestNumber": "PC-261222-3TQ9G",
    "status": "completed",
    "pharmacy": {
      "name": "Ameerpet Demo Chemists",
      "address": "Demo Road, Ameerpet, Hyderabad, 500016",
      "latitude": 17.4375,
      "longitude": 78.4483
    },
    "distanceMeters": 15,
    "dropArea": "Hyderabad 500034",
    "tripMeters": 1213,
    "earning": "32.00",
    "isPacked": true,
    "collectedAt": "2026-12-22T15:47:07.465Z",
    "endedAt": "2026-12-22T15:47:07.632Z",
    "createdAt": "2026-12-22T15:47:06.974Z"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | OTP_INVALID, VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | ALREADY_DELIVERED, WRONG_STATUS |
| 410 | OTP_EXPIRED |
| 423 | OTP_LOCKED |
| 429 | RATE_LIMITED |

#### `POST /rider/deliveries/{assignmentId}/fail`

Could not deliver.

Access: the rider who holds the order. The rider brings the package back. The rider is still paid for the trip.

**Role:** rider

| Parameter | In | Needed | Value |
|---|---|---|---|
| `assignmentId` | path | yes | string |

Request:

```json
{
  "reason": "Nobody opened the door"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF6YP2XEBY3Q68PPB5G08M5",
    "requestNumber": "PC-261222-3TQ9G",
    "status": "accepted",
    "orderStatus": "delivery_failed",
    "orderStatusLabel": "Take it back to the pharmacy",
    "nextStep": "return",
    "pharmacy": {
      "name": "Ameerpet Demo Chemists",
      "address": "Demo Road, Ameerpet, Hyderabad, 500016",
      "latitude": 17.4375,
      "longitude": 78.4483,
      "phone": "+919000000002"
    },
    "distanceMeters": 15,
    "dropArea": "Hyderabad 500034",
    "tripMeters": 1213,
    "earning": "32.00",
    "isPacked": true,
    "collectedAt": "2026-12-22T15:47:07.465Z",
    "createdAt": "2026-12-22T15:47:06.974Z"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS |
| 429 | RATE_LIMITED |

#### `POST /rider/deliveries/{assignmentId}/release`

Give up a delivery.

Access: the rider who holds the order, until the handover. Another rider is looked for.

**Role:** rider

| Parameter | In | Needed | Value |
|---|---|---|---|
| `assignmentId` | path | yes | string |

Request:

```json
{
  "reason": "Flat tyre"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "ok": true
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | ALREADY_COLLECTED, WRONG_STATUS |
| 429 | RATE_LIMITED |

#### `GET /rider/earnings`

What I earned.

Access: rider. The rider's share of the delivery fees, and the bank accounts.

**Role:** rider

Reply 200:

```json
{
  "success": true,
  "data": {
    "totals": {
      "onHold": "0.00",
      "eligible": "32.00",
      "paid": "0.00"
    },
    "accounts": [
      {
        "accountHolder": "Demo Rider",
        "accountLast4": "5544",
        "ifsc": "HDFC0001234",
        "status": "pending",
        "createdAt": "2026-12-22T15:47:07.689Z"
      }
    ]
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NO_PROFILE |
| 429 | RATE_LIMITED |

#### `GET /rider/settlements`

Payment history of the rider.

Access: rider. One entry for each finished delivery.

**Role:** rider

| Parameter | In | Needed | Value |
|---|---|---|---|
| `status` | query | no | on_hold, eligible, processing, paid, failed, cancelled |
| `cursor` | query | no | string |
| `limit` | query | no | integer, from 1, to 50, default 20 |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01MAF6YPQHZFN4CDSCNPKC4P7H",
      "requestNumber": "PC-261222-3TQ9G",
      "payeeId": "01MAF6J9Y7B002VJWNWXYR9GB5",
      "payeeName": "Demo Rider",
      "payeeRole": "rider",
      "kind": "rider_delivery",
      "grossAmount": "32.00",
      "commission": "0.00",
      "commissionTax": "0.00",
      "statutoryDeductions": "0.00",
      "netAmount": "32.00",
      "status": "eligible",
      "isTest": true,
      "createdAt": "2026-12-22T15:47:07.634Z",
      "eligibleAt": "2026-12-22T15:47:07.633Z"
    }
  ],
  "meta": {
    "requestId": "req_7f3a",
    "nextCursor": null
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NO_PROFILE |
| 429 | RATE_LIMITED |

### Notifications, chat and support in detail

#### `GET /notifications`

My notifications.

Access: every role. Newest first. Kept for 90 days.

**Role:** Signed in, every role

| Parameter | In | Needed | Value |
|---|---|---|---|
| `unread` | query | no | true: only those that were not read |
| `cursor` | query | no | string |
| `limit` | query | no | integer, from 1, to 50, default 20 |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "150",
      "type": "order.delivered",
      "title": "Your order was delivered",
      "body": "PC-261222-E3AXK is complete. If something is wrong, open the order.",
      "link": "/customer/requests/01MAFEREK5D8W58YTPWXMK0AXE",
      "createdAt": "2026-12-22T18:03:32.675Z"
    },
    {
      "id": "149",
      "type": "order.out_for_delivery",
      "title": "Your rider is close",
      "body": "PC-261222-E3AXK arrives in a few minutes. Keep your delivery code ready.",
      "link": "/customer/requests/01MAFEREK5D8W58YTPWXMK0AXE",
      "createdAt": "2026-12-22T18:03:32.617Z"
    }
  ],
  "meta": {
    "requestId": "req_7f3a",
    "nextCursor": null
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

#### `POST /notifications/read`

Mark as read.

Access: every role. Notifications of other people are left alone.

**Role:** Signed in, every role

Request:

```json
{
  "all": true
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "unread": 0
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

#### `GET /requests/{requestId}/messages/{channel}`

Read a chat.

Access: the customer of the order, and the pharmacy or rider that holds it now. Everyone else, administrators too, gets NOT_FOUND. A new holder does not see what was written with the one before.

**Role:** Signed in, every role

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | ULID |
| `channel` | path | yes | customer_pharmacy, customer_rider |
| `cursor` | query | no | string |
| `limit` | query | no | integer, from 1, to 50, default 20 |

Reply 200:

```json
{
  "success": true,
  "data": {
    "partner": {
      "name": "Asha",
      "role": "customer"
    },
    "canWrite": true,
    "unread": 1,
    "messages": [
      {
        "id": "01MAFERFQEE88NX771SVV13J95",
        "isMine": false,
        "senderRole": "customer",
        "body": "Please ring twice",
        "createdAt": "2026-12-22T18:03:32.463Z"
      }
    ]
  },
  "meta": {
    "requestId": "req_7f3a",
    "nextCursor": null
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 429 | RATE_LIMITED |

#### `POST /requests/{requestId}/messages/{channel}`

Write a message.

Access: as for reading. The pharmacy chat is open from the moment it accepts until the order ends, and the rider chat while the rider has the order. Send the same clientMessageId again after a lost connection, and the message is saved once. At most 20 messages a minute.

**Role:** Signed in, every role

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | ULID |
| `channel` | path | yes | customer_pharmacy, customer_rider |

Request:

```json
{
  "clientMessageId": "0b0c5b1e-6d0e-4b59-9a4e-2f0f4f7a1c11",
  "body": "Please ring twice"
}
```

Reply 201:

```json
{
  "success": true,
  "data": {
    "id": "01MAFERFQEE88NX771SVV13J95",
    "isMine": true,
    "senderRole": "customer",
    "body": "Please ring twice",
    "createdAt": "2026-12-22T18:03:32.463Z"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | CHAT_CLOSED |
| 422 | FILE_NOT_USABLE |
| 429 | RATE_LIMITED |

#### `GET /complaints`

My complaints.

Access: customer, pharmacy or rider.

**Role:** customer, pharmacy, rider

| Parameter | In | Needed | Value |
|---|---|---|---|
| `cursor` | query | no | string |
| `limit` | query | no | integer, from 1, to 50, default 20 |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01MAF92ST8SW4HDN3JKF7QDGVG",
      "category": "wrong_medicine",
      "subject": "Another strip was inside",
      "priority": "urgent",
      "status": "open",
      "createdAt": "2026-12-22T16:24:19.017Z",
      "updatedAt": "2026-12-22T16:24:19.017Z",
      "requestNumber": "PC-261222-3F9XB",
      "requestId": "01MAF92RPNRKARSE5M34KG85DP"
    }
  ],
  "meta": {
    "requestId": "req_7f3a",
    "nextCursor": null
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

#### `POST /complaints`

Raise a complaint.

Access: customer, pharmacy or rider, at most 10 a day. The order must be their own. The category decides the first priority: a danger to health is urgent.

**Role:** customer, pharmacy, rider

Request:

```json
{
  "category": "wrong_medicine",
  "subject": "Another strip was inside",
  "message": "I ordered 500 mg and got 650 mg.",
  "requestId": "01MAF92RPNRKARSE5M34KG85DP"
}
```

Reply 201:

```json
{
  "success": true,
  "data": {
    "id": "01MAF92ST8SW4HDN3JKF7QDGVG",
    "category": "wrong_medicine",
    "subject": "Another strip was inside",
    "priority": "urgent",
    "status": "open",
    "createdAt": "2026-12-22T16:24:19.017Z",
    "updatedAt": "2026-12-22T16:24:19.017Z",
    "requestNumber": "PC-261222-3F9XB",
    "requestId": "01MAF92RPNRKARSE5M34KG85DP",
    "messages": [
      {
        "id": "1",
        "senderRole": "customer",
        "senderName": "Demo Customer",
        "body": "I ordered 500 mg and got 650 mg.",
        "createdAt": "2026-12-22T16:24:19.018Z"
      }
    ],
    "canReply": true
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 422 | FILE_NOT_USABLE |
| 429 | RATE_LIMITED |

#### `GET /complaints/{complaintId}`

One complaint with its messages.

Access: the person who raised it, and administrators. Notes of administrators are left out for the person.

**Role:** customer, pharmacy, rider, admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `complaintId` | path | yes | ULID |

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF92ST8SW4HDN3JKF7QDGVG",
    "category": "wrong_medicine",
    "subject": "Another strip was inside",
    "priority": "urgent",
    "status": "open",
    "createdAt": "2026-12-22T16:24:19.017Z",
    "updatedAt": "2026-12-22T16:24:19.017Z",
    "requestNumber": "PC-261222-3F9XB",
    "requestId": "01MAF92RPNRKARSE5M34KG85DP",
    "messages": [
      {
        "id": "1",
        "senderRole": "customer",
        "senderName": "Demo Customer",
        "body": "I ordered 500 mg and got 650 mg.",
        "createdAt": "2026-12-22T16:24:19.018Z"
      }
    ],
    "canReply": true
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 429 | RATE_LIMITED |

#### `POST /complaints/{complaintId}/messages`

Reply.

Access: the person who raised it, and administrators. A reply of the person within 7 days opens a resolved complaint again. Only administrators can set isInternal.

**Role:** customer, pharmacy, rider, admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `complaintId` | path | yes | ULID |

Request:

```json
{
  "body": "I have not taken any."
}
```

Reply 201:

```json
{
  "success": true,
  "data": {
    "id": "01MAF92ST8SW4HDN3JKF7QDGVG",
    "category": "wrong_medicine",
    "subject": "Another strip was inside",
    "priority": "urgent",
    "status": "open",
    "createdAt": "2026-12-22T16:24:19.017Z",
    "updatedAt": "2026-12-22T16:24:19.017Z",
    "requestNumber": "PC-261222-3F9XB",
    "requestId": "01MAF92RPNRKARSE5M34KG85DP",
    "messages": [
      {
        "id": "1",
        "senderRole": "customer",
        "senderName": "Demo Customer",
        "body": "I ordered 500 mg and got 650 mg.",
        "createdAt": "2026-12-22T16:24:19.018Z"
      },
      {
        "id": "2",
        "senderRole": "customer",
        "senderName": "Demo Customer",
        "body": "I have not taken any.",
        "createdAt": "2026-12-22T16:24:19.067Z"
      }
    ],
    "canReply": true
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | COMPLAINT_CLOSED |
| 422 | FILE_NOT_USABLE |
| 429 | RATE_LIMITED |

#### `GET /notifications/count`

How many are new.

Access: every role.

**Role:** Signed in, every role

Reply 200:

```json
{
  "success": true,
  "data": {
    "unread": 7
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

#### `POST /requests/{requestId}/messages/{channel}/read`

Mark a chat as read.

Access: as for reading. The other side sees that its messages were read.

**Role:** Signed in, every role

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | ULID |
| `channel` | path | yes | customer_pharmacy, customer_rider |

Reply 200:

```json
{
  "success": true,
  "data": {
    "read": true
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 429 | RATE_LIMITED |

### Admin people and verification in detail

#### `GET /admin/dashboard`

Overview.

Access: admin. What waits for a decision, and the totals of a period.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `from` | query | no | First day, India time. 30 days before "to" when left out |
| `to` | query | no | Last day, India time. Today when left out. At most 366 days |

Reply 200:

```json
{
  "success": true,
  "data": {
    "from": "2026-11-23",
    "to": "2026-12-22",
    "customers": 12,
    "pharmacies": 7,
    "riders": 3,
    "ridersOnline": 0,
    "activeOrders": 11,
    "pendingPharmacies": 0,
    "pendingRiders": 0,
    "pendingDocuments": 0,
    "pendingMedicines": 0,
    "pendingRefunds": 0,
    "failedRefunds": 0,
    "duePayouts": 4,
    "openComplaints": 2,
    "urgentComplaints": 1,
    "ordersNeedingAttention": 1,
    "requests": 27,
    "completedOrders": 4,
    "cancelledOrders": 9,
    "transactionValue": "1500.30",
    "platformRevenue": "191.10",
    "includesTestPayments": true
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

#### `GET /admin/customers`

Search customers.

Access: admin. Searches the name, email and mobile number.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `q` | query | no | string |
| `status` | query | no | pending, active, suspended, deleted |
| `cursor` | query | no | string |
| `limit` | query | no | integer, from 1, to 50, default 20 |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01MAEYWJNRN0RFQB8ZV2Z8010V",
      "fullName": "Demo Customer",
      "email": "customer@example.com",
      "emailVerified": true,
      "phone": "+919000000001",
      "phoneVerified": true,
      "hasPassword": true,
      "roles": [
        "customer"
      ],
      "status": "active",
      "createdAt": "2026-12-22T13:26:09.339Z"
    }
  ],
  "meta": {
    "requestId": "req_7f3a",
    "nextCursor": null
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

#### `GET /admin/customers/{userId}`

Customer with order history.

Access: admin. Every look is recorded.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `userId` | path | yes | ULID |

Reply 200:

```json
{
  "success": true,
  "data": {
    "user": {
      "id": "01MAEYWJNRN0RFQB8ZV2Z8010V",
      "fullName": "Demo Customer",
      "email": "customer@example.com",
      "emailVerified": true,
      "phone": "+919000000001",
      "phoneVerified": true,
      "hasPassword": true,
      "roles": [
        "customer"
      ],
      "status": "active",
      "createdAt": "2026-12-22T13:26:09.339Z"
    },
    "totals": {
      "requests": 12,
      "delivered": 4,
      "cancelled": 3,
      "paid": "715.50",
      "refunded": "143.10",
      "complaints": 5
    },
    "requests": [
      {
        "id": "01MAF92RPNRKARSE5M34KG85DP",
        "requestNumber": "PC-261222-3F9XB",
        "status": "delivered",
        "statusLabel": "Delivered",
        "selectionMode": "selected",
        "district": "Hyderabad",
        "customerName": "Demo Customer",
        "pharmacyName": "Ameerpet Demo Chemists",
        "total": "143.10",
        "needsAttention": false,
        "createdAt": "2026-12-22T16:24:17.882Z",
        "statusChangedAt": "2026-12-22T16:24:18.764Z"
      }
    ]
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 429 | RATE_LIMITED |

#### `PATCH /admin/users/{userId}/status`

Suspend or reactivate any account.

Access: admin. A suspension signs the person out everywhere at once. An approved pharmacy or rider is suspended under Pharmacies or Riders first, so that their orders go to others.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `userId` | path | yes | ULID |

Request:

```json
{
  "status": "suspended",
  "reason": "Several false payments"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAEYWJNRN0RFQB8ZV2Z8010V",
    "fullName": "Demo Customer",
    "email": "customer@example.com",
    "emailVerified": true,
    "phone": "+919000000001",
    "phoneVerified": true,
    "hasPassword": true,
    "roles": [
      "customer"
    ],
    "status": "suspended",
    "createdAt": "2026-12-22T13:26:09.339Z"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | OWN_ACCOUNT, SUSPEND_WORK_FIRST, WRONG_STATUS |
| 429 | RATE_LIMITED |

#### `GET /admin/pharmacies`

Search or filter by approval status.

Access: admin. Those that wait for approval come first.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `q` | query | no | string |
| `status` | query | no | draft, submitted, approved, rejected, suspended |
| `cursor` | query | no | string |
| `limit` | query | no | integer, from 1, to 50, default 20 |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01MAF1VDM2ZFRV2QETZMWEXDY1",
      "name": "Ameerpet Demo Chemists",
      "ownerName": "Ravi Kumar",
      "contactPhone": "+919876500001",
      "contactEmail": "shop@example.com",
      "gstin": "36ABCDE1234F1Z5",
      "licenceNumber20": "TS/HYD/20-1001",
      "licenceExpiresOn": "2028-12-31",
      "pharmacistName": "Meena Iyer",
      "pharmacistRegistration": "TS-12345",
      "line1": "Shop 4, Main Road",
      "line2": "Ameerpet",
      "city": "Hyderabad",
      "district": "Hyderabad",
      "state": "Telangana",
      "pincode": "500016",
      "latitude": 17.4375,
      "longitude": 78.4483,
      "openingHours": {
        "fri": [
          [
            "00:00",
            "12:00"
          ],
          [
            "12:00",
            "00:00"
          ]
        ],
        "mon": [
          [
            "00:00",
            "12:00"
          ],
          [
            "12:00",
            "00:00"
          ]
        ],
        "sat": [
          [
            "00:00",
            "12:00"
          ],
          [
            "12:00",
            "00:00"
          ]
        ],
        "sun": [
          [
            "00:00",
            "12:00"
          ],
          [
            "12:00",
            "00:00"
          ]
        ],
        "thu": [
          [
            "00:00",
            "12:00"
          ],
          [
            "12:00",
            "00:00"
          ]
        ],
        "tue": [
          [
            "00:00",
            "12:00"
          ],
          [
            "12:00",
            "00:00"
          ]
        ],
        "wed": [
          [
            "00:00",
            "12:00"
          ],
          [
            "12:00",
            "00:00"
          ]
        ]
      },
      "isAcceptingRequests": false,
      "verificationStatus": "submitted",
      "isLicenceCurrent": true,
      "requiredDocuments": [
        "drug_licence_20",
        "pharmacist_registration",
        "gst_certificate"
      ]
    }
  ],
  "meta": {
    "requestId": "req_7f3a",
    "nextCursor": null
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 429 | RATE_LIMITED |

#### `GET /admin/pharmacies/{pharmacyId}`

Profile, documents and performance.

Access: admin.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `pharmacyId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": {
    "profile": {
      "id": "01MAF1VDM2ZFRV2QETZMWEXDY1",
      "name": "Ameerpet Demo Chemists",
      "ownerName": "Ravi Kumar",
      "contactPhone": "+919876500001",
      "contactEmail": "shop@example.com",
      "gstin": "36ABCDE1234F1Z5",
      "licenceNumber20": "TS/HYD/20-1001",
      "licenceExpiresOn": "2028-12-31",
      "pharmacistName": "Meena Iyer",
      "pharmacistRegistration": "TS-12345",
      "line1": "Shop 4, Main Road",
      "line2": "Ameerpet",
      "city": "Hyderabad",
      "district": "Hyderabad",
      "state": "Telangana",
      "pincode": "500016",
      "latitude": 17.4375,
      "longitude": 78.4483,
      "openingHours": {
        "fri": [
          [
            "00:00",
            "12:00"
          ],
          [
            "12:00",
            "00:00"
          ]
        ],
        "mon": [
          [
            "00:00",
            "12:00"
          ],
          [
            "12:00",
            "00:00"
          ]
        ],
        "sat": [
          [
            "00:00",
            "12:00"
          ],
          [
            "12:00",
            "00:00"
          ]
        ],
        "sun": [
          [
            "00:00",
            "12:00"
          ],
          [
            "12:00",
            "00:00"
          ]
        ],
        "thu": [
          [
            "00:00",
            "12:00"
          ],
          [
            "12:00",
            "00:00"
          ]
        ],
        "tue": [
          [
            "00:00",
            "12:00"
          ],
          [
            "12:00",
            "00:00"
          ]
        ],
        "wed": [
          [
            "00:00",
            "12:00"
          ],
          [
            "12:00",
            "00:00"
          ]
        ]
      },
      "isAcceptingRequests": false,
      "verificationStatus": "approved",
      "isLicenceCurrent": true,
      "requiredDocuments": [
        "drug_licence_20",
        "pharmacist_registration",
        "gst_certificate"
      ]
    },
    "documents": [
      {
        "id": "01MAF1VDPY9AKYXFDQW5JP2CBD",
        "documentType": "drug_licence_20",
        "status": "approved",
        "isExpired": false,
        "documentNumber": "TS/HYD/20-1001",
        "expiresOn": "2028-12-31"
      },
      {
        "id": "01MAF1VDNTS40FKKDVB2PSK8DN",
        "documentType": "pharmacist_registration",
        "status": "approved",
        "isExpired": false,
        "documentNumber": "TS/HYD/20-1001",
        "expiresOn": "2028-12-31"
      },
      {
        "id": "01MAF1VDME3WQANK2R1E8X2H8Z",
        "documentType": "gst_certificate",
        "status": "approved",
        "isExpired": false,
        "documentNumber": "TS/HYD/20-1001",
        "expiresOn": "2028-12-31"
      }
    ],
    "completedOrders": 0,
    "expiredReservations": 0,
    "quoteAcceptancePercent": 0
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 404 | NOT_FOUND |
| 429 | RATE_LIMITED |

#### `POST /admin/pharmacies/{pharmacyId}/decision`

Approve, reject or suspend; approval issues the QR.

Access: admin. Reject and suspend need a reason. Suspending gives back every request the pharmacy holds that is not paid. The owner is told by email or text message.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `pharmacyId` | path | yes | string |

Request:

```json
{
  "decision": "approve"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF1VDM2ZFRV2QETZMWEXDY1",
    "name": "Ameerpet Demo Chemists",
    "ownerName": "Ravi Kumar",
    "contactPhone": "+919876500001",
    "contactEmail": "shop@example.com",
    "gstin": "36ABCDE1234F1Z5",
    "licenceNumber20": "TS/HYD/20-1001",
    "licenceExpiresOn": "2028-12-31",
    "pharmacistName": "Meena Iyer",
    "pharmacistRegistration": "TS-12345",
    "line1": "Shop 4, Main Road",
    "line2": "Ameerpet",
    "city": "Hyderabad",
    "district": "Hyderabad",
    "state": "Telangana",
    "pincode": "500016",
    "latitude": 17.4375,
    "longitude": 78.4483,
    "openingHours": {
      "fri": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ],
      "mon": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ],
      "sat": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ],
      "sun": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ],
      "thu": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ],
      "tue": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ],
      "wed": [
        [
          "00:00",
          "12:00"
        ],
        [
          "12:00",
          "00:00"
        ]
      ]
    },
    "isAcceptingRequests": false,
    "verificationStatus": "approved",
    "isLicenceCurrent": true,
    "requiredDocuments": [
      "drug_licence_20",
      "pharmacist_registration",
      "gst_certificate"
    ]
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 404 | NOT_FOUND |
| 409 | DOCUMENTS_NOT_APPROVED, LICENCE_EXPIRED, WRONG_STATUS |
| 429 | RATE_LIMITED |

#### `POST /admin/pharmacies/{pharmacyId}/qr`

Replace the code of a pharmacy.

Access: admin. The old code stops working at once, and the pharmacy prints the new one.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `pharmacyId` | path | yes | string |

Request:

```json
{
  "reason": "The sheet was stolen"
}
```

Reply 201:

```json
{
  "success": true,
  "data": [
    {
      "status": "active",
      "issuedAt": "2026-12-22T15:42:56.672Z",
      "expiresAt": "2027-06-20T15:42:56.672Z"
    }
  ],
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, NOT_APPROVED |
| 404 | NOT_FOUND |
| 429 | RATE_LIMITED |

#### `GET /admin/pharmacies/{pharmacyId}/qr`

Codes of a pharmacy.

Access: admin. Dates and reasons only. The picture is shown to nobody but the pharmacy.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `pharmacyId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "status": "active",
      "issuedAt": "2026-12-22T15:42:56.672Z",
      "expiresAt": "2027-06-20T15:42:56.672Z"
    }
  ],
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 429 | RATE_LIMITED |

#### `GET /admin/riders`

Riders.

Access: admin. Searches the name, mobile number and vehicle number.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `q` | query | no | string |
| `status` | query | no | draft, submitted, approved, rejected, suspended |
| `cursor` | query | no | string |
| `limit` | query | no | integer, from 1, to 50, default 20 |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01MAF6J9Y7B002VJWNWXYR9GB5",
      "fullName": "Demo Rider",
      "phone": "+919000000003",
      "email": "rider@example.com",
      "areaName": "Hyderabad",
      "address": "Demo Road, Ameerpet, Hyderabad 500016",
      "vehicleType": "motorcycle",
      "vehicleNumber": "TS00DE0001",
      "licenceLast4": "0000",
      "licenceExpiresOn": "2028-12-22",
      "maxActiveDeliveries": 1,
      "verificationStatus": "approved",
      "isLicenceCurrent": true,
      "isOnline": false,
      "offersReceived": 2,
      "offersAccepted": 1,
      "requiredDocuments": [
        "identity_proof",
        "photo",
        "driving_licence",
        "vehicle_registration",
        "vehicle_insurance"
      ]
    }
  ],
  "meta": {
    "requestId": "req_7f3a",
    "nextCursor": null
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

#### `GET /admin/riders/{riderId}`

One rider.

Access: admin. With documents, totals and the last deliveries.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `riderId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": {
    "profile": {
      "id": "01MAF6J9Y7B002VJWNWXYR9GB5",
      "fullName": "Demo Rider",
      "phone": "+919000000003",
      "email": "rider@example.com",
      "areaName": "Hyderabad",
      "address": "Demo Road, Ameerpet, Hyderabad 500016",
      "vehicleType": "motorcycle",
      "vehicleNumber": "TS00DE0001",
      "licenceLast4": "0000",
      "licenceExpiresOn": "2028-12-22",
      "maxActiveDeliveries": 1,
      "verificationStatus": "approved",
      "isLicenceCurrent": true,
      "isOnline": false,
      "offersReceived": 2,
      "offersAccepted": 1,
      "requiredDocuments": [
        "identity_proof",
        "photo",
        "driving_licence",
        "vehicle_registration",
        "vehicle_insurance"
      ]
    },
    "documents": [],
    "work": {
      "completed": 1,
      "cancelled": 0,
      "completedToday": 1,
      "earnedToday": "32.00"
    },
    "active": [],
    "completed": [
      {
        "id": "01MAF6YP2XEBY3Q68PPB5G08M5",
        "requestId": "01MAF6YNW5JY5TV1R7MFCY4AXS",
        "requestNumber": "PC-261222-3TQ9G",
        "status": "completed",
        "orderStatus": "delivered",
        "orderStatusLabel": "Delivered",
        "strategy": "offer",
        "riderId": "01MAF6J9Y7B002VJWNWXYR9GB5",
        "riderName": "Demo Rider",
        "riderPhone": "+919000000003",
        "pharmacyName": "Ameerpet Demo Chemists",
        "pharmacyPhone": "+919000000002",
        "dropArea": "Hyderabad 500034",
        "tripMeters": 1213,
        "earning": "32.00",
        "isHandedOver": true,
        "createdAt": "2026-12-22T15:47:06.974Z",
        "endedAt": "2026-12-22T15:47:07.632Z"
      }
    ],
    "cancelled": []
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 429 | RATE_LIMITED |

#### `PATCH /admin/riders/{riderId}`

Change how many deliveries at the same time.

Access: admin.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `riderId` | path | yes | string |

Request:

```json
{
  "maxActiveDeliveries": 1
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF6J9Y7B002VJWNWXYR9GB5",
    "fullName": "Demo Rider",
    "phone": "+919000000003",
    "email": "rider@example.com",
    "areaName": "Hyderabad",
    "address": "Demo Road, Ameerpet, Hyderabad 500016",
    "vehicleType": "motorcycle",
    "vehicleNumber": "TS00DE0001",
    "licenceLast4": "0000",
    "licenceExpiresOn": "2028-12-22",
    "maxActiveDeliveries": 1,
    "verificationStatus": "approved",
    "isLicenceCurrent": true,
    "isOnline": false,
    "offersReceived": 2,
    "offersAccepted": 1,
    "requiredDocuments": [
      "identity_proof",
      "photo",
      "driving_licence",
      "vehicle_registration",
      "vehicle_insurance"
    ]
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 429 | RATE_LIMITED |

#### `POST /admin/riders/{riderId}/decision`

Approve, reject, suspend or restore a rider.

Access: admin. Approving needs every required document approved. A suspended rider goes offline, and orders that were not collected go to another rider.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `riderId` | path | yes | string |

Request:

```json
{
  "decision": "approve"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF6J9Y7B002VJWNWXYR9GB5",
    "fullName": "Ravi Kumar",
    "phone": "+919000000003",
    "email": "rider@example.com",
    "areaName": "Hyderabad",
    "address": "Demo Road, Ameerpet, Hyderabad 500016",
    "vehicleType": "motorcycle",
    "vehicleNumber": "TS00DE0001",
    "licenceLast4": "0000",
    "licenceExpiresOn": "2028-12-22",
    "maxActiveDeliveries": 1,
    "verificationStatus": "approved",
    "isLicenceCurrent": true,
    "isOnline": false,
    "offersReceived": 1,
    "offersAccepted": 0,
    "requiredDocuments": [
      "identity_proof",
      "photo",
      "driving_licence",
      "vehicle_registration",
      "vehicle_insurance"
    ]
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | DOCUMENTS_NOT_APPROVED, LICENCE_EXPIRED, WRONG_STATUS |
| 429 | RATE_LIMITED |

#### `GET /admin/riders/live`

Where riders with a delivery are.

Access: admin. Riders without a delivery are not listed.

**Role:** admin

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "requestId": "01MAF6YNW5JY5TV1R7MFCY4AXS",
      "requestNumber": "PC-261222-3TQ9G",
      "status": "rider_to_customer",
      "riderName": "Ravi Kumar",
      "position": {
        "latitude": 17.4376,
        "longitude": 78.4484,
        "recordedAt": "2026-12-22T15:47:07.514Z",
        "isStale": false
      }
    }
  ],
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

#### `GET /admin/documents`

Documents waiting for review.

Access: admin. Those of pharmacies and riders, the oldest first.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `owner` | query | no | pharmacy, rider |
| `cursor` | query | no | string |
| `limit` | query | no | integer, from 1, to 50, default 20 |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01JFQ8Z6Y3M4N5P6Q7R8S9T0VW",
      "owner": "rider",
      "ownerId": "01JFQ8Z6Y3M4N5P6Q7R8S9T0VX",
      "ownerName": "Ravi Kumar",
      "documentType": "photo",
      "createdAt": "2026-12-22T10:00:00.000Z"
    }
  ],
  "meta": {
    "requestId": "req_7f3a",
    "nextCursor": null
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

#### `POST /admin/documents/{owner}/{documentId}/review`

Approve or reject one document.

Access: admin. Owner is pharmacy or rider. Rejecting needs a reason.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `owner` | path | yes | pharmacy, rider |
| `documentId` | path | yes | string |

Request:

```json
{
  "decision": "approved"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF1VDME3WQANK2R1E8X2H8Z",
    "documentType": "gst_certificate",
    "status": "approved",
    "isExpired": false,
    "documentNumber": "TS/HYD/20-1001",
    "expiresOn": "2028-12-31"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS |
| 429 | RATE_LIMITED |

#### `GET /admin/riders/{riderId}/payout-accounts`

Bank accounts of a rider.

Access: admin. Shows the full number, for making a transfer. Every look is recorded.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `riderId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "accountHolder": "Demo Rider",
      "accountLast4": "5544",
      "ifsc": "HDFC0001234",
      "status": "pending",
      "createdAt": "2026-12-22T15:47:07.689Z",
      "accountNumber": "998877665544"
    }
  ],
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 429 | RATE_LIMITED |

#### `POST /admin/riders/{riderId}/payout-accounts/decision`

Approve or refuse a new bank account.

Access: admin.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `riderId` | path | yes | string |

Request:

```json
{
  "decision": "approve",
  "accountLast4": "5544"
}
```

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "accountHolder": "Demo Rider",
      "accountLast4": "5544",
      "ifsc": "HDFC0001234",
      "status": "active",
      "createdAt": "2026-12-22T15:47:07.689Z"
    }
  ],
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS |
| 429 | RATE_LIMITED |

### Admin orders in detail

#### `GET /admin/requests`

All requests with filters.

Access: admin. Searches the order number, the name and the mobile number of the customer, and the name of the pharmacy. Newest first. The group "attention" holds those that need help.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `q` | query | no | string |
| `group` | query | no | attention, active, finished |
| `status` | query | no | submitted, finding_pharmacy, no_pharmacy_found, pharmacy_declined, pharmacy_reserved, pharmacy_reviewing, quotation_pending_approval, payment_pending, paid, rider_assigned, rider_to_pharmacy, rider_at_pharmacy, qr_verified, collected, rider_to_customer, out_for_delivery, delivered, delivery_failed, returned, cancelled |
| `from` | query | no | date |
| `to` | query | no | date |
| `cursor` | query | no | string |
| `limit` | query | no | integer, from 1, to 50, default 20 |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01MAF92RPNRKARSE5M34KG85DP",
      "requestNumber": "PC-261222-3F9XB",
      "status": "delivered",
      "statusLabel": "Delivered",
      "selectionMode": "selected",
      "district": "Hyderabad",
      "customerName": "Demo Customer",
      "pharmacyName": "Ameerpet Demo Chemists",
      "total": "143.10",
      "needsAttention": false,
      "createdAt": "2026-12-22T16:24:17.882Z",
      "statusChangedAt": "2026-12-22T16:24:18.764Z"
    }
  ],
  "meta": {
    "requestId": "req_7f3a",
    "nextCursor": null
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

#### `GET /admin/requests/{requestId}`

Everything about one order.

Access: admin. Every look is recorded. Prescriptions are only counted.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | ULID |

Reply 200:

```json
{
  "success": true,
  "data": {
    "request": {
      "id": "01MAF92RPNRKARSE5M34KG85DP",
      "requestNumber": "PC-261222-3F9XB",
      "selectionMode": "selected",
      "status": "delivered",
      "statusLabel": "Delivered",
      "preparationStatus": "ready",
      "items": [
        {
          "id": "1",
          "medicineId": "01DEM0MED00000000000000001",
          "medicineName": "Demofen",
          "strength": "500 mg",
          "dosageForm": "tablet",
          "quantity": 2,
          "unit": "strip of 10",
          "allowSubstitute": false
        }
      ],
      "createdAt": "2026-12-22T16:24:17.882Z",
      "delivery": {
        "address": "8-2-120, Road 12, Hyderabad, Telangana 500034",
        "contactName": "Asha Rao",
        "contactPhone": "+919876543210"
      },
      "pharmacy": {
        "id": "01MAEZZ9ATK784ZH1KZ71A0N4F",
        "name": "Ameerpet Demo Chemists",
        "area": "Ameerpet"
      },
      "billNumber": "2627-00009",
      "canRequestRefund": true,
      "reviews": [
        {
          "subject": "rider",
          "rating": 4,
          "createdAt": "2026-12-22T16:24:18.980Z"
        },
        {
          "subject": "pharmacy",
          "rating": 5,
          "comment": "Packed well",
          "createdAt": "2026-12-22T16:24:18.943Z"
        }
      ],
      "canReview": [],
      "canAddPrescription": false,
      "canChangePharmacy": false
    },
    "customer": {
      "id": "01MAEYWJNRN0RFQB8ZV2Z8010V",
      "name": "Demo Customer"
    },
    "prescriptionCount": 0,
    "needsAttention": false,
    "asked": [
      {
        "pharmacyName": "Ameerpet Demo Chemists",
        "round": 1,
        "distanceMeters": 1213,
        "status": "reserved"
      }
    ],
    "reservations": [
      {
        "id": "01MAF92RQX72GQWF6EPG3YZJ2G",
        "pharmacyId": "01MAEZZ9ATK784ZH1KZ71A0N4F",
        "pharmacyName": "Ameerpet Demo Chemists",
        "attemptNumber": 1,
        "status": "converted",
        "createdAt": "2026-12-22T16:24:17.918Z"
      }
    ],
    "quotations": [
      {
        "id": "01MAF92RS79XCQ6C8XGXH6621A",
        "requestId": "01MAF92RPNRKARSE5M34KG85DP",
        "requestNumber": "PC-261222-3F9XB",
        "pharmacyName": "Ameerpet Demo Chemists",
        "version": 1,
        "status": "accepted",
        "items": [
          {
            "id": "1",
            "requestItemId": "1",
            "lineType": "requested",
            "requestedName": "Demofen",
            "requestedQuantity": 2,
            "medicineId": "01DEM0MED00000000000000001",
            "medicineName": "Demofen",
            "strength": "500 mg",
            "quantity": 2,
            "unit": "strip of 10",
            "mrp": "50.00",
            "unitPrice": "45.00",
            "taxPercent": 5,
            "lineTotal": "90.00",
            "customerDecision": "not_needed"
          }
        ],
        "medicineTotal": "90.00",
        "discount": "0.00",
        "deliveryFee": "40.00",
        "platformFee": "5.00",
        "serviceTax": "8.10",
        "grandTotal": "143.10",
        "submittedAt": "2026-12-22T16:24:17.989Z",
        "validUntil": "2026-12-22T16:54:17.989Z"
      }
    ],
    "payments": [
      {
        "id": "01MAF92RVJM7MNB818MDR6CZEK",
        "requestId": "01MAF92RPNRKARSE5M34KG85DP",
        "requestNumber": "PC-261222-3F9XB",
        "amount": "143.10",
        "currency": "INR",
        "status": "captured",
        "isTest": true,
        "createdAt": "2026-12-22T16:24:18.035Z",
        "capturedAt": "2026-12-22T16:24:18.065Z",
        "attempts": [
          {
            "reference": "test_pay_A-1CNn_3M0dfHt5l",
            "amount": "143.10",
            "status": "succeeded",
            "createdAt": "2026-12-22T16:24:18.064Z",
            "method": "test"
          }
        ]
      }
    ],
    "refunds": [],
    "settlements": [
      {
        "id": "01MAF92SJE3AJ1ZJMAEZXEVT3M",
        "requestNumber": "PC-261222-3F9XB",
        "payeeId": "01MAF6J9Y7B002VJWNWXYR9GB5",
        "payeeName": "Demo Rider",
        "payeeRole": "rider",
        "kind": "rider_delivery",
        "grossAmount": "32.00",
        "commission": "0.00",
        "commissionTax": "0.00",
        "statutoryDeductions": "0.00",
        "netAmount": "32.00",
        "status": "eligible",
        "isTest": true,
        "createdAt": "2026-12-22T16:24:18.766Z",
        "eligibleAt": "2026-12-22T16:24:18.766Z"
      },
      {
        "id": "01MAF92RWRWGTRCVH7HJTV99CA",
        "requestNumber": "PC-261222-3F9XB",
        "payeeId": "01MAEZZ9ATK784ZH1KZ71A0N4F",
        "payeeName": "Ameerpet Demo Chemists",
        "payeeRole": "pharmacy",
        "kind": "pharmacy_sale",
        "grossAmount": "90.00",
        "commission": "7.20",
        "commissionTax": "1.30",
        "statutoryDeductions": "0.00",
        "netAmount": "81.50",
        "status": "on_hold",
        "isTest": true,
        "createdAt": "2026-12-22T16:24:18.072Z",
        "eligibleAt": "2026-12-23T16:24:18.767Z"
      }
    ],
    "assignments": [
      {
        "id": "01MAF92RX59G0WHK8CVX52X34M",
        "requestId": "01MAF92RPNRKARSE5M34KG85DP",
        "requestNumber": "PC-261222-3F9XB",
        "status": "completed",
        "orderStatus": "delivered",
        "orderStatusLabel": "Delivered",
        "strategy": "offer",
        "riderId": "01MAF6J9Y7B002VJWNWXYR9GB5",
        "riderName": "Demo Rider",
        "riderPhone": "+919000000003",
        "pharmacyName": "Ameerpet Demo Chemists",
        "pharmacyPhone": "+919000000002",
        "dropArea": "Hyderabad 500034",
        "tripMeters": 1213,
        "earning": "32.00",
        "isHandedOver": true,
        "createdAt": "2026-12-22T16:24:18.086Z",
        "endedAt": "2026-12-22T16:24:18.765Z"
      }
    ],
    "complaints": [
      {
        "id": "01MAF92ST8SW4HDN3JKF7QDGVG",
        "category": "wrong_medicine",
        "subject": "Another strip was inside",
        "priority": "urgent",
        "status": "open",
        "createdAt": "2026-12-22T16:24:19.017Z",
        "updatedAt": "2026-12-22T16:24:19.017Z",
        "requestNumber": "PC-261222-3F9XB",
        "requestId": "01MAF92RPNRKARSE5M34KG85DP",
        "raisedBy": {
          "name": "Demo Customer",
          "role": "customer",
          "phone": "+919000000001",
          "email": "customer@example.com"
        }
      }
    ],
    "timeline": [
      {
        "status": "submitted",
        "label": "Request sent",
        "actorRole": "customer",
        "actorName": "Demo Customer",
        "at": "2026-12-22T16:24:17.883Z"
      },
      {
        "status": "pharmacy_reserved",
        "label": "A pharmacy accepted",
        "actorRole": "pharmacy",
        "actorName": "Demo Pharmacy",
        "at": "2026-12-22T16:24:17.920Z"
      },
      {
        "status": "pharmacy_reviewing",
        "label": "The pharmacy is checking your request",
        "actorRole": "pharmacy",
        "actorName": "Demo Pharmacy",
        "at": "2026-12-22T16:24:17.939Z"
      },
      {
        "status": "quotation_pending_approval",
        "label": "Quotation ready for you",
        "actorRole": "pharmacy",
        "actorName": "Demo Pharmacy",
        "at": "2026-12-22T16:24:17.990Z"
      },
      {
        "status": "payment_pending",
        "label": "Waiting for payment",
        "actorRole": "customer",
        "actorName": "Demo Customer",
        "at": "2026-12-22T16:24:18.015Z"
      },
      {
        "status": "paid",
        "label": "Paid",
        "actorRole": "gateway",
        "at": "2026-12-22T16:24:18.074Z"
      },
      {
        "status": "rider_assigned",
        "label": "Rider assigned",
        "actorRole": "rider",
        "actorName": "Demo Rider",
        "at": "2026-12-22T16:24:18.129Z"
      },
      {
        "status": "rider_to_pharmacy",
        "label": "Rider is going to the pharmacy",
        "actorRole": "rider",
        "actorName": "Demo Rider",
        "at": "2026-12-22T16:24:18.170Z"
      },
      {
        "status": "rider_at_pharmacy",
        "label": "Rider reached the pharmacy",
        "actorRole": "rider",
        "actorName": "Demo Rider",
        "at": "2026-12-22T16:24:18.218Z"
      },
      {
        "status": "qr_verified",
        "label": "Pharmacy confirmed",
        "actorRole": "admin",
        "actorName": "Demo Admin",
        "reason": "Postman has no camera",
        "at": "2026-12-22T16:24:18.370Z"
      },
      {
        "status": "collected",
        "label": "Order collected",
        "actorRole": "rider",
        "actorName": "Demo Rider",
        "at": "2026-12-22T16:24:18.605Z"
      },
      {
        "status": "rider_to_customer",
        "label": "Rider is on the way to you",
        "actorRole": "rider",
        "actorName": "Demo Rider",
        "at": "2026-12-22T16:24:18.628Z"
      },
      {
        "status": "out_for_delivery",
        "label": "Out for delivery",
        "actorRole": "rider",
        "actorName": "Demo Rider",
        "at": "2026-12-22T16:24:18.718Z"
      },
      {
        "status": "delivered",
        "label": "Delivered",
        "actorRole": "rider",
        "actorName": "Demo Rider",
        "at": "2026-12-22T16:24:18.764Z"
      }
    ],
    "canRelease": false,
    "canCancel": false
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 429 | RATE_LIMITED |

#### `POST /admin/requests/{requestId}/release-reservation`

Take a request away from a pharmacy that does not answer.

Access: admin. Only before payment. The next pharmacy is looked for, or the customer chooses again. The reservation is kept with the reason.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | ULID |

Request:

```json
{
  "reason": "The pharmacy does not answer the phone"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "ok": true
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS |
| 429 | RATE_LIMITED |

#### `POST /admin/requests/{requestId}/assign-rider`

Give an order to a rider.

Access: admin. Also moves an order to another rider before the handover. The rider must be approved, online and free.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | string |

Request:

```json
{
  "riderId": "01MAF6J9Y7B002VJWNWXYR9GB5",
  "reason": "Agreed by phone"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF6YP2XEBY3Q68PPB5G08M5",
    "requestId": "01MAF6YNW5JY5TV1R7MFCY4AXS",
    "requestNumber": "PC-261222-3TQ9G",
    "status": "accepted",
    "orderStatus": "rider_assigned",
    "orderStatusLabel": "Rider assigned",
    "strategy": "manual",
    "riderId": "01MAF6J9Y7B002VJWNWXYR9GB5",
    "riderName": "Demo Rider",
    "riderPhone": "+919000000003",
    "pharmacyName": "Ameerpet Demo Chemists",
    "pharmacyPhone": "+919000000002",
    "dropArea": "Hyderabad 500034",
    "tripMeters": 1213,
    "earning": "32.00",
    "isHandedOver": false,
    "createdAt": "2026-12-22T15:47:06.974Z",
    "reason": "Agreed by phone"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS, RIDER_NOT_AVAILABLE, AT_CAPACITY, ALREADY_COLLECTED |
| 429 | RATE_LIMITED |

#### `POST /admin/requests/{requestId}/verify-pharmacy`

Confirm the pharmacy without a scan.

Access: admin. For a broken camera or a damaged code. The pharmacy must still confirm the handover. The reason is recorded.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | string |

Request:

```json
{
  "reason": "The camera is broken"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF6YP2XEBY3Q68PPB5G08M5",
    "requestId": "01MAF6YNW5JY5TV1R7MFCY4AXS",
    "requestNumber": "PC-261222-3TQ9G",
    "status": "accepted",
    "orderStatus": "qr_verified",
    "orderStatusLabel": "Pharmacy confirmed",
    "strategy": "offer",
    "riderId": "01MAF6J9Y7B002VJWNWXYR9GB5",
    "riderName": "Demo Rider",
    "riderPhone": "+919000000003",
    "pharmacyName": "Ameerpet Demo Chemists",
    "pharmacyPhone": "+919000000002",
    "dropArea": "Hyderabad 500034",
    "tripMeters": 1213,
    "earning": "32.00",
    "isHandedOver": false,
    "createdAt": "2026-12-22T15:47:06.974Z"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS |
| 429 | RATE_LIMITED |

#### `POST /admin/requests/{requestId}/complete-delivery`

Finish a delivery without the code.

Access: admin. Needs a reason and a file as proof, uploaded with purpose proof.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | string |

Request:

```json
{
  "reason": "The customer has no phone and signed the receipt",
  "proofFileId": "01JFQ8Z6Y3M4N5P6Q7R8S9T0VW"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF6YP2XEBY3Q68PPB5G08M5",
    "requestId": "01MAF6YNW5JY5TV1R7MFCY4AXS",
    "requestNumber": "PC-261222-3TQ9G",
    "status": "completed",
    "orderStatus": "delivered",
    "orderStatusLabel": "Delivered",
    "strategy": "offer",
    "riderId": "01MAF6J9Y7B002VJWNWXYR9GB5",
    "riderName": "Demo Rider",
    "riderPhone": "+919000000003",
    "pharmacyName": "Ameerpet Demo Chemists",
    "pharmacyPhone": "+919000000002",
    "dropArea": "Hyderabad 500034",
    "tripMeters": 1213,
    "earning": "32.00",
    "isHandedOver": true,
    "createdAt": "2026-12-22T15:47:06.974Z",
    "endedAt": "2026-12-22T15:47:07.632Z"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS |
| 422 | FILE_NOT_USABLE |
| 429 | RATE_LIMITED |

#### `POST /admin/requests/{requestId}/cancel`

Cancel an order.

Access: admin, until a rider is on the way. A paid order is refunded in full.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | string |

Request:

```json
{
  "reason": "The customer called"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF4PCND0W2RQ9NCSTGWFZHJ",
    "requestNumber": "PC-261222-8D8W3",
    "status": "cancelled",
    "statusLabel": "Cancelled"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | TOO_LATE_TO_CANCEL |
| 429 | RATE_LIMITED |

#### `GET /admin/qr-scans`

Scanned codes.

Access: admin. Every scan, also the refused ones.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `result` | query | no | success, invalid, revoked, expired, pharmacy_inactive, not_assigned, wrong_pharmacy, not_paid, wrong_status, too_far |
| `pharmacyId` | query | no | ULID |
| `cursor` | query | no | string |
| `limit` | query | no | integer, from 1, to 50, default 20 |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "result": "invalid",
      "riderName": "Demo Rider",
      "requestNumber": "PC-261222-3TQ9G",
      "distanceMeters": 15,
      "at": "2026-12-22T15:47:07.117Z"
    },
    {
      "result": "success",
      "riderName": "Kiran Das",
      "pharmacyName": "Ameerpet Demo Chemists",
      "requestNumber": "PC-261222-C5ND5",
      "distanceMeters": 15,
      "at": "2026-12-22T15:42:57.534Z"
    }
  ],
  "meta": {
    "requestId": "req_7f3a",
    "nextCursor": null
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

#### `GET /admin/deliveries`

Orders that need a rider, and orders with one.

Access: admin. Orders for which nobody nearby accepted come first.

**Role:** admin

Reply 200:

```json
{
  "success": true,
  "data": {
    "waiting": [
      {
        "requestId": "01MAF6YNW5JY5TV1R7MFCY4AXS",
        "requestNumber": "PC-261222-HNB7C",
        "pharmacyName": "Ameerpet Demo Chemists",
        "area": "Ameerpet",
        "paidAt": "2026-12-22T15:46:23.566Z",
        "needsAttention": true,
        "openOffers": 0
      }
    ],
    "active": [
      {
        "id": "01MAF6YP2XEBY3Q68PPB5G08M5",
        "requestId": "01MAF6YNW5JY5TV1R7MFCY4AXS",
        "requestNumber": "PC-261222-3TQ9G",
        "status": "accepted",
        "orderStatus": "qr_verified",
        "orderStatusLabel": "Pharmacy confirmed",
        "strategy": "offer",
        "riderId": "01MAF6J9Y7B002VJWNWXYR9GB5",
        "riderName": "Demo Rider",
        "riderPhone": "+919000000003",
        "pharmacyName": "Ameerpet Demo Chemists",
        "pharmacyPhone": "+919000000002",
        "dropArea": "Hyderabad 500034",
        "tripMeters": 1213,
        "earning": "32.00",
        "isHandedOver": false,
        "createdAt": "2026-12-22T15:47:06.974Z"
      }
    ]
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

#### `POST /admin/requests/{requestId}/confirm-return`

The package is back at the pharmacy.

Access: admin. When the pharmacy cannot confirm it itself.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `requestId` | path | yes | string |

Request:

```json
{
  "reason": "Confirmed by phone"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF6YP2XEBY3Q68PPB5G08M5",
    "requestId": "01MAF6YNW5JY5TV1R7MFCY4AXS",
    "requestNumber": "PC-261222-3TQ9G",
    "status": "completed",
    "orderStatus": "returned",
    "orderStatusLabel": "Returned to the pharmacy",
    "strategy": "offer",
    "riderId": "01MAF6J9Y7B002VJWNWXYR9GB5",
    "riderName": "Demo Rider",
    "riderPhone": "+919000000003",
    "pharmacyName": "Ameerpet Demo Chemists",
    "pharmacyPhone": "+919000000002",
    "dropArea": "Hyderabad 500034",
    "tripMeters": 1213,
    "earning": "32.00",
    "isHandedOver": true,
    "createdAt": "2026-12-22T15:47:06.974Z",
    "endedAt": "2026-12-22T15:47:07.632Z"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS |
| 429 | RATE_LIMITED |

### Admin finance in detail

#### `GET /admin/payments`

All payments.

Access: admin.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `status` | query | no | created, pending, captured, captured_unused, failed, expired |
| `from` | query | no | date |
| `to` | query | no | date |
| `cursor` | query | no | string |
| `limit` | query | no | integer, from 1, to 50, default 20 |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01MAF4PCVWZFEVP797CGR5C0KP",
      "requestId": "01MAF4PCND0W2RQ9NCSTGWFZHJ",
      "requestNumber": "PC-261222-8D8W3",
      "amount": "143.10",
      "currency": "INR",
      "status": "captured",
      "isTest": true,
      "createdAt": "2026-12-22T15:07:38.236Z",
      "capturedAt": "2026-12-22T15:07:38.351Z",
      "attempts": [
        {
          "reference": "test_pay_b7U7i_KL23V_zxWR",
          "amount": "143.10",
          "status": "failed",
          "createdAt": "2026-12-22T15:07:38.285Z",
          "method": "test",
          "errorMessage": "The simulated bank declined the payment"
        },
        {
          "reference": "test_pay_C7dkfR6ss_1mGkyq",
          "amount": "143.10",
          "status": "succeeded",
          "createdAt": "2026-12-22T15:07:38.350Z",
          "method": "test"
        }
      ],
      "provider": "mock",
      "orderStatus": "cancelled"
    }
  ],
  "meta": {
    "requestId": "req_7f3a",
    "nextCursor": null
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

#### `POST /admin/payments/{paymentId}/recheck`

Ask the gateway about a payment.

Access: admin.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `paymentId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF4PCVWZFEVP797CGR5C0KP",
    "requestId": "01MAF4PCND0W2RQ9NCSTGWFZHJ",
    "requestNumber": "PC-261222-8D8W3",
    "amount": "143.10",
    "currency": "INR",
    "status": "captured",
    "isTest": true,
    "createdAt": "2026-12-22T15:07:38.236Z",
    "capturedAt": "2026-12-22T15:07:38.351Z",
    "attempts": [
      {
        "reference": "test_pay_b7U7i_KL23V_zxWR",
        "amount": "143.10",
        "status": "failed",
        "createdAt": "2026-12-22T15:07:38.285Z",
        "method": "test",
        "errorMessage": "The simulated bank declined the payment"
      },
      {
        "reference": "test_pay_C7dkfR6ss_1mGkyq",
        "amount": "143.10",
        "status": "succeeded",
        "createdAt": "2026-12-22T15:07:38.350Z",
        "method": "test"
      }
    ]
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 429 | RATE_LIMITED |
| 502 | GATEWAY_UNAVAILABLE |

#### `GET /admin/refunds`

All refunds.

Access: admin. Includes every step and who took it.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `status` | query | no | requested, approved, rejected, processing, succeeded, failed |
| `cursor` | query | no | string |
| `limit` | query | no | integer, from 1, to 50, default 20 |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01MAF4PDC79JEM3ZZE6H1G4X7Y",
      "paymentId": "01MAF4PCVWZFEVP797CGR5C0KP",
      "requestId": "01MAF4PCND0W2RQ9NCSTGWFZHJ",
      "requestNumber": "PC-261222-8D8W3",
      "amount": "143.10",
      "status": "approved",
      "isTest": true,
      "reason": "Only a test",
      "createdAt": "2026-12-22T15:07:38.759Z",
      "medicineAmount": "90.00",
      "serviceAmount": "53.10",
      "borneBy": "platform",
      "raisedBySystem": true,
      "steps": [
        {
          "action": "requested",
          "at": "2026-12-22T15:07:38.760Z",
          "by": "PharmaChoice"
        },
        {
          "action": "approved",
          "at": "2026-12-22T15:07:38.760Z",
          "by": "PharmaChoice"
        }
      ]
    }
  ],
  "meta": {
    "requestId": "req_7f3a",
    "nextCursor": null
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

#### `POST /admin/refunds`

Ask for a refund.

Access: admin. Another administrator must approve it before any money is sent.

**Role:** admin

Request:

```json
{
  "paymentId": "01MAF4JGQG2DC7S78B0Q4ZB2BF",
  "medicineAmount": "10.00",
  "serviceAmount": "0.00",
  "borneBy": "pharmacy",
  "reason": "Photo received"
}
```

Reply 201:

```json
{
  "success": true,
  "data": {
    "id": "01MAF4K4FNV087YBNJ2QWE99P8",
    "paymentId": "01MAF4JGQG2DC7S78B0Q4ZB2BF",
    "requestId": "01MAF4JE6V9KR4Q5N2CJY5NYZ9",
    "requestNumber": "PC-261222-TC4HQ",
    "amount": "10.00",
    "status": "requested",
    "isTest": true,
    "reason": "Photo received",
    "createdAt": "2026-12-22T15:05:51.350Z",
    "medicineAmount": "10.00",
    "serviceAmount": "0.00",
    "borneBy": "pharmacy",
    "raisedBySystem": false,
    "steps": [
      {
        "action": "requested",
        "at": "2026-12-22T15:05:51.351Z",
        "by": "Demo Admin"
      }
    ]
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS |
| 422 | NOTHING_TO_REFUND, REFUND_TOO_LARGE |
| 429 | RATE_LIMITED |

#### `POST /admin/refunds/{refundId}/decision`

Approve or refuse a refund.

Access: an administrator who did not ask for this refund. An approved refund is sent by the background worker.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `refundId` | path | yes | string |

Request:

```json
{
  "decision": "approve",
  "reason": "Photo is clear"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF4K4FNV087YBNJ2QWE99P8",
    "paymentId": "01MAF4JGQG2DC7S78B0Q4ZB2BF",
    "requestId": "01MAF4JE6V9KR4Q5N2CJY5NYZ9",
    "requestNumber": "PC-261222-TC4HQ",
    "amount": "10.00",
    "status": "approved",
    "isTest": true,
    "reason": "Photo received",
    "createdAt": "2026-12-22T15:05:51.350Z",
    "medicineAmount": "10.00",
    "serviceAmount": "0.00",
    "borneBy": "pharmacy",
    "raisedBySystem": false,
    "steps": [
      {
        "action": "requested",
        "at": "2026-12-22T15:05:51.351Z",
        "by": "Demo Admin"
      },
      {
        "action": "approved",
        "at": "2026-12-22T15:05:52.706Z",
        "by": "Second Admin"
      }
    ],
    "decisionReason": "Photo is clear"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS |
| 422 | SECOND_PERSON_NEEDED |
| 429 | RATE_LIMITED |

#### `GET /admin/settlements`

What is owed to pharmacies and riders.

Access: admin.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `payee` | query | no | pharmacy, rider |
| `status` | query | no | on_hold, eligible, processing, paid, failed, cancelled |
| `cursor` | query | no | string |
| `limit` | query | no | integer, from 1, to 50, default 20 |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01MAF4PCZJT8G4S6RC4HDQPWAB",
      "requestNumber": "PC-261222-8D8W3",
      "payeeId": "01MAEZZ9ATK784ZH1KZ71A0N4F",
      "payeeName": "Ameerpet Demo Chemists",
      "payeeRole": "pharmacy",
      "kind": "pharmacy_sale",
      "grossAmount": "90.00",
      "commission": "7.20",
      "commissionTax": "1.30",
      "statutoryDeductions": "0.00",
      "netAmount": "81.50",
      "status": "cancelled",
      "isTest": true,
      "createdAt": "2026-12-22T15:07:38.355Z"
    }
  ],
  "meta": {
    "requestId": "req_7f3a",
    "nextCursor": null
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

#### `GET /admin/delivery-fee-rules`

Delivery fees, now and before.

Access: admin.

**Role:** admin

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": 3,
      "areaName": "Hyderabad",
      "baseFee": "40.00",
      "includedKm": 3,
      "perKmFee": "10.00",
      "platformFee": "5.00",
      "serviceTaxPercent": 18,
      "riderSharePercent": 80,
      "effectiveFrom": "2026-12-22T15:06:06.330Z",
      "isInForce": true
    },
    {
      "id": 2,
      "areaName": "Hyderabad",
      "baseFee": "40.00",
      "includedKm": 3,
      "perKmFee": "10.00",
      "platformFee": "5.00",
      "serviceTaxPercent": 18,
      "riderSharePercent": 80,
      "effectiveFrom": "2026-12-22T15:04:49.382Z",
      "isInForce": false
    },
    {
      "id": 1,
      "areaName": "Hyderabad",
      "baseFee": "40.00",
      "includedKm": 3,
      "perKmFee": "10.00",
      "platformFee": "5.00",
      "serviceTaxPercent": 18,
      "riderSharePercent": 80,
      "effectiveFrom": "2026-01-01T00:00:00.000Z",
      "isInForce": false
    }
  ],
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

#### `POST /admin/delivery-fee-rules`

Change the delivery fees.

Access: admin. Adds a rule. Orders that already have a quotation do not change.

**Role:** admin

Request:

```json
{
  "areaName": "Hyderabad",
  "baseFee": "40.00",
  "includedKm": 3,
  "perKmFee": "10.00",
  "platformFee": "5.00",
  "serviceTaxPercent": 18,
  "riderSharePercent": 80,
  "effectiveFrom": "2027-01-01T00:00:00+05:30"
}
```

Reply 201:

```json
{
  "success": true,
  "data": {
    "id": 3,
    "areaName": "Hyderabad",
    "baseFee": "40.00",
    "includedKm": 3,
    "perKmFee": "10.00",
    "platformFee": "5.00",
    "serviceTaxPercent": 18,
    "riderSharePercent": 80,
    "effectiveFrom": "2026-12-22T15:06:06.330Z",
    "isInForce": true
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | RULE_EXISTS |
| 422 | STARTS_IN_THE_PAST |
| 429 | RATE_LIMITED |

#### `GET /admin/commission-rules`

Commission, now and before.

Access: admin.

**Role:** admin

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": 1,
      "commissionPercent": 10,
      "commissionTaxPercent": 18,
      "effectiveFrom": "2026-01-01T00:00:00.000Z",
      "isInForce": true
    },
    {
      "id": 3,
      "pharmacyId": "01MAEZZ9ATK784ZH1KZ71A0N4F",
      "pharmacyName": "Ameerpet Demo Chemists",
      "commissionPercent": 8,
      "commissionTaxPercent": 18,
      "effectiveFrom": "2026-12-22T15:06:07.693Z",
      "isInForce": true
    }
  ],
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

#### `POST /admin/commission-rules`

Change the commission.

Access: admin. Adds a rule for one pharmacy, or for all pharmacies without their own. Orders that are already paid do not change.

**Role:** admin

Request:

```json
{
  "commissionPercent": 10,
  "commissionTaxPercent": 18,
  "effectiveFrom": "2027-01-01T00:00:00+05:30"
}
```

Reply 201:

```json
{
  "success": true,
  "data": {
    "id": 1,
    "commissionPercent": 10,
    "commissionTaxPercent": 18,
    "effectiveFrom": "2026-01-01T00:00:00.000Z",
    "isInForce": true
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | RULE_EXISTS |
| 422 | STARTS_IN_THE_PAST |
| 429 | RATE_LIMITED |

#### `GET /admin/reports/{report}`

Reports.

Access: admin. Downloading a file is recorded. Counts orders on the day they were delivered or returned. With format=csv the answer is a file for a spreadsheet.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `report` | path | yes | orders, revenue, pharmacies, riders, refunds |
| `from` | query | no | First day, India time. 30 days before "to" when left out |
| `to` | query | no | Last day, India time. Today when left out. At most 366 days |
| `groupBy` | query | no | day, week, month |
| `format` | query | no | json, csv |

Reply 200:

```json
{
  "success": true,
  "data": {
    "report": "revenue",
    "from": "2026-11-23",
    "to": "2026-12-22",
    "groupBy": "day",
    "includesTestPayments": true,
    "columns": [
      {
        "key": "period",
        "label": "From",
        "kind": "date"
      },
      {
        "key": "orders",
        "label": "Finished orders",
        "kind": "count"
      },
      {
        "key": "paid",
        "label": "Paid by customers",
        "kind": "money"
      },
      {
        "key": "medicines",
        "label": "Medicines",
        "kind": "money"
      },
      {
        "key": "refunded",
        "label": "Refunded",
        "kind": "money"
      },
      {
        "key": "commission",
        "label": "Commission",
        "kind": "money"
      },
      {
        "key": "fees",
        "label": "Delivery and platform fees",
        "kind": "money"
      },
      {
        "key": "riderPay",
        "label": "Paid to riders",
        "kind": "money"
      },
      {
        "key": "platformRevenue",
        "label": "Platform revenue",
        "kind": "money"
      }
    ],
    "rows": [
      {
        "period": "2026-12-21",
        "orders": 0,
        "paid": "0.00",
        "medicines": "0.00",
        "refunded": "0.00",
        "commission": "0.00",
        "fees": "0.00",
        "riderPay": "0.00",
        "platformRevenue": "0.00"
      },
      {
        "period": "2026-12-22",
        "orders": 7,
        "paid": "821.70",
        "medicines": "450.00",
        "refunded": "10.00",
        "commission": "36.10",
        "fees": "315.00",
        "riderPay": "160.00",
        "platformRevenue": "191.10"
      }
    ],
    "totals": {
      "period": null,
      "orders": 7,
      "paid": "821.70",
      "medicines": "450.00",
      "refunded": "10.00",
      "commission": "36.10",
      "fees": "315.00",
      "riderPay": "160.00",
      "platformRevenue": "191.10"
    }
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

#### `POST /admin/settlements/mark-paid`

Record a bank transfer.

Access: admin. PharmaChoice does not send money. One transfer may cover several orders of one payee, and must include every adjustment that payee still owes.

**Role:** admin

Request:

```json
{
  "settlementIds": [
    "01MAF4KDW4Z6G78KVP2GF0HDQH"
  ],
  "bankReference": "UTR123456",
  "paidOn": "2026-12-22",
  "expectedTotal": "31.69"
}
```

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01MAF4KDW4Z6G78KVP2GF0HDQH",
      "requestNumber": "PC-261222-TC4HQ",
      "payeeId": "01MAEZZ9ATK784ZH1KZ71A0N4F",
      "payeeName": "Ameerpet Demo Chemists",
      "payeeRole": "pharmacy",
      "kind": "pharmacy_sale",
      "grossAmount": "35.00",
      "commission": "2.80",
      "commissionTax": "0.51",
      "statutoryDeductions": "0.00",
      "netAmount": "31.69",
      "status": "paid",
      "isTest": true,
      "createdAt": "2026-12-22T15:06:00.965Z",
      "eligibleAt": "2026-12-22T15:05:49.438Z",
      "bankReference": "UTR1797951964754",
      "paidAt": "2026-12-22T00:00:00.000Z"
    }
  ],
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS, ADJUSTMENTS_OPEN, NO_PAYOUT_ACCOUNT, REFERENCE_USED, TOTAL_CHANGED |
| 422 | DIFFERENT_PAYEES, NOTHING_TO_PAY |
| 429 | RATE_LIMITED |

#### `GET /admin/pharmacies/{pharmacyId}/payout-accounts`

Bank accounts of a pharmacy.

Access: admin. Shows the full number, for making a transfer. Every look is recorded in the audit log.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `pharmacyId` | path | yes | string |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "accountHolder": "Demo Chemists",
      "accountLast4": "9012",
      "ifsc": "HDFC0001234",
      "status": "pending",
      "createdAt": "2026-12-22T15:07:38.726Z",
      "accountNumber": "123456789012"
    }
  ],
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 429 | RATE_LIMITED |

#### `POST /admin/pharmacies/{pharmacyId}/payout-accounts/decision`

Approve or refuse a new bank account.

Access: admin. The last four digits make sure that the account was not replaced in the meantime.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `pharmacyId` | path | yes | string |

Request:

```json
{
  "decision": "approve",
  "accountLast4": "9012"
}
```

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "accountHolder": "Demo Chemists",
      "accountLast4": "9012",
      "ifsc": "HDFC0001234",
      "status": "active",
      "createdAt": "2026-12-22T15:07:38.726Z"
    }
  ],
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS |
| 429 | RATE_LIMITED |

### Admin catalogue and system in detail

#### `GET /admin/medicines`

Catalogue, including proposals.

Access: admin. Requests from pharmacies come first.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `q` | query | no | string |
| `status` | query | no | pending_review, active, archived |
| `cursor` | query | no | string |
| `limit` | query | no | integer, from 1, to 50, default 20 |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01MAF1VDYE4QPYFZ8JNAZGE2Q9",
      "categorySlug": "pain-and-fever",
      "brandName": "Naprodem",
      "genericName": "Naproxen",
      "manufacturer": "Demo Pharma A",
      "dosageForm": "tablet",
      "strength": "250 mg",
      "packSize": "strip of 10",
      "drugSchedule": "none",
      "prescriptionRule": "required",
      "listedNearby": false,
      "status": "pending_review"
    }
  ],
  "meta": {
    "requestId": "req_7f3a",
    "nextCursor": null
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE, ACCOUNT_SUSPENDED |
| 429 | RATE_LIMITED |

#### `POST /admin/medicines`

Add a medicine.

Access: admin. Schedule H and H1 always need a prescription. Schedule X and narcotics can never be ordered.

**Role:** admin

Request:

```json
{
  "categoryId": 1,
  "brandName": "Demofen",
  "genericName": "Paracetamol",
  "manufacturer": "Demo Pharma",
  "dosageForm": "Tablet",
  "strength": "650 mg",
  "packSize": "Strip of 15",
  "drugSchedule": "none",
  "prescriptionRule": "not_required"
}
```

Reply 201:

```json
{
  "success": true,
  "data": {
    "id": "01MAF92TJWW71GCD60TAH3S12K",
    "categorySlug": "pain-and-fever",
    "brandName": "Testodem 56659748",
    "genericName": "Paracetamol",
    "manufacturer": "Demo Pharma",
    "dosageForm": "Tablet",
    "strength": "500 mg",
    "packSize": "Strip of 10",
    "drugSchedule": "none",
    "prescriptionRule": "not_required",
    "listedNearby": false,
    "status": "active"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 409 | MEDICINE_EXISTS |
| 422 | RULE_CONFLICTS_WITH_SCHEDULE, NO_CATEGORY, FILE_NOT_USABLE |
| 429 | RATE_LIMITED |

#### `PATCH /admin/medicines/{medicineId}`

Change, approve or archive a medicine.

Access: admin. Only the fields that are sent change. Orders already sent keep what they said.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `medicineId` | path | yes | ULID |

Request:

```json
{
  "status": "archived"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF92TJWW71GCD60TAH3S12K",
    "categorySlug": "pain-and-fever",
    "brandName": "Testodem 56659748",
    "genericName": "Paracetamol",
    "manufacturer": "Demo Pharma",
    "dosageForm": "Tablet",
    "strength": "500 mg",
    "packSize": "Strip of 10",
    "drugSchedule": "none",
    "prescriptionRule": "not_required",
    "listedNearby": false,
    "status": "archived"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | MEDICINE_EXISTS |
| 422 | RULE_CONFLICTS_WITH_SCHEDULE, NO_CATEGORY, FILE_NOT_USABLE |
| 429 | RATE_LIMITED |

#### `POST /admin/medicine-categories`

Add a category.

Access: admin.

**Role:** admin

Request:

```json
{
  "name": "Eye care",
  "sortOrder": 9
}
```

Reply 201:

```json
{
  "success": true,
  "data": {
    "id": 12,
    "slug": "test-56659748",
    "name": "Test 56659748",
    "sortOrder": 100,
    "isActive": true,
    "medicineCount": 0
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 409 | CATEGORY_EXISTS |
| 422 | NO_CATEGORY |
| 429 | RATE_LIMITED |

#### `GET /admin/medicine-categories`

All categories.

Access: admin. Also the hidden ones, with the number of medicines.

**Role:** admin

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": 1,
      "slug": "pain-and-fever",
      "name": "Pain and fever",
      "sortOrder": 1,
      "isActive": true,
      "medicineCount": 11
    },
    {
      "id": 2,
      "slug": "cold-and-allergy",
      "name": "Cold and allergy",
      "sortOrder": 2,
      "isActive": true,
      "medicineCount": 5
    }
  ],
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

#### `PATCH /admin/medicine-categories/{categoryId}`

Rename, order or hide a category.

Access: admin. Hiding a category does not remove its medicines from the search.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `categoryId` | path | yes | integer, from 1 |

Request:

```json
{
  "isActive": false
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": 12,
    "slug": "test-56659748",
    "name": "Test 56659748",
    "sortOrder": 100,
    "isActive": false,
    "medicineCount": 0
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | CATEGORY_EXISTS |
| 429 | RATE_LIMITED |

#### `GET /admin/complaints`

Complaint queue.

Access: admin. The most urgent and oldest first. "unfinished" means neither resolved nor closed.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `status` | query | no | open, in_progress, waiting_for_user, resolved, closed, unfinished |
| `priority` | query | no | normal, high, urgent |
| `cursor` | query | no | string |
| `limit` | query | no | integer, from 1, to 50, default 20 |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01MAF92ST8SW4HDN3JKF7QDGVG",
      "category": "wrong_medicine",
      "subject": "Another strip was inside",
      "priority": "urgent",
      "status": "open",
      "createdAt": "2026-12-22T16:24:19.017Z",
      "updatedAt": "2026-12-22T16:24:19.017Z",
      "requestNumber": "PC-261222-3F9XB",
      "requestId": "01MAF92RPNRKARSE5M34KG85DP",
      "raisedBy": {
        "name": "Demo Customer",
        "role": "customer",
        "phone": "+919000000001",
        "email": "customer@example.com"
      }
    }
  ],
  "meta": {
    "requestId": "req_7f3a",
    "nextCursor": null
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

#### `PATCH /admin/complaints/{complaintId}`

Assign, prioritise or resolve.

Access: admin. Resolving and closing need a text, which the person gets by email.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `complaintId` | path | yes | ULID |

Request:

```json
{
  "status": "resolved",
  "resolution": "The pharmacy brings the right strip today."
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "01MAF92ST8SW4HDN3JKF7QDGVG",
    "category": "wrong_medicine",
    "subject": "Another strip was inside",
    "priority": "urgent",
    "status": "resolved",
    "createdAt": "2026-12-22T16:24:19.017Z",
    "updatedAt": "2026-12-22T16:24:19.549Z",
    "requestNumber": "PC-261222-3F9XB",
    "requestId": "01MAF92RPNRKARSE5M34KG85DP",
    "resolution": "The pharmacy brings the right strip today.",
    "raisedBy": {
      "name": "Demo Customer",
      "role": "customer",
      "phone": "+919000000001",
      "email": "customer@example.com"
    },
    "messages": [
      {
        "id": "1",
        "senderRole": "customer",
        "senderName": "Demo Customer",
        "body": "I ordered 500 mg and got 650 mg.",
        "createdAt": "2026-12-22T16:24:19.018Z",
        "isInternal": false
      },
      {
        "id": "2",
        "senderRole": "customer",
        "senderName": "Demo Customer",
        "body": "I have not taken any.",
        "createdAt": "2026-12-22T16:24:19.067Z",
        "isInternal": false
      },
      {
        "id": "3",
        "senderRole": "admin",
        "senderName": "Demo Admin",
        "body": "Call the pharmacy first",
        "createdAt": "2026-12-22T16:24:19.529Z",
        "isInternal": true
      }
    ],
    "canReply": true
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 422 | NOT_AN_ADMIN |
| 429 | RATE_LIMITED |

#### `GET /admin/reviews`

All reviews.

Access: admin.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `rating` | query | no | integer, from 1, to 5 |
| `subject` | query | no | pharmacy, rider |
| `cursor` | query | no | string |
| `limit` | query | no | integer, from 1, to 50, default 20 |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "4",
      "subject": "pharmacy",
      "rating": 5,
      "comment": "Packed well",
      "createdAt": "2026-12-22T16:24:18.943Z",
      "subjectName": "Ameerpet Demo Chemists",
      "requestId": "01MAF92RPNRKARSE5M34KG85DP",
      "requestNumber": "PC-261222-3F9XB",
      "isHidden": false
    }
  ],
  "meta": {
    "requestId": "req_7f3a",
    "nextCursor": null
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

#### `PATCH /admin/reviews/{reviewId}`

Hide or show a review.

Access: admin. A hidden review does not count in the average.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `reviewId` | path | yes | string |

Request:

```json
{
  "isHidden": true,
  "reason": "Names a person"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "id": "4",
    "subject": "pharmacy",
    "rating": 5,
    "comment": "Packed well",
    "createdAt": "2026-12-22T16:24:18.943Z",
    "subjectName": "Ameerpet Demo Chemists",
    "requestId": "01MAF92RPNRKARSE5M34KG85DP",
    "requestNumber": "PC-261222-3F9XB",
    "isHidden": true,
    "hiddenReason": "Test"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 429 | RATE_LIMITED |

#### `POST /admin/notifications`

Send an announcement.

Access: admin. Goes to the inbox and the devices of everyone with this role, and is written in the log. It cannot be called back. At most 20 a day.

**Role:** admin

Request:

```json
{
  "audience": "riders",
  "title": "Rain tonight",
  "body": "Please ride carefully."
}
```

Reply 201:

```json
{
  "success": true,
  "data": {
    "id": "01MAFERG9FJDAHZCNABPA5RVBQ",
    "audience": "riders",
    "title": "Rain tonight",
    "body": "Please ride carefully.",
    "createdBy": "Demo Admin",
    "createdAt": "2026-12-22T18:03:33.040Z"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

#### `GET /admin/notifications`

Sent announcements.

Access: admin. Newest first.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `cursor` | query | no | string |
| `limit` | query | no | integer, from 1, to 50, default 20 |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01MAFERG9FJDAHZCNABPA5RVBQ",
      "audience": "riders",
      "title": "Rain tonight",
      "body": "Please ride carefully.",
      "recipients": 4,
      "createdBy": "Demo Admin",
      "createdAt": "2026-12-22T18:03:33.040Z"
    }
  ],
  "meta": {
    "requestId": "req_7f3a",
    "nextCursor": null
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

#### `GET /admin/settings`

System configuration.

Access: admin. Fees, taxes and commission are under /admin/delivery-fee-rules and /admin/commission-rules, because they start on a chosen day.

**Role:** admin

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "key": "order.customer_cancel_until",
      "value": "rider_assigned",
      "description": "How long a customer can cancel a paid order without asking support",
      "group": "Orders",
      "label": "A customer can cancel a paid order",
      "rule": {
        "kind": "choice",
        "choices": {
          "rider_assigned": "Until a rider accepts it",
          "rider_at_pharmacy": "Until the rider reaches the pharmacy",
          "handover": "Until the pharmacy hands it over"
        }
      },
      "updatedAt": "2026-12-22T16:01:27.996Z"
    },
    {
      "key": "rider.failed_delivery_pay_percent",
      "value": 100,
      "description": "Part of the promised earning that a rider gets when a delivery fails and the package is returned",
      "group": "Riders and deliveries",
      "label": "Pay for a failed delivery",
      "rule": {
        "kind": "number",
        "min": 0,
        "max": 100,
        "unit": "% of the earning"
      },
      "updatedAt": "2026-12-22T16:24:07.918Z",
      "updatedBy": "Demo Admin"
    }
  ],
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

#### `PATCH /admin/settings/{key}`

Change one setting.

Access: admin. Works at once for everything that starts later. The old and new value and the reason are recorded.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `key` | path | yes | string |

Request:

```json
{
  "value": 50,
  "reason": "Agreed with the riders"
}
```

Reply 200:

```json
{
  "success": true,
  "data": {
    "key": "rider.failed_delivery_pay_percent",
    "value": 50,
    "description": "Part of the promised earning that a rider gets when a delivery fails and the package is returned",
    "group": "Riders and deliveries",
    "label": "Pay for a failed delivery",
    "rule": {
      "kind": "number",
      "min": 0,
      "max": 100,
      "unit": "% of the earning"
    },
    "updatedAt": "2026-12-22T16:24:19.664Z",
    "updatedBy": "Demo Admin"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 422 | VALUE_NOT_ALLOWED |
| 429 | RATE_LIMITED |

#### `GET /admin/audit-logs`

Who did what.

Access: admin. There is no way to change or delete an entry.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `actorId` | query | no | ULID |
| `entity` | query | no | string |
| `from` | query | no | date |
| `to` | query | no | date |
| `cursor` | query | no | string |
| `limit` | query | no | integer, from 1, to 50, default 20 |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "220",
      "actorName": "Demo Admin",
      "actorId": "01MAEYWKCAWMZYH7CK4FA1KSXE",
      "action": "setting.change",
      "entityType": "setting",
      "entityName": "rider.failed_delivery_pay_percent",
      "before": {
        "key": "rider.failed_delivery_pay_percent",
        "value": 50
      },
      "after": {
        "key": "rider.failed_delivery_pay_percent",
        "value": 100,
        "reason": "Test finished"
      },
      "ip": "127.0.0.1",
      "at": "2026-12-22T16:24:19.689Z"
    }
  ],
  "meta": {
    "requestId": "req_7f3a",
    "nextCursor": null
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

#### `POST /admin/admins`

Invite another administrator.

Access: admin, with their own password, at most 10 a day. Sends an email with a link that works once, for 48 hours.

**Role:** admin

Request:

```json
{
  "fullName": "New Admin",
  "email": "new.admin@example.com",
  "phone": "9856659748",
  "currentPassword": "your own password"
}
```

Reply 201:

```json
{
  "success": true,
  "data": {
    "id": "01MAF92V00B0FG1FB2C1HPD3ZG",
    "fullName": "New Admin",
    "email": "new.admin@example.com",
    "emailVerified": false,
    "phone": "+919856659748",
    "phoneVerified": false,
    "hasPassword": false,
    "roles": [
      "admin"
    ],
    "status": "pending",
    "createdAt": "2026-12-22T16:24:20.224Z"
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | WRONG_PASSWORD, VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 409 | CONTACT_IN_USE |
| 429 | RATE_LIMITED |
| 503 | NOT_SENT |

#### `GET /admin/admins`

Administrators.

Access: admin.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `q` | query | no | string |
| `status` | query | no | pending, active, suspended, deleted |
| `cursor` | query | no | string |
| `limit` | query | no | integer, from 1, to 50, default 20 |

Reply 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "01MAF4E9Z8MEJYVHRMTT4387AM",
      "fullName": "Second Admin",
      "email": "admin2@example.com",
      "emailVerified": true,
      "phone": "+919000000007",
      "phoneVerified": true,
      "hasPassword": true,
      "roles": [
        "admin"
      ],
      "status": "active",
      "createdAt": "2026-12-22T15:03:13.131Z"
    }
  ],
  "meta": {
    "requestId": "req_7f3a",
    "nextCursor": null
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 429 | RATE_LIMITED |

#### `DELETE /admin/admins/{userId}/invitation`

Withdraw an invitation.

Access: admin. Only before it was accepted.

**Role:** admin

| Parameter | In | Needed | Value |
|---|---|---|---|
| `userId` | path | yes | ULID |

Reply 200:

```json
{
  "success": true,
  "data": {
    "ok": true
  },
  "meta": {
    "requestId": "req_7f3a"
  }
}
```

| Error | Codes |
|---|---|
| 400 | VALIDATION_FAILED |
| 401 | NOT_SIGNED_IN |
| 403 | WRONG_ROLE |
| 404 | NOT_FOUND |
| 409 | WRONG_STATUS |
| 429 | RATE_LIMITED |
