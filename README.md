# Cybersource Unified Checkout Demo

Standalone Node.js demo for Cybersource Unified Checkout.

## What it does

- Calls the capture context API: `POST /up/v1/capture-contexts`
- Returns a capture context JWT to the browser
- Loads `UnifiedCheckout.js`
- Calls `VAS.UnifiedCheckout(captureContext)`
- Mounts the payment UI with `checkout.mount(...)`
- Posts the result JWT back to the server and logs the decoded payload

## Setup

1. Copy `.env.example` to `.env`
2. Fill in:
   - `BASE_URL`
   - `CYBS_MERCHANT_ID`
   - `CYBS_KEY_ID`
   - `CYBS_SHARED_SECRET`
   - `CYBS_CLIENT_VERSION`
3. Install dependencies:

```bash
npm install
```

4. Start:

```bash
npm start
```

5. Open:

```text
https://sewing-mailed-mice-surf.trycloudflare.com
```

## Notes

- `BASE_URL` must match the page origin and must be included in `targetOrigins`
- The shared secret used here is the Base64 HTTP Signature shared secret from Cybersource
- This demo logs decoded JWT payloads for inspection; it does not perform production-grade verification
# cybs_uc
