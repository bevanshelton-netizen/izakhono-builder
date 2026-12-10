const API = "https://developers.cjdropshipping.com/api2.0/v1";

export class CJDropshippingError extends Error {
  constructor(message, code = "CJ_API_ERROR", details = {}) {
    super(message);
    this.name = "CJDropshippingError";
    this.code = code;
    this.details = details;
  }
}

export class CJDropshippingClient {
  constructor({
    apiKey,
    accessToken = "",
    refreshToken = "",
    fetcher = fetch,
    now = () => Date.now(),
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    minIntervalMs = 1000,
  } = {}) {
    if (typeof fetcher !== "function") throw new TypeError("fetcher must be a function");
    this.apiKey = apiKey || "";
    this.accessToken = accessToken || "";
    this.refreshToken = refreshToken || "";
    this.fetcher = fetcher;
    this.now = now;
    this.sleep = sleep;
    this.minIntervalMs = minIntervalMs;
    this.accessTokenExpiresAt = 0;
    this.lastRequestAt = 0;
  }

  async waitForRateLimit() {
    const wait = Math.max(0, this.minIntervalMs - (this.now() - this.lastRequestAt));
    if (wait) await this.sleep(wait);
    this.lastRequestAt = this.now();
  }

  async rawRequest(path, { method = "GET", body, token = true } = {}) {
    const headers = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (token) {
      const accessToken = await this.getAccessToken();
      headers["CJ-Access-Token"] = accessToken;
    }
    await this.waitForRateLimit();
    const response = await this.fetcher(API + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      throw new CJDropshippingError("CJ HTTP request failed", "CJ_HTTP_ERROR", {
        status: response.status,
        requestId: payload?.requestId || null,
      });
    }
    if (!payload || (payload.code !== undefined && payload.code !== 200) ||
        payload.success === false || payload.result === false) {
      throw new CJDropshippingError("CJ rejected the request", "CJ_RESPONSE_ERROR", {
        providerCode: payload?.code ?? null,
        requestId: payload?.requestId ?? null,
      });
    }
    return payload;
  }

  async getAccessToken() {
    if (this.accessToken && this.accessTokenExpiresAt > this.now() + 60000) return this.accessToken;
    let payload;
    if (this.refreshToken) {
      payload = await this.rawRequest("/authentication/refreshAccessToken", {
        method: "POST",
        body: { refreshToken: this.refreshToken },
        token: false,
      }).catch(() => null);
    }
    if (!payload) {
      if (!this.apiKey) throw new CJDropshippingError("CJ API key is not configured", "CJ_CREDENTIALS_MISSING");
      payload = await this.rawRequest("/authentication/getAccessToken", {
        method: "POST",
        body: { apiKey: this.apiKey },
        token: false,
      });
    }
    const data = payload.data || {};
    if (!data.accessToken) throw new CJDropshippingError("CJ did not return an access token", "CJ_TOKEN_MISSING");
    this.accessToken = data.accessToken;
    this.refreshToken = data.refreshToken || this.refreshToken;
    const expiry = Date.parse(data.accessTokenExpiryDate || "");
    this.accessTokenExpiresAt = Number.isFinite(expiry) ? expiry : this.now() + 14 * 24 * 60 * 60 * 1000;
    return this.accessToken;
  }

  async searchProducts({ keyword, page = 1, size = 20, countryCode, verifiedWarehouse = 1, minimumInventory = 1 } = {}) {
    const params = new URLSearchParams({ page: String(page), size: String(size) });
    if (keyword) params.set("keyWord", keyword);
    if (countryCode) params.set("countryCode", countryCode);
    if (verifiedWarehouse !== null && verifiedWarehouse !== undefined) params.set("verifiedWarehouse", String(verifiedWarehouse));
    if (minimumInventory !== null && minimumInventory !== undefined) params.set("startWarehouseInventory", String(minimumInventory));
    params.set("features", "enable_description,enable_category");
    const payload = await this.rawRequest("/product/listV2?" + params.toString());
    return payload.data || { content: [] };
  }

  async getGlobalWarehouses() {
    const payload = await this.rawRequest("/product/globalWarehouseList");
    return payload.data || [];
  }

