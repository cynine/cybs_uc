(function () {
  const STORAGE_KEYS = {
    config: 'cybsUc.config',
    entryLog: 'cybsUc.entryLog',
    checkoutLog: 'cybsUc.checkoutLog',
    session: 'cybsUc.session',
    result: 'cybsUc.result'
  };

  let fallbackSdkUrl = '';
  let client = null;
  let checkout = null;

  function setStoredJson(key, value) {
    sessionStorage.setItem(key, JSON.stringify(value));
  }

  function getStoredJson(key) {
    const raw = sessionStorage.getItem(key);
    if (!raw) {
      return null;
    }

    try {
      return JSON.parse(raw);
    } catch (_error) {
      return null;
    }
  }

  function appendLog(key, label, payload, elementId) {
    const serialized = typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2);
    const line = `[${new Date().toISOString()}] ${label}\n${serialized}\n\n`;
    const previous = sessionStorage.getItem(key) || '';
    const next = previous + line;

    sessionStorage.setItem(key, next);

    if (elementId) {
      const node = document.getElementById(elementId);
      if (node) {
        node.textContent = next;
      }
    }

    console.log(`[cybs-uc] ${label}`, payload);
  }

  function setCheckoutStage(activeScreen) {
    document.body.classList.toggle('checkout-screen-active', Boolean(activeScreen));
  }

  function renderStoredLog(key, elementId) {
    const node = document.getElementById(elementId);
    if (!node) {
      return;
    }
    node.textContent = sessionStorage.getItem(key) || '';
  }

  function serializeError(error) {
    if (!error) {
      return { value: error };
    }

    const payload = {};
    Object.getOwnPropertyNames(error).forEach(function (key) {
      payload[key] = error[key];
    });

    if (!payload.message && error.message) {
      payload.message = error.message;
    }
    if (!payload.name && error.name) {
      payload.name = error.name;
    }

    return payload;
  }

  function interpretResult(decodedResult) {
    if (!decodedResult) {
      return {
        tone: 'neutral',
        title: 'No result payload',
        message: 'Unified Checkout did not return a decoded result payload.'
      };
    }

    const status = decodedResult.status || '';
    const outcome = decodedResult.outcome || '';
    const reason = decodedResult.details && decodedResult.details.errorInformation
      ? decodedResult.details.errorInformation.reason
      : '';

    if (status === 'AUTHORIZED_PENDING_REVIEW') {
      return {
        tone: 'warn',
        title: '交易已授权，待风控审核',
        message: 'Cybersource 已完成授权，但 Decision Manager 将该订单标记为待审核，因此这不是最终成功完成态。',
        extra: { status: status, outcome: outcome, reason: reason }
      };
    }

    if (status === 'AUTHORIZED') {
      return {
        tone: 'success',
        title: '交易已授权',
        message: '支付授权已成功完成。',
        extra: { status: status, outcome: outcome, reason: reason || '(none)' }
      };
    }

    if (status === 'PENDING') {
      return {
        tone: 'warn',
        title: '交易处理中',
        message: '支付请求已提交，但尚未进入最终状态。',
        extra: { status: status, outcome: outcome, reason: reason || '(none)' }
      };
    }

    if (outcome === 'CANCEL' || status === 'CANCELLED') {
      return {
        tone: 'warn',
        title: '支付已取消',
        message: '用户取消了当前支付流程。',
        extra: { status: status || '(missing)', outcome: outcome, reason: reason || '(none)' }
      };
    }

    return {
      tone: 'error',
      title: '交易未完成',
      message: decodedResult.message || 'Unified Checkout 返回了非成功状态。',
      extra: {
        status: status || '(missing)',
        outcome: outcome || '(missing)',
        reason: reason || '(none)'
      }
    };
  }

  function renderReadableResult(decodedResult) {
    const state = interpretResult(decodedResult);
    const container = document.getElementById('readableResult');
    if (!container) {
      return;
    }

    const extra = state.extra ? `<pre>${JSON.stringify(state.extra, null, 2)}</pre>` : '';
    container.className = `result-panel result-${state.tone}`;
    container.innerHTML = `
      <div class="result-title">${state.title}</div>
      <div class="result-message">${state.message}</div>
      ${extra}
    `;
  }

  function renderErrorResult(error) {
    const container = document.getElementById('readableResult');
    if (!container) {
      return;
    }

    container.className = 'result-panel result-error';
    container.innerHTML = `
      <div class="result-title">支付流程异常</div>
      <div class="result-message">${(error && error.message) || 'Unified Checkout 未返回有效结果。'}</div>
      <pre>${JSON.stringify(error || {}, null, 2)}</pre>
    `;
  }

  async function loadConfig() {
    const cached = getStoredJson(STORAGE_KEYS.config);
    if (cached) {
      fallbackSdkUrl = `${cached.cybsBaseUrl}/uc/v1/assets/1.0.0/UnifiedCheckout.js`;
      return cached;
    }

    const response = await fetch('/api/config');
    const data = await response.json();
    setStoredJson(STORAGE_KEYS.config, data);
    fallbackSdkUrl = `${data.cybsBaseUrl}/uc/v1/assets/1.0.0/UnifiedCheckout.js`;
    return data;
  }

  function loadSdk(clientLibrary, integrity) {
    return new Promise(function (resolve, reject) {
      if (window.VAS && window.VAS.UnifiedCheckout) {
        resolve();
        return;
      }

      const script = document.createElement('script');
      script.src = clientLibrary || fallbackSdkUrl;
      script.crossOrigin = 'anonymous';
      if (integrity) {
        script.integrity = integrity;
      }
      script.onload = resolve;
      script.onerror = reject;
      document.body.appendChild(script);
    });
  }

  async function postResult(resultJwt) {
    const response = await fetch('/api/unified-checkout/result', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resultJwt: resultJwt })
    });
    return response.json();
  }

  function redirectToResultPage(result) {
    setStoredJson(STORAGE_KEYS.result, result);
    window.location.assign('/result.html');
  }

  async function initEntryPage() {
    renderStoredLog(STORAGE_KEYS.entryLog, 'debugLog');

    const config = await loadConfig();
    const summary = document.getElementById('configSummary');
    if (summary) {
      summary.textContent =
        `merchantId=${config.merchantId}, baseUrl=${config.baseUrl}, cybsBaseUrl=${config.cybsBaseUrl}, clientVersion=${config.clientVersion}`;
    }

    appendLog(STORAGE_KEYS.entryLog, 'config', config, 'debugLog');

    document.getElementById('launchForm').addEventListener('submit', async function (event) {
      event.preventDefault();

      const submitButton = document.getElementById('submitButton');
      const payload = {
        amount: document.getElementById('amount').value,
        currency: document.getElementById('currency').value
      };

      submitButton.disabled = true;

      try {
        appendLog(STORAGE_KEYS.entryLog, 'createSession.request', payload, 'debugLog');

        const response = await fetch('/api/unified-checkout/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await response.json();
        appendLog(STORAGE_KEYS.entryLog, 'createSession.response', data, 'debugLog');

        if (!data.success) {
          throw data.error;
        }

        sessionStorage.removeItem(STORAGE_KEYS.checkoutLog);
        sessionStorage.removeItem(STORAGE_KEYS.result);
        setStoredJson(STORAGE_KEYS.session, {
          payload: payload,
          captureContext: data.captureContext,
          decodedCaptureContext: data.decodedCaptureContext,
          clientLibrary: data.clientLibrary,
          clientLibraryIntegrity: data.clientLibraryIntegrity
        });

        window.location.assign('/checkout.html');
      } catch (error) {
        appendLog(STORAGE_KEYS.entryLog, 'launch.error', serializeError(error), 'debugLog');
      } finally {
        submitButton.disabled = false;
      }
    });
  }

  async function initUnifiedCheckoutPage() {
    renderStoredLog(STORAGE_KEYS.checkoutLog, 'checkoutLog');
    setCheckoutStage(false);

    const session = getStoredJson(STORAGE_KEYS.session);
    if (!session || !session.captureContext) {
      appendLog(
        STORAGE_KEYS.checkoutLog,
        'checkout.missingSession',
        { message: 'Missing capture context. Redirecting back to entry page.' },
        'checkoutLog'
      );
      window.location.replace('/');
      return;
    }

    try {
      await loadConfig();
      await loadSdk(session.clientLibrary, session.clientLibraryIntegrity);

      client = await window.VAS.UnifiedCheckout(session.captureContext);
      checkout = await client.createCheckout({ autoProcessing: true });

      checkout.on('*', function (event) {
        appendLog(STORAGE_KEYS.checkoutLog, 'checkout.event', event, 'checkoutLog');
      });

      checkout.on('paymentMethodSelected', function (event) {
        appendLog(STORAGE_KEYS.checkoutLog, 'checkout.paymentMethodSelected', event, 'checkoutLog');
        setCheckoutStage(true);
      });

      checkout.on('paymentMethodCancelled', function (event) {
        appendLog(STORAGE_KEYS.checkoutLog, 'checkout.paymentMethodCancelled', event, 'checkoutLog');
        setCheckoutStage(false);
      });

      appendLog(
        STORAGE_KEYS.checkoutLog,
        'captureContext.decoded',
        session.decodedCaptureContext,
        'checkoutLog'
      );

      const resultJwt = await checkout.mount({
        paymentSelection: '#payment-buttons',
        paymentScreen: '#payment-screen'
      });

      appendLog(STORAGE_KEYS.checkoutLog, 'checkout.mount.result', resultJwt, 'checkoutLog');

      const result = await postResult(resultJwt);
      appendLog(STORAGE_KEYS.checkoutLog, 'checkout.result.response', result, 'checkoutLog');
      redirectToResultPage(result);
    } catch (error) {
      const serialized = serializeError(error);
      appendLog(STORAGE_KEYS.checkoutLog, 'checkout.error', serialized, 'checkoutLog');
      setCheckoutStage(false);
      redirectToResultPage({
        success: false,
        decodedResult: null,
        error: serialized
      });
    }
  }

  function initResultPage() {
    renderStoredLog(STORAGE_KEYS.checkoutLog, 'checkoutLog');

    const result = getStoredJson(STORAGE_KEYS.result);
    const resultNode = document.getElementById('resultLog');
    if (!result) {
      renderReadableResult(null);
      if (resultNode) {
        resultNode.textContent = JSON.stringify({
          success: false,
          message: 'No stored payment result found.'
        }, null, 2);
      }
      return;
    }

    if (result.decodedResult) {
      renderReadableResult(result.decodedResult);
    } else if (result.error) {
      renderErrorResult(result.error);
    } else {
      renderReadableResult(null);
    }

    if (resultNode) {
      resultNode.textContent = JSON.stringify(result, null, 2);
    }
  }

  async function bootstrap() {
    const page = document.body.getAttribute('data-page');

    try {
      if (page === 'checkout-entry') {
        await initEntryPage();
        return;
      }

      if (page === 'unified-checkout') {
        await initUnifiedCheckoutPage();
        return;
      }

      if (page === 'payment-result') {
        initResultPage();
      }
    } catch (error) {
      console.error('[cybs-uc] bootstrap.error', error);
    }
  }

  const paymentScreenNode = document.getElementById('payment-screen');
  if (paymentScreenNode && typeof MutationObserver !== 'undefined') {
    const observer = new MutationObserver(function () {
      const hasVisibleContent = paymentScreenNode.childElementCount > 0 || paymentScreenNode.textContent.trim() !== '';
      if (hasVisibleContent) {
        setCheckoutStage(true);
      }
    });

    observer.observe(paymentScreenNode, {
      childList: true,
      subtree: true,
      characterData: true
    });
  }

  bootstrap();
})();
