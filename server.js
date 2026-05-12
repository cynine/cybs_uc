require('dotenv').config();

const express = require('express');
const axios = require('axios');
const crypto = require('crypto');
const path = require('path');

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const PORT = process.env.PORT || 3200;
const BASE_URL = process.env.BASE_URL || `http://localhost:${PORT}`;
const CYBS_BASE_URL = process.env.CYBS_BASE_URL || 'https://apitest.cybersource.com';
const CYBS_MERCHANT_ID = process.env.CYBS_MERCHANT_ID || '';
const CYBS_KEY_ID = process.env.CYBS_KEY_ID || '';
const CYBS_SHARED_SECRET = process.env.CYBS_SHARED_SECRET || '';
const CYBS_CLIENT_VERSION = process.env.CYBS_CLIENT_VERSION || '0.31';
const CURRENCY = process.env.CURRENCY || 'PHP';

function base64UrlDecode(value) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4;
  const padded = normalized + (pad ? '='.repeat(4 - pad) : '');
  return Buffer.from(padded, 'base64').toString('utf8');
}

function decodeJwtPayload(jwt) {
  if (!jwt || jwt.split('.').length < 2) {
    return null;
  }

  try {
    return JSON.parse(base64UrlDecode(jwt.split('.')[1]));
  } catch (_error) {
    return null;
  }
}

function buildDigest(body) {
  return 'SHA-256=' + crypto.createHash('sha256').update(body, 'utf8').digest('base64');
}

function buildSignatureHeaders(url, method, body) {
  const parsed = new URL(url);
  const date = new Date().toUTCString();
  const digest = buildDigest(body);
  const requestTarget = `${method.toLowerCase()} ${parsed.pathname}`;
  const signatureString = [
    `host: ${parsed.host}`,
    `date: ${date}`,
    `(request-target): ${requestTarget}`,
    `digest: ${digest}`,
    `v-c-merchant-id: ${CYBS_MERCHANT_ID}`
  ].join('\n');

  const signature = crypto
    .createHmac('sha256', Buffer.from(CYBS_SHARED_SECRET, 'base64'))
    .update(signatureString, 'utf8')
    .digest('base64');

  return {
    host: parsed.host,
    date,
    digest,
    'v-c-merchant-id': CYBS_MERCHANT_ID,
    signature: `keyid="${CYBS_KEY_ID}", algorithm="HmacSHA256", headers="host date (request-target) digest v-c-merchant-id", signature="${signature}"`,
    'Content-Type': 'application/json'
  };
}

async function cybsPost(pathname, payload) {
  const url = new URL(pathname, CYBS_BASE_URL).toString();
  const body = JSON.stringify(payload);
  const headers = buildSignatureHeaders(url, 'POST', body);
  return axios.post(url, payload, { headers, timeout: 20000 });
}

function randomId(prefix) {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

function getRequestBaseUrl(req) {
  const forwardedProto = req.headers['x-forwarded-proto'];
  const protocol = forwardedProto ? String(forwardedProto).split(',')[0] : req.protocol;
  return `${protocol}://${req.get('host')}`;
}

function buildSessionRequest(payload, baseUrl) {
  const amount = Number(payload.amount || 10).toFixed(2);
  const currency = payload.currency || CURRENCY;
  const orderId = payload.orderId || randomId('order');

  return {
    clientReferenceInformation: {
      code: orderId
    },
    targetOrigins: [baseUrl],
    clientVersion: CYBS_CLIENT_VERSION,
    allowedCardNetworks: ['VISA', 'MASTERCARD', 'AMEX', 'JCB'],
    allowedPaymentTypes: ['PANENTRY'],
    country: 'PH',
    locale: 'en_US',
    captureMandate: {
      billingType: 'FULL',
      requestEmail: true,
      requestPhone: false,
      requestShipping: false,
      showAcceptedNetworkIcons: true
    },
    orderInformation: {
      amountDetails: {
        totalAmount: amount,
        currency: currency
      }
    },
    completeMandate: {
      type: 'CAPTURE'
    }
  };
}

app.get('/api/config', function (_req, res) {
  res.json({
    success: true,
    baseUrl: BASE_URL,
    cybsBaseUrl: CYBS_BASE_URL,
    merchantId: CYBS_MERCHANT_ID,
    clientVersion: CYBS_CLIENT_VERSION,
    currency: CURRENCY
  });
});

app.post('/api/unified-checkout/session', async function (req, res) {
  const requestBaseUrl = getRequestBaseUrl(req);
  const payload = buildSessionRequest(req.body || {}, requestBaseUrl);
  console.log('[cybs-uc][session] requestBaseUrl:', requestBaseUrl);
  console.log('[cybs-uc][session] request:', JSON.stringify(payload));

  try {
    const response = await cybsPost('/up/v1/capture-contexts', payload);
    const captureContext = response.data;
    const decoded = decodeJwtPayload(captureContext);
    console.log('[cybs-uc][session] response.jwt.length:', captureContext.length);
    console.log('[cybs-uc][session] response.decoded:', JSON.stringify(decoded));

    res.json({
      success: true,
      request: payload,
      captureContext,
      decodedCaptureContext: decoded,
      clientLibrary: decoded && decoded.ctx && decoded.ctx.data ? decoded.ctx.data.clientLibrary : null,
      clientLibraryIntegrity: decoded && decoded.ctx && decoded.ctx.data ? decoded.ctx.data.clientLibraryIntegrity : null
    });
  } catch (error) {
    const detail = error.response ? error.response.data : { message: error.message };
    console.error('[cybs-uc][session] error:', JSON.stringify(detail));
    res.status(502).json({
      success: false,
      error: detail
    });
  }
});

app.post('/api/unified-checkout/result', function (req, res) {
  const resultJwt = req.body.resultJwt || '';
  const decoded = decodeJwtPayload(resultJwt);
  console.log('[cybs-uc][result] jwt.length:', resultJwt.length);
  console.log('[cybs-uc][result] decoded:', JSON.stringify(decoded));

  res.json({
    success: true,
    decodedResult: decoded
  });
});

app.get('*', function (_req, res) {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, function () {
  console.log(`[cybs-uc] listening on http://localhost:${PORT}`);
});