  async getVariant(vid, includeInventory = true) {
    if (!vid) throw new CJDropshippingError("CJ variant ID is required", "CJ_VARIANT_ID_REQUIRED");
    const params = new URLSearchParams({ vid });
    if (includeInventory) params.set("features", "enable_inventory");
    const payload = await this.rawRequest("/product/variant/queryByVid?" + params.toString());
    if (!payload.data) throw new CJDropshippingError("CJ variant was not found", "CJ_VARIANT_NOT_FOUND");
    return payload.data;
  }

  async getVariantStock(vid) {
    if (!vid) throw new CJDropshippingError("CJ variant ID is required", "CJ_VARIANT_ID_REQUIRED");
    const payload = await this.rawRequest("/product/stock/queryByVid?vid=" + encodeURIComponent(vid));
    return payload.data || [];
  }

  async getBalance() {
    const payload = await this.rawRequest("/shopping/pay/getBalance");
    const amount = Number(payload.data?.amount);
    if (!Number.isFinite(amount) || amount < 0) {
      throw new CJDropshippingError("CJ balance response was invalid", "CJ_BALANCE_INVALID");
    }
    return { amountUsd: amount, requestId: payload.requestId || null };
  }

  async getTracking(trackNumber) {
    if (!trackNumber || typeof trackNumber !== "string") {
      throw new CJDropshippingError("Tracking number is required", "CJ_TRACKING_NUMBER_REQUIRED");
    }
    const payload = await this.rawRequest("/logistic/trackInfo?trackNumber=" + encodeURIComponent(trackNumber));
    return payload.data || [];
  }

  async createAndPayOrder({
    orderNumber,
    shipping,
    products,
    logisticName,
    fromCountryCode,
    paymentVerified,
    autoPayEnabled = false,
    minimumBalanceUsd = 0,
    isSandbox = false,
    idempotencyKey,
    idempotencyStore,
  }) {
    if (paymentVerified !== true) {
      throw new CJDropshippingError("Customer payment must be authoritatively verified before supplier order creation", "CUSTOMER_PAYMENT_NOT_VERIFIED");
    }
    if (!orderNumber || !idempotencyKey || !idempotencyStore ||
        typeof idempotencyStore.claim !== "function" ||
        typeof idempotencyStore.complete !== "function" ||
        typeof idempotencyStore.markUnknown !== "function") {
      throw new CJDropshippingError("A durable atomic idempotency store is required", "CJ_IDEMPOTENCY_STORE_REQUIRED");
    }
    if (!shipping || !shipping.countryCode || !shipping.country || !shipping.province ||
        !shipping.city || !shipping.name || !shipping.address) {
      throw new CJDropshippingError("Complete verified shipping details are required", "CJ_SHIPPING_DATA_REQUIRED");
    }
    if (!Array.isArray(products) || products.length < 1 || products.length > 20 ||
        products.some((p) => !p.vid || !Number.isInteger(p.quantity) || p.quantity < 1 || p.quantity > 20)) {
      throw new CJDropshippingError("Valid CJ variant IDs and quantities are required", "CJ_PRODUCTS_INVALID");
    }
    if (!logisticName || !fromCountryCode) {
      throw new CJDropshippingError("A destination-specific logistics method and origin country are required", "CJ_LOGISTICS_REQUIRED");
    }

    const existing = typeof idempotencyStore.get === "function" ? await idempotencyStore.get(idempotencyKey) : null;
    if (existing) return existing;
    const claimed = await idempotencyStore.claim(idempotencyKey, orderNumber);
    if (!claimed) {
      const duplicate = typeof idempotencyStore.get === "function" ? await idempotencyStore.get(idempotencyKey) : null;
      if (duplicate) return duplicate;
      throw new CJDropshippingError("A matching supplier order is already being processed", "CJ_ORDER_IN_PROGRESS");
    }

    let remoteOrderCreated = false;
    let remoteOrderId = null;
    try {
      const balanceBefore = await this.getBalance();
      if (balanceBefore.amountUsd < minimumBalanceUsd) {
        const result = { state: "supplier_balance_below_minimum", balanceUsd: balanceBefore.amountUsd, supplierOrderCreated: false };
        await idempotencyStore.complete(idempotencyKey, result);
        return result;
      }

      const createPayload = await this.rawRequest("/shopping/order/createOrderV3", {
        method: "POST",
        body: {
          orderNumber,
          shippingZip: shipping.postalCode || "",
          shippingCountryCode: shipping.countryCode,
          shippingCountry: shipping.country,
          shippingProvince: shipping.province,
          shippingCity: shipping.city,
          shippingPhone: shipping.phone || "",
          shippingCustomerName: shipping.name,
          shippingAddress: shipping.address,
          shippingAddress2: shipping.address2 || "",
          email: shipping.email || "",
          logisticName,
          fromCountryCode,
          shopLogisticsType: 2,
          orderFlow: 1,
          payType: 3,
          isSandbox: isSandbox ? 1 : 0,
          products: products.map((p) => ({
            vid: p.vid,
            quantity: p.quantity,
            storeLineItemId: p.storeLineItemId || orderNumber + "-" + p.vid,
          })),
        },
      });
      remoteOrderId = createPayload.data?.orderId;
      if (!remoteOrderId) throw new CJDropshippingError("CJ did not return an order ID", "CJ_ORDER_ID_MISSING");
      remoteOrderCreated = true;

      const addCart = await this.rawRequest("/shopping/order/addCart", {
        method: "POST",
        body: { cjOrderIdList: [remoteOrderId] },
      });
      if (addCart.data?.successCount !== undefined && Number(addCart.data.successCount) !== 1) {
        throw new CJDropshippingError("CJ did not accept the order into its cart", "CJ_ADD_CART_FAILED");
      }

      const confirm = await this.rawRequest("/shopping/order/addCartConfirm", {
        method: "POST",
        body: { cjOrderIdList: [remoteOrderId] },
      });
      const shipmentOrderId = confirm.data?.shipmentsId;
      if (!shipmentOrderId || confirm.data?.submitSuccess === false) {
        throw new CJDropshippingError("CJ did not confirm the shipment order", "CJ_CART_CONFIRM_FAILED");
      }

      const parent = await this.rawRequest("/shopping/order/saveGenerateParentOrder", {
        method: "POST",
        body: { shipmentOrderId },
      });
      const orderMoney = Number(parent.data?.orderMoney);
      const payId = parent.data?.payId || "";
      if (!Number.isFinite(orderMoney) || orderMoney <= 0) {
        throw new CJDropshippingError("CJ did not return a valid supplier amount", "CJ_ORDER_AMOUNT_INVALID");
      }

      const balanceAfterQuote = await this.getBalance();
      if (balanceAfterQuote.amountUsd < orderMoney + minimumBalanceUsd) {
        const result = {
          state: "supplier_balance_shortfall",
          supplierOrderCreated: true,
          supplierOrderId: remoteOrderId,
          shipmentOrderId,
          amountUsd: orderMoney,
          balanceUsd: balanceAfterQuote.amountUsd,
          paid: false,
        };
        await idempotencyStore.complete(idempotencyKey, result);
        return result;
      }

      if (!autoPayEnabled) {
        const result = {
          state: "awaiting_supplier_payment_authorisation",
          supplierOrderCreated: true,
          supplierOrderId: remoteOrderId,
          shipmentOrderId,
          amountUsd: orderMoney,
          balanceUsd: balanceAfterQuote.amountUsd,
          paid: false,
        };
        await idempotencyStore.complete(idempotencyKey, result);
        return result;
      }

      const payment = await this.rawRequest("/shopping/pay/payBalanceV2", {
        method: "POST",
        body: { shipmentOrderId, payId },
      });
      const result = {
        state: "supplier_paid_waiting_dispatch",
        supplierOrderCreated: true,
        supplierOrderId: remoteOrderId,
        shipmentOrderId,
        amountUsd: orderMoney,
        paid: payment.code === 200 || payment.success === true || payment.result === true,
        providerRequestId: payment.requestId || null,
      };
      await idempotencyStore.complete(idempotencyKey, result);
      return result;
    } catch (error) {
      if (remoteOrderCreated) {
        await idempotencyStore.markUnknown(idempotencyKey, {
          supplierOrderId: remoteOrderId,
          reason: error?.code || "CJ_REMOTE_STATE_UNKNOWN",
        });
      } else {
        await idempotencyStore.markUnknown(idempotencyKey, {
          supplierOrderId: null,
          reason: error?.code || "CJ_ORDER_CREATION_FAILED",
        });
      }
      throw error;
    }
  }
}
